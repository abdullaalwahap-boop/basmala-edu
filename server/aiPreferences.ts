import { db } from './db.ts';

export type AiLanguagePreference =
  | 'auto'
  | 'ar_only'
  | 'en_only'
  | 'en_terms_ar_explain'
  | 'source_translate_explain';

export type AiChunkGranularity = 'balanced' | 'paragraph' | 'topic';
export type AiDetailLevel = 'concise' | 'balanced' | 'detailed';

export interface StudentAiPreferences {
  languageMode: AiLanguagePreference;
  chunkGranularity: AiChunkGranularity;
  detailLevel: AiDetailLevel;
  examplesPerIdea: boolean;
  questionsAfterPart: boolean;
  gateAdvanceOnUnderstanding: boolean;
}

export const DEFAULT_AI_PREFERENCES: StudentAiPreferences = {
  languageMode: 'auto',
  chunkGranularity: 'balanced',
  detailLevel: 'balanced',
  examplesPerIdea: true,
  questionsAfterPart: true,
  gateAdvanceOnUnderstanding: false,
};

const VALID_LANG_MODES = new Set<AiLanguagePreference>([
  'auto',
  'ar_only',
  'en_only',
  'en_terms_ar_explain',
  'source_translate_explain',
]);
const VALID_GRANULARITIES = new Set<AiChunkGranularity>(['balanced', 'paragraph', 'topic']);
const VALID_DETAIL_LEVELS = new Set<AiDetailLevel>(['concise', 'balanced', 'detailed']);

export function normalizeStudentAiPreferences(raw: unknown): StudentAiPreferences {
  let obj: Record<string, unknown> = {};
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') obj = parsed as Record<string, unknown>;
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }

  return {
    languageMode: VALID_LANG_MODES.has(obj.languageMode as AiLanguagePreference)
      ? (obj.languageMode as AiLanguagePreference)
      : DEFAULT_AI_PREFERENCES.languageMode,
    chunkGranularity: VALID_GRANULARITIES.has(obj.chunkGranularity as AiChunkGranularity)
      ? (obj.chunkGranularity as AiChunkGranularity)
      : DEFAULT_AI_PREFERENCES.chunkGranularity,
    detailLevel: VALID_DETAIL_LEVELS.has(obj.detailLevel as AiDetailLevel)
      ? (obj.detailLevel as AiDetailLevel)
      : DEFAULT_AI_PREFERENCES.detailLevel,
    examplesPerIdea:
      typeof obj.examplesPerIdea === 'boolean' ? obj.examplesPerIdea : DEFAULT_AI_PREFERENCES.examplesPerIdea,
    questionsAfterPart:
      typeof obj.questionsAfterPart === 'boolean' ? obj.questionsAfterPart : DEFAULT_AI_PREFERENCES.questionsAfterPart,
    gateAdvanceOnUnderstanding:
      typeof obj.gateAdvanceOnUnderstanding === 'boolean'
        ? obj.gateAdvanceOnUnderstanding
        : DEFAULT_AI_PREFERENCES.gateAdvanceOnUnderstanding,
  };
}

export function getStudentAiPreferences(userId: number): StudentAiPreferences {
  const row = db
    .prepare('SELECT ai_preferences_json FROM student_profiles WHERE user_id = ?')
    .get(userId) as { ai_preferences_json?: string } | undefined;
  return normalizeStudentAiPreferences(row?.ai_preferences_json);
}

export function saveStudentAiPreferences(
  userId: number,
  patch: Partial<StudentAiPreferences>
): StudentAiPreferences {
  const current = getStudentAiPreferences(userId);
  const next = normalizeStudentAiPreferences({
    ...current,
    ...patch,
  });

  const exists = db.prepare('SELECT user_id FROM student_profiles WHERE user_id = ?').get(userId);
  if (exists) {
    db.prepare('UPDATE student_profiles SET ai_preferences_json = ? WHERE user_id = ?').run(
      JSON.stringify(next),
      userId
    );
  } else {
    db.prepare('INSERT INTO student_profiles (user_id, ai_preferences_json) VALUES (?, ?)').run(
      userId,
      JSON.stringify(next)
    );
  }
  return next;
}

