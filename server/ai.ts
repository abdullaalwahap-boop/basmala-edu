import { Type } from '@google/genai';
import type { FunctionDeclaration, Content } from '@google/genai';
import { db } from './db.ts';
import {
  adaptStudyPlanWorkflow,
  addDaysIso,
  createNotification,
  createStudyTaskSafe,
  todayIso,
} from './engine.ts';
import {
  AINotConfiguredError,
  AIQuotaExceededError,
  AIUpstreamError,
  generateAiContent,
  getActiveAiProvider,
  getAiProviderStatus,
  isAiConfigured,
  resetAiCooldown,
  sendAiRouteError,
} from './aiProvider.ts';
import {
  sanitizeText,
  validateDateStr,
  validateGeneratedQuiz,
} from './validation.ts';
import type { GeneratedQuizPayload } from './validation.ts';
import {
  buildPedagogicalPreferenceRules,
  detectAndPersistPreferencesFromMessage,
} from './aiPreferences.ts';

let webSearchBlockedUntil = 0;
export {
  AINotConfiguredError,
  AIQuotaExceededError,
  AIUpstreamError,
  getAiProviderStatus,
  isAiConfigured,
  resetAiCooldown,
  sendAiRouteError,
};

export function chunkText(text: string, chunkSize = 1200): string[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];
  const chunks: string[] = [];
  let idx = 0;
  while (idx < clean.length) {
    chunks.push(clean.slice(idx, idx + chunkSize));
    idx += chunkSize;
  }
  return chunks;
}

export async function extractMaterialWithAI(params: {
  buffer?: Buffer;
  mimeType?: string;
  rawText?: string;
  title: string;
  language: 'en' | 'ar';
}): Promise<{ extractedText: string; summary: string; chunks: string[]; aiProcessed: boolean }> {
  const langLabel = params.language === 'ar' ? 'Arabic' : 'English';

  // Direct text materials
  if (params.rawText && params.rawText.trim()) {
    const cleanText = params.rawText.trim();
    if (!isAiConfigured()) {
      return {
        extractedText: cleanText,
        summary: cleanText.slice(0, 260),
        chunks: chunkText(cleanText),
        aiProcessed: false,
      };
    }
    const res = await generateAiContent({
      contents: `Summarize the following study material titled "${params.title}" in 2-3 clear sentences in ${langLabel}:\n\n${cleanText.slice(0, 12000)}`,
    });
    return {
      extractedText: cleanText,
      summary: (res.text || cleanText.slice(0, 260)).trim(),
      chunks: chunkText(cleanText),
      aiProcessed: true,
    };
  }

  // Binary PDF or Image uploaded -> use AI multimodal extraction
  if (params.buffer && params.mimeType) {
    if (!isAiConfigured()) {
      throw new AINotConfiguredError();
    }
    const base64 = params.buffer.toString('base64');
    const res = await generateAiContent({
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: base64,
            },
          },
          {
            text: `Extract all readable educational content, key formulas, definitions, and concepts from this file titled "${params.title}". Return a JSON object with two fields: "summary" (2-3 concise sentences in ${langLabel}) and "extractedText" (structured clean study text preserving key facts and concepts).`,
          },
        ],
      },
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          extractedText: { type: Type.STRING },
        },
        required: ['summary', 'extractedText'],
      },
    });

    const parsed = JSON.parse((res.text || '{}').trim()) as {
      summary?: string;
      extractedText?: string;
    };
    const extracted = sanitizeText(parsed.extractedText, 40000);
    const summary = sanitizeText(parsed.summary, 1000);
    if (!extracted) {
      throw new Error('Could not extract readable text from the uploaded file.');
    }
    return {
      extractedText: extracted,
      summary: summary || extracted.slice(0, 260),
      chunks: chunkText(extracted),
      aiProcessed: true,
    };
  }

  return {
    extractedText: '',
    summary: '',
    chunks: [],
    aiProcessed: false,
  };
}

