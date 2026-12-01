import express from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import { createNotification, getDashboardSnapshot } from './engine.ts';
import { isAiConfigured, sendAiRouteError } from './ai.ts';
import { generateRichQuizWithAI } from './quizAiService.ts';
import type { QuizSourceType, RichQuizQuestion, SourceChunkInput } from './quizAiService.ts';
import { submitQuizAttemptWorkflow } from './quizWorkflow.ts';
import { logMaterialActivity } from './materialsService.ts';
import { isLinkOnlyMaterial } from './materialsAi.ts';
import { sanitizeText } from './validation.ts';

export const quizRouter = express.Router();

function handleError(res: Response, err: unknown) {
  sendAiRouteError(res, err);
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function getLang(reqLang: unknown, userId: number): 'en' | 'ar' {
  if (reqLang === 'en' || reqLang === 'ar') return reqLang;
  const row = db.prepare('SELECT preferred_language FROM student_profiles WHERE user_id = ?').get(userId) as
    | { preferred_language: string }
    | undefined;
  return row?.preferred_language === 'en' ? 'en' : 'ar';
}

function saveGeneratedQuizToDb(params: {
  userId: number;
  subjectId: number | null;
  materialId: number | null;
  materialVersionId: number | null;
  unitId: number | null;
  studySessionId: number | null;
  sourceMaterialIds: number[];
  selectedPages: number[];
  title: string;
  topicName: string;
  lessonTitle: string;
  difficulty: string;
  language: 'en' | 'ar';
  sourceType: QuizSourceType;
  sourceReference: string;
  timeLimitMinutes: number;
  quizMode: 'practice' | 'assessment';
  questionTypes: string[];
  gradeLabel?: string;
  systemLabel?: string;
  questions: RichQuizQuestion[];
}): number {
  const qRes = db
    .prepare(`
      INSERT INTO quizzes (
        user_id, subject_id, material_id, material_version_id, unit_id, study_session_id,
        source_material_ids_json, selected_pages_json, title, topic_name, lesson_title,
        difficulty, language, question_count, source, source_type, source_reference,
        time_limit_minutes, quiz_mode, question_types_json, status, grade_label, system_label
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?, ?)
    `)
    .run(
      params.userId,
      params.subjectId,
      params.materialId,
      params.materialVersionId,
      params.unitId,
      params.studySessionId,
      JSON.stringify(params.sourceMaterialIds),
      JSON.stringify(params.selectedPages),
      params.title,
      params.topicName,
      params.lessonTitle,
      params.difficulty,
      params.language,
      params.questions.length,
      params.sourceType === 'self_study' ? 'self_study' : 'ai',
      params.sourceType,
      params.sourceReference,
      params.timeLimitMinutes,
      params.quizMode,
      JSON.stringify(params.questionTypes),
      params.gradeLabel || '',
      params.systemLabel || ''
    );

  const quizId = Number(qRes.lastInsertRowid);
  const qIns = db.prepare(`
    INSERT INTO quiz_questions (
      quiz_id, question_type, prompt, options_json, correct_answer, explanation,
      incorrect_explanations_json, difficulty, learning_objective, topic_tag,
      source_material_id, source_version, source_page, source_section,
      source_excerpt, source_origin, validation_status, order_index
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  params.questions.forEach((q, idx) => {
    qIns.run(
      quizId,
      q.question_type,
      q.prompt,
      JSON.stringify(q.options),
      q.correct_answer,
      q.explanation,
      JSON.stringify(q.incorrect_explanations || {}),
      q.difficulty,
      q.learning_objective,
      q.topic_tag,
      q.source_material_id,
      q.source_version,
      q.source_page,
      q.source_section,
      q.source_excerpt,
      q.source_origin,
      q.validation_status,
      idx
    );
  });

  if (params.materialId) {
    logMaterialActivity(params.userId, params.materialId, params.subjectId, 'quiz_generated', params.title);
  }

  return quizId;
}

function loadVerifiedMaterialChunks(
  userId: number,
  materialIds: number[],
  selectedPages?: number[]
): {
  chunks: SourceChunkInput[];
  primaryMaterialId: number | null;
  primaryVersionId: number | null;
  sourceLabel: string;
  unreadyMaterials: Array<{ id: number; title: string; status: string }>;
} {
  if (materialIds.length === 0) {
    return { chunks: [], primaryMaterialId: null, primaryVersionId: null, sourceLabel: '', unreadyMaterials: [] };
  }

  const ph = materialIds.map(() => '?').join(',');
  const mats = db
    .prepare(
      `SELECT id, title, original_name, type, content_category, url, status, current_version, raw_text, summary
       FROM materials
       WHERE id IN (${ph}) AND user_id = ? AND COALESCE(is_deleted, 0) = 0`
    )
    .all(...materialIds, userId) as Array<{
    id: number;
    title: string;
    original_name?: string | null;
    type?: string;
    content_category?: string;
    url?: string;
    status: string;
    current_version: number;
    raw_text?: string;
    summary?: string;
  }>;

  const unreadyMaterials = mats
    .filter((m) => (m.status && m.status !== 'ready') || isLinkOnlyMaterial(m))
    .map((m) => ({ id: m.id, title: m.title, status: isLinkOnlyMaterial(m) ? 'link_only' : m.status }));

  const readyMats = mats.filter((m) => (!m.status || m.status === 'ready') && !isLinkOnlyMaterial(m));
  if (readyMats.length === 0) {
    return { chunks: [], primaryMaterialId: null, primaryVersionId: null, sourceLabel: '', unreadyMaterials };
  }

  const readyPh = readyMats.map(() => '?').join(',');
  const readyIds = readyMats.map((m) => m.id);
  const matMap = new Map(readyMats.map((m) => [m.id, m]));

  let chunkRows = db
    .prepare(
      `SELECT material_id, page_number, content
       FROM material_chunks
       WHERE material_id IN (${readyPh}) AND user_id = ?
       ORDER BY material_id ASC, page_number ASC, chunk_index ASC`
    )
    .all(...readyIds, userId) as Array<{ material_id: number; page_number: number; content: string }>;

  if (selectedPages && selectedPages.length > 0) {
    const pageSet = new Set(selectedPages.map(Number));
    const filtered = chunkRows.filter((c) => pageSet.has(Number(c.page_number || 1)));
    if (filtered.length > 0) {
      chunkRows = filtered;
    }
  }

  const chunks: SourceChunkInput[] = [];
  for (const r of chunkRows.slice(0, 18)) {
    const mat = matMap.get(Number(r.material_id));
    if (!mat || !r.content?.trim()) continue;
    chunks.push({
      materialId: mat.id,
      materialTitle: mat.original_name || mat.title,
      version: Number(mat.current_version || 1),
      pageNumber: Number(r.page_number || 1),
      content: r.content,
    });
  }

  // Fallback to raw_text/summary only if file status is ready and chunks weren't split
  if (chunks.length === 0) {
    for (const mat of readyMats) {
      const txt = (mat.raw_text || mat.summary || '').trim();
      if (txt.length >= 40) {
        chunks.push({
          materialId: mat.id,
          materialTitle: mat.original_name || mat.title,
          version: Number(mat.current_version || 1),
          pageNumber: 1,
          content: txt,
        });
      }
    }
  }

  const primary = readyMats[0];
  const verRow = db
    .prepare('SELECT id FROM material_versions WHERE material_id = ? AND user_id = ? ORDER BY version_number DESC LIMIT 1')
    .get(primary.id, userId) as { id: number } | undefined;

  return {
    chunks,
    primaryMaterialId: primary.id,
    primaryVersionId: verRow?.id || null,
    sourceLabel: readyMats.map((m) => m.original_name || m.title).join(' + '),
    unreadyMaterials,
  };
}

// =========================================================================
// SHARED IDEMPOTENT AUTO-QUIZ GENERATOR FOR AI ASSISTANT ("خلصت الدرس")
// =========================================================================
export async function createOrGetAutoQuizForSession(
  userId: number,
  sessionId: number,
  language: 'en' | 'ar',
  options?: { forceRetry?: boolean }
): Promise<{
  status: 'ready' | 'insufficient' | 'failed';
  alreadyExists?: boolean;
  quiz?: Record<string, unknown> | null;
  reason?: string;
}> {
  const sessionRow = db
    .prepare(`
      SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar,
             m.title as material_title, m.original_name as material_original_name, m.current_version as material_version
      FROM ai_study_sessions a
      LEFT JOIN subjects s ON s.id = a.subject_id
      LEFT JOIN materials m ON m.id = a.material_id
      WHERE a.id = ? AND a.user_id = ?
    `)
    .get(sessionId, userId) as Record<string, unknown> | undefined;

  if (!sessionRow) {
    throw Object.assign(new Error('Study session not found'), { statusCode: 404, errorAr: 'جلسة المذاكرة غير موجودة.' });
  }

  // Prevent duplicates via session quiz_id or quizzes.study_session_id
  const existingQuiz = db
    .prepare(`
      SELECT q.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM quizzes q
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE q.user_id = ? AND (q.id = ? OR q.study_session_id = ?)
      ORDER BY q.id DESC LIMIT 1
    `)
    .get(userId, Number(sessionRow.quiz_id || 0), sessionId) as Record<string, unknown> | undefined;

  if (existingQuiz) {
    db.prepare("UPDATE ai_study_sessions SET quiz_id = ?, quiz_status = 'ready', quiz_error = '' WHERE id = ?").run(
      Number(existingQuiz.id),
      sessionId
    );
    return { status: 'ready', alreadyExists: true, quiz: existingQuiz };
  }

  if (sessionRow.quiz_status === 'generating' && !options?.forceRetry) {
    return { status: 'failed', reason: language === 'ar' ? 'جاري تجهيز الكويز بالفعل...' : 'Quiz generation already in progress.' };
  }

  db.prepare("UPDATE ai_study_sessions SET quiz_status = 'generating', quiz_error = '' WHERE id = ?").run(sessionId);

  try {
    const parts = parseJsonSafe<
      Array<{ partIndex: number; title: string; keyPoints?: string[]; formulas?: string[]; sourcePages?: string }>
    >(sessionRow.parts_json, []);
    const completedIdxs = new Set<number>(parseJsonSafe<number[]>(sessionRow.completed_parts_json, []));
    const currentIdx = Number(sessionRow.current_part_index || 0);

    // ONLY include parts actually visited or completed (never untested future sections)
    const coveredParts = parts.filter((_p, idx) => idx <= currentIdx || completedIdxs.has(idx));
    const finalCovered = coveredParts.length > 0 ? coveredParts : parts.slice(0, 1);

    const selectedPages = parseJsonSafe<number[]>(sessionRow.selected_pages_json, []);
    const weakConcepts = parseJsonSafe<string[]>(sessionRow.weak_concepts_json, []);

    const interactions = db
      .prepare('SELECT * FROM ai_session_interactions WHERE session_id = ? ORDER BY id ASC')
      .all(sessionId) as Array<Record<string, unknown>>;

    const studentQuestions = interactions
      .filter((i) => i.interaction_type === 'qa' || i.interaction_type === 'solve')
      .map((i) => String(i.prompt || ''))
      .filter(Boolean);

    const missedQuickChecks = interactions
      .filter((i) => i.interaction_type === 'quick_check' && i.is_correct === 0 && i.question_json)
      .map((i) => {
        const q = parseJsonSafe<{ prompt?: string; correct_answer?: string; concept_tag?: string } | null>(
          i.question_json,
          null
        );
        if (!q) return null;
        return {
          prompt: q.prompt || '',
          userAnswer: String(i.student_answer || ''),
          correctAnswer: q.correct_answer || '',
          concept: q.concept_tag || '',
        };
      })
      .filter(Boolean) as Array<{ prompt: string; userAnswer: string; correctAnswer: string; concept: string }>;

    const matId = sessionRow.material_id ? Number(sessionRow.material_id) : null;
    const loaded = matId
      ? loadVerifiedMaterialChunks(userId, [matId], selectedPages)
      : { chunks: [], primaryMaterialId: null, primaryVersionId: null, sourceLabel: '', unreadyMaterials: [] };

    const coveredTextLen =
      finalCovered.map((p) => `${p.title} ${(p.keyPoints || []).join(' ')}`).join(' ').length +
      loaded.chunks.reduce((acc, c) => acc + c.content.length, 0);

    if (coveredTextLen < 45 && finalCovered.length === 0) {
      const msg =
        language === 'ar'
          ? 'المحتوى اللي اتغطى في الجلسة قصير جداً لإنشاء كويز موثوق. جرب تذاكر جزء أطول أو أنشئ كويز Self-Study.'
          : 'Covered study content is too short for reliable questions. Study more of the lesson or try a Self-Study quiz.';
      db.prepare("UPDATE ai_study_sessions SET quiz_status = 'insufficient', quiz_error = ? WHERE id = ?").run(msg, sessionId);
      return { status: 'insufficient', reason: msg };
    }

    const subjectName =
      language === 'ar'
        ? String(sessionRow.subject_name_ar || sessionRow.subject_name || 'الدراسة')
        : String(sessionRow.subject_name || 'Study');

    const questionCount = Math.min(8, Math.max(5, finalCovered.length * 2 + (weakConcepts.length > 0 ? 1 : 0)));
    const suggestedDifficulty: 'easy' | 'medium' | 'hard' =
      weakConcepts.length >= 2 ? 'medium' : 'medium';

    const generated = await generateRichQuizWithAI({
      sourceType: 'ai_session',
      subjectName,
      topicName: String(sessionRow.lesson_title),
      difficulty: suggestedDifficulty,
      questionCount,
      language,
      questionTypes: ['mcq', 'tf', 'short'],
      sourceChunks: loaded.chunks,
      sessionContext: {
        lessonTitle: String(sessionRow.lesson_title),
        coveredParts: finalCovered.map((p) => ({
          title: p.title,
          keyPoints: p.keyPoints || [],
          formulas: p.formulas || [],
          sourcePages: p.sourcePages || '1',
        })),
        weakConcepts,
        studentQuestions,
        missedQuickChecks,
      },
    });

    if (generated.insufficientContent || generated.questions.length === 0) {
      const reason =
        generated.insufficientReason ||
        (language === 'ar'
          ? 'المحتوى المدروس غير كافي لتوليد أسئلة دقيقة.'
          : 'Insufficient verified content from this study session.');
      db.prepare("UPDATE ai_study_sessions SET quiz_status = 'insufficient', quiz_error = ? WHERE id = ?").run(reason, sessionId);
      return { status: 'insufficient', reason };
    }

    const sourceRef = loaded.sourceLabel
      ? `${loaded.sourceLabel}${selectedPages.length ? ` (Pages: ${selectedPages.join(', ')})` : ''}`
      : String(sessionRow.lesson_title);

    const quizId = saveGeneratedQuizToDb({
      userId,
      subjectId: sessionRow.subject_id ? Number(sessionRow.subject_id) : null,
      materialId: loaded.primaryMaterialId,
      materialVersionId: loaded.primaryVersionId,
      unitId: sessionRow.unit_id ? Number(sessionRow.unit_id) : null,
      studySessionId: sessionId,
      sourceMaterialIds: loaded.primaryMaterialId ? [loaded.primaryMaterialId] : [],
      selectedPages,
      title: generated.title || `${sessionRow.lesson_title} — كويز الدرس`,
      topicName: String(sessionRow.lesson_title),
      lessonTitle: String(sessionRow.lesson_title),
      difficulty: suggestedDifficulty,
      language,
      sourceType: 'ai_session',
      sourceReference: sourceRef,
      timeLimitMinutes: 0,
      quizMode: 'practice',
      questionTypes: ['mcq', 'tf', 'short'],
      questions: generated.questions,
    });

    db.prepare("UPDATE ai_study_sessions SET quiz_id = ?, quiz_status = 'ready', quiz_error = '' WHERE id = ?").run(quizId, sessionId);

    createNotification(
      userId,
      'quiz',
      'Lesson Quiz Ready!',
      'الكويز بتاع الدرس جاهز! 🎉',
      `Your ${generated.questions.length}-question quiz for "${sessionRow.lesson_title}" is ready in Quizzes.`,
      `كويز "${sessionRow.lesson_title}" (${generated.questions.length} أسئلة) جاهز دلوقتي في قسم Quizzes.`,
      'quizzes'
    );

    const createdQuiz = db
      .prepare(`
        SELECT q.*, s.name as subject_name, s.name_ar as subject_name_ar
        FROM quizzes q
        LEFT JOIN subjects s ON s.id = q.subject_id
        WHERE q.id = ?
      `)
      .get(quizId) as Record<string, unknown>;

    return { status: 'ready', alreadyExists: false, quiz: createdQuiz };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Quiz generation failed';
    db.prepare("UPDATE ai_study_sessions SET quiz_status = 'failed', quiz_error = ? WHERE id = ?").run(msg.slice(0, 300), sessionId);
    return { status: 'failed', reason: msg };
  }
}

// =========================================================================
// 1. QUIZZES OVERVIEW & HISTORY DASHBOARD
// =========================================================================
quizRouter.get('/quizzes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const quizzes = db
    .prepare(`
      SELECT q.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             (SELECT percentage FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id AND COALESCE(qa.attempt_status, 'completed') = 'completed' ORDER BY qa.id DESC LIMIT 1) as latest_percentage,
             (SELECT id FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id AND COALESCE(qa.attempt_status, 'completed') = 'completed' ORDER BY qa.id DESC LIMIT 1) as latest_attempt_id
      FROM quizzes q
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE q.user_id = ?
      ORDER BY q.id DESC
    `)
    .all(userId);
  const attempts = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.subject_id, s.name as subject_name, s.name_ar as subject_name_ar
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id DESC
    `)
    .all(userId);
  res.json({ quizzes, attempts });
});

