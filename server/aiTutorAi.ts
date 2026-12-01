import { AINotConfiguredError, Type, generateAiContent, isAiConfigured, isAiExplicitlyDisabled } from './aiProvider.ts';
import {
  DEFAULT_AI_PREFERENCES,
  buildPedagogicalPreferenceRules,
} from './aiPreferences.ts';
import type { StudentAiPreferences } from './aiPreferences.ts';
import { sanitizeText } from './validation.ts';

export interface StudySessionPart {
  partIndex: number;
  title: string;
  explanation: string;
  keyPoints: string[];
  formulas: string[];
  example: string;
  sourcePages: string;
  supplementaryNote: string;
}

export interface QuickCheckQuestion {
  prompt: string;
  options: string[];
  correct_answer: string;
  concept_tag: string;
  explanation: string;
}

export interface FlashcardItem {
  front: string;
  back: string;
  sourcePage: string;
}

export interface EducationalVideoItem {
  videoId: string;
  title: string;
  channel: string;
  duration: string;
  thumbnail: string;
  watchUrl: string;
  embedUrl: string | null;
  embeddable: boolean;
  relevanceReason: string;
}

export interface LessonSummaryOutput {
  overview: string;
  definitions: Array<{ term: string; definition: string; sourcePage: string }>;
  mainIdeas: Array<{ idea: string; sourcePage: string }>;
  formulas: Array<{ formula: string; meaning: string; sourcePage: string }>;
  examples: Array<{ title: string; detail: string; sourcePage: string }>;
  relationships: string[];
  struggledPoints: Array<{ concept: string; note: string }>;
  supplementaryNotes: string;
  fullMarkdown: string;
  recallItems: Array<{
    id: string;
    concept: string;
    prompt: string;
    hiddenAnswer: string;
    options: string[];
    explanation: string;
    sourcePages: string;
  }>;
}

function langInstruction(language: 'en' | 'ar'): string {
  return language === 'ar'
    ? 'Egyptian Arabic (العربية المصرية البسيطة والودودة، مع الحفاظ على المصطلحات العلمية والرموز والمعادلات الرياضية بدقة كما هي في المنهج)'
    : 'Clear, encouraging English';
}

export async function locateLessonInMaterialsWithAI(params: {
  query: string;
  subjectName: string;
  candidates: Array<{
    materialId: number;
    title: string;
    unitTitle?: string;
    summary: string;
    chunks: Array<{ pageNumber: number; preview: string }>;
  }>;
  language: 'en' | 'ar';
}): Promise<{
  found: boolean;
  materialId: number | null;
  suggestedLessonTitle: string;
  suggestedPages: number[];
  message: string;
}> {
  if (isAiExplicitlyDisabled()) {
    throw new AINotConfiguredError();
  }
  if (params.candidates.length === 0) {
    return {
      found: false,
      materialId: null,
      suggestedLessonTitle: params.query,
      suggestedPages: [],
      message:
        params.language === 'ar'
          ? 'مفيش ملفات مرفوعة في المادة دي لسه. ممكن ترفع ملف الدرس في موادي الدراسية أو تختار مادة تانية.'
          : 'No uploaded materials found in this subject yet. Please upload the lesson file in My Materials first.',
    };
  }

  const catalog = params.candidates
    .map(
      (c) =>
        `Material ID ${c.materialId}: "${c.title}"${c.unitTitle ? ` (Unit: ${c.unitTitle})` : ''}\nSummary: ${c.summary}\nPages:\n${c.chunks
          .slice(0, 10)
          .map((ch) => `  - Page ${ch.pageNumber}: ${ch.preview.slice(0, 260)}`)
          .join('\n')}`
    )
    .join('\n\n---\n\n');

  const res = await generateAiContent({
    contents: `The student wants to study: "${params.query}" in subject "${params.subjectName}".
Search ONLY the student's real materials below.
CRITICAL:
- Do NOT assume a file contains a lesson if the text/summary/pages do not actually mention or match that topic.
- If no material genuinely covers what the student asked for, set found = false and politely ask in ${langInstruction(params.language)} which material/pages to use.
- If a material matches, set found = true, return materialId, suggestedLessonTitle, and matching page numbers.

Student Materials:
${catalog}`,
    systemInstruction:
      'You are SmartEdu Lesson Locator. Never fabricate or guess unverified lesson content. Always reply with valid JSON.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        found: { type: Type.BOOLEAN },
        materialId: { type: Type.INTEGER },
        suggestedLessonTitle: { type: Type.STRING },
        suggestedPages: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        message: { type: Type.STRING },
      },
      required: ['found', 'suggestedLessonTitle', 'suggestedPages', 'message'],
    },
  });

  const parsed = JSON.parse((res.text || '{}').trim()) as {
    found?: boolean;
    materialId?: number;
    suggestedLessonTitle?: string;
    suggestedPages?: number[];
    message?: string;
  };
  const validIds = new Set(params.candidates.map((c) => c.materialId));
  const matchedId = parsed.materialId && validIds.has(Number(parsed.materialId)) ? Number(parsed.materialId) : null;

  return {
    found: Boolean(parsed.found && matchedId),
    materialId: matchedId,
    suggestedLessonTitle: sanitizeText(parsed.suggestedLessonTitle, 140) || params.query,
    suggestedPages: Array.isArray(parsed.suggestedPages)
      ? parsed.suggestedPages.map((p) => Number(p)).filter((p) => Number.isFinite(p) && p > 0)
      : [],
    message:
      sanitizeText(parsed.message, 500) ||
      (params.language === 'ar'
        ? 'اختار الملف أو الصفحات اللي تحب نذاكرها مع بعض.'
        : 'Please pick the material or pages you want to study.'),
  };
}