export async function generateStructuredQuizWithAI(params: {
  subjectName: string;
  topicName: string;
  difficulty: 'easy' | 'medium' | 'hard';
  questionCount: number;
  language: 'en' | 'ar';
  questionTypes: Array<'mcq' | 'tf' | 'short'>;
  materialContext?: string;
  studentLevel?: string;
}): Promise<GeneratedQuizPayload> {
  const langName = params.language === 'ar' ? 'Arabic (العربية)' : 'English';
  const typesList = params.questionTypes.length > 0 ? params.questionTypes.join(', ') : 'mcq, tf';

  const prompt = `Create an educational quiz with EXACTLY ${params.questionCount} questions.
Subject: ${params.subjectName}
Topic: ${params.topicName}
Difficulty: ${params.difficulty}
Student Level: ${params.studentLevel || 'High School / STEM'}
Language: ${langName} (ALL prompts, options, correct_answer, explanation, title, and topic_tag MUST be in ${langName})
Allowed question_type values: ${typesList}

${params.materialContext ? `Use the following uploaded study material as primary source:\n"""\n${params.materialContext.slice(0, 12000)}\n"""` : ''}

Rules:
- For "mcq": provide 4 distinct options in "options", and "correct_answer" must match one of those options verbatim.
- For "tf": provide ["True", "False"] (or ["صح", "خطأ"] in Arabic) in "options", and "correct_answer" must match one verbatim.
- For "short": provide [] in "options", and a concise 1-5 word expected answer in "correct_answer".
- Provide a clear pedagogical "explanation" for every question.
- Set "topic_tag" to the specific subtopic tested by the question.`;

  const response = await generateAiContent({
    contents: prompt,
    systemInstruction:
      'You are Smart Edu Assessment Architect. Output strictly valid JSON matching the requested schema. Never include markdown fences.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question_type: { type: Type.STRING },
              prompt: { type: Type.STRING },
              options: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              correct_answer: { type: Type.STRING },
              explanation: { type: Type.STRING },
              topic_tag: { type: Type.STRING },
            },
            required: ['question_type', 'prompt', 'options', 'correct_answer', 'explanation', 'topic_tag'],
          },
        },
      },
      required: ['title', 'questions'],
    },
  });

  const rawJson = JSON.parse((response.text || '{}').trim());
  const validation = validateGeneratedQuiz(rawJson, params.questionCount);
  if (!validation.valid || !validation.data) {
    throw new Error(validation.errorEn || 'AI quiz generation failed validation.');
  }
  return validation.data;
}