quizRouter.get('/quizzes/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;

  const quizzes = db
    .prepare(`
      SELECT q.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name,
             (SELECT percentage FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id AND COALESCE(qa.attempt_status, 'completed') = 'completed' ORDER BY qa.id DESC LIMIT 1) as latest_percentage,
             (SELECT id FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id AND COALESCE(qa.attempt_status, 'completed') = 'completed' ORDER BY qa.id DESC LIMIT 1) as latest_attempt_id,
             (SELECT score FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id AND COALESCE(qa.attempt_status, 'completed') = 'completed' ORDER BY qa.id DESC LIMIT 1) as latest_score,
             (SELECT total_questions FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id AND COALESCE(qa.attempt_status, 'completed') = 'completed' ORDER BY qa.id DESC LIMIT 1) as latest_total,
             (SELECT completion_duration_seconds FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id AND COALESCE(qa.attempt_status, 'completed') = 'completed' ORDER BY qa.id DESC LIMIT 1) as latest_duration_seconds,
             (SELECT COUNT(*) FROM quiz_attempts qa WHERE qa.quiz_id = q.id AND qa.user_id = q.user_id AND COALESCE(qa.attempt_status, 'completed') = 'completed') as attempts_count
      FROM quizzes q
      LEFT JOIN subjects s ON s.id = q.subject_id
      LEFT JOIN materials m ON m.id = q.material_id
      WHERE q.user_id = ?
      ORDER BY q.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const readyFromAi = quizzes.filter(
    (q) => q.source_type === 'ai_session' && Number(q.attempts_count || 0) === 0
  );

  const attempts = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.subject_id, q.source_type, q.difficulty, q.material_id,
             s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const latestAttemptRaw = attempts[0] || null;
  const latestAttempt = latestAttemptRaw
    ? {
        ...latestAttemptRaw,
        weakTopics: parseJsonSafe<string[]>(latestAttemptRaw.weak_topics_json, []),
        strongTopics: parseJsonSafe<string[]>(latestAttemptRaw.strong_topics_json, []),
        recommendations: parseJsonSafe<string[]>(latestAttemptRaw.recommendations_json, []),
      }
    : null;

  const performance = db
    .prepare(`
      SELECT qp.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM quiz_performance qp
      LEFT JOIN subjects s ON s.id = qp.subject_id
      WHERE qp.user_id = ?
      ORDER BY qp.accuracy ASC, qp.last_practiced_at DESC
    `)
    .all(userId);

  const subjects = db
    .prepare('SELECT id, name, name_ar, color, progress_percent FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0 ORDER BY id ASC')
    .all(userId);

  const materials = db
    .prepare(`
      SELECT m.id, m.title, m.original_name, m.subject_id, m.unit_id, m.content_category, m.status, m.processing_error, m.current_version,
             s.name as subject_name, s.name_ar as subject_name_ar,
             (SELECT COUNT(DISTINCT page_number) FROM material_chunks mc WHERE mc.material_id = m.id) as page_count
      FROM materials m
      LEFT JOIN subjects s ON s.id = m.subject_id
      WHERE m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0
      ORDER BY m.updated_at DESC, m.id DESC
    `)
    .all(userId);

  const profile = db
    .prepare(`
      SELECT es.name_en as system_name_en, es.name_ar as system_name_ar,
             g.name_en as grade_name_en, g.name_ar as grade_name_ar
      FROM student_profiles sp
      LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
      LEFT JOIN grades g ON g.id = sp.grade_id
      WHERE sp.user_id = ?
    `)
    .get(userId);

  const totalAttempts = attempts.length;
  const avgAccuracy =
    totalAttempts > 0
      ? Math.round(attempts.reduce((acc, a) => acc + Number(a.percentage || 0), 0) / totalAttempts)
      : 0;

  const missedCountRow = db
    .prepare(`
      SELECT COUNT(*) as c
      FROM quiz_answers qans
      JOIN quiz_attempts qa ON qa.id = qans.attempt_id
      WHERE qa.user_id = ? AND qans.is_correct = 0 AND COALESCE(qa.attempt_status, 'completed') = 'completed'
    `)
    .get(userId) as { c: number };

  res.json({
    quizzes,
    readyFromAi,
    attempts,
    latestAttempt,
    performance,
    subjects,
    materials,
    profile,
    stats: {
      totalQuizzes: quizzes.length,
      totalAttempts,
      avgAccuracy,
      missedQuestionsCount: missedCountRow?.c || 0,
    },
    aiConfigured: isAiConfigured(),
  });
});

// =========================================================================
// 2. QUIZ GENERATION (AI CURRICULUM, MY MATERIALS, SELF-STUDY, MISTAKES)
// =========================================================================
quizRouter.post('/quizzes/generate', requireAuth, rateLimit('ai', 15, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const language = getLang(req.body?.language, userId);

    const rawSourceType = String(req.body?.sourceType || (req.body?.materialId || req.body?.materialIds?.length ? 'material' : 'ai_curriculum'));
    const sourceType: QuizSourceType = ['ai_curriculum', 'material', 'self_study', 'mistakes_practice'].includes(rawSourceType)
      ? (rawSourceType as QuizSourceType)
      : 'ai_curriculum';

    let subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const materialId = req.body?.materialId ? Number(req.body.materialId) : null;
    const unitId = req.body?.unitId ? Number(req.body.unitId) : null;
    const materialIds: number[] = Array.isArray(req.body?.materialIds)
      ? req.body.materialIds.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
      : materialId
        ? [materialId]
        : [];
    const selectedPages: number[] = Array.isArray(req.body?.selectedPages)
      ? req.body.selectedPages.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
      : [];

    const topicNameInput = sanitizeText(req.body?.topicName, 160);
    const gradeLabel = sanitizeText(req.body?.gradeLabel, 100);
    const systemLabel = sanitizeText(req.body?.systemLabel, 100);
    const difficulty = (['easy', 'medium', 'hard', 'mixed'].includes(req.body?.difficulty)
      ? req.body.difficulty
      : 'medium') as 'easy' | 'medium' | 'hard' | 'mixed';
    const questionCount = Math.min(20, Math.max(3, Number(req.body?.questionCount) || 5));
    const timeLimitMinutes = Math.min(180, Math.max(0, Number(req.body?.timeLimitMinutes) || 0));
    const quizMode: 'practice' | 'assessment' = req.body?.quizMode === 'practice' ? 'practice' : 'assessment';
    const questionTypes: Array<'mcq' | 'tf' | 'short'> =
      Array.isArray(req.body?.questionTypes) && req.body.questionTypes.length > 0
        ? req.body.questionTypes.filter((t: string) => ['mcq', 'tf', 'short'].includes(t))
        : ['mcq', 'tf'];

    let subjectName = language === 'ar' ? 'دراسة عامة' : 'General Study';
    if (subjectId) {
      const subj = db.prepare('SELECT name, name_ar FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId) as
        | { name: string; name_ar: string }
        | undefined;
      if (!subj) {
        res.status(403).json({ error: 'Invalid subject.', errorAr: 'المادة غير صالحة.' });
        return;
      }
      subjectName = language === 'ar' ? subj.name_ar || subj.name : subj.name;
    }

    const usedIds = [...materialIds];
    if (unitId && usedIds.length === 0) {
      const unitMats = db
        .prepare("SELECT id FROM materials WHERE unit_id = ? AND user_id = ? AND COALESCE(is_deleted, 0) = 0 AND COALESCE(status, 'ready') = 'ready'")
        .all(unitId, userId) as Array<{ id: number }>;
      unitMats.forEach((m) => usedIds.push(m.id));
    }

    const loaded = loadVerifiedMaterialChunks(userId, usedIds, selectedPages);

    if (sourceType === 'material') {
      if (loaded.unreadyMaterials.length > 0 && loaded.chunks.length === 0) {
        const firstUnready = loaded.unreadyMaterials[0];
        if (firstUnready.status === 'link_only') {
          res.status(422).json({
            error: `Selected link "${firstUnready.title}" has no extracted study text yet. Add notes or upload a PDF/Word file first.`,
            errorAr: `الرابط "${firstUnready.title}" مفهوش نص دراسة مستخرج لسه. أضف ملاحظات الدرس أو ارفع ملف PDF / Word عشان نولد أسئلة دقيقة منه.`,
          });
          return;
        }
        res.status(422).json({
          error: `Selected file "${firstUnready.title}" has not finished processing yet (status: ${firstUnready.status}).`,
          errorAr: `الملف "${firstUnready.title}" لسه متحللش بالكامل أو فيه مشكلة في المعالجة. استنى لما يكتمل أو اختار ملف تاني جاهز.`,
        });
        return;
      }
      if (loaded.chunks.length === 0) {
        res.status(422).json({
          error: 'Selected material has no readable text extracted yet to generate reliable questions.',
          errorAr: 'الملف المختار مفهوش نص واضح متاح حالياً لتوليد أسئلة موثوقة.',
        });
        return;
      }
    }

    if (!subjectId && loaded.primaryMaterialId) {
      const mSubj = db.prepare('SELECT subject_id FROM materials WHERE id = ?').get(loaded.primaryMaterialId) as
        | { subject_id: number | null }
        | undefined;
      if (mSubj?.subject_id) subjectId = mSubj.subject_id;
    }

    let resolvedTopic = topicNameInput;
    if (!resolvedTopic && loaded.sourceLabel) {
      resolvedTopic = loaded.sourceLabel.slice(0, 140);
    }
    if (!resolvedTopic) {
      res.status(400).json({
        error: 'Please enter a topic or select a processed material.',
        errorAr: 'من فضلك اكتب موضوع الاختبار أو اختار ملف من موادي الدراسية.',
      });
      return;
    }

    const studentMeta = db
      .prepare(
        `SELECT sp.specialty, sp.thanawiya_stream, es.code as system_code, es.name_ar as sys_ar, es.name_en as sys_en,
                g.name_ar as grade_ar, g.name_en as grade_en
         FROM student_profiles sp
         LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
         LEFT JOIN grades g ON g.id = sp.grade_id
         WHERE sp.user_id = ?`
      )
      .get(userId) as
      | {
          specialty?: string;
          thanawiya_stream?: string;
          system_code?: string;
          sys_ar?: string;
          sys_en?: string;
          grade_ar?: string;
          grade_en?: string;
        }
      | undefined;

    const resolvedSystemLabel = [
      systemLabel || (language === 'ar' ? studentMeta?.sys_ar : studentMeta?.sys_en) || '',
      studentMeta?.system_code === 'applied_tech' && studentMeta?.specialty ? `Specialty: ${studentMeta.specialty}` : '',
      studentMeta?.system_code === 'thanawiya' && studentMeta?.thanawiya_stream ? `Stream: ${studentMeta.thanawiya_stream}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    const resolvedGradeLabel = gradeLabel || (language === 'ar' ? studentMeta?.grade_ar : studentMeta?.grade_en) || '';

    const generated = await generateRichQuizWithAI({
      sourceType,
      subjectName,
      topicName: resolvedTopic,
      difficulty,
      questionCount,
      language,
      questionTypes,
      gradeLabel: resolvedGradeLabel,
      systemLabel: resolvedSystemLabel,
      sourceChunks: loaded.chunks,
    });

    if (generated.insufficientContent || generated.questions.length === 0) {
      res.status(422).json({
        error: generated.insufficientReason || 'Insufficient reliable content to generate questions.',
        errorAr:
          generated.insufficientReason ||
          'المحتوى المختار مش كافي لتوليد أسئلة دقيقة. جرب تختار صفحات أكتر أو موضوع أوضح.',
      });
      return;
    }

    const sourceReference =
      sourceType === 'self_study'
        ? language === 'ar'
          ? `تدريب ذاتي عام (Self-Study): ${resolvedTopic}`
          : `General Educational Practice (Self-Study): ${resolvedTopic}`
        : loaded.sourceLabel
          ? `${loaded.sourceLabel}${selectedPages.length > 0 ? ` (Pages: ${selectedPages.join(', ')})` : ''}`
          : `${subjectName} — ${resolvedTopic}`;

    const quizId = saveGeneratedQuizToDb({
      userId,
      subjectId,
      materialId: loaded.primaryMaterialId,
      materialVersionId: loaded.primaryVersionId,
      unitId,
      studySessionId: null,
      sourceMaterialIds: usedIds,
      selectedPages,
      title: generated.title,
      topicName: resolvedTopic,
      lessonTitle: resolvedTopic,
      difficulty,
      language,
      sourceType,
      sourceReference,
      timeLimitMinutes,
      quizMode,
      questionTypes,
      gradeLabel,
      systemLabel,
      questions: generated.questions,
    });

    res.status(201).json({ quizId, title: generated.title, questionCount: generated.questions.length });
  } catch (err) {
    handleError(res, err);
  }
}));