export async function organizeLessonPartsWithAI(params: {
  subjectName: string;
  lessonTitle: string;
  materialTitle: string;
  chunks: Array<{ pageNumber: number; content: string }>;
  language: 'en' | 'ar';
  studyStyle?: string;
  trackContext?: string;
  aiPreferences?: StudentAiPreferences;
}): Promise<{ parts: StudySessionPart[] }> {
  if (isAiExplicitlyDisabled()) {
    throw new AINotConfiguredError();
  }

  const sourceBlock = params.chunks
    .map((c) => `[Page ${c.pageNumber}]\n${c.content}`)
    .join('\n\n')
    .slice(0, 18000);

  if (!sourceBlock.trim()) {
    throw new Error(
      params.language === 'ar'
        ? 'الملف المختار مفيهوش نص مقروء نقدر نشرح منه. جرب إعادة المعالجة أو اختيار ملف أوضح.'
        : 'The selected material has no readable text content to tutor from.'
    );
  }

  const prefs = params.aiPreferences || DEFAULT_AI_PREFERENCES;
  const prefRules = buildPedagogicalPreferenceRules(prefs, params.language);
  const partCountInstruction =
    prefs.chunkGranularity === 'paragraph'
      ? 'Divide the source material sequentially paragraph-by-paragraph (up to 6 focused parts).'
      : prefs.chunkGranularity === 'topic'
        ? 'Group the source material cleanly by distinct major topics (3 to 6 parts).'
        : 'Organize this uploaded student lesson into 3 to 5 small, logical, step-by-step teaching parts.';

  const res = await generateAiContent({
    contents: `${partCountInstruction}
Subject: ${params.subjectName}
Lesson Title: ${params.lessonTitle}
Source File: ${params.materialTitle}
UI Language: ${langInstruction(params.language)}
Student Study Style: ${params.studyStyle || 'balanced'}
${params.trackContext ? `Student Track: ${params.trackContext}` : ''}

${prefRules}

STRICT SOURCE GROUNDING RULES:
1. Base EVERY part strictly on the source text below. Do NOT invent curriculum facts or formulas not supported by the source.
2. Focus strictly on "${params.subjectName}" and this lesson — never mix in unrelated subjects.
3. Put exact page numbers (e.g., "صفحة 1" or "Page 1") in "sourcePages".
4. If you add any brief clarifying bridge not explicitly written in the source, explicitly disclose it in "supplementaryNote"; otherwise leave "supplementaryNote" empty "".

SOURCE MATERIAL:
"""
${sourceBlock}
"""`,
    systemInstruction:
      'You are SmartEdu AI Private Tutor. Friendly, patient, encouraging, strictly source-grounded, respectful of source language and student preferences. Output valid JSON only.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        parts: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              partIndex: { type: Type.INTEGER },
              title: { type: Type.STRING },
              explanation: { type: Type.STRING },
              keyPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
              formulas: { type: Type.ARRAY, items: { type: Type.STRING } },
              example: { type: Type.STRING },
              sourcePages: { type: Type.STRING },
              supplementaryNote: { type: Type.STRING },
            },
            required: ['partIndex', 'title', 'explanation', 'keyPoints', 'formulas', 'example', 'sourcePages'],
          },
        },
      },
      required: ['parts'],
    },
  });

  const parsed = JSON.parse((res.text || '{}').trim()) as { parts?: StudySessionPart[] };
  const parts = Array.isArray(parsed.parts) ? parsed.parts : [];
  if (parts.length === 0) {
    throw new Error(params.language === 'ar' ? 'مقدرناش نقسم الدرس لأجزاء. جرب تاني.' : 'Failed to structure lesson parts.');
  }

  return {
    parts: parts.slice(0, 6).map((p, idx) => ({
      partIndex: idx,
      title: sanitizeText(p.title, 180) || `الجزء ${idx + 1}`,
      explanation: sanitizeText(p.explanation, 3000),
      keyPoints: Array.isArray(p.keyPoints) ? p.keyPoints.map((k) => sanitizeText(k, 400)).filter(Boolean) : [],
      formulas: Array.isArray(p.formulas) ? p.formulas.map((f) => sanitizeText(f, 300)).filter(Boolean) : [],
      example: sanitizeText(p.example, 1200),
      sourcePages: sanitizeText(p.sourcePages, 60) || '1',
      supplementaryNote: sanitizeText(p.supplementaryNote, 400),
    })),
  };
}