export async function analyzeQuizPerformanceWithAI(params: {
  quizTitle: string;
  subjectName: string;
  score: number;
  total: number;
  percentage: number;
  weakTopics: string[];
  strongTopics: string[];
  mistakes: Array<{ prompt: string; userAnswer: string; correctAnswer: string; topic: string }>;
  language: 'en' | 'ar';
}): Promise<{ analysis: string; actionTitleEn: string; actionTitleAr: string; reasonEn: string; reasonAr: string }> {
  if (!isAiConfigured()) {
    throw new AINotConfiguredError();
  }

  const langName = params.language === 'ar' ? 'Arabic' : 'English';
  const response = await generateAiContent({
    contents: `Analyze this student quiz attempt and provide a concise actionable study recommendation.
Quiz: ${params.quizTitle} (${params.subjectName})
Score: ${params.score}/${params.total} (${params.percentage}%)
Weak topics: ${params.weakTopics.join(', ') || 'None'}
Strong topics: ${params.strongTopics.join(', ') || 'None'}
Mistakes: ${JSON.stringify(params.mistakes.slice(0, 5))}

Return JSON with:
- "analysis": 2-3 encouraging, specific sentences in ${langName}.
- "actionTitleEn": short task title in English (max 60 chars)
- "actionTitleAr": short task title in Arabic (max 60 chars)
- "reasonEn": 1 sentence in English explaining why
- "reasonAr": 1 sentence in Arabic explaining why`,
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        analysis: { type: Type.STRING },
        actionTitleEn: { type: Type.STRING },
        actionTitleAr: { type: Type.STRING },
        reasonEn: { type: Type.STRING },
        reasonAr: { type: Type.STRING },
      },
      required: ['analysis', 'actionTitleEn', 'actionTitleAr', 'reasonEn', 'reasonAr'],
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as Record<string, string>;
  return {
    analysis: sanitizeText(parsed.analysis, 1000) || `Scored ${params.score}/${params.total}.`,
    actionTitleEn: sanitizeText(parsed.actionTitleEn, 80) || `Review ${params.weakTopics[0] || params.subjectName}`,
    actionTitleAr: sanitizeText(parsed.actionTitleAr, 80) || `مراجعة ${params.weakTopics[0] || params.subjectName}`,
    reasonEn: sanitizeText(parsed.reasonEn, 240) || `Targeted review based on ${params.quizTitle}.`,
    reasonAr: sanitizeText(parsed.reasonAr, 240) || `مراجعة موجهة بناءً على ${params.quizTitle}.`,
  };
}

function selectRelevantMaterialChunks(
  chunks: Array<{ page_number?: number; chunk_index?: number; content: string }>,
  userMessage: string,
  maxChars = 18000
): string {
  if (chunks.length === 0) return '';
  const keywords = userMessage
    .toLowerCase()
    .split(/[\s،,.;:!?()[\]{}"']+/)
    .filter((w) => w.length >= 3);

  const scored = chunks.map((ch, idx) => {
    const textLower = ch.content.toLowerCase();
    let hits = 0;
    for (const kw of keywords) {
      if (textLower.includes(kw)) hits += 1;
    }
    return { ch, idx, hits };
  });

  // Prioritize chunks matching user's question while always preserving leading chunks for baseline flow
  const prioritized = [...scored]
    .sort((a, b) => (b.hits !== a.hits ? b.hits - a.hits : a.idx - b.idx))
    .slice(0, 24)
    .sort((a, b) => a.idx - b.idx);

  return prioritized
    .map(({ ch }) => `[Page ${Number(ch.page_number || 1)}]\n${ch.content}`)
    .join('\n\n')
    .slice(0, maxChars);
}

function buildStudentContext(
  userId: number,
  materialId?: number | null,
  subjectId?: number | null,
  userMessage = ''
): string {
  const profile = db
    .prepare(`
      SELECT sp.*, es.code as system_code, es.name_en as system_name, es.name_ar as system_name_ar,
             g.name_en as grade_name, g.name_ar as grade_name_ar
      FROM student_profiles sp
      LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
      LEFT JOIN grades g ON g.id = sp.grade_id
      WHERE sp.user_id = ?
    `)
    .get(userId) as Record<string, unknown> | undefined;

  let activeMaterialRow: Record<string, unknown> | undefined;
  if (materialId) {
    activeMaterialRow = db
      .prepare('SELECT id, title, summary, status, processing_error, subject_id, raw_text FROM materials WHERE id = ? AND user_id = ? AND COALESCE(is_deleted, 0) = 0')
      .get(materialId, userId) as Record<string, unknown> | undefined;
  }

  const effectiveSubjectId =
    subjectId || (activeMaterialRow?.subject_id ? Number(activeMaterialRow.subject_id) : null);

  const activeSubject = effectiveSubjectId
    ? (db
        .prepare('SELECT id, name, name_ar, progress_percent FROM subjects WHERE id = ? AND user_id = ?')
        .get(effectiveSubjectId, userId) as Record<string, unknown> | undefined)
    : undefined;

  const subjects = effectiveSubjectId
    ? activeSubject
      ? [activeSubject]
      : []
    : (db
        .prepare('SELECT id, name, name_ar, progress_percent FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0')
        .all(userId) as Array<Record<string, unknown>>);

  const goals = db
    .prepare("SELECT id, title, completed_count, target_count, status FROM weekly_goals WHERE user_id = ? ORDER BY id DESC LIMIT 3")
    .all(userId);

  const tasks = effectiveSubjectId
    ? db
        .prepare(
          'SELECT id, title, scheduled_date, start_time, end_time, status, task_type, subject_id FROM tasks WHERE user_id = ? AND subject_id = ? AND scheduled_date >= ? ORDER BY scheduled_date ASC, start_time ASC LIMIT 10'
        )
        .all(userId, effectiveSubjectId, todayIso())
    : db
        .prepare(
          'SELECT id, title, scheduled_date, start_time, end_time, status, task_type, subject_id FROM tasks WHERE user_id = ? AND scheduled_date >= ? ORDER BY scheduled_date ASC, start_time ASC LIMIT 10'
        )
        .all(userId, todayIso());

  const weaknesses = effectiveSubjectId
    ? db
        .prepare("SELECT topic_name, average_score, recommended_action FROM weaknesses WHERE user_id = ? AND subject_id = ? AND status != 'resolved' LIMIT 5")
        .all(userId, effectiveSubjectId)
    : db
        .prepare("SELECT topic_name, average_score, recommended_action FROM weaknesses WHERE user_id = ? AND status != 'resolved' LIMIT 5")
        .all(userId);

  const recentQuiz = effectiveSubjectId
    ? db
        .prepare(`
          SELECT q.title, qa.score, qa.total_questions, qa.percentage, qa.weak_topics_json
          FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
          WHERE qa.user_id = ? AND q.subject_id = ? ORDER BY qa.id DESC LIMIT 1
        `)
        .get(userId, effectiveSubjectId)
    : db
        .prepare(`
          SELECT q.title, qa.score, qa.total_questions, qa.percentage, qa.weak_topics_json
          FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
          WHERE qa.user_id = ? ORDER BY qa.id DESC LIMIT 1
        `)
        .get(userId);

  let materialText = '';
  if (materialId) {
    if (activeMaterialRow) {
      const chunks = db
        .prepare('SELECT chunk_index, page_number, content FROM material_chunks WHERE material_id = ? AND user_id = ? ORDER BY page_number ASC, chunk_index ASC LIMIT 48')
        .all(materialId, userId) as Array<{ chunk_index: number; page_number: number; content: string }>;

      const combinedChunks = selectRelevantMaterialChunks(chunks, userMessage, 18000);
      const rawFallback = String(activeMaterialRow.raw_text || '').trim().slice(0, 12000);

      if (String(activeMaterialRow.status || 'ready') === 'failed' || (!combinedChunks && !rawFallback)) {
        materialText = `\nACTIVE MATERIAL ("${activeMaterialRow.title}") HAS NO READABLE EXTRACTED TEXT (status: ${activeMaterialRow.status || 'empty'}). Reason: ${activeMaterialRow.processing_error || 'Extraction did not produce readable text'}. Inform the student clearly that this file could not be read and needs reprocessing or text input — NEVER pretend you read its contents.`;
      } else {
        materialText = `\nACTIVE MATERIAL ("${activeMaterialRow.title}"):\n${combinedChunks || rawFallback}`;
      }
    } else {
      materialText = '\nSELECTED MATERIAL NOT FOUND OR DELETED. Inform the student clearly instead of guessing.';
    }
  } else if (effectiveSubjectId) {
    const mats = db
      .prepare('SELECT id, title, summary, status FROM materials WHERE user_id = ? AND subject_id = ? AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC LIMIT 6')
      .all(userId, effectiveSubjectId) as Array<{ id: number; title: string; summary: string; status: string }>;
    if (mats.length > 0) {
      materialText = `\nSUBJECT MATERIALS:\n${mats.map((m) => `- [ID ${m.id} | ${m.status}] ${m.title}: ${m.summary}`).join('\n')}`;
    } else {
      materialText = '\nNO UPLOADED MATERIALS FOR THIS SUBJECT YET. Teach using accurate knowledge for this exact subject ONLY (never pull content from other subjects).';
    }
  } else {
    const mats = db
      .prepare('SELECT id, title, summary, status FROM materials WHERE user_id = ? AND COALESCE(is_deleted, 0) = 0 ORDER BY id DESC LIMIT 4')
      .all(userId) as Array<{ id: number; title: string; summary: string; status: string }>;
    if (mats.length > 0) {
      materialText = `\nUPLOADED MATERIALS:\n${mats.map((m) => `- [ID ${m.id} | ${m.status}] ${m.title}: ${m.summary}`).join('\n')}`;
    }
  }

  const scopeLockBanner = activeSubject
    ? `\nSTRICT SUBJECT SCOPE LOCK: The student explicitly chose subject "${activeSubject.name}" (${activeSubject.name_ar || activeSubject.name}, ID=${effectiveSubjectId}). Stay 100% within "${activeSubject.name}" and NEVER answer using unrelated subjects like Mathematics or Physics unless this exact subject is that subject.`
    : '';

  const trackLine =
    profile?.system_code === 'applied_tech'
      ? `Applied Technology (${profile?.specialty || 'programming_ai'}), Day Mode: ${profile?.day_mode || 'school_day'}`
      : profile?.system_code === 'thanawiya'
        ? `Thanawiya Amma (${profile?.thanawiya_stream || 'general'})`
        : `${profile?.system_name || 'General'}`;

  return `STUDENT CONTEXT (Safe Educational Data Only):
- Educational System & Track: ${profile?.system_name || 'General'} | ${trackLine}
- Grade: ${profile?.grade_name || 'Student'}
- Preferred Study Style: ${profile?.study_style || 'visual'}
- Current Mind State: ${profile?.mind_state || 'focused'}
- Available Windows: ${profile?.available_windows_json || '[]'}
- Unavailable Windows (School/Factory/Fixed): ${profile?.unavailable_windows_json || '[]'}${scopeLockBanner}
- Subjects: ${JSON.stringify(subjects)}
- Weekly Goals: ${JSON.stringify(goals)}
- Upcoming Tasks: ${JSON.stringify(tasks)}
- Latest Quiz Result: ${JSON.stringify(recentQuiz || null)}
- Detected Weaknesses: ${JSON.stringify(weaknesses)}${materialText}`;
}

export async function runAssistantTurn(params: {
  userId: number;
  conversationId: number;
  userMessage: string;
  language: 'en' | 'ar';
  materialId?: number | null;
  subjectId?: number | null;
}): Promise<{
  reply: string;
  actionsTaken: Array<{ type: string; summary: string; payload?: unknown }>;
}> {
  const { preferences } = detectAndPersistPreferencesFromMessage(params.userId, params.userMessage);
  const contextText = buildStudentContext(params.userId, params.materialId, params.subjectId, params.userMessage);
  const langName = params.language === 'ar' ? 'Arabic (العربية)' : 'English';
  const activeProvider = getActiveAiProvider();

  const historyRows = db
    .prepare('SELECT role, content FROM ai_messages WHERE conversation_id = ? AND user_id = ? ORDER BY id ASC LIMIT 12')
    .all(params.conversationId, params.userId) as Array<{ role: string; content: string }>;

  const createTaskDecl: FunctionDeclaration = {
    name: 'create_study_task',
    description:
      'Create a real study or review task in the student study plan and dashboard. Use when the student asks to schedule, add, or plan a review/study session.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear short task title' },
        subjectName: { type: Type.STRING, description: 'Subject name matching student subjects if applicable' },
        scheduledDate: { type: Type.STRING, description: `Date in YYYY-MM-DD format (today is ${todayIso()})` },
        durationMinutes: { type: Type.NUMBER, description: 'Duration in minutes (10-180)' },
        taskType: { type: Type.STRING, description: 'One of: study, review, quiz, assignment' },
        description: { type: Type.STRING, description: 'Helpful task description' },
      },
      required: ['title', 'scheduledDate', 'durationMinutes'],
    },
  };

  const generateQuizDecl: FunctionDeclaration = {
    name: 'generate_quiz_from_context',
    description:
      'Generate and save a real interactive quiz into the Quizzes module from a topic or uploaded study material.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        subjectName: { type: Type.STRING, description: 'Subject name' },
        topicName: { type: Type.STRING, description: 'Specific topic for the quiz' },
        difficulty: { type: Type.STRING, description: 'easy, medium, or hard' },
        questionCount: { type: Type.NUMBER, description: 'Number of questions between 3 and 10' },
        materialId: { type: Type.NUMBER, description: 'Optional ID of uploaded material to base questions on' },
        alsoAddToStudyPlan: { type: Type.BOOLEAN, description: 'Whether to also schedule taking this quiz on the study plan' },
      },
      required: ['subjectName', 'topicName'],
    },
  };

  const createRecDecl: FunctionDeclaration = {
    name: 'create_study_recommendation',
    description:
      'Record a formal weakness or personalized study recommendation on the student Dashboard.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        subjectName: { type: Type.STRING },
        topicName: { type: Type.STRING },
        reason: { type: Type.STRING },
        actionTitle: { type: Type.STRING },
        durationMinutes: { type: Type.NUMBER },
      },
      required: ['subjectName', 'topicName', 'reason', 'actionTitle'],
    },
  };

  const rescheduleDecl: FunctionDeclaration = {
    name: 'reschedule_missed_tasks',
    description:
      'Trigger the adaptive study planner to redistribute any missed or overdue tasks into open study slots.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        reason: { type: Type.STRING, description: 'missed_tasks or rebalance' },
      },
    },
  };

  const appTools = {
    functionDeclarations: [createTaskDecl, generateQuizDecl, createRecDecl, rescheduleDecl],
  };
  // Gemini can also search the web (Google Search grounding) for current or outside information.
  // Google Search grounding is not included in every free key. If a request with it hits a 429, we remember that for
  // 30 minutes and keep answering without web search (the tutor and tasks still work). WEB_SEARCH=off turns it off.
  const searchOn = process.env.WEB_SEARCH?.trim().toLowerCase() !== 'off' && Date.now() > webSearchBlockedUntil;
  const tools = activeProvider === 'gemini' ? (searchOn ? [appTools, { googleSearch: {} }] : [appTools]) : undefined;
  const toolsWithoutWebSearch = activeProvider === 'gemini' ? [appTools] : undefined;

  const prefRules = buildPedagogicalPreferenceRules(preferences, params.language);

  const systemInstruction = `You are Smart Edu AI Tutor, an intelligent, encouraging, strictly accurate personalized learning companion.
Default response language when auto: ${langName}.
Understand natural informal requests, minor typos, and follow-up references to earlier messages in this conversation.
${prefRules}
${tools ? 'You can search the web: use it for current events, recent facts, or anything not covered by the student context, and keep answers short and accurate. When the student asks you to add a task, make a quiz, create a recommendation, or reorganize missed tasks, CALL the appropriate tool function so the application database actually updates! Never claim you added a task or created a quiz unless you actually invoked the tool and received a success response.' : 'Provide helpful explanations grounded in the student context below. If the student wants to add a task or generate a quiz, guide them cleanly to use the Study Plan or Quizzes button directly.'}

${contextText}`;

  const contents: Content[] = [
    ...historyRows.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    })),
    { role: 'user', parts: [{ text: params.userMessage }] },
  ];

  let firstResponse;
  try {
    firstResponse = await generateAiContent({ contents, systemInstruction, tools });
  } catch (err) {
    // If this model/key does not allow web search together with the app tools, answer without web search
    // instead of failing. Quota, missing key and auth errors are real errors and are passed on.
    const e = err as { code?: string };
    const isRealError = e?.code === 'AI_NOT_CONFIGURED';
    if (!tools || isRealError || !searchOn) throw err;
    if (e?.code === 'AI_QUOTA_EXCEEDED') {
      webSearchBlockedUntil = Date.now() + 30 * 60_000;
      console.warn('[ai] web search (Google Search grounding) was refused with a quota error; answering without it for 30 minutes.');
      resetAiCooldown();
    }
    firstResponse = await generateAiContent({ contents, systemInstruction, tools: toolsWithoutWebSearch });
  }

  const actionsTaken: Array<{ type: string; summary: string; payload?: unknown }> = [];
  const functionCalls = firstResponse.functionCalls;

  if (functionCalls && functionCalls.length > 0 && firstResponse.candidates?.[0]?.content) {
    const modelTurnContent = firstResponse.candidates[0].content;
    const toolResponseParts = [];

    for (const fc of functionCalls) {
      const args = (fc.args || {}) as Record<string, unknown>;
      let toolResult: Record<string, unknown> = { ok: false, error: 'Unknown tool' };

      if (fc.name === 'create_study_task') {
        const title = sanitizeText(args.title, 150) || 'Focused Review Session';
        const rawDate = sanitizeText(args.scheduledDate, 20) || addDaysIso(todayIso(), 1);
        const dateCheck = validateDateStr(rawDate);
        const scheduledDate = dateCheck.valid && dateCheck.data ? dateCheck.data : addDaysIso(todayIso(), 1);
        const duration = Math.min(180, Math.max(10, Number(args.durationMinutes) || 25));
        const subjName = sanitizeText(args.subjectName, 80).toLowerCase();
        const subj = db
          .prepare('SELECT id FROM subjects WHERE user_id = ? AND (LOWER(name) LIKE ? OR LOWER(name_ar) LIKE ?) LIMIT 1')
          .get(params.userId, `%${subjName}%`, `%${subjName}%`) as { id: number } | undefined;

        const created = createStudyTaskSafe(params.userId, {
          title,
          description: sanitizeText(args.description, 400) || 'Created by Smart Edu AI Assistant',
          subjectId: subj?.id || null,
          scheduledDate,
          durationMinutes: duration,
          taskType: ['study', 'review', 'quiz', 'assignment'].includes(String(args.taskType))
            ? String(args.taskType)
            : 'review',
          priority: 'high',
          source: 'ai',
        });

        if (created.ok && created.task) {
          toolResult = { ok: true, task: created.task };
          actionsTaken.push({
            type: 'task_created',
            summary: `${title} (${created.task.scheduled_date} · ${created.task.start_time})`,
            payload: created.task,
          });
        } else {
          toolResult = { ok: false, error: created.errorEn || 'Could not schedule task' };
        }
      } else if (fc.name === 'generate_quiz_from_context') {
        const subjectName = sanitizeText(args.subjectName, 80) || 'General Study';
        const topicName = sanitizeText(args.topicName, 120) || subjectName;
        const difficulty = (['easy', 'medium', 'hard'].includes(String(args.difficulty))
          ? String(args.difficulty)
          : 'medium') as 'easy' | 'medium' | 'hard';
        const qCount = Math.min(10, Math.max(3, Number(args.questionCount) || 5));
        const matId = Number(args.materialId || params.materialId || 0) || null;

        let materialContext = '';
        if (matId) {
          const chunks = db
            .prepare('SELECT content FROM material_chunks WHERE material_id = ? AND user_id = ? ORDER BY chunk_index ASC LIMIT 5')
            .all(matId, params.userId) as Array<{ content: string }>;
          materialContext = chunks.map((c) => c.content).join('\n');
        }

        try {
          const quizData = await generateStructuredQuizWithAI({
            subjectName,
            topicName,
            difficulty,
            questionCount: qCount,
            language: params.language,
            questionTypes: ['mcq', 'tf'],
            materialContext,
          });

          const subj = db
            .prepare('SELECT id FROM subjects WHERE user_id = ? AND (LOWER(name) LIKE ? OR LOWER(name_ar) LIKE ?) LIMIT 1')
            .get(params.userId, `%${subjectName.toLowerCase()}%`, `%${subjectName.toLowerCase()}%`) as
            | { id: number }
            | undefined;

          const qRes = db
            .prepare(`
              INSERT INTO quizzes (user_id, subject_id, material_id, title, topic_name, difficulty, language, question_count, source)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ai')
            `)
            .run(
              params.userId,
              subj?.id || null,
              matId,
              quizData.title,
              topicName,
              difficulty,
              params.language,
              quizData.questions.length
            );
          const quizId = Number(qRes.lastInsertRowid);

          const qIns = db.prepare(`
            INSERT INTO quiz_questions (quiz_id, question_type, prompt, options_json, correct_answer, explanation, topic_tag, order_index)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);
          quizData.questions.forEach((q, idx) => {
            qIns.run(
              quizId,
              q.question_type,
              q.prompt,
              JSON.stringify(q.options),
              q.correct_answer,
              q.explanation,
              q.topic_tag,
              idx
            );
          });

          if (args.alsoAddToStudyPlan) {
            createStudyTaskSafe(params.userId, {
              title: quizData.title,
              subjectId: subj?.id || null,
              materialId: matId,
              quizId,
              scheduledDate: todayIso(),
              durationMinutes: 20,
              taskType: 'quiz',
              priority: 'high',
              source: 'ai',
            });
          }

          toolResult = { ok: true, quizId, title: quizData.title, questionCount: quizData.questions.length };
          actionsTaken.push({
            type: 'quiz_created',
            summary: `${quizData.title} (${quizData.questions.length} Qs)`,
            payload: { quizId, title: quizData.title },
          });
        } catch (err) {
          toolResult = { ok: false, error: err instanceof Error ? err.message : 'Quiz generation failed' };
        }
      } else if (fc.name === 'create_study_recommendation') {
        const subjectName = sanitizeText(args.subjectName, 80);
        const topicName = sanitizeText(args.topicName, 120) || subjectName;
        const reason = sanitizeText(args.reason, 300);
        const actionTitle = sanitizeText(args.actionTitle, 100);
        const duration = Math.min(90, Math.max(10, Number(args.durationMinutes) || 20));
        const subj = db
          .prepare('SELECT id FROM subjects WHERE user_id = ? AND (LOWER(name) LIKE ? OR LOWER(name_ar) LIKE ?) LIMIT 1')
          .get(params.userId, `%${subjectName.toLowerCase()}%`, `%${subjectName.toLowerCase()}%`) as
          | { id: number }
          | undefined;

        const wRes = db
          .prepare(`
            INSERT INTO weaknesses (user_id, subject_id, topic_name, evidence_count, average_score, status, recommended_action)
            VALUES (?, ?, ?, 1, 55, 'active', ?)
          `)
          .run(params.userId, subj?.id || null, topicName, actionTitle);

        const rRes = db
          .prepare(`
            INSERT INTO ai_recommendations (user_id, subject_id, topic_name, reason_en, reason_ar, action_title_en, action_title_ar, duration_minutes, weakness_id, status)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')
          `)
          .run(
            params.userId,
            subj?.id || null,
            topicName,
            reason,
            reason,
            actionTitle,
            actionTitle,
            duration,
            Number(wRes.lastInsertRowid)
          );

        createNotification(
          params.userId,
          'ai',
          'New AI Recommendation',
          'توصية ذكية جديدة',
          reason,
          reason,
          'dashboard'
        );

        toolResult = { ok: true, recommendationId: Number(rRes.lastInsertRowid) };
        actionsTaken.push({
          type: 'recommendation_created',
          summary: actionTitle,
          payload: { recommendationId: Number(rRes.lastInsertRowid) },
        });
      } else if (fc.name === 'reschedule_missed_tasks') {
        const res = adaptStudyPlanWorkflow(params.userId, 'rebalance');
        toolResult = { ok: true, ...res };
        actionsTaken.push({
          type: 'plan_adapted',
          summary: params.language === 'ar' ? res.messageAr : res.messageEn,
        });
      }

      toolResponseParts.push({
        functionResponse: {
          id: fc.id,
          name: fc.name,
          response: toolResult,
        },
      });
    }

    const followUp = await generateAiContent({
      contents: [
        ...contents,
        modelTurnContent,
        {
          role: 'user',
          parts: toolResponseParts,
        },
      ],
      systemInstruction,
      tools,
    });

    return {
      reply: (followUp.text || '').trim() || (params.language === 'ar' ? 'تم تنفيذ طلبك بنجاح.' : 'Done! I updated your workspace.'),
      actionsTaken,
    };
  }

  return {
    reply: (firstResponse.text || '').trim() || (params.language === 'ar' ? 'لم أتمكن من توليد رد.' : 'I could not generate a response.'),
    actionsTaken,
  };
}
