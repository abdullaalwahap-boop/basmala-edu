import { Router } from 'express';
import type { Request, Response } from 'express';
import { db, getPublicBranding } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { addDaysIso, createNotification, createStudyTaskSafe, getDashboardSnapshot, todayIso } from './engine.ts';
import { generateAiSpeech, generateMultiSpeakerPodcastSpeech } from './aiProvider.ts';
import {
  extractMaterialWithAI,
  getAiProviderStatus,
  isAiConfigured,
  resetAiCooldown,
  runAssistantTurn,
  sendAiRouteError,
} from './ai.ts';
import { getTutorAnalytics } from './aiTutorRoutes.ts';
import { getQuizAnalytics } from './quizRoutes.ts';
import { getQuestAnalyticsForReports } from './questRoutes.ts';
import { getMaterialsAnalytics } from './materialsService.ts';
import { sanitizeText, validateDateStr, validateUrl } from './validation.ts';
import { asyncHandler, structuredLog } from './http.ts';

export const platformRouter = Router();

// ---------- HEALTH, AI STATUS & TELEMETRY ----------
platformRouter.get('/health', (_req: Request, res: Response) => {
  try {
    const row = db.prepare('SELECT 1 as ok').get() as { ok: number } | undefined;
    if (!row || row.ok !== 1) {
      throw new Error('SQLite health check returned unexpected result');
    }
    res.json({ status: 'ok', db: 'ok', aiConfigured: isAiConfigured(), aiStatus: getAiProviderStatus() });
  } catch (err) {
    structuredLog('error', 'health_check_failed', {
      message: err instanceof Error ? err.message : String(err || 'unknown'),
    });
    res.status(503).json({ status: 'degraded', db: 'error', aiConfigured: isAiConfigured() });
  }
});

platformRouter.get('/ai/status', (_req: Request, res: Response) => {
  res.json({ aiStatus: getAiProviderStatus() });
});

platformRouter.get('/public/branding', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  res.json({ branding: getPublicBranding() });
});

platformRouter.post('/ai/retry-reset', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  resetAiCooldown();
  res.json({ ok: true, aiStatus: getAiProviderStatus() });
});

platformRouter.post('/ai/tts', requireAuth, rateLimit('tts', 30, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const language: 'en' | 'ar' = req.body?.language === 'ar' ? 'ar' : 'en';
  const rawTurns = Array.isArray(req.body?.dialogueTurns) ? req.body.dialogueTurns : null;

  if (rawTurns && rawTurns.length >= 2) {
    const turns = rawTurns
      .slice(0, 8)
      .map((t: Record<string, unknown>) => ({
        speaker: sanitizeText(t?.speaker, 40) || 'Sara',
        text: sanitizeText(t?.text, 400),
      }))
      .filter((t: { speaker: string; text: string }) => t.text.length >= 2);
    if (turns.length >= 2) {
      const result = await generateMultiSpeakerPodcastSpeech(turns, language);
      res.json(result);
      return;
    }
  }

  const text = sanitizeText(req.body?.text, 1200);
  if (!text || text.length < 2) {
    res.status(400).json({ error: 'Text is required for speech generation.', errorAr: 'النص مطلوب لتوليد الصوت.' });
    return;
  }
  const rawVoice = typeof req.body?.voiceName === 'string' ? req.body.voiceName : 'Kore';
  const voiceName = (['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'].includes(rawVoice) ? rawVoice : 'Kore') as
    | 'Kore'
    | 'Zephyr'
    | 'Puck'
    | 'Charon'
    | 'Fenrir';

  const result = await generateAiSpeech({ text, language, voiceName });
  res.json(result);
}));

platformRouter.post('/telemetry/errors', rateLimit('telemetry', 30, 60_000), (req: Request, res: Response) => {
  const message = sanitizeText(req.body?.message, 500);
  if (!message) {
    res.status(400).json({ error: 'Missing error message.' });
    return;
  }
  const stack = sanitizeText(req.body?.stack, 1500);
  const componentStack = sanitizeText(req.body?.componentStack, 1500);
  const source = sanitizeText(req.body?.source, 80) || 'frontend';
  const url = sanitizeText(req.body?.url, 200);
  db.prepare(
    'INSERT INTO client_error_logs (message, stack, component_stack, source, url) VALUES (?, ?, ?, ?, ?)'
  ).run(message, stack, componentStack, source, url);
  res.status(201).json({ ok: true });
});

