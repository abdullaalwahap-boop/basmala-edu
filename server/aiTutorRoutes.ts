import express from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import { awardPoints, completeTaskWorkflow, createNotification, getDashboardSnapshot, recalculateStudentState, todayIso } from './engine.ts';
import { isAiConfigured, sendAiRouteError } from './ai.ts';
import {
  evaluateFocusRecallWithAI,
  generateLessonSummaryWithAI,
  generateTutorActionWithAI,
  locateLessonInMaterialsWithAI,
  organizeLessonPartsWithAI,
  searchVerifiedEducationalVideos,
  verifyQuickCheckAnswerWithAI,
} from './aiTutorAi.ts';
import type { QuickCheckQuestion, StudySessionPart } from './aiTutorAi.ts';
import { logMaterialActivity } from './materialsService.ts';
import { createOrGetAutoQuizForSession } from './quizRoutes.ts';
import { sanitizeText } from './validation.ts';
import {
  detectAndPersistPreferencesFromMessage,
  getStudentAiPreferences,
  saveStudentAiPreferences,
} from './aiPreferences.ts';

export const aiTutorRouter = express.Router();

function handleError(res: Response, err: unknown) {
  sendAiRouteError(res, err);
}

function getLang(reqLang: unknown, userId: number): 'en' | 'ar' {
  if (reqLang === 'en' || reqLang === 'ar') return reqLang;
  const row = db.prepare('SELECT preferred_language FROM student_profiles WHERE user_id = ?').get(userId) as
    | { preferred_language: string }
    | undefined;
  return row?.preferred_language === 'en' ? 'en' : 'ar';
}

function getStudentTrackContext(userId: number, language: 'en' | 'ar'): string {
  const row = db
    .prepare(
      `SELECT sp.specialty, sp.day_mode, sp.thanawiya_stream, es.code as system_code, es.name_ar as sys_ar, es.name_en as sys_en,
              g.name_ar as grade_ar, g.name_en as grade_en
       FROM student_profiles sp
       LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
       LEFT JOIN grades g ON g.id = sp.grade_id
       WHERE sp.user_id = ?`
    )
    .get(userId) as
    | {
        specialty?: string;
        day_mode?: string;
        thanawiya_stream?: string;
        system_code?: string;
        sys_ar?: string;
        sys_en?: string;
        grade_ar?: string;
        grade_en?: string;
      }
    | undefined;
  if (!row) return '';
  return [
    language === 'ar' ? row.sys_ar : row.sys_en,
    language === 'ar' ? row.grade_ar : row.grade_en,
    row.system_code === 'applied_tech' && row.specialty ? `Specialty=${row.specialty} (${row.day_mode || 'school_day'})` : '',
    row.system_code === 'thanawiya' && row.thanawiya_stream ? `Stream=${row.thanawiya_stream}` : '',
  ]
    .filter(Boolean)
    .join(' | ');
}

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function loadMaterialChunks(materialId: number, userId: number, selectedPages?: number[]) {
  const allChunks = db
    .prepare('SELECT chunk_index, page_number, content FROM material_chunks WHERE material_id = ? AND user_id = ? ORDER BY page_number ASC, chunk_index ASC')
    .all(materialId, userId) as Array<{ chunk_index: number; page_number: number; content: string }>;

  if (allChunks.length === 0) {
    const mat = db
      .prepare('SELECT raw_text, summary FROM materials WHERE id = ? AND user_id = ? AND COALESCE(is_deleted, 0) = 0')
      .get(materialId, userId) as { raw_text?: string; summary?: string } | undefined;
    const text = (mat?.raw_text || mat?.summary || '').trim();
    if (!text) return [];
    return [{ chunk_index: 0, page_number: 1, pageNumber: 1, content: text }];
  }

  const mapped = allChunks.map((c) => ({
    ...c,
    pageNumber: Number(c.page_number || 1),
  }));

  if (selectedPages && selectedPages.length > 0) {
    const pageSet = new Set(selectedPages);
    const filtered = mapped.filter((c) => pageSet.has(c.pageNumber));
    if (filtered.length > 0) return filtered;
  }
  return mapped;
}

function serializeSessionRow(row: Record<string, unknown> | undefined) {
  if (!row) return null;
  return {
    ...row,
    parts: parseJsonSafe<StudySessionPart[]>(row.parts_json, []),
    selectedPages: parseJsonSafe<number[]>(row.selected_pages_json, []),
    completedParts: parseJsonSafe<number[]>(row.completed_parts_json, []),
    weakConcepts: parseJsonSafe<string[]>(row.weak_concepts_json, []),
    masteredConcepts: parseJsonSafe<string[]>(row.mastered_concepts_json, []),
  };
}

function serializeSummaryRow(row: Record<string, unknown> | undefined) {
  if (!row) return null;
  return {
    ...row,
    definitions: parseJsonSafe(row.definitions_json, []),
    mainIdeas: parseJsonSafe(row.main_ideas_json, []),
    formulas: parseJsonSafe(row.formulas_json, []),
    examples: parseJsonSafe(row.examples_json, []),
    relationships: parseJsonSafe(row.relationships_json, []),
    struggledPoints: parseJsonSafe(row.struggled_points_json, []),
  };
}

function serializeFocusRow(row: Record<string, unknown> | undefined) {
  if (!row) return null;
  return {
    ...row,
    weakPoints: parseJsonSafe<string[]>(row.weak_points_json, []),
    missedQuestions: parseJsonSafe<Array<{ prompt: string; userAnswer: string; correctAnswer: string; concept: string }>>(
      row.missed_questions_json,
      []
    ),
    recallItems: parseJsonSafe<
      Array<{
        id: string;
        concept: string;
        prompt: string;
        hiddenAnswer: string;
        options: string[];
        explanation: string;
        sourcePages: string;
        attempts?: number;
        mastered?: boolean;
        needsRepeat?: boolean;
      }>
    >(row.recall_items_json, []),
  };
}