export async function generateTutorActionWithAI(params: {
  action: 'reexplain' | 'simplify' | 'example' | 'qa' | 'quick_check' | 'flashcards' | 'solve';
  subjectName: string;
  lessonTitle: string;
  currentPart: StudySessionPart;
  sourceChunks: Array<{ pageNumber: number; content: string }>;
  userPrompt?: string;
  previousResponses?: string[];
  language: 'en' | 'ar';
  trackContext?: string;
  aiPreferences?: StudentAiPreferences;
}): Promise<{
  responseText: string;
  question?: QuickCheckQuestion;
  flashcards?: FlashcardItem[];
  sourcePages: string;
}> {
  if (isAiExplicitlyDisabled()) {
    throw new AINotConfiguredError();
  }

  const sourceBlock = params.sourceChunks
    .map((c) => `[Page ${c.pageNumber}]\n${c.content}`)
    .join('\n\n')
    .slice(0, 14000);
  const lang = langInstruction(params.language);
  const prefRules = buildPedagogicalPreferenceRules(params.aiPreferences || DEFAULT_AI_PREFERENCES, params.language);

  if (params.action === 'quick_check') {
    const res = await generateAiContent({
      contents: `Generate 1 short, clear multiple-choice Quick Check question to verify the student understood this exact lesson part.
Subject: ${params.subjectName}
Lesson: ${params.lessonTitle}
Current Part: "${params.currentPart.title}"
Part Content: ${params.currentPart.explanation}
Formulas: ${params.currentPart.formulas.join(' | ')}
Language: ${lang}

Rules:
- Provide 4 distinct options in "options".
- "correct_answer" must match one of the 4 options verbatim.
- "concept_tag" should be the specific concept name tested.
- Ground strictly in the lesson part and source text below:
${sourceBlock.slice(0, 6000)}`,
      systemInstruction: 'You are SmartEdu Quick Check Generator. Return strict JSON only.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          prompt: { type: Type.STRING },
          options: { type: Type.ARRAY, items: { type: Type.STRING } },
          correct_answer: { type: Type.STRING },
          concept_tag: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
        required: ['prompt', 'options', 'correct_answer', 'concept_tag', 'explanation'],
      },
    });
    const q = JSON.parse((res.text || '{}').trim()) as QuickCheckQuestion;
    const options = Array.isArray(q.options) ? q.options.slice(0, 4) : [];
    const correct = options.includes(q.correct_answer) ? q.correct_answer : options[0] || '';
    return {
      responseText: q.prompt,
      question: {
        prompt: q.prompt,
        options,
        correct_answer: correct,
        concept_tag: sanitizeText(q.concept_tag, 100) || params.currentPart.title,
        explanation: sanitizeText(q.explanation, 600),
      },
      sourcePages: params.currentPart.sourcePages,
    };
  }

  if (params.action === 'flashcards') {
    const res = await generateAiContent({
      contents: `Create 6 active-recall flashcards strictly grounded in this lesson material.
Subject: ${params.subjectName}
Lesson: ${params.lessonTitle}
Language: ${lang}
Source Material:
${sourceBlock}`,
      systemInstruction: 'You are SmartEdu Flashcard Creator. Return strict JSON array only.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          cards: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                front: { type: Type.STRING },
                back: { type: Type.STRING },
                sourcePage: { type: Type.STRING },
              },
              required: ['front', 'back', 'sourcePage'],
            },
          },
        },
        required: ['cards'],
      },
    });
    const parsed = JSON.parse((res.text || '{}').trim()) as { cards?: FlashcardItem[] };
    const cards = Array.isArray(parsed.cards) ? parsed.cards.slice(0, 8) : [];
    return {
      responseText:
        params.language === 'ar'
          ? `جهزت لك ${cards.length} بطاقة مراجعة من الدرس ده!`
          : `Prepared ${cards.length} flashcards from this lesson!`,
      flashcards: cards,
      sourcePages: params.currentPart.sourcePages,
    };
  }

  const actionDirectives: Record<string, string> = {
    reexplain: `The student clicked "مش فاهم" (Did not understand). DO NOT repeat the same explanation wording! Explain "${params.currentPart.title}" from a completely fresh angle, step by step, using a vivid intuition and simpler mental model. Start warmly (e.g., "ولا يهمك خالص، خلينا نبصلها من زاوية تانية أسهل...").`,
    simplify: `The student clicked "بسّطلي أكتر". Break down "${params.currentPart.title}" into tiny beginner-friendly pieces using everyday Egyptian examples. Avoid dense jargon.`,
    example: `The student clicked "عايز مثال إضافي". Give a brand-new, clearly worked step-by-step example applying "${params.currentPart.title}" and its rules.`,
    qa: `Answer the student's question directly and encouragingly: "${params.userPrompt || ''}". Stay strictly faithful to the source material. If the student's question touches something outside the uploaded material, clearly state which part is from the file vs supplementary clarification.`,
    solve: `Help the student solve this exercise/problem step-by-step WITHOUT just dumping a final number: "${params.userPrompt || ''}". Show which rule/formula from the lesson applies, walk through each step clearly, and verify the final answer.`,
  };

  const prevContext =
    params.previousResponses && params.previousResponses.length > 0
      ? `\nPrevious explanations already given (DO NOT repeat wording verbatim):\n${params.previousResponses
          .slice(-2)
          .map((r) => r.slice(0, 400))
          .join('\n---\n')}`
      : '';

  const res = await generateAiContent({
    contents: `${actionDirectives[params.action]}

UI Language: ${lang}
${params.trackContext ? `Student Track: ${params.trackContext}` : ''}
Subject: ${params.subjectName} (stay strictly within this subject and uploaded lesson)
Lesson: ${params.lessonTitle}
Current Part (${params.currentPart.title}):
${params.currentPart.explanation}
Formulas: ${params.currentPart.formulas.join(' | ')}
${prevContext}

${prefRules}

Source Material Reference:
"""
${sourceBlock}
"""`,
    systemInstruction:
      'You are SmartEdu AI Private Tutor. Warm, encouraging, never repetitive, strictly respects student pedagogical preferences and source language, never fabricates facts outside source material without clearly labeling supplementary clarification.',
  });

  return {
    responseText: (res.text || '').trim(),
    sourcePages: params.currentPart.sourcePages,
  };
}

