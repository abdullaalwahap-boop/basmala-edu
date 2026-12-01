import { AINotConfiguredError, Type, generateAiContent, isAiExplicitlyDisabled } from './aiProvider.ts';
import { sanitizeText } from './validation.ts';

export interface QuestChallengeQuestion {
  id: string;
  question_type: 'mcq' | 'tf';
  prompt: string;
  options: string[];
  correct_answer: string;
  explanation: string;
  concept: string;
  source_label: string;
  source_page: number | null;
  source_material_id: number | null;
}

export interface QuestVerifiedSourceChunk {
  materialId: number;
  materialTitle: string;
  pageNumber: number;
  content: string;
}

export interface GeneratedQuestChallenge {
  title: string;
  description: string;
  objective: string;
  questions: QuestChallengeQuestion[];
  insufficientContent?: boolean;
  insufficientReason?: string;
}

export async function generateVerifiedQuestChallenge(params: {
  sourceKind: 'material' | 'ai_summary' | 'quiz_weakness';
  topicLabel: string;
  skillKey: string;
  difficulty: 'easy' | 'medium' | 'hard';
  language: 'en' | 'ar';
  materialChunks?: QuestVerifiedSourceChunk[];
  summaryText?: string;
  weakMistakes?: Array<{
    prompt: string;
    correctAnswer: string;
    topicTag: string;
    sourcePage: number | null;
    sourceMaterialId: number | null;
  }>;
}): Promise<GeneratedQuestChallenge> {
  const hasChunks = Boolean(params.materialChunks && params.materialChunks.length > 0);
  const hasSummary = Boolean(params.summaryText && params.summaryText.trim().length >= 60);
  const hasMistakes = Boolean(params.weakMistakes && params.weakMistakes.length > 0);

  if (!hasChunks && !hasSummary && !hasMistakes) {
    return {
      title: params.topicLabel,
      description: '',
      objective: '',
      questions: [],
      insufficientContent: true,
      insufficientReason:
        params.language === 'ar'
          ? 'مفيش محتوى موثق متاح دلوقتي لتوليد تحدي معرفي. ارفع ملف جاهز في My Materials أو احفظ ملخص درس في AI Assistant الأول.'
          : 'No verified educational source is currently available to generate this challenge.',
    };
  }

  if (isAiExplicitlyDisabled()) {
    throw new AINotConfiguredError();
  }

  const validPages = new Set((params.materialChunks || []).map((c) => c.pageNumber));
  const primaryMat = params.materialChunks?.[0] || null;
  const langInstruction =
    params.language === 'ar'
      ? 'Write ALL prompts, options, explanations, title, description, and objective in clear, friendly Egyptian Arabic.'
      : 'Write ALL prompts, options, explanations, title, description, and objective in clear English.';

  let sourceBlock = '';
  if (hasChunks) {
    sourceBlock += 'VERIFIED MATERIAL EXCERPTS:\n';
    sourceBlock += (params.materialChunks || [])
      .slice(0, 6)
      .map(
        (c) =>
          `[Material ID ${c.materialId} | Title: "${c.materialTitle}" | Page ${c.pageNumber}]\n${c.content.slice(0, 900)}`
      )
      .join('\n---\n');
  }
  if (hasSummary) {
    sourceBlock += `\n\nVERIFIED SAVED LESSON SUMMARY ("${params.topicLabel}"):\n${params.summaryText!.slice(0, 2800)}`;
  }
  if (hasMistakes) {
    sourceBlock += `\n\nVERIFIED PREVIOUS QUIZ MISTAKES TO PRACTICE (write FRESH equivalent questions testing the same concepts, NOT copies):\n${JSON.stringify(
      params.weakMistakes!.slice(0, 5)
    )}`;
  }

  const prompt = `You are SmartEdu's verified educational challenge designer for Smart Quest.
Topic: "${params.topicLabel}"
Target Skill: ${params.skillKey}
Difficulty: ${params.difficulty}
${langInstruction}

STRICT GROUNDING RULES:
1. Generate 3 or 4 short, engaging, focused questions (mix of MCQ with 4 distinct options and True/False with 2 options).
2. EVERY question MUST be 100% grounded in the VERIFIED SOURCE provided below. Do NOT invent textbook titles, lessons, or page numbers.
3. For MCQ/TF, "correct_answer" MUST match one of the exact strings inside "options".
4. Provide a friendly, encouraging "explanation" explaining the concept clearly so the student learns from every answer.
5. Set "source_page" to an integer ONLY if it directly comes from one of the [Page X] blocks above; otherwise set "source_page" to 0.
6. If the source content is too vague or unreadable to make 3 verified questions, set "insufficientContent": true and return empty questions.

${sourceBlock}`;

  const response = await generateAiContent({
    contents: prompt,
    responseMimeType: 'application/json',
    timeoutMs: 15000,
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        insufficientContent: { type: Type.BOOLEAN },
        insufficientReason: { type: Type.STRING },
        title: { type: Type.STRING },
        description: { type: Type.STRING },
        objective: { type: Type.STRING },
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
              concept: { type: Type.STRING },
              source_page: { type: Type.NUMBER },
            },
            required: ['question_type', 'prompt', 'options', 'correct_answer', 'explanation', 'concept'],
          },
        },
      },
      required: ['insufficientContent', 'title', 'questions'],
    },
  });

  const parsed = JSON.parse((response.text || '{}').trim()) as {
    insufficientContent?: boolean;
    insufficientReason?: string;
    title?: string;
    description?: string;
    objective?: string;
    questions?: Array<{
      question_type?: string;
      prompt?: string;
      options?: string[];
      correct_answer?: string;
      explanation?: string;
      concept?: string;
      source_page?: number;
    }>;
  };

  if (parsed.insufficientContent) {
    return {
      title: params.topicLabel,
      description: '',
      objective: '',
      questions: [],
      insufficientContent: true,
      insufficientReason:
        sanitizeText(parsed.insufficientReason, 240) ||
        (params.language === 'ar'
          ? 'المحتوى المتاح حالياً مش كافي لتكوين تحدي موثق.'
          : 'Available source content is insufficient for a verified challenge.'),
    };
  }

  const verifiedQuestions: QuestChallengeQuestion[] = [];
  for (let i = 0; i < (parsed.questions || []).length; i++) {
    const raw = parsed.questions![i];
    const promptTxt = sanitizeText(raw.prompt, 450);
    if (!promptTxt) continue;

    const qType: 'mcq' | 'tf' = raw.question_type === 'tf' ? 'tf' : 'mcq';
    let options = (raw.options || []).map((o) => sanitizeText(o, 180)).filter(Boolean);
    if (qType === 'tf' && options.length < 2) {
      options = params.language === 'ar' ? ['صح', 'خطأ'] : ['True', 'False'];
    }
    if (options.length < 2) continue;

    let correctAns = sanitizeText(raw.correct_answer, 180);
    const exactMatch = options.find((o) => o.toLowerCase() === correctAns.toLowerCase());
    if (!exactMatch) {
      // Reject unverified question where correct answer doesn't match options
      continue;
    }
    correctAns = exactMatch;

    const rawPage = raw.source_page && Number(raw.source_page) > 0 ? Math.round(Number(raw.source_page)) : null;
    const verifiedPage = rawPage && validPages.has(rawPage) ? rawPage : primaryMat ? primaryMat.pageNumber : null;

    verifiedQuestions.push({
      id: `q_${i + 1}`,
      question_type: qType,
      prompt: promptTxt,
      options: Array.from(new Set(options)).slice(0, 4),
      correct_answer: correctAns,
      explanation:
        sanitizeText(raw.explanation, 500) ||
        (params.language === 'ar' ? 'راجع المفهوم في مصدر الدرس لتثبيت المعلومة.' : 'Review this concept in your source material.'),
      concept: sanitizeText(raw.concept, 120) || params.topicLabel,
      source_label: primaryMat ? primaryMat.materialTitle : params.topicLabel,
      source_page: verifiedPage,
      source_material_id: primaryMat ? primaryMat.materialId : params.weakMistakes?.[0]?.sourceMaterialId || null,
    });
  }

  if (verifiedQuestions.length === 0) {
    return {
      title: params.topicLabel,
      description: '',
      objective: '',
      questions: [],
      insufficientContent: true,
      insufficientReason:
        params.language === 'ar'
          ? 'معرفناش نتحقق من أسئلة كافية من المصدر ده. جرب مصدر تاني أو ذاكر جزء من الملف الأول.'
          : 'Could not verify enough grounded questions from this source.',
    };
  }

  return {
    title: sanitizeText(parsed.title, 140) || params.topicLabel,
    description:
      sanitizeText(parsed.description, 260) ||
      (params.language === 'ar' ? `تحدي معرفي موثق على "${params.topicLabel}"` : `Verified challenge on ${params.topicLabel}`),
    objective:
      sanitizeText(parsed.objective, 180) ||
      (params.language === 'ar' ? `تثبيت فهم ${params.topicLabel}` : `Reinforce understanding of ${params.topicLabel}`),
    questions: verifiedQuestions.slice(0, 4),
  };
}