// Practice My Mistakes -> equivalent conceptual questions targeting previous errors
quizRouter.post('/quizzes/practice-mistakes', requireAuth, rateLimit('ai', 15, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const language = getLang(req.body?.language, userId);
    const attemptId = req.body?.attemptId ? Number(req.body.attemptId) : null;
    const difficulty = (['easy', 'medium', 'hard', 'mixed'].includes(req.body?.difficulty)
      ? req.body.difficulty
      : 'medium') as 'easy' | 'medium' | 'hard' | 'mixed';
    const requestedCount = Math.min(12, Math.max(3, Number(req.body?.questionCount) || 5));

    const wrongRows = attemptId
      ? (db
          .prepare(`
            SELECT qq.prompt, qans.user_answer, qq.correct_answer, qq.learning_objective, qq.topic_tag,
                   qq.source_material_id, qq.source_page, qq.source_section, q.subject_id, s.name as subject_name, s.name_ar as subject_name_ar
            FROM quiz_answers qans
            JOIN quiz_questions qq ON qq.id = qans.question_id
            JOIN quiz_attempts qa ON qa.id = qans.attempt_id
            JOIN quizzes q ON q.id = qa.quiz_id
            LEFT JOIN subjects s ON s.id = q.subject_id
            WHERE qa.id = ? AND qa.user_id = ? AND qans.is_correct = 0
            LIMIT 10
          `)
          .all(attemptId, userId) as Array<Record<string, unknown>>)
      : (db
          .prepare(`
            SELECT qq.prompt, qans.user_answer, qq.correct_answer, qq.learning_objective, qq.topic_tag,
                   qq.source_material_id, qq.source_page, qq.source_section, q.subject_id, s.name as subject_name, s.name_ar as subject_name_ar
            FROM quiz_answers qans
            JOIN quiz_questions qq ON qq.id = qans.question_id
            JOIN quiz_attempts qa ON qa.id = qans.attempt_id
            JOIN quizzes q ON q.id = qa.quiz_id
            LEFT JOIN subjects s ON s.id = q.subject_id
            WHERE qa.user_id = ? AND qans.is_correct = 0 AND COALESCE(qa.attempt_status, 'completed') = 'completed'
            ORDER BY qans.id DESC
            LIMIT 10
          `)
          .all(userId) as Array<Record<string, unknown>>);

    if (wrongRows.length === 0) {
      res.status(400).json({
        error: 'No missed questions found yet! Complete a quiz first to practice mistakes.',
        errorAr: 'مفيش أخطاء سابقة متسجلة لسه! حل كويز الأول عشان نطلعلك تدريبات على أخطائك.',
      });
      return;
    }

    const materialIds = Array.from(
      new Set(wrongRows.map((r) => Number(r.source_material_id || 0)).filter((id) => id > 0))
    );
    const loaded = loadVerifiedMaterialChunks(userId, materialIds);
    const subjectId = wrongRows[0].subject_id ? Number(wrongRows[0].subject_id) : null;
    const subjectName =
      language === 'ar'
        ? String(wrongRows[0].subject_name_ar || wrongRows[0].subject_name || 'مراجعة الأخطاء')
        : String(wrongRows[0].subject_name || 'Mistake Practice');

    const mistakesContext = wrongRows.map((r) => ({
      prompt: String(r.prompt || ''),
      userAnswer: String(r.user_answer || ''),
      correctAnswer: String(r.correct_answer || ''),
      learningObjective: String(r.learning_objective || r.topic_tag || ''),
      topicTag: String(r.topic_tag || ''),
      sourcePage: r.source_page ? Number(r.source_page) : null,
      sourceSection: String(r.source_section || ''),
      sourceMaterialId: r.source_material_id ? Number(r.source_material_id) : null,
    }));

    const topicNames = Array.from(new Set(mistakesContext.map((m) => m.topicTag).filter(Boolean))).slice(0, 3);
    const topicLabel = topicNames.join(' · ') || subjectName;

    const generated = await generateRichQuizWithAI({
      sourceType: 'mistakes_practice',
      subjectName,
      topicName: topicLabel,
      difficulty,
      questionCount: Math.max(3, Math.min(requestedCount, wrongRows.length + 2)),
      language,
      questionTypes: ['mcq', 'tf', 'short'],
      sourceChunks: loaded.chunks,
      mistakesContext,
    });

    if (generated.questions.length === 0) {
      res.status(422).json({
        error: 'Could not generate mistake practice questions.',
        errorAr: 'معرفناش نولد أسئلة تدريب جديدة دلوقتي، جرب تاني.',
      });
      return;
    }

    const quizId = saveGeneratedQuizToDb({
      userId,
      subjectId,
      materialId: loaded.primaryMaterialId,
      materialVersionId: loaded.primaryVersionId,
      unitId: null,
      studySessionId: null,
      sourceMaterialIds: materialIds,
      selectedPages: [],
      title:
        language === 'ar'
          ? `تدريب على أخطائك: ${topicLabel}`
          : `Practice Mistakes: ${topicLabel}`,
      topicName: topicLabel,
      lessonTitle: topicLabel,
      difficulty,
      language,
      sourceType: 'mistakes_practice',
      sourceReference: loaded.sourceLabel || (language === 'ar' ? 'تدريب على أخطاء سابقة' : 'Targeted Mistake Practice'),
      timeLimitMinutes: 0,
      quizMode: 'practice',
      questionTypes: ['mcq', 'tf', 'short'],
      questions: generated.questions,
    });

    res.status(201).json({ quizId, questionCount: generated.questions.length });
  } catch (err) {
    handleError(res, err);
  }
}));