// =========================================================================
// 1. AI ASSISTANT DASHBOARD (TODAY'S PLAN + CONTINUE + MATERIALS + SAVED SUMMARIES)
// =========================================================================
aiTutorRouter.get('/ai-tutor/dashboard', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const today = todayIso();
  const now = new Date();

  const todayTasks = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color, s.icon as subject_icon,
             m.title as material_title, u.title as unit_title
      FROM tasks t
      LEFT JOIN subjects s ON s.id = t.subject_id
      LEFT JOIN materials m ON m.id = t.material_id
      LEFT JOIN material_units u ON u.id = t.unit_id
      WHERE t.user_id = ? AND t.scheduled_date = ? AND t.task_type != 'break'
      ORDER BY CASE WHEN t.status = 'completed' THEN 1 ELSE 0 END ASC, t.start_time ASC, t.id ASC
    `)
    .all(userId, today);

  const subjects = db
    .prepare(`
      SELECT s.*,
             (SELECT COUNT(*) FROM materials m WHERE m.subject_id = s.id AND m.user_id = s.user_id AND COALESCE(m.is_deleted, 0) = 0) as files_count,
             (SELECT COUNT(*) FROM material_units u WHERE u.subject_id = s.id AND u.user_id = s.user_id) as units_count
      FROM subjects s
      WHERE s.user_id = ? AND COALESCE(s.is_archived, 0) = 0
      ORDER BY s.id ASC
    `)
    .all(userId);

  const recentSessionsRaw = db
    .prepare(`
      SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name, m.content_category
      FROM ai_study_sessions a
      LEFT JOIN subjects s ON s.id = a.subject_id
      LEFT JOIN materials m ON m.id = a.material_id
      WHERE a.user_id = ?
      ORDER BY CASE WHEN a.status = 'active' THEN 0 ELSE 1 END ASC, a.updated_at DESC, a.id DESC
      LIMIT 12
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const savedSummariesRaw = db
    .prepare(`
      SELECT ls.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title
      FROM lesson_summaries ls
      LEFT JOIN subjects s ON s.id = ls.subject_id
      LEFT JOIN materials m ON m.id = ls.material_id
      WHERE ls.user_id = ?
      ORDER BY ls.id DESC
      LIMIT 15
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const savedNotes = db
    .prepare(`
      SELECT n.*, s.name as subject_name, s.name_ar as subject_name_ar, m.title as material_title
      FROM notes n
      LEFT JOIN subjects s ON s.id = n.subject_id
      LEFT JOIN materials m ON m.id = n.material_id
      WHERE n.user_id = ?
      ORDER BY n.id DESC
      LIMIT 15
    `)
    .all(userId);

  res.json({
    today,
    weekdayEn: now.toLocaleDateString('en-US', { weekday: 'long' }),
    weekdayAr: now.toLocaleDateString('ar-EG', { weekday: 'long' }),
    formattedDateEn: now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    formattedDateAr: now.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' }),
    todayTasks,
    subjects,
    recentSessions: recentSessionsRaw.map((r) => serializeSessionRow(r)),
    savedSummaries: savedSummariesRaw.map((s) => serializeSummaryRow(s)),
    savedNotes,
    aiPreferences: getStudentAiPreferences(userId),
    aiConfigured: isAiConfigured(),
    aiVideoAvailable: process.env.ENABLE_AI_VIDEO === 'true',
  });
});

aiTutorRouter.get('/ai-tutor/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ preferences: getStudentAiPreferences(req.user!.id) });
});

aiTutorRouter.patch('/ai-tutor/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const preferences = saveStudentAiPreferences(userId, req.body || {});
  res.json({ ok: true, preferences });
});

// =========================================================================
// 2. SUBJECT LIBRARY & MATERIAL PREVIEW + LESSON LOCATOR
// =========================================================================
aiTutorRouter.get('/ai-tutor/subjects/:subjectId/materials', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = Number(req.params.subjectId);
  const subject = db
    .prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?')
    .get(subjectId, userId) as Record<string, unknown> | undefined;
  if (!subject) {
    res.status(404).json({ error: 'Subject not found.', errorAr: 'المادة غير موجودة.' });
    return;
  }

  const units = db
    .prepare('SELECT * FROM material_units WHERE subject_id = ? AND user_id = ? ORDER BY order_index ASC, id ASC')
    .all(subjectId, userId);

  const materials = db
    .prepare(`
      SELECT m.id, m.title, m.description, m.type, m.content_category, m.original_name, m.file_size, m.url,
             m.summary, m.unit_id, m.folder_id, m.current_version, m.status, m.created_at,
             u.title as unit_title,
             (SELECT COUNT(DISTINCT page_number) FROM material_chunks mc WHERE mc.material_id = m.id) as pages_count
      FROM materials m
      LEFT JOIN material_units u ON u.id = m.unit_id
      WHERE m.subject_id = ? AND m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0
      ORDER BY m.id DESC
    `)
    .all(subjectId, userId);

  res.json({ subject, units, materials });
});

aiTutorRouter.get('/ai-tutor/materials/:materialId/preview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const materialId = Number(req.params.materialId);
  const material = db
    .prepare(`
      SELECT m.*, s.name as subject_name, s.name_ar as subject_name_ar, u.title as unit_title
      FROM materials m
      LEFT JOIN subjects s ON s.id = m.subject_id
      LEFT JOIN material_units u ON u.id = m.unit_id
      WHERE m.id = ? AND m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0
    `)
    .get(materialId, userId) as Record<string, unknown> | undefined;

  if (!material) {
    res.status(404).json({ error: 'Material not found.', errorAr: 'الملف غير موجود.' });
    return;
  }

  const chunks = loadMaterialChunks(materialId, userId);
  const pages = Array.from(new Set(chunks.map((c) => Number(c.page_number || 1)))).sort((a, b) => a - b);

  res.json({
    material,
    chunks: chunks.map((c) => ({
      chunk_index: c.chunk_index,
      page_number: c.page_number,
      content: c.content,
    })),
    pages,
  });
});

aiTutorRouter.post('/ai-tutor/locate-lesson', requireAuth, rateLimit('ai', 25, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const query = sanitizeText(req.body?.query, 300);
    const language = getLang(req.body?.language, userId);
    if (!query) {
      res.status(400).json({ error: 'Enter the lesson name or chapter you want to study.', errorAr: 'اكتب اسم الدرس أو الفصل اللي عايز تذاكره.' });
      return;
    }

    let subjectName = 'General Study';
    if (subjectId) {
      const subj = db.prepare('SELECT name, name_ar FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId) as
        | { name: string; name_ar: string }
        | undefined;
      if (!subj) {
        res.status(403).json({ error: 'Subject not found.', errorAr: 'المادة غير موجودة.' });
        return;
      }
      subjectName = language === 'ar' ? subj.name_ar || subj.name : subj.name;
    }

    const mats = db
      .prepare(`
        SELECT m.id, m.title, m.summary, u.title as unit_title
        FROM materials m
        LEFT JOIN material_units u ON u.id = m.unit_id
        WHERE m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0 ${subjectId ? 'AND m.subject_id = ?' : ''}
        ORDER BY m.id DESC LIMIT 12
      `)
      .all(...(subjectId ? [userId, subjectId] : [userId])) as Array<{
      id: number;
      title: string;
      summary: string;
      unit_title?: string;
    }>;

    const candidates = mats.map((m) => {
      const chunks = loadMaterialChunks(m.id, userId);
      return {
        materialId: m.id,
        title: m.title,
        unitTitle: m.unit_title,
        summary: m.summary,
        chunks: chunks.map((c) => ({ pageNumber: Number(c.page_number || 1), preview: c.content })),
      };
    });

    const result = await locateLessonInMaterialsWithAI({ query, subjectName, candidates, language });
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
}));

// =========================================================================
// 3. CREATE & MANAGE INTERACTIVE STUDY SESSIONS
// =========================================================================
aiTutorRouter.post('/ai-tutor/sessions', requireAuth, rateLimit('ai', 20, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const materialId = Number(req.body?.materialId);
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const taskId = req.body?.taskId ? Number(req.body.taskId) : null;
    const unitId = req.body?.unitId ? Number(req.body.unitId) : null;
    const studyMode = sanitizeText(req.body?.studyMode, 30) || 'explain';
    const selectedPages = Array.isArray(req.body?.selectedPages)
      ? req.body.selectedPages.map((n: unknown) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0)
      : [];
    const language = getLang(req.body?.language, userId);

    const material = db
      .prepare(`
        SELECT m.*, s.id as resolved_subject_id, s.name as subject_name, s.name_ar as subject_name_ar
        FROM materials m
        LEFT JOIN subjects s ON s.id = m.subject_id
        WHERE m.id = ? AND m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0
      `)
      .get(materialId, userId) as Record<string, unknown> | undefined;

    if (!material) {
      res.status(404).json({ error: 'Selected material not found.', errorAr: 'الملف المختار غير موجود.' });
      return;
    }

    const materialSubjectId = material.resolved_subject_id ? Number(material.resolved_subject_id) : null;
    if (subjectId && materialSubjectId && subjectId !== materialSubjectId) {
      res.status(400).json({
        error: 'Selected material belongs to a different subject.',
        errorAr: 'الملف المختار تابع لمادة أخرى. اختر ملفاً من نفس المادة.',
      });
      return;
    }

    const resolvedSubjectId = materialSubjectId || subjectId;
    const subjectName =
      language === 'ar'
        ? String(material.subject_name_ar || material.subject_name || 'الدراسة')
        : String(material.subject_name || 'Study');
    const lessonTitle = sanitizeText(req.body?.lessonTitle, 160) || String(material.title);

    const chunks = loadMaterialChunks(materialId, userId, selectedPages);
    if (String(material.status || 'ready') === 'failed' || chunks.length === 0) {
      res.status(422).json({
        code: 'MATERIAL_UNREADABLE',
        error:
          String(material.processing_error || '') ||
          'This material has no readable extracted text yet. Reprocess the file or upload text/a clearer version.',
        errorAr:
          'هذا الملف لا يحتوي على نص مقروء بعد (أو تعذّر استخراجه). أعد معالجة الملف من موادي الدراسية أو ارفع نسخة أوضح.',
      });
      return;
    }

    const profile = db.prepare('SELECT study_style FROM student_profiles WHERE user_id = ?').get(userId) as
      | { study_style?: string }
      | undefined;
    const aiPreferences = getStudentAiPreferences(userId);

    const organized = await organizeLessonPartsWithAI({
      subjectName,
      lessonTitle,
      materialTitle: String(material.title),
      chunks,
      language,
      studyStyle: profile?.study_style,
      trackContext: getStudentTrackContext(userId, language),
      aiPreferences,
    });

    const insertRes = db
      .prepare(`
        INSERT INTO ai_study_sessions (
          user_id, subject_id, task_id, material_id, unit_id, lesson_title, selected_pages_json,
          study_mode, status, stage, current_part_index, total_parts, parts_json, completed_parts_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', 'explain', 0, ?, ?, '[]')
      `)
      .run(
        userId,
        resolvedSubjectId,
        taskId,
        materialId,
        unitId || (material.unit_id ? Number(material.unit_id) : null),
        lessonTitle,
        JSON.stringify(selectedPages),
        studyMode,
        organized.parts.length,
        JSON.stringify(organized.parts)
      );

    const sessionId = Number(insertRes.lastInsertRowid);
    if (organized.parts[0]) {
      db.prepare(`
        INSERT INTO ai_session_interactions (session_id, user_id, part_index, interaction_type, prompt, response_text, source_pages)
        VALUES (?, ?, 0, 'explanation', ?, ?, ?)
      `).run(sessionId, userId, organized.parts[0].title, organized.parts[0].explanation, organized.parts[0].sourcePages);
    }

    if (taskId) {
      db.prepare("UPDATE tasks SET status = 'in_progress' WHERE id = ? AND user_id = ? AND status = 'pending'").run(taskId, userId);
    }
    logMaterialActivity(userId, materialId, resolvedSubjectId, 'opened_in_ai_tutor', lessonTitle);

    const fullRow = db
      .prepare(`
        SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
               m.title as material_title, m.original_name as material_original_name, m.content_category
        FROM ai_study_sessions a
        LEFT JOIN subjects s ON s.id = a.subject_id
        LEFT JOIN materials m ON m.id = a.material_id
        WHERE a.id = ?
      `)
      .get(sessionId) as Record<string, unknown>;

    res.status(201).json({
      session: serializeSessionRow(fullRow),
      interactions: db
        .prepare('SELECT * FROM ai_session_interactions WHERE session_id = ? ORDER BY id ASC')
        .all(sessionId),
      snapshot: getDashboardSnapshot(userId),
    });
  } catch (err) {
    handleError(res, err);
  }
}));

aiTutorRouter.get('/ai-tutor/sessions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const sessionId = Number(req.params.id);
  const row = db
    .prepare(`
      SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name, m.content_category
      FROM ai_study_sessions a
      LEFT JOIN subjects s ON s.id = a.subject_id
      LEFT JOIN materials m ON m.id = a.material_id
      WHERE a.id = ? AND a.user_id = ?
    `)
    .get(sessionId, userId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Study session not found.', errorAr: 'جلسة المذاكرة غير موجودة.' });
    return;
  }

  const interactions = db
    .prepare('SELECT * FROM ai_session_interactions WHERE session_id = ? AND user_id = ? ORDER BY id ASC')
    .all(sessionId, userId);

  const summaryRow = row.summary_id
    ? (db.prepare('SELECT * FROM lesson_summaries WHERE id = ? AND user_id = ?').get(Number(row.summary_id), userId) as
        | Record<string, unknown>
        | undefined)
    : undefined;

  const focusRow = row.focus_session_id
    ? (db.prepare('SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?').get(Number(row.focus_session_id), userId) as
        | Record<string, unknown>
        | undefined)
    : undefined;

  const autoQuizRow = row.quiz_id
    ? (db
        .prepare(`
          SELECT q.*, s.name as subject_name, s.name_ar as subject_name_ar
          FROM quizzes q
          LEFT JOIN subjects s ON s.id = q.subject_id
          WHERE q.id = ? AND q.user_id = ?
        `)
        .get(Number(row.quiz_id), userId) as Record<string, unknown> | undefined)
    : undefined;

  res.json({
    session: serializeSessionRow(row),
    interactions,
    summary: serializeSummaryRow(summaryRow),
    focusSession: serializeFocusRow(focusRow),
    autoQuiz: autoQuizRow || null,
  });
});

aiTutorRouter.patch('/ai-tutor/sessions/:id/progress', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const sessionId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM ai_study_sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, userId) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Session not found.', errorAr: 'الجلسة غير موجودة.' });
    return;
  }

  const parts = parseJsonSafe<StudySessionPart[]>(existing.parts_json, []);
  const completedParts = new Set<number>(parseJsonSafe<number[]>(existing.completed_parts_json, []));

  const nextPart =
    req.body?.currentPartIndex !== undefined
      ? Math.max(0, Math.min(Math.max(0, parts.length - 1), Number(req.body.currentPartIndex)))
      : Number(existing.current_part_index || 0);

  if (req.body?.markPartCompleted !== undefined) {
    completedParts.add(Number(req.body.markPartCompleted));
  }

  const stage = ['explain', 'practice', 'review', 'summary'].includes(String(req.body?.stage))
    ? String(req.body.stage)
    : String(existing.stage || 'explain');

  const studyMode = ['explain', 'summarize', 'test', 'video', 'flashcards', 'solve'].includes(String(req.body?.studyMode))
    ? String(req.body.studyMode)
    : String(existing.study_mode || 'explain');

  const elapsedSeconds =
    req.body?.elapsedSeconds !== undefined
      ? Math.max(Number(existing.elapsed_seconds || 0), Number(req.body.elapsedSeconds))
      : Number(existing.elapsed_seconds || 0);

  db.prepare(`
    UPDATE ai_study_sessions
    SET current_part_index = ?, completed_parts_json = ?, stage = ?, study_mode = ?, elapsed_seconds = ?, updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).run(nextPart, JSON.stringify(Array.from(completedParts).sort((a, b) => a - b)), stage, studyMode, elapsedSeconds, sessionId, userId);

  const updated = db
    .prepare(`
      SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title, m.original_name as material_original_name, m.content_category
      FROM ai_study_sessions a
      LEFT JOIN subjects s ON s.id = a.subject_id
      LEFT JOIN materials m ON m.id = a.material_id
      WHERE a.id = ?
    `)
    .get(sessionId) as Record<string, unknown>;

  res.json({ session: serializeSessionRow(updated) });
});