platformRouter.get('/telemetry/errors', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required.' });
    return;
  }
  const logs = db.prepare('SELECT * FROM client_error_logs ORDER BY id DESC LIMIT 50').all();
  res.json({ logs });
});

// ---------- STUDENT FEEDBACK & WISHLIST BOARD ----------
platformRouter.post('/feedback', requireAuth, rateLimit('feedback', 10, 60_000), (req: AuthenticatedRequest, res: Response) => {
  const message = sanitizeText(req.body?.message, 1000);
  if (!message || message.length < 3) {
    res.status(400).json({
      error: 'Please enter feedback message (at least 3 characters).',
      errorAr: 'يرجى كتابة ملاحظتك (٣ أحرف على الأقل).',
    });
    return;
  }
  const category = sanitizeText(req.body?.category, 40) || 'general';
  const rawType = typeof req.body?.feedbackType === 'string' ? req.body.feedbackType : '';
  const feedbackType = ['bug', 'opinion', 'wishlist'].includes(rawType)
    ? rawType
    : category === 'bug'
      ? 'bug'
      : category === 'feature'
        ? 'wishlist'
        : 'opinion';
  const title = sanitizeText(req.body?.title, 140) || message.slice(0, 72);
  const rating = req.body?.rating !== undefined ? Math.min(5, Math.max(1, Number(req.body.rating) || 5)) : null;

  const info = db
    .prepare(
      "INSERT INTO user_feedback (user_id, category, feedback_type, title, rating, message, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')"
    )
    .run(req.user!.id, category, feedbackType, title, rating, message);
  res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
});

platformRouter.get('/feedback/board', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const filterType = typeof req.query.type === 'string' ? req.query.type : 'all';
  const userId = req.user!.id;
  const hasTypeFilter = filterType !== 'all' && ['bug', 'opinion', 'wishlist'].includes(filterType);

  const rows = db
    .prepare(`
      SELECT
        f.id,
        f.user_id,
        f.category,
        f.feedback_type,
        f.title,
        f.rating,
        f.message,
        f.status,
        f.admin_reply,
        f.replied_at,
        f.created_at,
        u.full_name,
        COALESCE(upv.upvotes_count, 0) as upvotes_count,
        CASE WHEN my_upv.user_id IS NOT NULL THEN 1 ELSE 0 END as has_upvoted
      FROM user_feedback f
      LEFT JOIN users u ON u.id = f.user_id
      LEFT JOIN (
        SELECT feedback_id, COUNT(*) as upvotes_count FROM feedback_upvotes GROUP BY feedback_id
      ) upv ON upv.feedback_id = f.id
      LEFT JOIN feedback_upvotes my_upv ON my_upv.feedback_id = f.id AND my_upv.user_id = ?
      ${hasTypeFilter ? 'WHERE f.feedback_type = ?' : ''}
      ORDER BY upvotes_count DESC, f.id DESC
      LIMIT 80
    `)
    .all(...(hasTypeFilter ? [userId, filterType] : [userId])) as Array<Record<string, unknown>>;

  const items = rows.map((r) => ({
    id: r.id,
    category: r.category,
    feedbackType: r.feedback_type,
    title: r.title || String(r.message || '').slice(0, 65),
    rating: r.rating,
    message: r.message,
    status: r.status || 'pending',
    adminReply: r.admin_reply || '',
    repliedAt: r.replied_at || null,
    createdAt: r.created_at,
    authorFirstName: String(r.full_name || 'Student').split(' ')[0],
    isMine: Number(r.user_id) === userId,
    upvotesCount: Number(r.upvotes_count || 0),
    hasUpvoted: Number(r.has_upvoted || 0) > 0,
  }));

  res.json({ items });
});

