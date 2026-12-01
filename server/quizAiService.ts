import { Type, generateAiContent, isAiConfigured } from './aiProvider.ts';
import { sanitizeText } from './validation.ts';

export type QuizSourceType =
  | 'ai_curriculum'
  | 'material'
  | 'self_study'
  | 'ai_session'
  | 'mistakes_practice';

export interface SourceChunkInput {
  materialId: number;
  materialTitle: string;
  version: number;
  pageNumber: number;
  content: string;
}

export interface RichQuizQuestion {
  question_type: 'mcq' | 'tf' | 'short';
  prompt: string;
  options: string[];
  correct_answer: string;
  explanation: string;
  incorrect_explanations: Record<string, string>;
  difficulty: 'easy' | 'medium' | 'hard';
  learning_objective: string;
  topic_tag: string;
  source_material_id: number | null;
  source_version: number | null;
  source_page: number | null;
  source_section: string;
  source_excerpt: string;
  source_origin: 'material' | 'ai_session' | 'general_knowledge';
  validation_status: 'verified';
}

export interface GeneratedRichQuizResult {
  title: string;
  questions: RichQuizQuestion[];
  insufficientContent?: boolean;
  insufficientReason?: string;
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export async function generateRichQuizWithAI(params: {
  sourceType: QuizSourceType;
  subjectName: string;
  topicName: string;
  difficulty: 'easy' | 'medium' | 'hard' | 'mixed';
  questionCount: number;
  language: 'en' | 'ar';
  questionTypes: Array<'mcq' | 'tf' | 'short'>;
  gradeLabel?: string;
  systemLabel?: string;
  sourceChunks?: SourceChunkInput[];
  sessionContext?: {
    lessonTitle: string;
    coveredParts: Array<{ title: string; keyPoints: string[]; formulas: string[]; sourcePages: string }>;
    weakConcepts: string[];
    studentQuestions: string[];
    missedQuickChecks: Array<{ prompt: string; userAnswer: string; correctAnswer: string; concept: string }>;
  };
  mistakesContext?: Array<{
    prompt: string;
    userAnswer: string;
    correctAnswer: string;
    learningObjective: string;
    topicTag: string;
    sourcePage?: number | null;
    sourceSection?: string;
    sourceMaterialId?: number | null;
  }>;
}): Promise<GeneratedRichQuizResult> {
  const langLabel =
    params.language === 'ar'
      ? 'simple, friendly Egyptian Arabic (العربية المصرية البسيطة والواضحة) for explanations and feedback, with clear academic Arabic/terminology for prompts'
      : 'clear, accurate English';

  const count = Math.min(20, Math.max(3, params.questionCount));
  const allowedTypes = params.questionTypes.length > 0 ? params.questionTypes : ['mcq', 'tf'];

  const chunks = params.sourceChunks || [];
  const hasMaterialContext = chunks.length > 0;
  const validPages = new Set(chunks.map((c) => c.pageNumber));
  const primaryMat = chunks[0] || null;

  const formattedChunks = chunks
    .map(
      (c, idx) =>
        `[Excerpt ${idx + 1} | MaterialID=${c.materialId} | Title="${c.materialTitle}" | Version=${c.version} | Page=${c.pageNumber}]\n${c.content.slice(0, 1800)}`
    )
    .join('\n\n')
    .slice(0, 18000);

  let modeInstructions = '';
  if (params.sourceType === 'ai_session' && params.sessionContext) {
    const sc = params.sessionContext;
    modeInstructions = `SOURCE MODE: AUTOMATIC QUIZ FROM COMPLETED AI ASSISTANT STUDY SESSION.
Lesson Studied: "${sc.lessonTitle}"
Parts Actually Covered by Student (ONLY test concepts from these covered parts — NEVER test unstudied chapters!):
${JSON.stringify(sc.coveredParts, null, 2)}

Concepts Student Struggled With (GIVE EXTRA PRIORITY & DIAGNOSTIC QUESTIONS TO THESE):
${JSON.stringify(sc.weakConcepts)}

Questions Asked During Session:
${JSON.stringify(sc.studentQuestions.slice(0, 6))}

Missed Quick Checks During Session:
${JSON.stringify(sc.missedQuickChecks.slice(0, 6))}

Source Excerpts From Student's Material:
${formattedChunks || 'No external file excerpts — rely strictly on the covered session parts above.'}`;
  } else if (params.sourceType === 'material') {
    modeInstructions = `SOURCE MODE: GROUNDED QUIZ STRICTLY FROM STUDENT'S UPLOADED MATERIALS.
Every question MUST be verifiable directly inside the excerpts below.
Record the exact numeric "source_page" matching the [Page=...] header of the excerpt used, plus "source_section" (heading/topic name) and a short "source_excerpt" quote (10-30 words).
NEVER invent page numbers or facts not in the excerpts!
If the excerpts do not contain enough educational facts for ${count} distinct reliable questions, set "insufficientContent": true and explain why in "insufficientReason".

UPLOADED MATERIAL EXCERPTS:
${formattedChunks}`;
  } else if (params.sourceType === 'mistakes_practice' && params.mistakesContext) {
    modeInstructions = `SOURCE MODE: PRACTICE MY MISTAKES (TARGETED EQUIVALENT QUESTIONS).
The student previously missed these questions/concepts.
CRITICAL: DO NOT repeat the exact same question wording verbatim! Instead, generate FRESH EQUIVALENT conceptual/application questions testing the SAME learning objectives and diagnosing the same misconceptions.

PREVIOUS MISTAKES TO REMEDIATE:
${JSON.stringify(params.mistakesContext.slice(0, 10), null, 2)}

${formattedChunks ? `REFERENCE MATERIAL EXCERPTS:\n${formattedChunks}` : ''}`;
  } else if (params.sourceType === 'self_study') {
    modeInstructions = `SOURCE MODE: SELF-STUDY GENERAL EDUCATIONAL PRACTICE.
Topic requested: "${params.topicName}"
Subject: "${params.subjectName || 'General'}"
Grade/Level: "${params.gradeLabel || 'Not specified'}"
Generate reliable, pedagogically sound practice questions from established educational knowledge.
IMPORTANT: Do NOT invent textbook page numbers or claim these come from uploaded files — leave source_page as 0 and source_section as "General Educational Practice".`;
  } else {
    modeInstructions = `SOURCE MODE: AI CURRICULUM QUIZ.
Subject: "${params.subjectName}"
Topic/Unit/Lesson: "${params.topicName}"
Educational System: "${params.systemLabel || 'General'}"
Grade Level: "${params.gradeLabel || 'High School'}"
${formattedChunks ? `OPTIONAL CURRICULUM MATERIAL EXCERPTS (prefer these when relevant and cite exact Page):\n${formattedChunks}` : 'No uploaded material selected — use accurate general curriculum knowledge and set source_page = 0.'}`;
  }

  const prompt = `Create a high-quality educational quiz with EXACTLY ${count} non-duplicate questions.
Subject: ${params.subjectName}
Topic: ${params.topicName}
Difficulty: ${params.difficulty === 'mixed' ? 'Mixed (include easy, medium, and hard questions)' : params.difficulty}
Allowed question_type values: ${allowedTypes.join(', ')}
Language: ${langLabel}

${modeInstructions}

PEDAGOGICAL & VALIDATION RULES:
1. Assess recall, understanding, application, and reasoning — not shallow memorization alone.
2. Every question MUST be unambiguous with a single verified correct answer.
3. For "mcq": provide 4 plausible, distinct options. "correct_answer" must match one option verbatim. Also populate "incorrect_reasons" as an array of { "option": "...", "why_wrong": "..." } explaining why EACH incorrect option is wrong!
4. For "tf": provide options ${params.language === 'ar' ? '["صح", "خطأ"]' : '["True", "False"]'}, unambiguous truth value, and "incorrect_reasons" for the false choice.
5. For "short": provide [] options, a concise 1-6 word expected answer in "correct_answer", and clear explanation.
6. Provide "learning_objective" (short concept/skill tested) and "topic_tag" (subtopic).
7. Source traceability:
   - When grounded in an excerpt above, set "source_page" to the integer Page number from the excerpt header, "source_section" to the section/topic name, and "source_excerpt" to a brief verifying phrase.
   - When generated from general knowledge/self-study without a material excerpt, set "source_page" to 0 and "source_section" to "General Educational Knowledge".`;

  const response = await generateAiContent({
    contents: prompt,
    systemInstruction:
      'You are SmartEdu Chief Assessment Architect. Output strictly valid JSON matching the schema. Never fabricate page numbers or unsupported claims.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        insufficientContent: { type: Type.BOOLEAN },
        insufficientReason: { type: Type.STRING },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question_type: { type: Type.STRING },
              prompt: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              correct_answer: { type: Type.STRING },
              explanation: { type: Type.STRING },
              incorrect_reasons: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    option: { type: Type.STRING },
                    why_wrong: { type: Type.STRING },
                  },
                  required: ['option', 'why_wrong'],
                },
              },
              difficulty: { type: Type.STRING },
              learning_objective: { type: Type.STRING },
              topic_tag: { type: Type.STRING },
              source_page: { type: Type.INTEGER },
              source_section: { type: Type.STRING },
              source_excerpt: { type: Type.STRING },
            },
            required: [
              'question_type',
              'prompt',
              'options',
              'correct_answer',
              'explanation',
              'difficulty',
              'learning_objective',
              'topic_tag',
            ],
          },
        },
      },
      required: ['title', 'questions'],
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    title?: string;
    insufficientContent?: boolean;
    insufficientReason?: string;
    questions?: Array<Record<string, unknown>>;
  };

  if (parsed.insufficientContent && (!parsed.questions || parsed.questions.length === 0)) {
    return {
      title: sanitizeText(parsed.title, 180) || params.topicName,
      questions: [],
      insufficientContent: true,
      insufficientReason:
        sanitizeText(parsed.insufficientReason, 500) ||
        (params.language === 'ar'
          ? 'المحتوى المختار قصير أو مش واضح كفاية لتوليد أسئلة موثوقة.'
          : 'Selected material does not contain enough verified content for reliable questions.'),
    };
  }

  const rawList = Array.isArray(parsed.questions) ? parsed.questions : [];
  const seenPrompts = new Set<string>();
  const validated: RichQuizQuestion[] = [];

  for (const item of rawList) {
    if (validated.length >= count) break;
    const promptText = sanitizeText(item.prompt, 1000);
    const correct = sanitizeText(item.correct_answer, 500);
    const explanation = sanitizeText(item.explanation, 1200);
    if (!promptText || !correct) continue;

    const normPrompt = promptText.toLowerCase().replace(/\s+/g, ' ');
    if (seenPrompts.has(normPrompt)) continue;
    seenPrompts.add(normPrompt);

    const rawType = String(item.question_type || 'mcq').toLowerCase();
    const qType: 'mcq' | 'tf' | 'short' =
      rawType === 'tf' ? 'tf' : rawType === 'short' ? 'short' : 'mcq';

    let options: string[] = [];
    if (qType === 'mcq') {
      const rawOpts = Array.isArray(item.options)
        ? item.options.map((o) => sanitizeText(o, 400)).filter(Boolean)
        : [];
      const uniq = Array.from(new Set(rawOpts));
      if (!uniq.includes(correct)) {
        uniq.unshift(correct);
      }
      if (uniq.length < 2) continue;
      options = shuffleArray(uniq.slice(0, 4));
    } else if (qType === 'tf') {
      const lower = correct.toLowerCase();
      const isArTf = params.language === 'ar' || lower.includes('صح') || lower.includes('خطأ');
      options = isArTf ? ['صح', 'خطأ'] : ['True', 'False'];
      if (!options.includes(correct)) {
        if (lower.includes('true') || lower.includes('صح')) {
          // map below
        }
      }
    }

    const normalizedCorrect =
      qType === 'tf'
        ? options.includes(correct)
          ? correct
          : correct.toLowerCase().includes('true') || correct.includes('صح')
            ? options[0]
            : options[1]
        : correct;

    const incorrectMap: Record<string, string> = {};
    if (Array.isArray(item.incorrect_reasons)) {
      for (const ir of item.incorrect_reasons as Array<{ option?: string; why_wrong?: string }>) {
        const opt = sanitizeText(ir?.option, 400);
        const why = sanitizeText(ir?.why_wrong, 600);
        if (opt && why && opt !== normalizedCorrect) {
          incorrectMap[opt] = why;
        }
      }
    }

    const rawDiff = String(item.difficulty || 'medium').toLowerCase();
    const qDiff: 'easy' | 'medium' | 'hard' =
      rawDiff === 'easy' || rawDiff === 'hard' ? rawDiff : 'medium';

    const requestedPage = Number(item.source_page || 0);
    const hasVerifiedMaterialOrigin =
      (params.sourceType === 'material' || params.sourceType === 'ai_session' || (params.sourceType === 'mistakes_practice' && hasMaterialContext) || (params.sourceType === 'ai_curriculum' && hasMaterialContext)) &&
      hasMaterialContext;

    const verifiedPage =
      hasVerifiedMaterialOrigin && requestedPage > 0 && validPages.has(requestedPage)
        ? requestedPage
        : hasVerifiedMaterialOrigin && primaryMat
          ? primaryMat.pageNumber
          : null;

    const origin: 'material' | 'ai_session' | 'general_knowledge' =
      params.sourceType === 'ai_session' && hasVerifiedMaterialOrigin
        ? 'ai_session'
        : hasVerifiedMaterialOrigin
          ? 'material'
          : 'general_knowledge';

    validated.push({
      question_type: qType,
      prompt: promptText,
      options,
      correct_answer: normalizedCorrect,
      explanation: explanation || normalizedCorrect,
      incorrect_explanations: incorrectMap,
      difficulty: qDiff,
      learning_objective: sanitizeText(item.learning_objective, 160) || sanitizeText(item.topic_tag, 120) || params.topicName,
      topic_tag: sanitizeText(item.topic_tag, 120) || params.topicName,
      source_material_id: origin !== 'general_knowledge' && primaryMat ? primaryMat.materialId : null,
      source_version: origin !== 'general_knowledge' && primaryMat ? primaryMat.version : null,
      source_page: origin !== 'general_knowledge' ? verifiedPage : null,
      source_section:
        origin !== 'general_knowledge'
          ? sanitizeText(item.source_section, 160) || primaryMat?.materialTitle || ''
          : params.language === 'ar'
            ? 'معرفة تعليمية عامة (Self-Study)'
            : 'General Educational Knowledge',
      source_excerpt: origin !== 'general_knowledge' ? sanitizeText(item.source_excerpt, 300) : '',
      source_origin: origin,
      validation_status: 'verified',
    });
  }

  if (validated.length === 0) {
    return {
      title: sanitizeText(parsed.title, 180) || params.topicName,
      questions: [],
      insufficientContent: true,
      insufficientReason:
        params.language === 'ar'
          ? 'لم نتمكن من توليد أسئلة موثوقة من المحتوى الحالي. جرب اختيار ملف أكثر تفصيلاً أو موضوع محدد.'
          : 'Could not generate validated questions from the available content.',
    };
  }

  return {
    title: sanitizeText(parsed.title, 180) || params.topicName,
    questions: validated,
  };
}