// =========================================================================
// 4. INTERACTIVE STUDENT CONTROLS + QUICK UNDERSTANDING CHECKS
// =========================================================================
aiTutorRouter.post('/ai-tutor/sessions/:id/interact', requireAuth, rateLimit('ai', 30, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const sessionId = Number(req.params.id);
    const sessionRow = db
      .prepare(`
        SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar
        FROM ai_study_sessions a
        LEFT JOIN subjects s ON s.id = a.subject_id
        WHERE a.id = ? AND a.user_id = ?
      `)
      .get(sessionId, userId) as Record<string, unknown> | undefined;

    if (!sessionRow) {
      res.status(404).json({ error: 'Session not found.', errorAr: 'الجلسة غير موجودة.' });
      return;
    }

    const action = String(req.body?.action || 'qa') as
      | 'reexplain'
      | 'simplify'
      | 'example'
      | 'qa'
      | 'quick_check'
      | 'flashcards'
      | 'solve';

    if (!['reexplain', 'simplify', 'example', 'qa', 'quick_check', 'flashcards', 'solve'].includes(action)) {
      res.status(400).json({ error: 'Invalid tutor action.', errorAr: 'إجراء غير صالح.' });
      return;
    }

    const language = getLang(req.body?.language, userId);
    const userPrompt = sanitizeText(req.body?.prompt, 2000);
    if ((action === 'qa' || action === 'solve') && !userPrompt) {
      res.status(400).json({ error: 'Please write your question or problem first.', errorAr: 'اكتب سؤالك أو المسألة الأول.' });
      return;
    }

    const parts = parseJsonSafe<StudySessionPart[]>(sessionRow.parts_json, []);
    const partIndex =
      req.body?.partIndex !== undefined
        ? Math.max(0, Math.min(Math.max(0, parts.length - 1), Number(req.body.partIndex)))
        : Number(sessionRow.current_part_index || 0);
    const currentPart = parts[partIndex] || {
      partIndex: 0,
      title: String(sessionRow.lesson_title),
      explanation: '',
      keyPoints: [],
      formulas: [],
      example: '',
      sourcePages: '1',
      supplementaryNote: '',
    };

    const selectedPages = parseJsonSafe<number[]>(sessionRow.selected_pages_json, []);
    const chunks = sessionRow.material_id
      ? loadMaterialChunks(Number(sessionRow.material_id), userId, selectedPages)
      : [];

    const prevInteractions = db
      .prepare('SELECT response_text FROM ai_session_interactions WHERE session_id = ? AND part_index = ? ORDER BY id DESC LIMIT 4')
      .all(sessionId, partIndex) as Array<{ response_text: string }>;

    const subjectName =
      language === 'ar'
        ? String(sessionRow.subject_name_ar || sessionRow.subject_name || 'المادة')
        : String(sessionRow.subject_name || 'Subject');

    const { preferences: aiPreferences } = userPrompt
      ? detectAndPersistPreferencesFromMessage(userId, userPrompt)
      : { preferences: getStudentAiPreferences(userId) };

    const result = await generateTutorActionWithAI({
      action,
      subjectName,
      lessonTitle: String(sessionRow.lesson_title),
      currentPart,
      sourceChunks: chunks,
      userPrompt,
      previousResponses: prevInteractions.map((p) => p.response_text),
      language,
      trackContext: getStudentTrackContext(userId, language),
      aiPreferences,
    });

    const qJson = result.question
      ? JSON.stringify(result.question)
      : result.flashcards
        ? JSON.stringify({ flashcards: result.flashcards })
        : null;

    const ins = db
      .prepare(`
        INSERT INTO ai_session_interactions (session_id, user_id, part_index, interaction_type, prompt, response_text, question_json, concept_tag, source_pages)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        sessionId,
        userId,
        partIndex,
        action,
        userPrompt || action,
        result.responseText,
        qJson,
        result.question?.concept_tag || currentPart.title,
        result.sourcePages
      );

    db.prepare("UPDATE ai_study_sessions SET last_message_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(sessionId);

    const interaction = db.prepare('SELECT * FROM ai_session_interactions WHERE id = ?').get(Number(ins.lastInsertRowid));
    res.json({
      interaction,
      flashcards: result.flashcards || null,
      question: result.question || null,
      aiPreferences,
    });
  } catch (err) {
    handleError(res, err);
  }
}));

aiTutorRouter.post('/ai-tutor/sessions/:id/check-answer', requireAuth, rateLimit('ai', 35, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const sessionId = Number(req.params.id);
    const interactionId = Number(req.body?.interactionId);
    const studentAnswer = sanitizeText(req.body?.answer, 500);
    const language = getLang(req.body?.language, userId);

    if (!studentAnswer) {
      res.status(400).json({ error: 'Please select an answer.', errorAr: 'اختار إجابة الأول.' });
      return;
    }

    const sessionRow = db
      .prepare('SELECT * FROM ai_study_sessions WHERE id = ? AND user_id = ?')
      .get(sessionId, userId) as Record<string, unknown> | undefined;
    const interRow = db
      .prepare('SELECT * FROM ai_session_interactions WHERE id = ? AND session_id = ? AND user_id = ?')
      .get(interactionId, sessionId, userId) as Record<string, unknown> | undefined;

    if (!sessionRow || !interRow || !interRow.question_json) {
      res.status(404).json({ error: 'Question not found.', errorAr: 'السؤال غير موجود.' });
      return;
    }

    const question = parseJsonSafe<QuickCheckQuestion | null>(interRow.question_json, null);
    if (!question) {
      res.status(400).json({ error: 'Invalid question format.', errorAr: 'صيغة السؤال غير صالحة.' });
      return;
    }

    const parts = parseJsonSafe<StudySessionPart[]>(sessionRow.parts_json, []);
    const partIndex = Number(interRow.part_index || 0);
    const currentPart = parts[partIndex] || {
      partIndex,
      title: String(sessionRow.lesson_title),
      explanation: '',
      keyPoints: [],
      formulas: [],
      example: '',
      sourcePages: '1',
      supplementaryNote: '',
    };

    const selectedPages = parseJsonSafe<number[]>(sessionRow.selected_pages_json, []);
    const chunks = sessionRow.material_id
      ? loadMaterialChunks(Number(sessionRow.material_id), userId, selectedPages)
      : [];

    const verification = await verifyQuickCheckAnswerWithAI({
      question,
      studentAnswer,
      currentPart,
      sourceChunks: chunks,
      language,
      aiPreferences: getStudentAiPreferences(userId),
    });

    db.prepare('UPDATE ai_session_interactions SET student_answer = ?, is_correct = ? WHERE id = ?').run(
      studentAnswer,
      verification.isCorrect ? 1 : 0,
      interactionId
    );

    const weakConcepts = new Set<string>(parseJsonSafe<string[]>(sessionRow.weak_concepts_json, []));
    const masteredConcepts = new Set<string>(parseJsonSafe<string[]>(sessionRow.mastered_concepts_json, []));
    const completedParts = new Set<number>(parseJsonSafe<number[]>(sessionRow.completed_parts_json, []));
    const concept = question.concept_tag || currentPart.title;

    if (verification.isCorrect) {
      masteredConcepts.add(concept);
      weakConcepts.delete(concept);
      completedParts.add(partIndex);
    } else {
      weakConcepts.add(concept);
      masteredConcepts.delete(concept);
    }

    db.prepare(`
      UPDATE ai_study_sessions
      SET weak_concepts_json = ?, mastered_concepts_json = ?, completed_parts_json = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      JSON.stringify(Array.from(weakConcepts)),
      JSON.stringify(Array.from(masteredConcepts)),
      JSON.stringify(Array.from(completedParts).sort((a, b) => a - b)),
      sessionId
    );

    // Save adaptive follow-up question automatically when incorrect
    let followUpInteraction = null;
    if (!verification.isCorrect && verification.followUpQuestion) {
      const fIns = db
        .prepare(`
          INSERT INTO ai_session_interactions (session_id, user_id, part_index, interaction_type, prompt, response_text, question_json, concept_tag, source_pages)
          VALUES (?, ?, ?, 'quick_check', ?, ?, ?, ?, ?)
        `)
        .run(
          sessionId,
          userId,
          partIndex,
          'adaptive_followup',
          verification.followUpQuestion.prompt,
          JSON.stringify(verification.followUpQuestion),
          verification.followUpQuestion.concept_tag,
          currentPart.sourcePages
        );
      followUpInteraction = db.prepare('SELECT * FROM ai_session_interactions WHERE id = ?').get(Number(fIns.lastInsertRowid));
    }

    const updatedSession = db
      .prepare(`
        SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
               m.title as material_title, m.original_name as material_original_name, m.content_category
        FROM ai_study_sessions a
        LEFT JOIN subjects s ON s.id = a.subject_id
        LEFT JOIN materials m ON m.id = a.material_id
        WHERE a.id = ?
      `)
      .get(sessionId) as Record<string, unknown>;

    res.json({
      isCorrect: verification.isCorrect,
      feedbackText: verification.feedbackText,
      reExplanation: verification.reExplanation,
      followUpInteraction,
      session: serializeSessionRow(updatedSession),
    });
  } catch (err) {
    handleError(res, err);
  }
}));