export async function verifyQuickCheckAnswerWithAI(params: {
  question: QuickCheckQuestion;
  studentAnswer: string;
  currentPart: StudySessionPart;
  sourceChunks: Array<{ pageNumber: number; content: string }>;
  language: 'en' | 'ar';
  aiPreferences?: StudentAiPreferences;
}): Promise<{
  isCorrect: boolean;
  feedbackText: string;
  reExplanation: string;
  followUpQuestion?: QuickCheckQuestion;
}> {
  const isCorrect =
    params.studentAnswer.trim().toLowerCase() === params.question.correct_answer.trim().toLowerCase();

  if (isAiExplicitlyDisabled()) {
    throw new AINotConfiguredError();
  }

  const lang = langInstruction(params.language);
  const prefRules = buildPedagogicalPreferenceRules(params.aiPreferences || DEFAULT_AI_PREFERENCES, params.language);
  const sourceBlock = params.sourceChunks
    .map((c) => `[Page ${c.pageNumber}]\n${c.content}`)
    .join('\n\n')
    .slice(0, 8000);

  if (isCorrect) {
    const res = await generateAiContent({
      contents: `The student answered correctly!
Question: ${params.question.prompt}
Chosen Answer: ${params.studentAnswer}
Concept: ${params.question.concept_tag}
Explanation from material: ${params.question.explanation}
Language: ${lang}

Write a warm, varied, encouraging 2-sentence reaction in ${lang}, briefly explaining WHY the answer is right. Avoid cliché over-flattery.`,
      systemInstruction: 'You are SmartEdu Encouraging AI Tutor. Output plain natural text only.',
    });
    return {
      isCorrect: true,
      feedbackText: (res.text || '').trim() || (params.language === 'ar' ? 'برافو عليك! إجابة صح.' : 'Great job! That is correct.'),
      reExplanation: '',
    };
  }

  const res = await generateAiContent({
    contents: `The student chose an INCORRECT answer on a Quick Check.
Question: ${params.question.prompt}
Options: ${params.question.options.join(' | ')}
Student's Answer: ${params.studentAnswer}
Correct Answer: ${params.question.correct_answer}
Concept: ${params.question.concept_tag}
Lesson Part: ${params.currentPart.explanation}
Source Material: ${sourceBlock}
Language: ${lang}

Do ALL of the following gently without embarrassing the student:
1. "feedbackText": Warmly tell the student not to worry, explain specifically WHY "${params.studentAnswer}" is incorrect, and name the misunderstood concept.
2. "reExplanation": Re-explain that exact concept respecting these student preferences and source language:
${prefRules}
3. "followUpQuestion": Create a NEW short MCQ question (different wording, 4 options, exact correct_answer from options) to verify they now understand "${params.question.concept_tag}".`,
    systemInstruction: 'You are SmartEdu Adaptive AI Tutor. Always adapt explanation after a wrong answer and output strict JSON.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        feedbackText: { type: Type.STRING },
        reExplanation: { type: Type.STRING },
        followUpQuestion: {
          type: Type.OBJECT,
          properties: {
            prompt: { type: Type.STRING },
            options: { type: Type.ARRAY, items: { type: Type.STRING } },
            correct_answer: { type: Type.STRING },
            concept_tag: { type: Type.STRING },
            explanation: { type: Type.STRING },
          },
          required: ['prompt', 'options', 'correct_answer', 'concept_tag', 'explanation'],
        },
      },
      required: ['feedbackText', 'reExplanation', 'followUpQuestion'],
    },
  });

  const parsed = JSON.parse((res.text || '{}').trim()) as {
    feedbackText?: string;
    reExplanation?: string;
    followUpQuestion?: QuickCheckQuestion;
  };
  const fu = parsed.followUpQuestion;
  const fuOptions = Array.isArray(fu?.options) ? fu.options.slice(0, 4) : [];
  const fuCorrect = fu && fuOptions.includes(fu.correct_answer) ? fu.correct_answer : fuOptions[0] || '';

  return {
    isCorrect: false,
    feedbackText: sanitizeText(parsed.feedbackText, 1200) || (params.language === 'ar' ? 'قربت جداً، خلينا نراجع النقطة دي مع بعض.' : 'Close! Let us revisit this concept together.'),
    reExplanation: sanitizeText(parsed.reExplanation, 1600),
    followUpQuestion: fu && fuOptions.length >= 2
      ? {
          prompt: fu.prompt,
          options: fuOptions,
          correct_answer: fuCorrect,
          concept_tag: sanitizeText(fu.concept_tag, 100) || params.question.concept_tag,
          explanation: sanitizeText(fu.explanation, 600),
        }
      : undefined,
  };
}