// =========================================================================
// 3. QUIZ TAKING, CONFIGURING, DRAFT AUTO-SAVE & PRACTICE IMMEDIATE CHECK
// =========================================================================
quizRouter.get('/quizzes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const quizId = Number(req.params.id);
  const quiz = db
    .prepare(`
      SELECT q.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name
      FROM quizzes q
      LEFT JOIN subjects s ON s.id = q.subject_id
      LEFT JOIN materials m ON m.id = q.material_id
      WHERE q.id = ? AND q.user_id = ?
    `)
    .get(quizId, userId) as Record<string, unknown> | undefined;

  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found.', errorAr: 'الاختبار غير موجود.' });
    return;
  }

  const questions = db
    .prepare(`
      SELECT id, question_type, prompt, options_json, difficulty, learning_objective, topic_tag,
             source_material_id, source_page, source_section, source_origin, order_index
      FROM quiz_questions
      WHERE quiz_id = ?
      ORDER BY order_index ASC
    `)
    .all(quizId);

  const activeAttemptRow = db
    .prepare("SELECT * FROM quiz_attempts WHERE quiz_id = ? AND user_id = ? AND attempt_status = 'in_progress' ORDER BY id DESC LIMIT 1")
    .get(quizId, userId) as Record<string, unknown> | undefined;

  const activeAttempt = activeAttemptRow
    ? {
        ...activeAttemptRow,
        draftAnswers: parseJsonSafe<Record<string, string>>(activeAttemptRow.draft_answers_json, {}),
      }
    : null;

  res.json({ quiz, questions, activeAttempt });
});