// =========================================================================
// 5. SAVE NOTES + VIDEOS + FINISH LESSON SUMMARY + QUIZ EXPORT
// =========================================================================
aiTutorRouter.post('/ai-tutor/sessions/:id/notes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const sessionId = Number(req.params.id);
  const sessionRow = db
    .prepare('SELECT * FROM ai_study_sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, userId) as Record<string, unknown> | undefined;

  if (!sessionRow) {
    res.status(404).json({ error: 'Session not found.', errorAr: 'الجلسة غير موجودة.' });
    return;
  }

  const title = sanitizeText(req.body?.title, 160) || `${sessionRow.lesson_title} — ملاحظة`;
  const content = sanitizeText(req.body?.content, 10000);
  const pageNumber = req.body?.pageNumber ? Number(req.body.pageNumber) : 1;
  const highlightText = sanitizeText(req.body?.highlightText, 400);

  if (!content) {
    res.status(400).json({ error: 'Note content is required.', errorAr: 'اكتب محتوى الملاحظة الأول.' });
    return;
  }

  const info = db
    .prepare(`
      INSERT INTO notes (user_id, subject_id, material_id, unit_id, page_number, highlight_text, study_session_id, title, content)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      userId,
      sessionRow.subject_id || null,
      sessionRow.material_id || null,
      sessionRow.unit_id || null,
      pageNumber,
      highlightText,
      sessionId,
      title,
      content
    );

  const note = db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(info.lastInsertRowid));
  res.status(201).json({ note });
});

aiTutorRouter.get('/ai-tutor/videos', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const topic = sanitizeText(req.query.topic, 180);
    const subjectName = sanitizeText(req.query.subject, 100);
    const language = getLang(req.query.language, userId);

    if (!topic) {
      res.status(400).json({ error: 'Topic is required for video search.', errorAr: 'حدد الموضوع الأول.' });
      return;
    }

    const result = await searchVerifiedEducationalVideos({ topic, subjectName, language });
    res.json({
      ...result,
      aiVideoAvailable: process.env.ENABLE_AI_VIDEO === 'true',
    });
  } catch (err) {
    handleError(res, err);
  }
}));

async function generateAndStoreLessonSummary(userId: number, sessionId: number, language: 'en' | 'ar') {
  const sessionRow = db
    .prepare(`
      SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, m.title as material_title
      FROM ai_study_sessions a
      LEFT JOIN subjects s ON s.id = a.subject_id
      LEFT JOIN materials m ON m.id = a.material_id
      WHERE a.id = ? AND a.user_id = ?
    `)
    .get(sessionId, userId) as Record<string, unknown> | undefined;

  if (!sessionRow) {
    throw Object.assign(new Error('Study session not found'), { statusCode: 404, errorAr: 'جلسة المذاكرة غير موجودة.' });
  }

  // Return existing summary if already created for this session unless force=true
  if (sessionRow.summary_id) {
    const existingSum = db
      .prepare('SELECT * FROM lesson_summaries WHERE id = ? AND user_id = ?')
      .get(Number(sessionRow.summary_id), userId) as Record<string, unknown> | undefined;
    if (existingSum) {
      return { sessionRow, summaryRow: existingSum };
    }
  }

  const parts = parseJsonSafe<StudySessionPart[]>(sessionRow.parts_json, []);
  const weakConcepts = parseJsonSafe<string[]>(sessionRow.weak_concepts_json, []);
  const selectedPages = parseJsonSafe<number[]>(sessionRow.selected_pages_json, []);
  const chunks = sessionRow.material_id ? loadMaterialChunks(Number(sessionRow.material_id), userId, selectedPages) : [];

  const interactions = db
    .prepare('SELECT * FROM ai_session_interactions WHERE session_id = ? AND is_correct = 0 ORDER BY id ASC')
    .all(sessionId) as Array<Record<string, unknown>>;
  const missedQuestions = interactions
    .map((ir) => {
      const q = parseJsonSafe<QuickCheckQuestion | null>(ir.question_json, null);
      if (!q) return null;
      return {
        prompt: q.prompt,
        userAnswer: String(ir.student_answer || ''),
        correctAnswer: q.correct_answer,
        concept: q.concept_tag,
      };
    })
    .filter(Boolean) as Array<{ prompt: string; userAnswer: string; correctAnswer: string; concept: string }>;

  const subjectName =
    language === 'ar'
      ? String(sessionRow.subject_name_ar || sessionRow.subject_name || 'المادة')
      : String(sessionRow.subject_name || 'Subject');

  const summaryOut = await generateLessonSummaryWithAI({
    subjectName,
    lessonTitle: String(sessionRow.lesson_title),
    materialTitle: String(sessionRow.material_title || sessionRow.lesson_title),
    parts,
    sourceChunks: chunks,
    weakConcepts,
    missedQuestions,
    language,
    aiPreferences: getStudentAiPreferences(userId),
  });

  const sourcePagesLabel = selectedPages.length > 0
    ? selectedPages.join(', ')
    : Array.from(new Set(chunks.map((c) => c.page_number))).join(', ') || '1';

  const insSum = db
    .prepare(`
      INSERT INTO lesson_summaries (
        user_id, study_session_id, subject_id, material_id, unit_id, lesson_title, source_pages,
        overview, definitions_json, main_ideas_json, formulas_json, examples_json,
        relationships_json, struggled_points_json, supplementary_notes, full_markdown
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      userId,
      sessionId,
      sessionRow.subject_id || null,
      sessionRow.material_id || null,
      sessionRow.unit_id || null,
      String(sessionRow.lesson_title),
      sourcePagesLabel,
      summaryOut.overview,
      JSON.stringify(summaryOut.definitions),
      JSON.stringify(summaryOut.mainIdeas),
      JSON.stringify(summaryOut.formulas),
      JSON.stringify(summaryOut.examples),
      JSON.stringify(summaryOut.relationships),
      JSON.stringify(summaryOut.struggledPoints),
      summaryOut.supplementaryNotes,
      summaryOut.fullMarkdown
    );

  const summaryId = Number(insSum.lastInsertRowid);

  // Also pre-seed recallItems onto a hidden/meta field in lesson_summaries or create recall JSON cleanly
  db.prepare(`
    UPDATE ai_study_sessions
    SET status = 'completed', stage = 'summary', summary_id = ?, completed_at = COALESCE(completed_at, datetime('now')), updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).run(summaryId, sessionId, userId);

  // Update linked Study Plan task & award XP when finishing meaningful study session
  if (sessionRow.task_id) {
    const taskRow = db
      .prepare('SELECT id, status FROM tasks WHERE id = ? AND user_id = ?')
      .get(Number(sessionRow.task_id), userId) as { id: number; status: string } | undefined;
    if (taskRow && taskRow.status !== 'completed') {
      db.prepare("UPDATE tasks SET status = 'completed', completion_percent = 100, completed_at = datetime('now') WHERE id = ?").run(
        taskRow.id
      );
    }
  }

  db.prepare('INSERT INTO points (user_id, amount, source_type, reason_en, reason_ar) VALUES (?, 30, ?, ?, ?)').run(
    userId,
    'ai_tutor',
    `Completed AI study session: ${sessionRow.lesson_title}`,
    `أتممت جلسة مذاكرة مع المساعد الذكي: ${sessionRow.lesson_title}`
  );
  recalculateStudentState(userId);
  createNotification(
    userId,
    'ai',
    'Lesson Summary Ready',
    'ملخص الدرس جاهز',
    `Your summary for "${sessionRow.lesson_title}" is ready to review in Focus Mode.`,
    `ملخص درس "${sessionRow.lesson_title}" جاهز دلوقتي للمراجعة في Focus Mode.`,
    'mind-space'
  );

  const createdSummaryRow = db.prepare('SELECT * FROM lesson_summaries WHERE id = ?').get(summaryId) as Record<string, unknown>;
  return { sessionRow, summaryRow: createdSummaryRow, recallItems: summaryOut.recallItems, missedQuestions };
}

aiTutorRouter.post('/ai-tutor/sessions/:id/finish', requireAuth, rateLimit('ai', 15, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const sessionId = Number(req.params.id);
    const language = getLang(req.body?.language, userId);

    const { summaryRow } = await generateAndStoreLessonSummary(userId, sessionId, language);

    // Automatically generate or return existing quiz from this completed AI Assistant study session
    let autoQuizResult: {
      status: 'ready' | 'insufficient' | 'failed';
      alreadyExists?: boolean;
      quiz?: Record<string, unknown> | null;
      reason?: string;
    } = { status: 'failed' };

    try {
      autoQuizResult = await createOrGetAutoQuizForSession(userId, sessionId, language);
    } catch (quizErr) {
      autoQuizResult = {
        status: 'failed',
        reason: quizErr instanceof Error ? quizErr.message : 'Quiz generation failed',
      };
    }

    const updatedSession = db
      .prepare(`
        SELECT a.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
               m.title as material_title, m.original_name as material_original_name, m.content_category
        FROM ai_study_sessions a
        LEFT JOIN subjects s ON s.id = a.subject_id
        LEFT JOIN materials m ON m.id = a.material_id
        WHERE a.id = ?
      `)
      .get(sessionId) as Record<string, unknown>;

    res.json({
      session: serializeSessionRow(updatedSession),
      summary: serializeSummaryRow(summaryRow),
      autoQuiz: autoQuizResult.quiz || null,
      quizStatus: autoQuizResult.status,
      quizError: autoQuizResult.reason || null,
      snapshot: getDashboardSnapshot(userId),
    });
  } catch (err) {
    handleError(res, err);
  }
}));

aiTutorRouter.post('/ai-tutor/sessions/:id/create-quiz', requireAuth, rateLimit('ai', 15, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const sessionId = Number(req.params.id);
    const language = getLang(req.body?.language, userId);
    const forceRetry = Boolean(req.body?.forceRetry);

    const result = await createOrGetAutoQuizForSession(userId, sessionId, language, { forceRetry });
    if (result.status !== 'ready' || !result.quiz) {
      res.status(result.status === 'insufficient' ? 422 : 500).json({
        error: result.reason || 'Could not generate quiz for this session.',
        errorAr: result.reason || 'معرفناش نجهز كويز للجلسة دي دلوقتي، جرب تاني.',
        quizStatus: result.status,
      });
      return;
    }

    res.status(result.alreadyExists ? 200 : 201).json({
      quizId: Number(result.quiz.id),
      title: String(result.quiz.title || ''),
      quiz: result.quiz,
      alreadyExists: Boolean(result.alreadyExists),
    });
  } catch (err) {
    handleError(res, err);
  }
}));

// =========================================================================
// 6. CRITICAL FOCUS MODE BRIDGE (AI ASSISTANT -> EXISTING MIND SPACE / FOCUS MODE)
// =========================================================================
function buildRecallItemsFromSummary(summaryRow: Record<string, unknown>, missedQuestions: Array<{ prompt: string; userAnswer: string; correctAnswer: string; concept: string }>) {
  const definitions = parseJsonSafe<Array<{ term: string; definition: string; sourcePage: string }>>(summaryRow.definitions_json, []);
  const formulas = parseJsonSafe<Array<{ formula: string; meaning: string; sourcePage: string }>>(summaryRow.formulas_json, []);
  const mainIdeas = parseJsonSafe<Array<{ idea: string; sourcePage: string }>>(summaryRow.main_ideas_json, []);

  const items: Array<{
    id: string;
    concept: string;
    prompt: string;
    hiddenAnswer: string;
    options: string[];
    explanation: string;
    sourcePages: string;
    attempts: number;
    mastered: boolean;
    needsRepeat: boolean;
  }> = [];

  for (const mq of missedQuestions) {
    items.push({
      id: `missed-${items.length + 1}`,
      concept: mq.concept || 'نقطة تحتاج مراجعة',
      prompt: mq.prompt,
      hiddenAnswer: mq.correctAnswer,
      options: [],
      explanation: `سؤال سابق من جلسة المذاكرة — الإجابة الصحيحة: ${mq.correctAnswer}`,
      sourcePages: String(summaryRow.source_pages || '1'),
      attempts: 0,
      mastered: false,
      needsRepeat: true,
    });
  }

  for (const d of definitions.slice(0, 4)) {
    items.push({
      id: `def-${items.length + 1}`,
      concept: d.term,
      prompt: `اشرح أو استرجع المقصود بـ "${d.term}"؟`,
      hiddenAnswer: d.definition,
      options: [],
      explanation: `${d.term}: ${d.definition}`,
      sourcePages: d.sourcePage || '1',
      attempts: 0,
      mastered: false,
      needsRepeat: false,
    });
  }

  for (const f of formulas.slice(0, 3)) {
    items.push({
      id: `form-${items.length + 1}`,
      concept: f.formula,
      prompt: `اكتب أو وضح معنى القانون/القاعدة: ${f.meaning || f.formula}`,
      hiddenAnswer: f.formula,
      options: [],
      explanation: `${f.formula} — ${f.meaning}`,
      sourcePages: f.sourcePage || '1',
      attempts: 0,
      mastered: false,
      needsRepeat: false,
    });
  }

  if (items.length < 3) {
    for (const mi of mainIdeas.slice(0, 3)) {
      items.push({
        id: `idea-${items.length + 1}`,
        concept: 'فكرة رئيسية',
        prompt: 'لخّص أهم فكرة أساسية درستها في هذا الجزء:',
        hiddenAnswer: mi.idea,
        options: [],
        explanation: mi.idea,
        sourcePages: mi.sourcePage || '1',
        attempts: 0,
        mastered: false,
        needsRepeat: false,
      });
    }
  }

  return items;
}

aiTutorRouter.post('/ai-tutor/sessions/:id/prepare-focus', requireAuth, rateLimit('ai', 15, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const sessionId = Number(req.params.id);
    const language = getLang(req.body?.language, userId);

    const { sessionRow, summaryRow, recallItems: aiRecallItems, missedQuestions: aiMissed } =
      await generateAndStoreLessonSummary(userId, sessionId, language);

    // Reuse existing focus_session if already linked to this study session
    if (sessionRow.focus_session_id) {
      const existingFocus = db
        .prepare('SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?')
        .get(Number(sessionRow.focus_session_id), userId) as Record<string, unknown> | undefined;
      if (existingFocus) {
        res.json({
          focusSession: serializeFocusRow(existingFocus),
          summary: serializeSummaryRow(summaryRow),
          snapshot: getDashboardSnapshot(userId),
        });
        return;
      }
    }

    const missedRows = db
      .prepare('SELECT * FROM ai_session_interactions WHERE session_id = ? AND is_correct = 0 ORDER BY id ASC')
      .all(sessionId) as Array<Record<string, unknown>>;
    const missedQuestions =
      aiMissed ||
      (missedRows
        .map((ir) => {
          const q = parseJsonSafe<QuickCheckQuestion | null>(ir.question_json, null);
          if (!q) return null;
          return {
            prompt: q.prompt,
            userAnswer: String(ir.student_answer || ''),
            correctAnswer: q.correct_answer,
            concept: q.concept_tag,
          };
        })
        .filter(Boolean) as Array<{ prompt: string; userAnswer: string; correctAnswer: string; concept: string }>);

    const weakPoints = parseJsonSafe<string[]>(sessionRow.weak_concepts_json, []);
    const profile = db.prepare('SELECT mind_state FROM student_profiles WHERE user_id = ?').get(userId) as
      | { mind_state?: string }
      | undefined;

    const initialRecall =
      aiRecallItems && aiRecallItems.length > 0
        ? aiRecallItems.map((r) => ({ ...r, attempts: 0, mastered: false, needsRepeat: weakPoints.includes(r.concept) }))
        : buildRecallItemsFromSummary(summaryRow, missedQuestions);

    const insFocus = db
      .prepare(`
        INSERT INTO focus_sessions (
          user_id, study_session_id, summary_id, subject_id, material_id, task_id,
          lesson_title, mind_state, duration_minutes, status, weak_points_json, missed_questions_json, recall_items_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 25, 'ready', ?, ?, ?)
      `)
      .run(
        userId,
        sessionId,
        Number(summaryRow.id),
        sessionRow.subject_id || null,
        sessionRow.material_id || null,
        sessionRow.task_id || null,
        String(sessionRow.lesson_title),
        profile?.mind_state || 'focused',
        JSON.stringify(weakPoints),
        JSON.stringify(missedQuestions),
        JSON.stringify(initialRecall)
      );

    const focusId = Number(insFocus.lastInsertRowid);
    db.prepare("UPDATE ai_study_sessions SET focus_session_id = ?, updated_at = datetime('now') WHERE id = ?").run(
      focusId,
      sessionId
    );

    const createdFocus = db
      .prepare(`
        SELECT fs.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color, m.title as material_title
        FROM focus_sessions fs
        LEFT JOIN subjects s ON s.id = fs.subject_id
        LEFT JOIN materials m ON m.id = fs.material_id
        WHERE fs.id = ?
      `)
      .get(focusId) as Record<string, unknown>;

    res.status(201).json({
      focusSession: serializeFocusRow(createdFocus),
      summary: serializeSummaryRow(summaryRow),
      snapshot: getDashboardSnapshot(userId),
    });
  } catch (err) {
    handleError(res, err);
  }
}));

// =========================================================================
// 7. UNIFIED FOCUS MODE ENDPOINTS (USED BY EXISTING MIND SPACE / FOCUS MODE PAGE)
// =========================================================================
aiTutorRouter.get('/focus/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const focusSessionsRaw = db
    .prepare(`
      SELECT fs.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title
      FROM focus_sessions fs
      LEFT JOIN subjects s ON s.id = fs.subject_id
      LEFT JOIN materials m ON m.id = fs.material_id
      WHERE fs.user_id = ?
      ORDER BY fs.updated_at DESC, fs.id DESC
      LIMIT 25
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const summariesRaw = db
    .prepare(`
      SELECT ls.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color,
             m.title as material_title
      FROM lesson_summaries ls
      LEFT JOIN subjects s ON s.id = ls.subject_id
      LEFT JOIN materials m ON m.id = ls.material_id
      WHERE ls.user_id = ?
      ORDER BY ls.id DESC
      LIMIT 25
    `)
    .all(userId) as Array<Record<string, unknown>>;

  res.json({
    focusSessions: focusSessionsRaw.map((f) => serializeFocusRow(f)),
    summaries: summariesRaw.map((s) => serializeSummaryRow(s)),
  });
});

function buildStandaloneRecallItems(
  lessonTitle: string,
  subjectName: string,
  subjectId: number | null,
  userId: number,
  language: 'en' | 'ar'
) {
  const weaknessRow = subjectId
    ? (db
        .prepare("SELECT topic_name FROM weaknesses WHERE user_id = ? AND subject_id = ? AND status != 'resolved' ORDER BY id DESC LIMIT 1")
        .get(userId, subjectId) as { topic_name: string } | undefined)
    : undefined;

  const focusConcept = weaknessRow?.topic_name || lessonTitle;
  const subLabel = subjectName || (language === 'ar' ? 'المذاكرة العامة' : 'General Study');

  return [
    {
      id: 'standalone-1',
      concept: focusConcept,
      prompt:
        language === 'ar'
          ? `اكتب بإيجاز أهم فكرة أو قانون اتعلمته في جلسة "${lessonTitle}" (${subLabel}):`
          : `Summarize in your own words the core idea or formula you practiced in "${lessonTitle}" (${subLabel}):`,
      hiddenAnswer:
        language === 'ar'
          ? `المفاهيم الأساسية والخطوات العملية الخاصة بـ ${focusConcept} في مادة ${subLabel}.`
          : `Core concepts, formulas, and problem-solving steps for ${focusConcept} in ${subLabel}.`,
      options: [],
      explanation:
        language === 'ar'
          ? 'استرجاع الفكرة الرئيسية من الذاكرة بعد التايمر بيثبت المعلومات بنسبة عالية.'
          : 'Recalling the main takeaway from memory after a Pomodoro block boosts retention.',
      sourcePages: language === 'ar' ? 'جلسة تركيز حرة' : 'Standalone Focus',
      attempts: 0,
      mastered: false,
      needsRepeat: false,
    },
    {
      id: 'standalone-2',
      concept: language === 'ar' ? 'التطبيق العملي' : 'Practice Application',
      prompt:
        language === 'ar'
          ? `إيه أصعب خطوة أو مثال واجهته في "${lessonTitle}" وإزاي هتحله المرة الجاية؟`
          : `What was the trickiest step or example in "${lessonTitle}", and how will you solve it next time?`,
      hiddenAnswer:
        language === 'ar'
          ? 'تحديد نقطة الصعوبة وربطها بخطوة الحل الصحيحة ومراجعتها في بطاقات المراجعة.'
          : 'Identify the tricky step, map out the correction, and optionally turn it into a flashcard.',
      options: [],
      explanation:
        language === 'ar'
          ? 'تحديد نقاط الصعوبة بنفسك بيمنع تكرار الأخطاء في الاختبار.'
          : 'Spotting friction points right after studying prevents repeating mistakes in quizzes.',
      sourcePages: language === 'ar' ? 'تأمل نهاية الجلسة' : 'End-of-Session Reflection',
      attempts: 0,
      mastered: false,
      needsRepeat: false,
    },
  ];
}

aiTutorRouter.post('/focus/sessions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const hasSummary = req.body?.summaryId !== undefined && req.body?.summaryId !== null && Number(req.body?.summaryId) > 0;

  if (!hasSummary) {
    const language = getLang(req.body?.language, userId);
    const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    const taskId = req.body?.taskId ? Number(req.body.taskId) : null;
    const durationMinutes = Math.min(90, Math.max(5, Number(req.body?.durationMinutes) || 25));

    let subjectName = '';
    if (subjectId) {
      const subRow = db
        .prepare('SELECT name, name_ar FROM subjects WHERE id = ? AND user_id = ?')
        .get(subjectId, userId) as { name: string; name_ar: string } | undefined;
      if (subRow) subjectName = language === 'ar' ? subRow.name_ar || subRow.name : subRow.name;
    }

    let taskTitle = '';
    let resolvedSubjectId = subjectId;
    if (taskId) {
      const taskRow = db
        .prepare('SELECT title, subject_id FROM tasks WHERE id = ? AND user_id = ?')
        .get(taskId, userId) as { title: string; subject_id: number | null } | undefined;
      if (taskRow) {
        taskTitle = taskRow.title;
        if (!resolvedSubjectId && taskRow.subject_id) resolvedSubjectId = taskRow.subject_id;
      }
    }

    const rawTitle = sanitizeText(req.body?.lessonTitle, 160);
    const lessonTitle =
      rawTitle ||
      taskTitle ||
      (subjectName
        ? language === 'ar'
          ? `جلسة تركيز: ${subjectName}`
          : `${subjectName} Focus Session`
        : language === 'ar'
          ? 'جلسة تركيز حرة (بومودورو)'
          : 'Free Pomodoro Focus Session');

    const recallItems = buildStandaloneRecallItems(lessonTitle, subjectName, resolvedSubjectId, userId, language);

    const ins = db
      .prepare(`
        INSERT INTO focus_sessions (
          user_id, study_session_id, summary_id, task_id, subject_id, material_id, lesson_title,
          mind_state, duration_minutes, mode, status, weak_points_json, recall_items_json
        ) VALUES (?, NULL, NULL, ?, ?, NULL, ?, 'focused', ?, 'standalone', 'active', ?, ?)
      `)
      .run(
        userId,
        taskId || null,
        resolvedSubjectId || null,
        lessonTitle,
        durationMinutes,
        JSON.stringify([lessonTitle]),
        JSON.stringify(recallItems)
      );

    const created = db
      .prepare(`
        SELECT fs.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color, m.title as material_title
        FROM focus_sessions fs
        LEFT JOIN subjects s ON s.id = fs.subject_id
        LEFT JOIN materials m ON m.id = fs.material_id
        WHERE fs.id = ?
      `)
      .get(Number(ins.lastInsertRowid)) as Record<string, unknown>;

    res.status(201).json({ focusSession: serializeFocusRow(created), summary: null });
    return;
  }

  const summaryId = Number(req.body?.summaryId);
  const summaryRow = db
    .prepare('SELECT * FROM lesson_summaries WHERE id = ? AND user_id = ?')
    .get(summaryId, userId) as Record<string, unknown> | undefined;

  if (!summaryRow) {
    res.status(404).json({ error: 'Lesson summary not found.', errorAr: 'ملخص الدرس غير موجود.' });
    return;
  }

  // Check if a focus session already exists for this summary; reopen cleanly without duplicating!
  const existing = db
    .prepare('SELECT * FROM focus_sessions WHERE summary_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1')
    .get(summaryId, userId) as Record<string, unknown> | undefined;

  if (existing) {
    const hydrated = db
      .prepare(`
        SELECT fs.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color, m.title as material_title
        FROM focus_sessions fs
        LEFT JOIN subjects s ON s.id = fs.subject_id
        LEFT JOIN materials m ON m.id = fs.material_id
        WHERE fs.id = ?
      `)
      .get(Number(existing.id)) as Record<string, unknown>;
    res.json({ focusSession: serializeFocusRow(hydrated), summary: serializeSummaryRow(summaryRow) });
    return;
  }

  const struggled = parseJsonSafe<Array<{ concept: string; note: string }>>(summaryRow.struggled_points_json, []);
  const recallItems = buildRecallItemsFromSummary(summaryRow, []);
  const ins = db
    .prepare(`
      INSERT INTO focus_sessions (
        user_id, study_session_id, summary_id, subject_id, material_id, lesson_title,
        mind_state, duration_minutes, mode, status, weak_points_json, recall_items_json
      ) VALUES (?, ?, ?, ?, ?, ?, 'focused', 25, 'summary', 'ready', ?, ?)
    `)
    .run(
      userId,
      summaryRow.study_session_id || null,
      summaryId,
      summaryRow.subject_id || null,
      summaryRow.material_id || null,
      String(summaryRow.lesson_title),
      JSON.stringify(struggled.map((s) => s.concept)),
      JSON.stringify(recallItems)
    );

  const created = db
    .prepare(`
      SELECT fs.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color, m.title as material_title
      FROM focus_sessions fs
      LEFT JOIN subjects s ON s.id = fs.subject_id
      LEFT JOIN materials m ON m.id = fs.material_id
      WHERE fs.id = ?
    `)
    .get(Number(ins.lastInsertRowid)) as Record<string, unknown>;

  res.status(201).json({ focusSession: serializeFocusRow(created), summary: serializeSummaryRow(summaryRow) });
});

aiTutorRouter.patch('/focus/sessions/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const focusId = Number(req.params.id);
  const existing = db
    .prepare('SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?')
    .get(focusId, userId) as Record<string, unknown> | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Focus session not found.', errorAr: 'جلسة التركيز غير موجودة.' });
    return;
  }

  const elapsedSeconds =
    req.body?.elapsedSeconds !== undefined ? Math.max(0, Number(req.body.elapsedSeconds)) : Number(existing.elapsed_seconds || 0);
  const durationMinutes =
    req.body?.durationMinutes !== undefined
      ? Math.max(5, Math.min(90, Number(req.body.durationMinutes)))
      : Number(existing.duration_minutes || 25);
  const currentItemIndex =
    req.body?.currentItemIndex !== undefined ? Math.max(0, Number(req.body.currentItemIndex)) : Number(existing.current_item_index || 0);
  const requestedStatus = req.body?.status;

  // Enforce active-recall rule for summary-driven sessions; allow direct Pomodoro completion in standalone mode
  const isStandalone = String(existing.mode || 'summary') === 'standalone';
  let nextStatus = String(existing.status || 'ready');
  if (requestedStatus === 'active') nextStatus = 'active';
  if (requestedStatus === 'completed') {
    const recallItems = parseJsonSafe<Array<{ mastered?: boolean }>>(existing.recall_items_json, []);
    const attempts = Number(existing.attempts_count || 0);
    if (!isStandalone && attempts === 0 && recallItems.length > 0) {
      res.status(400).json({
        error: 'Complete active recall questions before marking revision finished.',
        errorAr: 'أكمل أسئلة المراجعة النشطة الأول قبل ما تنهي الجلسة — التايمر لوحده مش كفاية.',
      });
      return;
    }
    nextStatus = 'completed';
  }

  db.prepare(`
    UPDATE focus_sessions
    SET elapsed_seconds = ?, duration_minutes = ?, current_item_index = ?, status = ?,
        started_at = COALESCE(started_at, CASE WHEN ? = 'active' THEN datetime('now') ELSE NULL END),
        completed_at = CASE WHEN ? = 'completed' THEN datetime('now') ELSE completed_at END,
        updated_at = datetime('now')
    WHERE id = ? AND user_id = ?
  `).run(elapsedSeconds, durationMinutes, currentItemIndex, nextStatus, nextStatus, nextStatus, focusId, userId);

  if (nextStatus === 'completed' && existing.status !== 'completed') {
    const xpReward = isStandalone ? 20 : 25;
    awardPoints(
      userId,
      xpReward,
      'focus_mode',
      focusId,
      `Completed Focus Mode session: ${existing.lesson_title}`,
      `أتممت جلسة Focus Mode بنجاح: ${existing.lesson_title}`
    );

    let linkedTaskCompleted = false;
    if (req.body?.completeLinkedTask && existing.task_id) {
      try {
        const taskRes = completeTaskWorkflow(userId, Number(existing.task_id));
        linkedTaskCompleted = Boolean(taskRes.ok);
      } catch {
        linkedTaskCompleted = false;
      }
    }

    if (!linkedTaskCompleted) {
      const studyMinutes = Math.max(5, Math.round(elapsedSeconds / 60) || durationMinutes);
      db.prepare(`
        INSERT INTO study_sessions (user_id, task_id, subject_id, ended_at, duration_minutes, mind_state)
        VALUES (?, ?, ?, datetime('now'), ?, 'focused')
      `).run(userId, existing.task_id || null, existing.subject_id || null, studyMinutes);
    }

    recalculateStudentState(userId);
  }

  const updated = db
    .prepare(`
      SELECT fs.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color, m.title as material_title
      FROM focus_sessions fs
      LEFT JOIN subjects s ON s.id = fs.subject_id
      LEFT JOIN materials m ON m.id = fs.material_id
      WHERE fs.id = ?
    `)
    .get(focusId) as Record<string, unknown>;

  res.json({ focusSession: serializeFocusRow(updated), snapshot: getDashboardSnapshot(userId) });
});