export async function generateLessonSummaryWithAI(params: {
  subjectName: string;
  lessonTitle: string;
  materialTitle: string;
  parts: StudySessionPart[];
  sourceChunks: Array<{ pageNumber: number; content: string }>;
  weakConcepts: string[];
  missedQuestions: Array<{ prompt: string; userAnswer: string; correctAnswer: string; concept: string }>;
  language: 'en' | 'ar';
  aiPreferences?: StudentAiPreferences;
}): Promise<LessonSummaryOutput> {
  if (isAiExplicitlyDisabled()) {
    throw new AINotConfiguredError();
  }

  const lang = langInstruction(params.language);
  const prefRules = buildPedagogicalPreferenceRules(params.aiPreferences || DEFAULT_AI_PREFERENCES, params.language);
  const sourceBlock = params.sourceChunks
    .map((c) => `[Page ${c.pageNumber}]\n${c.content}`)
    .join('\n\n')
    .slice(0, 16000);

  const missedBlock =
    params.missedQuestions.length > 0
      ? params.missedQuestions
          .map((m) => `- Concept: ${m.concept} | Q: ${m.prompt} | Student answered: ${m.userAnswer} | Correct: ${m.correctAnswer}`)
          .join('\n')
      : 'None';

  const res = await generateAiContent({
    contents: `Generate a comprehensive, strictly source-grounded Lesson Summary AND Focus Mode Active-Recall Deck.
Subject: ${params.subjectName}
Lesson: ${params.lessonTitle}
Material Title: ${params.materialTitle}
UI Language: ${lang}
Weak concepts struggled during session: ${params.weakConcepts.join(', ') || 'None'}
Missed questions during session:
${missedBlock}

${prefRules}

STRICT ACCURACY RULES:
- Base every definition, idea, formula, example, and relationship strictly on the uploaded source material below.
- Link every item to its exact "sourcePage" (e.g. "صفحة 1" or "Page 1").
- If any minor supplementary clarification is added beyond the uploaded text, list it separately inside "supplementaryNotes".
- Include a "struggledPoints" section addressing any weak concepts or missed questions from the session.
- Create 4 to 6 high-value Active Recall items in "recallItems" (hiding a key definition/formula/concept in "hiddenAnswer", with a focused recall question in "prompt", 4 MCQ options in "options" where one exact option matches hiddenAnswer, plus brief "explanation").

UPLOADED SOURCE MATERIAL:
"""
${sourceBlock}
"""`,
    systemInstruction:
      'You are SmartEdu Curriculum Summarizer. Output strictly valid JSON matching the schema. Keep faithful to the uploaded student curriculum and source language.',
    responseMimeType: 'application/json',
    responseSchema: {
      type: Type.OBJECT,
      properties: {
        overview: { type: Type.STRING },
        definitions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              term: { type: Type.STRING },
              definition: { type: Type.STRING },
              sourcePage: { type: Type.STRING },
            },
            required: ['term', 'definition', 'sourcePage'],
          },
        },
        mainIdeas: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              idea: { type: Type.STRING },
              sourcePage: { type: Type.STRING },
            },
            required: ['idea', 'sourcePage'],
          },
        },
        formulas: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              formula: { type: Type.STRING },
              meaning: { type: Type.STRING },
              sourcePage: { type: Type.STRING },
            },
            required: ['formula', 'meaning', 'sourcePage'],
          },
        },
        examples: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              detail: { type: Type.STRING },
              sourcePage: { type: Type.STRING },
            },
            required: ['title', 'detail', 'sourcePage'],
          },
        },
        relationships: { type: Type.ARRAY, items: { type: Type.STRING } },
        struggledPoints: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              concept: { type: Type.STRING },
              note: { type: Type.STRING },
            },
            required: ['concept', 'note'],
          },
        },
        supplementaryNotes: { type: Type.STRING },
        fullMarkdown: { type: Type.STRING },
        recallItems: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              concept: { type: Type.STRING },
              prompt: { type: Type.STRING },
              hiddenAnswer: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              explanation: { type: Type.STRING },
              sourcePages: { type: Type.STRING },
            },
            required: ['id', 'concept', 'prompt', 'hiddenAnswer', 'options', 'explanation', 'sourcePages'],
          },
        },
      },
      required: [
        'overview',
        'definitions',
        'mainIdeas',
        'formulas',
        'examples',
        'relationships',
        'struggledPoints',
        'supplementaryNotes',
        'fullMarkdown',
        'recallItems',
      ],
    },
  });

  const parsed = JSON.parse((res.text || '{}').trim()) as Partial<LessonSummaryOutput>;
  return {
    overview: sanitizeText(parsed.overview, 1500),
    definitions: Array.isArray(parsed.definitions) ? parsed.definitions : [],
    mainIdeas: Array.isArray(parsed.mainIdeas) ? parsed.mainIdeas : [],
    formulas: Array.isArray(parsed.formulas) ? parsed.formulas : [],
    examples: Array.isArray(parsed.examples) ? parsed.examples : [],
    relationships: Array.isArray(parsed.relationships) ? parsed.relationships : [],
    struggledPoints: Array.isArray(parsed.struggledPoints) ? parsed.struggledPoints : [],
    supplementaryNotes: sanitizeText(parsed.supplementaryNotes, 1000),
    fullMarkdown: sanitizeText(parsed.fullMarkdown, 12000),
    recallItems: (Array.isArray(parsed.recallItems) ? parsed.recallItems : []).map((r, i) => ({
      id: r.id || `recall-${i + 1}`,
      concept: sanitizeText(r.concept, 120) || `Concept ${i + 1}`,
      prompt: sanitizeText(r.prompt, 500),
      hiddenAnswer: sanitizeText(r.hiddenAnswer, 500),
      options: Array.isArray(r.options) ? r.options.slice(0, 4) : [],
      explanation: sanitizeText(r.explanation, 600),
      sourcePages: sanitizeText(r.sourcePages, 40) || '1',
    })),
  };
}