quizRouter.patch('/quizzes/:id/config', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const quizId = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM quizzes WHERE id = ? AND user_id = ?').get(quizId, userId);
  if (!existing) {
    res.status(404).json({ error: 'Quiz not found.', errorAr: 'الاختبار غير موجود.' });
    return;
  }

  const quizMode = req.body?.quizMode === 'practice' ? 'practice' : 'assessment';
  const timeLimitMinutes = Math.min(180, Math.max(0, Number(req.body?.timeLimitMinutes || 0)));

  db.prepare('UPDATE quizzes SET quiz_mode = ?, time_limit_minutes = ? WHERE id = ? AND user_id = ?').run(
    quizMode,
    timeLimitMinutes,
    quizId,
    userId
  );

  const updated = db.prepare('SELECT * FROM quizzes WHERE id = ?').get(quizId);
  res.json({ quiz: updated });
});

quizRouter.post('/quizzes/:id/start', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const quizId = Number(req.params.id);
  const quiz = db.prepare('SELECT * FROM quizzes WHERE id = ? AND user_id = ?').get(quizId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!quiz) {
    res.status(404).json({ error: 'Quiz not found.', errorAr: 'الاختبار غير موجود.' });
    return;
  }

  const quizMode = req.body?.quizMode === 'practice' || req.body?.quizMode === 'assessment'
    ? String(req.body.quizMode)
    : String(quiz.quiz_mode || 'assessment');

  const existing = db
    .prepare("SELECT * FROM quiz_attempts WHERE quiz_id = ? AND user_id = ? AND attempt_status = 'in_progress' ORDER BY id DESC LIMIT 1")
    .get(quizId, userId) as Record<string, unknown> | undefined;

  if (existing && !req.body?.restart) {
    res.json({
      attempt: {
        ...existing,
        draftAnswers: parseJsonSafe<Record<string, string>>(existing.draft_answers_json, {}),
      },
    });
    return;
  }

  if (existing && req.body?.restart) {
    db.prepare('DELETE FROM quiz_attempts WHERE id = ?').run(Number(existing.id));
  }

  const ins = db
    .prepare(`
      INSERT INTO quiz_attempts (
        quiz_id, user_id, score, total_questions, percentage, attempt_status, quiz_mode, draft_answers_json, started_at
      ) VALUES (?, ?, 0, ?, 0, 'in_progress', ?, '{}', datetime('now'))
    `)
    .run(quizId, userId, Number(quiz.question_count || 0), quizMode);

  const attempt = db.prepare('SELECT * FROM quiz_attempts WHERE id = ?').get(Number(ins.lastInsertRowid)) as Record<string, unknown>;
  res.status(201).json({
    attempt: {
      ...attempt,
      draftAnswers: {},
    },
  });
});