aiTutorRouter.post('/focus/sessions/:id/answer', requireAuth, rateLimit('ai', 30, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const focusId = Number(req.params.id);
    const itemId = sanitizeText(req.body?.itemId, 80);
    const studentAnswer = sanitizeText(req.body?.answer, 1200);
    const selfRatedCorrect = req.body?.selfRatedCorrect;
    const language = getLang(req.body?.language, userId);

    const existing = db
      .prepare('SELECT * FROM focus_sessions WHERE id = ? AND user_id = ?')
      .get(focusId, userId) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Focus session not found.', errorAr: 'جلسة التركيز غير موجودة.' });
      return;
    }

    const recallItems = parseJsonSafe<
      Array<{
        id: string;
        concept: string;
        prompt: string;
        hiddenAnswer: string;
        options: string[];
        explanation: string;
        sourcePages: string;
        attempts?: number;
        mastered?: boolean;
        needsRepeat?: boolean;
      }>
    >(existing.recall_items_json, []);

    const idx = recallItems.findIndex((r) => r.id === itemId);
    if (idx === -1) {
      res.status(404).json({ error: 'Recall item not found.', errorAr: 'عنصر المراجعة غير موجود.' });
      return;
    }

    const item = recallItems[idx];
    let isCorrect = false;
    let feedback = '';

    if (typeof selfRatedCorrect === 'boolean') {
      isCorrect = selfRatedCorrect;
      feedback = isCorrect
        ? language === 'ar'
          ? `عاش! ثبتت المعلومة "${item.concept}" بنجاح.`
          : `Great recall on "${item.concept}"!`
        : language === 'ar'
          ? `ولا يهمك، هنكرر "${item.concept}" تاني بعد شوية عشان تثبت.`
          : `No problem — we will revisit "${item.concept}" shortly.`;
    } else {
      const evaluated = await evaluateFocusRecallWithAI({
        concept: item.concept,
        prompt: item.prompt,
        expectedAnswer: item.hiddenAnswer,
        studentAnswer,
        explanation: item.explanation,
        language,
      });
      isCorrect = evaluated.isCorrect;
      feedback = evaluated.feedback;
    }

    item.attempts = Number(item.attempts || 0) + 1;
    item.mastered = isCorrect;
    item.needsRepeat = !isCorrect;
    recallItems[idx] = item;

    const correctCount = recallItems.filter((r) => r.mastered).length;
    const attemptsCount = Number(existing.attempts_count || 0) + 1;
    const nextIdx =
      recallItems.findIndex((r, i) => i > idx && !r.mastered) !== -1
        ? recallItems.findIndex((r, i) => i > idx && !r.mastered)
        : recallItems.findIndex((r) => !r.mastered) !== -1
          ? recallItems.findIndex((r) => !r.mastered)
          : idx;

    const allMastered = recallItems.length > 0 && recallItems.every((r) => r.mastered);

    db.prepare(`
      UPDATE focus_sessions
      SET recall_items_json = ?, correct_count = ?, attempts_count = ?, current_item_index = ?,
          status = CASE WHEN ? = 1 THEN 'completed' ELSE 'active' END,
          completed_at = CASE WHEN ? = 1 THEN datetime('now') ELSE completed_at END,
          updated_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `).run(
      JSON.stringify(recallItems),
      correctCount,
      attemptsCount,
      nextIdx,
      allMastered ? 1 : 0,
      allMastered ? 1 : 0,
      focusId,
      userId
    );

    if (allMastered && existing.status !== 'completed') {
      db.prepare('INSERT INTO points (user_id, amount, source_type, reason_en, reason_ar) VALUES (?, 30, ?, ?, ?)').run(
        userId,
        'focus_mode',
        `Mastered all active-recall items in ${existing.lesson_title}`,
        `أتممت كل نقاط الاسترجاع النشط في Focus Mode لدرس: ${existing.lesson_title}`
      );
      recalculateStudentState(userId);
    }

    const updated = db
      .prepare(`
        SELECT fs.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color, m.title as material_title
        FROM focus_sessions fs
        LEFT JOIN subjects s ON s.id = fs.subject_id
        LEFT JOIN materials m ON m.id = fs.material_id
        WHERE fs.id = ?
      `)
      .get(focusId) as Record<string, unknown>;

    res.json({
      isCorrect,
      feedback,
      allMastered,
      focusSession: serializeFocusRow(updated),
      snapshot: getDashboardSnapshot(userId),
    });
  } catch (err) {
    handleError(res, err);
  }
}));