export async function evaluateFocusRecallWithAI(params: {
  concept: string;
  prompt: string;
  expectedAnswer: string;
  studentAnswer: string;
  explanation: string;
  language: 'en' | 'ar';
}): Promise<{ isCorrect: boolean; feedback: string }> {
  const normExpected = params.expectedAnswer.trim().toLowerCase();
  const normStudent = params.studentAnswer.trim().toLowerCase();
  if (!normStudent) {
    return {
      isCorrect: false,
      feedback: params.language === 'ar' ? 'اكتب إجابتك أو اختار إجابة الأول عشان نراجعها سوا.' : 'Please type or pick an answer first.',
    };
  }
  if (normStudent === normExpected) {
    return {
      isCorrect: true,
      feedback:
        params.language === 'ar'
          ? `برافو عليك! إجابة مظبوطة على "${params.concept}". ${params.explanation}`
          : `Spot on! Correct recall of "${params.concept}". ${params.explanation}`,
    };
  }

  if (!isAiConfigured()) {
    return {
      isCorrect: false,
      feedback:
        params.language === 'ar'
          ? `الإجابة الدقيقة هي: ${params.expectedAnswer}. ${params.explanation}`
          : `Expected answer: ${params.expectedAnswer}. ${params.explanation}`,
    };
  }

  try {
    const res = await generateAiContent({
      contents: `Evaluate a student's active-recall answer in Focus Mode.
Concept: ${params.concept}
Question: ${params.prompt}
Expected Answer: ${params.expectedAnswer}
Student Answer: ${params.studentAnswer}
Reference Explanation: ${params.explanation}
Language: ${langInstruction(params.language)}

Judge fairly based on conceptual accuracy (even if worded slightly differently in short text). Give friendly, specific feedback explaining what's right or what's missing.`,
      systemInstruction: 'You are SmartEdu Focus Mode Revision Coach. Return strict JSON.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          isCorrect: { type: Type.BOOLEAN },
          feedback: { type: Type.STRING },
        },
        required: ['isCorrect', 'feedback'],
      },
    });

    const parsed = JSON.parse((res.text || '{}').trim()) as { isCorrect?: boolean; feedback?: string };
    return {
      isCorrect: Boolean(parsed.isCorrect),
      feedback: sanitizeText(parsed.feedback, 800) || params.explanation,
    };
  } catch {
    return {
      isCorrect: false,
      feedback:
        params.language === 'ar'
          ? `الإجابة الدقيقة هي: ${params.expectedAnswer}. ${params.explanation}`
          : `Expected answer: ${params.expectedAnswer}. ${params.explanation}`,
    };
  }
}