platformRouter.post('/feedback/:id/upvote', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const feedbackId = Number(req.params.id);
  const exists = db.prepare('SELECT id FROM user_feedback WHERE id = ?').get(feedbackId);
  if (!exists) {
    res.status(404).json({ error: 'Feedback entry not found.' });
    return;
  }
  const already = db
    .prepare('SELECT 1 FROM feedback_upvotes WHERE feedback_id = ? AND user_id = ?')
    .get(feedbackId, req.user!.id);
  if (already) {
    db.prepare('DELETE FROM feedback_upvotes WHERE feedback_id = ? AND user_id = ?').run(feedbackId, req.user!.id);
    res.json({ upvoted: false });
  } else {
    db.prepare('INSERT INTO feedback_upvotes (feedback_id, user_id) VALUES (?, ?)').run(feedbackId, req.user!.id);
    res.json({ upvoted: true });
  }
});

platformRouter.delete('/feedback/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const feedbackId = Number(req.params.id);
  const row = db.prepare('SELECT id, user_id FROM user_feedback WHERE id = ?').get(feedbackId) as
    | { id: number; user_id: number | null }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Feedback entry not found.' });
    return;
  }
  if (row.user_id !== req.user!.id && req.user!.role !== 'admin') {
    res.status(403).json({ error: 'Not authorized to delete this feedback entry.' });
    return;
  }
  db.prepare('DELETE FROM user_feedback WHERE id = ?').run(feedbackId);
  res.json({ ok: true });
});