quizRouter.patch('/quiz-attempts/:id/draft', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const attemptId = Number(req.params.id);
  const existing = db
    .prepare("SELECT id FROM quiz_attempts WHERE id = ? AND user_id = ? AND attempt_status = 'in_progress'")
    .get(attemptId, userId);

  if (!existing) {
    res.status(404).json({ error: 'Active attempt not found.', errorAr: 'المحاولة النشطة غير موجودة.' });
    return;
  }

  const draftAnswers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
  const elapsedSeconds = Math.max(0, Number(req.body?.elapsedSeconds || 0));

  db.prepare(`
    UPDATE quiz_attempts
    SET draft_answers_json = ?, completion_duration_seconds = ?
    WHERE id = ? AND user_id = ?
  `).run(JSON.stringify(draftAnswers), elapsedSeconds, attemptId, userId);

  res.json({ ok: true });
});

// Immediate Feedback in Practice Mode only
quizRouter.post('/quiz-attempts/:id/check-question', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const attemptId = Number(req.params.id);
    const questionId = Number(req.body?.questionId);
    const studentAnswer = sanitizeText(req.body?.answer, 1000);
    const language = getLang(req.body?.language, userId);

    const attempt = db
      .prepare("SELECT * FROM quiz_attempts WHERE id = ? AND user_id = ? AND attempt_status = 'in_progress'")
      .get(attemptId, userId) as Record<string, unknown> | undefined;

    if (!attempt) {
      res.status(404).json({ error: 'Active practice attempt not found.', errorAr: 'جلسة التدريب النشطة غير موجودة.' });
      return;
    }

    if (attempt.quiz_mode !== 'practice') {
      res.status(403).json({
        error: 'Immediate answer check is only available in Practice Mode.',
        errorAr: 'التصحيح الفوري متاح فقط في وضع التدريب (Practice Mode).',
      });
      return;
    }

    const q = db
      .prepare(`
        SELECT qq.*, m.title as material_title, m.original_name as material_original_name
        FROM quiz_questions qq
        LEFT JOIN materials m ON m.id = qq.source_material_id
        WHERE qq.id = ? AND qq.quiz_id = ?
      `)
      .get(questionId, Number(attempt.quiz_id)) as Record<string, unknown> | undefined;

    if (!q) {
      res.status(404).json({ error: 'Question not found.', errorAr: 'السؤال غير موجود.' });
      return;
    }

    const correctAns = String(q.correct_answer || '').trim();
    let isCorrect = false;
    let feedback = '';

    if (q.question_type === 'short') {
      const { gradeShortAnswersSemanticWithAI } = await import('./quizAiService.ts');
      const map = await gradeShortAnswersSemanticWithAI(
        [{ questionId, prompt: String(q.prompt), expectedAnswer: correctAns, studentAnswer }],
        language
      );
      const graded = map.get(questionId);
      isCorrect = graded?.isCorrect || false;
      feedback = graded?.feedback || '';
    } else {
      isCorrect = studentAnswer.toLowerCase() === correctAns.toLowerCase();
      if (!isCorrect) {
        const incMap = parseJsonSafe<Record<string, string>>(q.incorrect_explanations_json, {});
        feedback = incMap[studentAnswer] || '';
      }
    }

    res.json({
      isCorrect,
      correctAnswer: correctAns,
      explanation: String(q.explanation || ''),
      incorrectReason: feedback,
      sourceMaterialId: q.source_material_id ? Number(q.source_material_id) : null,
      materialTitle: q.material_original_name || q.material_title || null,
      sourcePage: q.source_page ? Number(q.source_page) : null,
      sourceSection: String(q.source_section || ''),
      sourceOrigin: String(q.source_origin || 'general_knowledge'),
    });
  } catch (err) {
    handleError(res, err);
  }
}));