export function detectAndPersistPreferencesFromMessage(
  userId: number,
  message: string
): { preferences: StudentAiPreferences; updatedKeys: string[] } {
  const lower = message.toLowerCase();
  const patch: Partial<StudentAiPreferences> = {};

  if (
    lower.includes('النص الأصلي ثم الترجمة') ||
    lower.includes('النص الاصلي ثم الترجمة') ||
    lower.includes('ترجم وبعدين اشرح') ||
    lower.includes('source then translation') ||
    lower.includes('original text then translation')
  ) {
    patch.languageMode = 'source_translate_explain';
  } else if (
    lower.includes('مصطلحات انجليزي') ||
    lower.includes('المصطلحات الإنجليزية') ||
    lower.includes('المصطلحات بالانجليزي') ||
    lower.includes('keep english terms') ||
    lower.includes('english terms with arabic')
  ) {
    patch.languageMode = 'en_terms_ar_explain';
  } else if (
    lower.includes('عربي فقط') ||
    lower.includes('بالعربي بس') ||
    lower.includes('عربي بس') ||
    lower.includes('arabic only')
  ) {
    patch.languageMode = 'ar_only';
  } else if (
    lower.includes('انجليزي فقط') ||
    lower.includes('بالإنجليزي فقط') ||
    lower.includes('english only')
  ) {
    patch.languageMode = 'en_only';
  }

  if (
    lower.includes('فقرة فقرة') ||
    lower.includes('كل فقرة منفصلة') ||
    lower.includes('كل فقرة لوحدها') ||
    lower.includes('paragraph by paragraph')
  ) {
    patch.chunkGranularity = 'paragraph';
  } else if (
    lower.includes('حسب الموضوع') ||
    lower.includes('تقسيم الموضوعات') ||
    lower.includes('by topic')
  ) {
    patch.chunkGranularity = 'topic';
  }

  if (lower.includes('بالتفصيل') || lower.includes('شرح تفصيلي') || lower.includes('detailed explanation')) {
    patch.detailLevel = 'detailed';
  } else if (lower.includes('مختصر') || lower.includes('باختصار') || lower.includes('concise') || lower.includes('briefly')) {
    patch.detailLevel = 'concise';
  }

  if (lower.includes('مثال بعد كل فكرة') || lower.includes('أمثلة بعد كل فكرة') || lower.includes('example after every')) {
    patch.examplesPerIdea = true;
  }
  if (lower.includes('سؤال بعد كل جزء') || lower.includes('أسئلة بعد كل جزء') || lower.includes('question after each')) {
    patch.questionsAfterPart = true;
  }
  if (
    lower.includes('متنقلش غير لما أفهم') ||
    lower.includes('لا تنتقل قبل أن أفهم') ||
    lower.includes('ما تعديش غير لما أفهم') ||
    lower.includes("don't move on until i understand") ||
    lower.includes('do not move on until i understand')
  ) {
    patch.gateAdvanceOnUnderstanding = true;
  }

  const updatedKeys = Object.keys(patch);
  if (updatedKeys.length === 0) {
    return { preferences: getStudentAiPreferences(userId), updatedKeys: [] };
  }
  return { preferences: saveStudentAiPreferences(userId, patch), updatedKeys };
}

export function buildPedagogicalPreferenceRules(prefs: StudentAiPreferences, uiLang: 'en' | 'ar'): string {
  const modeGuidance: Record<AiLanguagePreference, string> = {
    auto:
      uiLang === 'ar'
        ? 'Default to clear, helpful Arabic explanation tailored to Egyptian students, while preserving original technical/curriculum terminology.'
        : 'Respond clearly in English while preserving exact source terms.',
    ar_only:
      'Explain strictly in Arabic only. Do not output untranslated English paragraphs; keep only unavoidable mathematical symbols or standard code syntax if present.',
    en_only:
      'Explain strictly in clear English only.',
    en_terms_ar_explain:
      'Keep key technical/scientific terms in English (wrapped cleanly alongside meaning), and write the explanation in clear Arabic.',
    source_translate_explain:
      'For non-Arabic source segments, follow the strict 3-step format: (1) Original Text, (2) Accurate Arabic Translation, (3) Clear Step-by-Step Explanation.',
  };

  const granularityGuidance: Record<AiChunkGranularity, string> = {
    paragraph: 'Break explanations paragraph-by-paragraph in order, keeping each paragraph distinct.',
    topic: 'Group the explanation logically by major topics/concepts.',
    balanced: 'Structure into balanced, digestible teaching steps.',
  };

  const detailGuidance: Record<AiDetailLevel, string> = {
    concise: 'Keep explanations concise, direct, and high-signal without filler.',
    balanced: 'Balance clarity, intuition, and curriculum depth.',
    detailed: 'Provide thorough, deep step-by-step explanations with intuition behind every step.',
  };

  return `STUDENT STUDY PREFERENCES (FOLLOW STRICTLY):
- Language Style (${prefs.languageMode}): ${modeGuidance[prefs.languageMode]}
- Organization (${prefs.chunkGranularity}): ${granularityGuidance[prefs.chunkGranularity]}
- Depth (${prefs.detailLevel}): ${detailGuidance[prefs.detailLevel]}
- Examples after ideas: ${prefs.examplesPerIdea ? 'YES — provide a clear concrete example after each key concept.' : 'Optional — keep examples brief unless requested.'}
- Questions after parts: ${prefs.questionsAfterPart ? 'YES — finish teaching segments with a brief comprehension check or prompt.' : 'Focus on explanation cleanly.'}
- Understanding gate: ${prefs.gateAdvanceOnUnderstanding ? 'YES — confirm the student understands the current concept before introducing new sections.' : 'Allow smooth progression.'}

SOURCE LANGUAGE DETECTION & INTEGRITY RULES (MANDATORY):
1. Inspect the actual language of the student material / prompt first:
   - If the source material is ARABIC: teach directly in Arabic — NEVER fabricate English source text or add unrequested English translations.
   - If the source material is ENGLISH: apply the student Language Style preference above accurately.
   - If the source material is MIXED (Arabic + English): keep every Arabic and English portion in its authentic original language and apply the preference smoothly.
2. Never claim to have read a file if no readable text or chunks exist for it; tell the student honestly if content is missing.
3. Never invent facts, formulas, or answers when uncertain — clearly distinguish source facts vs supplementary help, or state what is missing.`;
}