export async function searchVerifiedEducationalVideos(params: {
  topic: string;
  subjectName: string;
  language: 'en' | 'ar';
}): Promise<{ videos: EducationalVideoItem[]; searchUrl: string }> {
  const encodedQuery = encodeURIComponent(params.language === 'ar' ? `${params.topic} ${params.subjectName} شرح` : `${params.topic} ${params.subjectName} lesson explanation`);
  const searchUrl = `https://www.youtube.com/results?search_query=${encodedQuery}`;

  const candidates: Array<{ videoId: string; title: string; channel: string; duration: string; thumbnail: string }> = [];
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept-Language': params.language === 'ar' ? 'ar,en;q=0.9' : 'en-US,en;q=0.9',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const html = await res.text();
      // Parse ytInitialData JSON safely
      const marker = 'var ytInitialData = ';
      const startIdx = html.indexOf(marker);
      if (startIdx >= 0) {
        const jsonStart = startIdx + marker.length;
        const endIdx = html.indexOf(';</script>', jsonStart);
        if (endIdx > jsonStart) {
          const data = JSON.parse(html.slice(jsonStart, endIdx));
          const sections =
            data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
          for (const sec of sections) {
            const items = sec?.itemSectionRenderer?.contents || [];
            for (const item of items) {
              const vr = item?.videoRenderer;
              if (!vr || !vr.videoId) continue;
              const title = vr?.title?.runs?.map((r: { text: string }) => r.text).join('') || '';
              const channel = vr?.ownerText?.runs?.[0]?.text || vr?.longBylineText?.runs?.[0]?.text || 'YouTube';
              const duration = vr?.lengthText?.simpleText || '';
              const thumb = vr?.thumbnail?.thumbnails?.[vr.thumbnail.thumbnails.length - 1]?.url || `https://i.ytimg.com/vi/${vr.videoId}/hqdefault.jpg`;
              if (title && !candidates.some((c) => c.videoId === vr.videoId)) {
                candidates.push({ videoId: vr.videoId, title, channel, duration, thumbnail: thumb });
              }
              if (candidates.length >= 6) break;
            }
            if (candidates.length >= 6) break;
          }
        }
      }
    }
  } catch {
    // fallback cleanly with empty verified list + searchUrl
  }

  // Filter relevance using keywords & verify embeddability via oEmbed
  const topicWords = params.topic
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const verified: EducationalVideoItem[] = [];
  for (const cand of candidates.slice(0, 5)) {
    const watchUrl = `https://www.youtube.com/watch?v=${cand.videoId}`;
    let embeddable = false;
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3000);
      const oe = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`, {
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (oe.ok) embeddable = true;
    } catch {
      embeddable = false;
    }

    const titleLower = cand.title.toLowerCase();
    const matchedWord = topicWords.find((w) => titleLower.includes(w));
    const relevanceReason = matchedWord
      ? params.language === 'ar'
        ? `مرتبط بموضوع الدرس (${matchedWord})`
        : `Matches lesson topic (${matchedWord})`
      : params.language === 'ar'
        ? `نتيجة تعليمية مقترحة لـ ${params.topic}`
        : `Educational result for ${params.topic}`;

    verified.push({
      videoId: cand.videoId,
      title: cand.title,
      channel: cand.channel,
      duration: cand.duration,
      thumbnail: cand.thumbnail,
      watchUrl,
      embedUrl: embeddable ? `https://www.youtube-nocookie.com/embed/${cand.videoId}` : null,
      embeddable,
      relevanceReason,
    });
  }

  return { videos: verified, searchUrl };
}