export async function gradeShortAnswersSemanticWithAI(
  items: Array<{
    questionId: number;
    prompt: string;
    expectedAnswer: string;
    studentAnswer: string;
  }>,
  language: 'en' | 'ar'
): Promise<Map<number, { isCorrect: boolean; feedback: string }>> {
  const resultMap = new Map<number, { isCorrect: boolean; feedback: string }>();
  if (items.length === 0) return resultMap;

  if (!isAiConfigured()) {
    for (const it of items) {
      const uNorm = it.studentAnswer.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
      const cNorm = it.expectedAnswer.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
      const ok = Boolean(uNorm && cNorm && (uNorm === cNorm || uNorm.includes(cNorm) || cNorm.includes(uNorm)));
      resultMap.set(it.questionId, {
        isCorrect: ok,
        feedback: ok
          ? language === 'ar'
            ? 'إجابة صحيحة!'
            : 'Correct answer!'
          : language === 'ar'
            ? `الإجابة النموذجية الأقرب: ${it.expectedAnswer}`
            : `Expected answer: ${it.expectedAnswer}`,
      });
    }
    return resultMap;
  }

  try {
    const res = await generateAiContent({
      contents: `Grade these short student answers semantically by meaning (accept equivalent phrasing, synonyms, minor typos, or Arabic/English equivalents if scientifically accurate).
Language for feedback: ${language === 'ar' ? 'Simple Egyptian Arabic' : 'English'}.
Items:
${JSON.stringify(items, null, 2)}`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          grades: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                questionId: { type: Type.INTEGER },
                isCorrect: { type: Type.BOOLEAN },
                feedback: { type: Type.STRING },
              },
              required: ['questionId', 'isCorrect', 'feedback'],
            },
          },
        },
        required: ['grades'],
      },
    });

    const parsed = JSON.parse((res.text || '{}').trim()) as {
      grades?: Array<{ questionId: number; isCorrect: boolean; feedback: string }>;
    };
    for (const g of parsed.grades || []) {
      resultMap.set(Number(g.questionId), {
        isCorrect: Boolean(g.isCorrect),
        feedback: sanitizeText(g.feedback, 400),
      });
    }
  } catch {
    for (const it of items) {
      const uNorm = it.studentAnswer.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
      const cNorm = it.expectedAnswer.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]/g, '');
      const ok = Boolean(uNorm && cNorm && (uNorm === cNorm || uNorm.includes(cNorm) || cNorm.includes(uNorm)));
      resultMap.set(it.questionId, {
        isCorrect: ok,
        feedback: ok
          ? language === 'ar'
            ? 'إجابة صحيحة!'
            : 'Correct!'
          : language === 'ar'
            ? `الإجابة الصحيحة: ${it.expectedAnswer}`
            : `Expected: ${it.expectedAnswer}`,
      });
    }
  }

  return resultMap;
}