// ---------- SMART EXAM COUNTDOWN & READINESS COACH ----------
platformRouter.get('/exams/readiness', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const rows = db
    .prepare(`
      SELECT e.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color, s.progress_percent
      FROM student_exams e
      LEFT JOIN subjects s ON s.id = e.subject_id
      WHERE e.user_id = ?
      ORDER BY e.exam_date ASC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const today = todayIso();
  if (rows.length === 0) {
    res.json({ exams: [], summary: { avgReadiness: null, nearestExam: null } });
    return;
  }

  // Pre-aggregate quiz, flashcard, and weakness stats in 3 flat queries (eliminates 3*N N+1 queries)
  const quizBySubjRows = db
    .prepare(`
      SELECT q.subject_id, COALESCE(ROUND(AVG(qa.percentage)), 0) as avg_pct, COUNT(*) as cnt
      FROM quiz_attempts qa
      JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.user_id = ?
      GROUP BY q.subject_id
    `)
    .all(userId) as Array<{ subject_id: number | null; avg_pct: number; cnt: number }>;
  const quizGlobal = db
    .prepare('SELECT COALESCE(ROUND(AVG(percentage)), 0) as avg_pct, COUNT(*) as cnt FROM quiz_attempts WHERE user_id = ?')
    .get(userId) as { avg_pct: number; cnt: number };
  const quizSubjMap = new Map(quizBySubjRows.filter((r) => r.subject_id !== null).map((r) => [Number(r.subject_id), r]));

  const flashBySubjRows = db
    .prepare(`
      SELECT subject_id, COUNT(*) as total, SUM(CASE WHEN repetitions > 0 THEN 1 ELSE 0 END) as reviewed
      FROM flashcards
      WHERE user_id = ?
      GROUP BY subject_id
    `)
    .all(userId) as Array<{ subject_id: number | null; total: number; reviewed: number }>;
  const flashGlobal = flashBySubjRows.reduce(
    (acc, r) => ({ total: acc.total + Number(r.total || 0), reviewed: acc.reviewed + Number(r.reviewed || 0) }),
    { total: 0, reviewed: 0 }
  );
  const flashSubjMap = new Map(flashBySubjRows.filter((r) => r.subject_id !== null).map((r) => [Number(r.subject_id), r]));

  const weakBySubjRows = db
    .prepare("SELECT subject_id, COUNT(*) as c FROM weaknesses WHERE user_id = ? AND status = 'active' GROUP BY subject_id")
    .all(userId) as Array<{ subject_id: number | null; c: number }>;
  const weakGlobal = weakBySubjRows.reduce((sum, r) => sum + Number(r.c || 0), 0);
  const weakSubjMap = new Map(weakBySubjRows.filter((r) => r.subject_id !== null).map((r) => [Number(r.subject_id), Number(r.c || 0)]));

  const enriched = rows.map((ex) => {
    const subjectId = ex.subject_id ? Number(ex.subject_id) : null;
    const progressPct = Number(ex.progress_percent || 35);

    const quizStats = subjectId ? (quizSubjMap.get(subjectId) ?? { avg_pct: 0, cnt: 0 }) : quizGlobal;
    const flashStats = subjectId ? (flashSubjMap.get(subjectId) ?? { total: 0, reviewed: 0 }) : flashGlobal;
    const weakCount = subjectId ? (weakSubjMap.get(subjectId) ?? 0) : weakGlobal;

    const quizComponent = quizStats.cnt > 0 ? quizStats.avg_pct : Math.max(40, progressPct);
    const flashComponent = flashStats.total > 0 ? Math.round(((flashStats.reviewed || 0) / flashStats.total) * 100) : 50;
    const rawReadiness = Math.round(progressPct * 0.4 + quizComponent * 0.4 + flashComponent * 0.2 - Math.min(20, weakCount * 6));
    const readinessScore = Math.max(15, Math.min(100, rawReadiness));

    const diffMs = new Date(String(ex.exam_date)).getTime() - new Date(today).getTime();
    const daysLeft = Math.ceil(diffMs / 86400000);

    return {
      id: Number(ex.id),
      subjectId,
      subjectName: ex.subject_name || null,
      subjectNameAr: ex.subject_name_ar || null,
      subjectColor: ex.subject_color || '#7C3AED',
      title: String(ex.title),
      examDate: String(ex.exam_date),
      targetScore: Number(ex.target_score || 90),
      notes: String(ex.notes || ''),
      daysLeft,
      readinessScore,
      weakTopicsCount: weakCount,
      quizAverage: quizStats.cnt > 0 ? quizStats.avg_pct : null,
    };
  });

  const upcoming = enriched.filter((e) => e.daysLeft >= 0);
  const avgReadiness =
    upcoming.length > 0 ? Math.round(upcoming.reduce((s, e) => s + e.readinessScore, 0) / upcoming.length) : null;

  res.json({
    exams: enriched,
    summary: {
      avgReadiness,
      nearestExam: upcoming[0] || null,
    },
  });
});

platformRouter.post('/exams', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const title = sanitizeText(req.body?.title, 120);
  const dateRes = validateDateStr(req.body?.examDate);
  if (!title || title.length < 2) {
    res.status(400).json({ error: 'Please enter the exam title.', errorAr: 'يرجى إدخال اسم الامتحان.' });
    return;
  }
  if (!dateRes.valid || !dateRes.data) {
    res.status(400).json({ error: 'Please select a valid exam date.', errorAr: 'يرجى تحديد تاريخ امتحان صحيح.' });
    return;
  }
  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  const targetScore = Math.min(100, Math.max(50, Number(req.body?.targetScore) || 90));
  const notes = sanitizeText(req.body?.notes, 300);

  const info = db
    .prepare('INSERT INTO student_exams (user_id, subject_id, title, exam_date, target_score, notes) VALUES (?, ?, ?, ?, ?, ?)')
    .run(req.user!.id, subjectId, title, dateRes.data, targetScore, notes);

  res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
});

platformRouter.post('/exams/:id/boost-plan', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const exam = db.prepare('SELECT * FROM student_exams WHERE id = ? AND user_id = ?').get(Number(req.params.id), userId) as
    | { id: number; subject_id: number | null; title: string; exam_date: string }
    | undefined;
  if (!exam) {
    res.status(404).json({ error: 'Exam not found.' });
    return;
  }

  const weakTopics = db
    .prepare("SELECT topic_name FROM weaknesses WHERE user_id = ? AND (? IS NULL OR subject_id = ?) AND status = 'active' LIMIT 2")
    .all(userId, exam.subject_id, exam.subject_id) as Array<{ topic_name: string }>;

  const today = todayIso();
  const tomorrow = addDaysIso(today, 1);

  const firstTitle =
    weakTopics[0]?.topic_name
      ? `مراجعة سريعة للامتحان: ${weakTopics[0].topic_name} (${exam.title})`
      : `مراجعة مكثفة استعداداً لـ: ${exam.title}`;
  const secondTitle =
    weakTopics[1]?.topic_name
      ? `حل أسئلة تدريبية: ${weakTopics[1].topic_name}`
      : `اختبار تجريبي ومحاكاة: ${exam.title}`;

  createStudyTaskSafe(userId, {
    subjectId: exam.subject_id,
    title: firstTitle,
    description: `خطة إنقاذ تلقائية لرفع جاهزية ${exam.title}`,
    scheduledDate: today,
    startTime: '17:00',
    durationMinutes: 40,
    taskType: 'revision',
    priority: 'high',
    source: 'exam_coach',
  });
  createStudyTaskSafe(userId, {
    subjectId: exam.subject_id,
    title: secondTitle,
    description: `تدريب نهائي قبل ${exam.exam_date}`,
    scheduledDate: tomorrow,
    startTime: '18:00',
    durationMinutes: 35,
    taskType: 'quiz',
    priority: 'high',
    source: 'exam_coach',
  });

  createNotification(
    userId,
    'task',
    `Exam Boost Plan ready for ${exam.title}`,
    `تمت إضافة مهام إنقاذ لامتحان ${exam.title}`,
    '2 focused review tasks were added to your Study Plan.',
    'تمت إضافة جلستي مراجعة وتدريب مركزة إلى خطتك الدراسية.',
    'study-plan'
  );

  res.status(201).json({
    ok: true,
    snapshot: getDashboardSnapshot(userId),
  });
});

platformRouter.delete('/exams/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const result = db
    .prepare('DELETE FROM student_exams WHERE id = ? AND user_id = ?')
    .run(Number(req.params.id), req.user!.id);
  if (result.changes === 0) {
    res.status(404).json({ error: 'Exam not found.' });
    return;
  }
  res.json({ ok: true });
});

// ---------- MATERIALS LEGACY LIST & SUMMARIZE ----------
platformRouter.get('/materials', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const materials = db
    .prepare(`
      SELECT m.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM materials m
      LEFT JOIN subjects s ON s.id = m.subject_id
      WHERE m.user_id = ? AND COALESCE(m.is_deleted, 0) = 0
      ORDER BY m.id DESC
    `)
    .all(req.user!.id);
  res.json({ materials });
});

platformRouter.post('/materials/:id/summarize', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const mat = db.prepare('SELECT * FROM materials WHERE id = ? AND user_id = ?').get(Number(req.params.id), userId) as
      | Record<string, unknown>
      | undefined;
    if (!mat) {
      res.status(404).json({ error: 'Material not found.', errorAr: 'المادة الدراسية غير موجودة.' });
      return;
    }
    const profile = db.prepare('SELECT preferred_language FROM student_profiles WHERE user_id = ?').get(userId) as
      | { preferred_language: string }
      | undefined;
    const lang = (profile?.preferred_language === 'ar' ? 'ar' : 'en') as 'en' | 'ar';
    const extracted = await extractMaterialWithAI({
      rawText: String(mat.raw_text || mat.summary || mat.title),
      title: String(mat.title),
      language: lang,
    });
    db.prepare('UPDATE materials SET summary = ?, ai_processed = 1 WHERE id = ?').run(extracted.summary, mat.id);
    res.json({ ok: true, summary: extracted.summary });
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));

// ---------- AI ASSISTANT CHAT ----------
platformRouter.get('/ai/conversations', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const conversations = db
    .prepare('SELECT * FROM ai_conversations WHERE user_id = ? ORDER BY updated_at DESC, id DESC')
    .all(userId);
  res.json({ conversations, aiConfigured: isAiConfigured() });
});

platformRouter.get('/ai/conversations/:id/messages', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const convId = Number(req.params.id);
  const conv = db.prepare('SELECT * FROM ai_conversations WHERE id = ? AND user_id = ?').get(convId, userId);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found.', errorAr: 'المحادثة غير موجودة.' });
    return;
  }
  const messages = db
    .prepare('SELECT * FROM ai_messages WHERE conversation_id = ? AND user_id = ? ORDER BY id ASC')
    .all(convId, userId);
  res.json({ conversation: conv, messages });
});

platformRouter.post('/ai/chat', requireAuth, rateLimit('ai', 25, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const message = sanitizeText(req.body?.message, 4000);
    if (!message) {
      res.status(400).json({ error: 'Please enter a message.', errorAr: 'يرجى كتابة رسالتك.' });
      return;
    }

    let conversationId = req.body?.conversationId ? Number(req.body.conversationId) : null;
    const hasExplicitSubject = req.body?.subjectId !== undefined;
    const hasExplicitMaterial = req.body?.materialId !== undefined;
    let subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    let materialId = req.body?.materialId ? Number(req.body.materialId) : null;
    const language = req.body?.language === 'ar' ? 'ar' : 'en';

    if (conversationId) {
      const own = db
        .prepare('SELECT id, subject_id, material_id FROM ai_conversations WHERE id = ? AND user_id = ?')
        .get(conversationId, userId) as { id: number; subject_id: number | null; material_id: number | null } | undefined;
      if (!own) {
        res.status(403).json({ error: 'Invalid conversation.', errorAr: 'المحادثة غير صالحة.' });
        return;
      }
      if (!hasExplicitSubject) subjectId = own.subject_id;
      if (!hasExplicitMaterial) materialId = own.material_id;
      if (hasExplicitSubject || hasExplicitMaterial) {
        db.prepare('UPDATE ai_conversations SET subject_id = ?, material_id = ? WHERE id = ?').run(
          subjectId,
          materialId,
          conversationId
        );
      }
    } else {
      const title = message.slice(0, 60) + (message.length > 60 ? '...' : '');
      const cRes = db
        .prepare('INSERT INTO ai_conversations (user_id, title, subject_id, material_id) VALUES (?, ?, ?, ?)')
        .run(userId, title, subjectId, materialId);
      conversationId = Number(cRes.lastInsertRowid);
    }

    db.prepare('INSERT INTO ai_messages (conversation_id, user_id, role, content) VALUES (?, ?, ?, ?)').run(
      conversationId,
      userId,
      'user',
      message
    );

    const turnResult = await runAssistantTurn({
      userId,
      conversationId,
      userMessage: message,
      language,
      materialId,
      subjectId,
    });

    db.prepare('INSERT INTO ai_messages (conversation_id, user_id, role, content, action_taken_json) VALUES (?, ?, ?, ?, ?)').run(
      conversationId,
      userId,
      'assistant',
      turnResult.reply,
      turnResult.actionsTaken.length > 0 ? JSON.stringify(turnResult.actionsTaken) : null
    );
    db.prepare("UPDATE ai_conversations SET updated_at = datetime('now') WHERE id = ?").run(conversationId);

    res.json({
      conversationId,
      reply: turnResult.reply,
      actionsTaken: turnResult.actionsTaken,
      snapshot: getDashboardSnapshot(userId),
    });
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));

// ---------- STUDY HUB NOTES & LINKS ----------
platformRouter.get('/study-hub', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const notes = db
    .prepare('SELECT n.*, s.name as subject_name, s.name_ar as subject_name_ar FROM notes n LEFT JOIN subjects s ON s.id = n.subject_id WHERE n.user_id = ? ORDER BY n.updated_at DESC')
    .all(userId);
  const links = db
    .prepare('SELECT l.*, s.name as subject_name, s.name_ar as subject_name_ar FROM saved_links l LEFT JOIN subjects s ON s.id = l.subject_id WHERE l.user_id = ? ORDER BY l.id DESC')
    .all(userId);
  res.json({ notes, links });
});

platformRouter.post('/notes', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const title = sanitizeText(req.body?.title, 150);
  const content = sanitizeText(req.body?.content, 10000);
  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  const saveToMaterials = Boolean(req.body?.saveToMaterials);
  if (!title || !content) {
    res.status(400).json({ error: 'Title and note content are required.', errorAr: 'العنوان ومحتوى الملاحظة مطلوبان.' });
    return;
  }

  let validSubjectId: number | null = null;
  if (subjectId) {
    const own = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId);
    if (own) validSubjectId = subjectId;
  }

  let materialId: number | null = null;
  if (saveToMaterials) {
    const summary = content.replace(/\s+/g, ' ').trim().slice(0, 240);
    const mRes = db
      .prepare(`
        INSERT INTO materials (
          user_id, subject_id, title, type, content_category, mime_type, file_size,
          summary, raw_text, ai_processed, status, current_version, updated_at
        ) VALUES (?, ?, ?, 'note', 'note', 'text/plain', ?, ?, ?, 1, 'ready', 1, datetime('now'))
      `)
      .run(userId, validSubjectId, title, Buffer.byteLength(content, 'utf8'), summary, content);
    materialId = Number(mRes.lastInsertRowid);
    db.prepare('INSERT INTO material_chunks (material_id, user_id, chunk_index, page_number, content) VALUES (?, ?, 0, 1, ?)').run(
      materialId,
      userId,
      content
    );
    db.prepare(`
      INSERT INTO material_versions (material_id, user_id, version_number, file_size, mime_type, raw_text, summary, status, notes)
      VALUES (?, ?, 1, ?, 'text/plain', ?, ?, 'ready', ?)
    `).run(materialId, userId, Buffer.byteLength(content, 'utf8'), content, summary, 'ملاحظة دراسية');
  }

  const info = db
    .prepare('INSERT INTO notes (user_id, subject_id, material_id, title, content) VALUES (?, ?, ?, ?, ?)')
    .run(userId, validSubjectId, materialId, title, content);
  res.status(201).json({
    note: db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(info.lastInsertRowid)),
    materialId,
    savedToMaterials: Boolean(materialId),
  });
});

platformRouter.delete('/notes/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM notes WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

platformRouter.post('/links', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const title = sanitizeText(req.body?.title, 150);
  const urlRes = validateUrl(req.body?.url);
  if (!title) {
    res.status(400).json({ error: 'Please enter a link title.', errorAr: 'يرجى إدخال عنوان الرابط.' });
    return;
  }
  if (!urlRes.valid || !urlRes.data) {
    res.status(400).json({ error: urlRes.errorEn, errorAr: urlRes.errorAr });
    return;
  }
  const info = db
    .prepare('INSERT INTO saved_links (user_id, subject_id, title, url, description) VALUES (?, ?, ?, ?, ?)')
    .run(req.user!.id, req.body?.subjectId ? Number(req.body.subjectId) : null, title, urlRes.data, sanitizeText(req.body?.description, 300));
  res.status(201).json({ link: db.prepare('SELECT * FROM saved_links WHERE id = ?').get(Number(info.lastInsertRowid)) });
});

platformRouter.delete('/links/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM saved_links WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true });
});

// ---------- REPORTS & NOTIFICATIONS ----------
platformRouter.get('/reports', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const snapshot = getDashboardSnapshot(userId);
  const quizTrend = db
    .prepare(`
      SELECT qa.id, q.title, qa.percentage, qa.score, qa.total_questions, substr(qa.completed_at, 1, 10) as date
      FROM quiz_attempts qa JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.user_id = ?
      ORDER BY qa.id ASC
    `)
    .all(userId);

  const studyConsistency = db
    .prepare(`
      SELECT substr(scheduled_date, 1, 10) as date,
             SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
             COUNT(*) as total
      FROM tasks
      WHERE user_id = ? AND task_type != 'break'
      GROUP BY substr(scheduled_date, 1, 10)
      ORDER BY date ASC
      LIMIT 14
    `)
    .all(userId);

  const strengths = db
    .prepare(`
      SELECT st.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM strengths st LEFT JOIN subjects s ON s.id = st.subject_id
      WHERE st.user_id = ?
      ORDER BY st.average_score DESC
    `)
    .all(userId);

  const materialsAnalytics = getMaterialsAnalytics(userId);
  const tutorAnalytics = getTutorAnalytics(userId);
  const quizAnalytics = getQuizAnalytics(userId);
  const questAnalytics = getQuestAnalyticsForReports(userId);

  res.json({
    snapshot,
    quizTrend,
    studyConsistency,
    strengths,
    materialsAnalytics,
    tutorAnalytics,
    quizAnalytics,
    questAnalytics,
  });
});

platformRouter.patch('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});