// =========================================================================
// 8. REAL LEARNING ANALYTICS FOR MY REPORTS
// =========================================================================
export function getTutorAnalytics(userId: number) {
  const sessionsCount = (
    db.prepare('SELECT COUNT(*) as c FROM ai_study_sessions WHERE user_id = ?').get(userId) as { c: number }
  ).c;
  const completedLessonsCount = (
    db.prepare("SELECT COUNT(*) as c FROM ai_study_sessions WHERE user_id = ? AND status = 'completed'").get(userId) as { c: number }
  ).c;
  const checksRow = db
    .prepare(`
      SELECT COUNT(*) as total,
             COALESCE(SUM(CASE WHEN is_correct = 1 THEN 1 ELSE 0 END), 0) as correct
      FROM ai_session_interactions
      WHERE user_id = ? AND is_correct IS NOT NULL
    `)
    .get(userId) as { total: number; correct: number };

  const summariesCount = (
    db.prepare('SELECT COUNT(*) as c FROM lesson_summaries WHERE user_id = ?').get(userId) as { c: number }
  ).c;
  const focusSessionsCount = (
    db.prepare('SELECT COUNT(*) as c FROM focus_sessions WHERE user_id = ?').get(userId) as { c: number }
  ).c;
  const focusCompletedCount = (
    db.prepare("SELECT COUNT(*) as c FROM focus_sessions WHERE user_id = ? AND status = 'completed'").get(userId) as { c: number }
  ).c;

  const recentSessionsRaw = db
    .prepare(`
      SELECT a.id, a.lesson_title, a.status, a.current_part_index, a.total_parts, a.elapsed_seconds, a.weak_concepts_json, a.updated_at,
             s.name as subject_name, s.name_ar as subject_name_ar
      FROM ai_study_sessions a
      LEFT JOIN subjects s ON s.id = a.subject_id
      WHERE a.user_id = ?
      ORDER BY a.id DESC LIMIT 6
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const weakSet = new Set<string>();
  for (const r of recentSessionsRaw) {
    parseJsonSafe<string[]>(r.weak_concepts_json, []).forEach((w) => weakSet.add(w));
  }

  return {
    sessionsCount,
    completedLessonsCount,
    checksAnswered: Number(checksRow.total || 0),
    checksCorrect: Number(checksRow.correct || 0),
    checkAccuracyPercent: checksRow.total > 0 ? Math.round((checksRow.correct / checksRow.total) * 100) : 0,
    summariesCount,
    focusSessionsCount,
    focusCompletedCount,
    weakConcepts: Array.from(weakSet),
    recentSessions: recentSessionsRaw.map((r) => ({
      id: r.id,
      lesson_title: r.lesson_title,
      status: r.status,
      current_part_index: r.current_part_index,
      total_parts: r.total_parts,
      elapsed_seconds: r.elapsed_seconds,
      subject_name: r.subject_name,
      subject_name_ar: r.subject_name_ar,
      updated_at: r.updated_at,
    })),
  };
}