quizRouter.post('/quizzes/:id/submit', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const quizId = Number(req.params.id);
    const answers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
    const attemptId = req.body?.attemptId ? Number(req.body.attemptId) : null;
    const durationSeconds = Math.max(0, Number(req.body?.durationSeconds || 0));
    const quizMode = req.body?.quizMode === 'practice' ? 'practice' : 'assessment';
    const language = getLang(req.body?.language, userId);

    const result = await submitQuizAttemptWorkflow(userId, quizId, answers, language, {
      attemptId,
      durationSeconds,
      quizMode,
    });
    if (!result.ok) {
      res.status(400).json({ error: result.errorEn, errorAr: result.errorAr });
      return;
    }
    res.json({ ...result, snapshot: getDashboardSnapshot(userId) });
  } catch (err) {
    handleError(res, err);
  }
}));

quizRouter.get('/quiz-attempts/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const attemptId = Number(req.params.id);
  const attemptRow = db
    .prepare(`
      SELECT qa.*, q.title as quiz_title, q.subject_id, q.material_id, q.source_type, q.source_reference,
             q.lesson_title, q.difficulty, s.name as subject_name, s.name_ar as subject_name_ar
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE qa.id = ? AND qa.user_id = ?
    `)
    .get(attemptId, userId) as Record<string, unknown> | undefined;

  if (!attemptRow) {
    res.status(404).json({ error: 'Attempt not found.', errorAr: 'النتيجة غير موجودة.' });
    return;
  }

  const detailsRows = db
    .prepare(`
      SELECT qans.question_id, qans.user_answer, qans.is_correct, qans.grading_feedback,
             qq.prompt, qq.options_json, qq.correct_answer, qq.explanation, qq.incorrect_explanations_json,
             qq.difficulty, qq.learning_objective, qq.topic_tag, qq.question_type,
             qq.source_material_id, qq.source_version, qq.source_page, qq.source_section,
             qq.source_excerpt, qq.source_origin,
             m.title as material_title, m.original_name as material_original_name
      FROM quiz_answers qans
      JOIN quiz_questions qq ON qq.id = qans.question_id
      LEFT JOIN materials m ON m.id = qq.source_material_id
      WHERE qans.attempt_id = ?
      ORDER BY qq.order_index ASC
    `)
    .all(attemptId) as Array<Record<string, unknown>>;

  const topicMap: Record<string, { topic: string; correct: number; total: number }> = {};
  const details = detailsRows.map((d) => {
    const topic = String(d.topic_tag || 'General');
    if (!topicMap[topic]) topicMap[topic] = { topic, correct: 0, total: 0 };
    topicMap[topic].total += 1;
    if (d.is_correct) topicMap[topic].correct += 1;

    const incMap = parseJsonSafe<Record<string, string>>(d.incorrect_explanations_json, {});
    const userAns = String(d.user_answer || '');
    const incorrectReason = !d.is_correct ? String(d.grading_feedback || incMap[userAns] || '') : '';

    return {
      ...d,
      incorrectReason,
      materialName: d.material_original_name || d.material_title || null,
    };
  });

  const topicBreakdown = Object.values(topicMap).map((t) => ({
    ...t,
    percentage: Math.round((t.correct / Math.max(1, t.total)) * 100),
  }));

  res.json({
    attempt: {
      ...attemptRow,
      weakTopics: parseJsonSafe<string[]>(attemptRow.weak_topics_json, []),
      strongTopics: parseJsonSafe<string[]>(attemptRow.strong_topics_json, []),
      recommendations: parseJsonSafe<string[]>(attemptRow.recommendations_json, []),
    },
    details,
    topicBreakdown,
  });
});

// =========================================================================
// 4. ANALYTICS HELPER FOR MY REPORTS
// =========================================================================
export function getQuizAnalytics(userId: number) {
  const attempts = db
    .prepare(`
      SELECT qa.id, qa.quiz_id, qa.percentage, qa.score, qa.total_questions, qa.completion_duration_seconds,
             qa.completed_at, q.title, q.difficulty, q.source_type, s.name as subject_name, s.name_ar as subject_name_ar
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      WHERE qa.user_id = ? AND COALESCE(qa.attempt_status, 'completed') = 'completed'
      ORDER BY qa.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const objectives = db
    .prepare(`
      SELECT qp.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM quiz_performance qp
      LEFT JOIN subjects s ON s.id = qp.subject_id
      WHERE qp.user_id = ?
      ORDER BY qp.accuracy ASC, qp.attempts_count DESC
      LIMIT 12
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const diffMap: Record<string, { difficulty: string; count: number; sumPct: number }> = {};
  for (const a of attempts) {
    const diff = String(a.difficulty || 'medium');
    if (!diffMap[diff]) diffMap[diff] = { difficulty: diff, count: 0, sumPct: 0 };
    diffMap[diff].count += 1;
    diffMap[diff].sumPct += Number(a.percentage || 0);
  }

  return {
    totalAttempts: attempts.length,
    averageScore:
      attempts.length > 0
        ? Math.round(attempts.reduce((s, a) => s + Number(a.percentage || 0), 0) / attempts.length)
        : 0,
    byDifficulty: Object.values(diffMap).map((d) => ({
      difficulty: d.difficulty,
      attempts: d.count,
      avgPercentage: Math.round(d.sumPct / Math.max(1, d.count)),
    })),
    objectives,
    recentAttempts: attempts.slice(0, 8),
  };
}
