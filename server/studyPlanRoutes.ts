import { Router } from 'express';
import type { Response } from 'express';
import { db } from './db.ts';
import { rateLimit, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { asyncHandler } from './http.ts';
import {
  activateStudyPlan,
  adaptStudyPlanWorkflow,
  addDaysIso,
  applyDraftDecision,
  buildRescheduleProposal,
  completeTaskWorkflow,
  createNotification,
  createStudyTaskSafe,
  dayOfWeekSatToFri,
  detectCommitmentConflicts,
  findFreeSlotForUser,
  getDashboardSnapshot,
  getStudyPlanOverview,
  parseAllowedStudyDays,
  recalculateStudentState,
  todayIso,
} from './engine.ts';
import { sendAiRouteError } from './ai.ts';
import {
  askStudyPlanAiForChange,
  classifyInboxItemWithAI,
  generateWeeklyPlanDraft,
  proposeProjectStagesWithAI,
  runStudyPlanInterviewTurn,
} from './studyPlanAi.ts';
import { sanitizeText, timeToMinutes, validateDateStr, validateTimeRange } from './validation.ts';

export const studyPlanRouter = Router();

studyPlanRouter.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(getDashboardSnapshot(req.user!.id));
  } catch (err) {
    sendAiRouteError(res, err);
  }
});

// ---------- SUBJECTS & DETAILS ----------
studyPlanRouter.post('/subjects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const name = sanitizeText(req.body?.name, 80);
  const nameAr = sanitizeText(req.body?.nameAr, 80) || name;
  const description = sanitizeText(req.body?.description, 400);
  const icon = sanitizeText(req.body?.icon, 30) || 'book';
  const color = sanitizeText(req.body?.color, 20) || '#6D28D9';
  if (!name) {
    res.status(400).json({ error: 'Please enter a subject name.', errorAr: 'يرجى إدخال اسم المادة.' });
    return;
  }
  const duplicate = db
    .prepare('SELECT id FROM subjects WHERE user_id = ? AND LOWER(name) = LOWER(?)')
    .get(req.user!.id, name);
  if (duplicate) {
    res.status(409).json({ error: 'This subject already exists.', errorAr: 'هذه المادة موجودة بالفعل.' });
    return;
  }
  const info = db
    .prepare('INSERT INTO subjects (user_id, name, name_ar, description, icon, color) VALUES (?, ?, ?, ?, ?, ?)')
    .run(req.user!.id, name, nameAr, description, icon, color);
  const sId = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO curricula (subject_id, user_id, title) VALUES (?, ?, ?)').run(
    sId,
    req.user!.id,
    `${name} Curriculum`
  );
  recalculateStudentState(req.user!.id);
  res.status(201).json({ subject: db.prepare('SELECT * FROM subjects WHERE id = ?').get(sId) });
});

studyPlanRouter.get('/subjects/:id/details', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const subjectId = Number(req.params.id);
  const subject = db.prepare('SELECT * FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, userId);
  if (!subject) {
    res.status(404).json({ error: 'Subject not found.', errorAr: 'المادة غير موجودة.' });
    return;
  }
  const materials = db.prepare('SELECT * FROM materials WHERE subject_id = ? AND user_id = ? ORDER BY id DESC').all(subjectId, userId);
  const tasks = db.prepare('SELECT * FROM tasks WHERE subject_id = ? AND user_id = ? ORDER BY scheduled_date DESC').all(subjectId, userId);
  const quizzes = db.prepare('SELECT * FROM quizzes WHERE subject_id = ? AND user_id = ? ORDER BY id DESC').all(subjectId, userId);
  const weaknesses = db.prepare("SELECT * FROM weaknesses WHERE subject_id = ? AND user_id = ? AND status != 'resolved'").all(subjectId, userId);
  res.json({ subject, materials, tasks, quizzes, weaknesses });
});

// ---------- TASKS ----------
studyPlanRouter.get('/tasks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const tasks = db
    .prepare(`
      SELECT t.*, s.name as subject_name, s.name_ar as subject_name_ar, s.color as subject_color
      FROM tasks t
      LEFT JOIN subjects s ON s.id = t.subject_id
      WHERE t.user_id = ?
      ORDER BY t.scheduled_date ASC, t.start_time ASC
    `)
    .all(req.user!.id);
  res.json({ tasks });
});

studyPlanRouter.post('/tasks', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const title = sanitizeText(req.body?.title, 150);
  if (!title) {
    res.status(400).json({ error: 'Please enter a task title.', errorAr: 'يرجى إدخال عنوان المهمة.' });
    return;
  }
  const dateRes = validateDateStr(req.body?.scheduledDate || todayIso());
  if (!dateRes.valid || !dateRes.data) {
    res.status(400).json({ error: dateRes.errorEn, errorAr: dateRes.errorAr });
    return;
  }

  let startTime: string | undefined;
  let endTime: string | undefined;
  let durationMinutes = Number(req.body?.durationMinutes) || 25;

  if (req.body?.startTime && req.body?.endTime) {
    const timeRes = validateTimeRange(req.body.startTime, req.body.endTime);
    if (!timeRes.valid || !timeRes.data) {
      res.status(400).json({ error: timeRes.errorEn, errorAr: timeRes.errorAr });
      return;
    }
    startTime = timeRes.data.startTime;
    endTime = timeRes.data.endTime;
    durationMinutes = timeRes.data.durationMinutes;
  }

  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  if (subjectId) {
    const own = db.prepare('SELECT id FROM subjects WHERE id = ? AND user_id = ?').get(subjectId, req.user!.id);
    if (!own) {
      res.status(403).json({ error: 'Invalid subject reference.', errorAr: 'المادة المحددة غير صالحة.' });
      return;
    }
  }

  const result = createStudyTaskSafe(req.user!.id, {
    title,
    description: sanitizeText(req.body?.description, 500),
    subjectId,
    weeklyGoalId: req.body?.weeklyGoalId ? Number(req.body.weeklyGoalId) : null,
    materialId: req.body?.materialId ? Number(req.body.materialId) : null,
    unitId: req.body?.unitId ? Number(req.body.unitId) : null,
    projectId: req.body?.projectId ? Number(req.body.projectId) : null,
    scheduledDate: dateRes.data,
    startTime,
    endTime,
    durationMinutes,
    taskType: sanitizeText(req.body?.taskType, 30) || 'study',
    category: sanitizeText(req.body?.category, 30) || sanitizeText(req.body?.taskType, 30) || 'study',
    isFixed: Boolean(req.body?.isFixed),
    deadline: req.body?.deadline ? sanitizeText(req.body.deadline, 15) : null,
    priority: sanitizeText(req.body?.priority, 20) || 'medium',
    source: 'manual',
  });

  if (!result.ok) {
    res.status(409).json({ error: result.errorEn, errorAr: result.errorAr });
    return;
  }

  res.status(201).json({ task: result.task, snapshot: getDashboardSnapshot(req.user!.id) });
});

studyPlanRouter.patch('/tasks/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const taskId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Task not found.', errorAr: 'المهمة غير موجودة.' });
    return;
  }

  const title = sanitizeText(req.body?.title, 150) || String(existing.title);
  const description =
    req.body?.description !== undefined ? sanitizeText(req.body.description, 500) : String(existing.description || '');
  const subjectId = req.body?.subjectId !== undefined ? (req.body.subjectId ? Number(req.body.subjectId) : null) : existing.subject_id;
  const scheduledDate = req.body?.scheduledDate ? sanitizeText(req.body.scheduledDate, 15) : String(existing.scheduled_date);
  const startTime = req.body?.startTime ? sanitizeText(req.body.startTime, 10) : String(existing.start_time);
  const endTime = req.body?.endTime ? sanitizeText(req.body.endTime, 10) : String(existing.end_time);
  const priority = sanitizeText(req.body?.priority, 20) || String(existing.priority || 'medium');
  const category = sanitizeText(req.body?.category, 30) || String(existing.category || existing.task_type || 'study');
  const deadline = req.body?.deadline !== undefined ? sanitizeText(req.body.deadline, 15) || null : existing.deadline;
  const isFixed = req.body?.isFixed !== undefined ? (req.body.isFixed ? 1 : 0) : Number(existing.is_fixed || 0);

  const materialId = req.body?.materialId !== undefined ? (req.body.materialId ? Number(req.body.materialId) : null) : existing.material_id;
  const unitId = req.body?.unitId !== undefined ? (req.body.unitId ? Number(req.body.unitId) : null) : existing.unit_id;

  const dateCheck = validateDateStr(scheduledDate);
  if (!dateCheck.valid || !dateCheck.data) {
    res.status(400).json({ error: dateCheck.errorEn, errorAr: dateCheck.errorAr });
    return;
  }
  const normalizedDate = dateCheck.data;

  const timeRes = validateTimeRange(startTime, endTime);
  if (!timeRes.valid || !timeRes.data) {
    res.status(400).json({ error: timeRes.errorEn, errorAr: timeRes.errorAr });
    return;
  }

  const newS = timeToMinutes(timeRes.data.startTime);
  const newE = timeToMinutes(timeRes.data.endTime);

  const otherTasks = db
    .prepare(
      "SELECT id, title, start_time, end_time FROM tasks WHERE user_id = ? AND id != ? AND scheduled_date = ? AND status NOT IN ('missed', 'postponed', 'rescheduled')"
    )
    .all(userId, taskId, normalizedDate) as Array<{ id: number; title: string; start_time: string; end_time: string }>;

  const taskConflict = otherTasks.find((t) => {
    const s = timeToMinutes(t.start_time);
    const e = timeToMinutes(t.end_time);
    return newS < e && newE > s;
  });
  if (taskConflict) {
    res.status(409).json({
      error: `Time conflict with "${taskConflict.title}" (${taskConflict.start_time}–${taskConflict.end_time}).`,
      errorAr: `فيه تعارض في المواعيد مع "${taskConflict.title}" (${taskConflict.start_time}–${taskConflict.end_time}).`,
    });
    return;
  }

  if (!isFixed) {
    const satFriDay = dayOfWeekSatToFri(normalizedDate);
    const fixedComms = db
      .prepare('SELECT id, title, start_time, end_time FROM weekly_commitments WHERE user_id = ? AND day_of_week = ? AND is_fixed = 1')
      .all(userId, satFriDay) as Array<{ id: number; title: string; start_time: string; end_time: string }>;
    const fixedConflict = fixedComms.find((c) => {
      const s = timeToMinutes(c.start_time);
      const e = timeToMinutes(c.end_time);
      return newS < e && newE > s;
    });
    if (fixedConflict) {
      res.status(409).json({
        error: `Overlaps with fixed commitment "${fixedConflict.title}" (${fixedConflict.start_time}–${fixedConflict.end_time}).`,
        errorAr: `الوقت ده متعارض مع التزام ثابت "${fixedConflict.title}" (${fixedConflict.start_time}–${fixedConflict.end_time}).`,
      });
      return;
    }
  }

  db.prepare(`
    UPDATE tasks
    SET title = ?, description = ?, subject_id = ?, material_id = ?, unit_id = ?, scheduled_date = ?, start_time = ?, end_time = ?,
        duration_minutes = ?, priority = ?, category = ?, task_type = ?, deadline = ?, is_fixed = ?
    WHERE id = ? AND user_id = ?
  `).run(
    title,
    description,
    subjectId,
    materialId,
    unitId,
    normalizedDate,
    timeRes.data.startTime,
    timeRes.data.endTime,
    timeRes.data.durationMinutes,
    priority,
    category,
    category,
    deadline,
    isFixed,
    taskId,
    userId
  );

  recalculateStudentState(userId);
  res.json({ ok: true, task: db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId), snapshot: getDashboardSnapshot(userId) });
});

studyPlanRouter.patch('/tasks/:id/status', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const taskId = Number(req.params.id);
  const nextStatus = sanitizeText(req.body?.status, 20);
  if (!['pending', 'in_progress', 'partial', 'completed', 'missed', 'postponed'].includes(nextStatus)) {
    res.status(400).json({ error: 'Invalid task status.', errorAr: 'حالة المهمة غير صالحة.' });
    return;
  }

  const task = db.prepare('SELECT * FROM tasks WHERE id = ? AND user_id = ?').get(taskId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!task) {
    res.status(404).json({ error: 'Task not found.', errorAr: 'المهمة غير موجودة.' });
    return;
  }

  if (nextStatus === 'completed') {
    const result = completeTaskWorkflow(userId, taskId);
    if (!result.ok) {
      res.status(400).json({ error: result.errorEn, errorAr: result.errorAr });
      return;
    }
    db.prepare('UPDATE tasks SET completion_percent = 100 WHERE id = ? AND user_id = ?').run(taskId, userId);
    res.json({
      ok: true,
      buddyMessageEn: result.buddyMessageEn,
      buddyMessageAr: 'عاش! خلصت المهمة دي.',
      pointsAwarded: result.pointsAwarded,
      snapshot: getDashboardSnapshot(userId),
    });
    return;
  }

  const pct =
    nextStatus === 'partial'
      ? Math.min(90, Math.max(10, Number(req.body?.completionPercent) || 50))
      : nextStatus === 'pending'
        ? 0
        : Number(task.completion_percent || 0);

  db.prepare('UPDATE tasks SET status = ?, completion_percent = ? WHERE id = ? AND user_id = ?').run(
    nextStatus,
    pct,
    taskId,
    userId
  );

  if (nextStatus === 'missed' || nextStatus === 'postponed') {
    createNotification(
      userId,
      'missed',
      'Unfinished Task Saved',
      'مهمة محتاجة إعادة ترتيب',
      'Use Reschedule in My Study Plan to fit it cleanly into open time.',
      'في شوية حاجات ملحقتش تخلصها. تحب نرتبهم تاني في خطتك؟',
      'study-plan'
    );
  }

  recalculateStudentState(userId);
  res.json({
    ok: true,
    buddyMessageEn:
      nextStatus === 'missed' || nextStatus === 'postponed'
        ? "Let's move this task to a better time."
        : nextStatus === 'partial'
          ? 'Nice progress! We saved how far you got.'
          : nextStatus === 'in_progress'
            ? 'Focus session started. Keep going!'
            : undefined,
    buddyMessageAr:
      nextStatus === 'missed' || nextStatus === 'postponed'
        ? 'ولا يهمك! ممكن نرتبها في وقت أنسب بالجدول.'
        : nextStatus === 'partial'
          ? 'عاش، حفظنا إنك خلصت نص المهمة وتقدر تكملها بعدين.'
          : nextStatus === 'in_progress'
            ? 'بدأت الجلسة! كمل وربنا معاك.'
            : undefined,
    snapshot: getDashboardSnapshot(userId),
  });
});

studyPlanRouter.delete('/tasks/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const info = db.prepare('DELETE FROM tasks WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Task not found.', errorAr: 'المهمة غير موجودة.' });
    return;
  }
  recalculateStudentState(req.user!.id);
  res.json({ ok: true, snapshot: getDashboardSnapshot(req.user!.id) });
});

// ---------- STUDY PLAN CALENDAR, ICS & AI SCHEDULER ----------
studyPlanRouter.post('/study-plan/adapt', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const reason = req.body?.reason === 'need_break' ? 'need_break' : 'rebalance';
  const result = adaptStudyPlanWorkflow(req.user!.id, reason);
  res.json({ ...result, snapshot: getDashboardSnapshot(req.user!.id) });
});

studyPlanRouter.get('/study-plan/overview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const weekOffset = Math.max(-4, Math.min(8, Number(req.query.weekOffset) || 0));
    res.json(getStudyPlanOverview(req.user!.id, weekOffset));
  } catch (err) {
    sendAiRouteError(res, err);
  }
});

function formatIcsDateTime(dateIso: string, timeStr: string): string {
  const cleanDate = dateIso.replace(/-/g, '');
  const parts = (timeStr || '09:00').split(':');
  const hh = String(parts[0] || '09').padStart(2, '0');
  const mm = String(parts[1] || '00').padStart(2, '0');
  return `${cleanDate}T${hh}${mm}00`;
}

function escapeIcsText(text: string): string {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

studyPlanRouter.get('/study-plan/export.ics', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const weekOffset = Math.max(-4, Math.min(8, Number(req.query.weekOffset) || 0));
    const overview = getStudyPlanOverview(req.user!.id, weekOffset) as {
      days?: Array<{
        date: string;
        tasks?: Array<Record<string, unknown>>;
        commitments?: Array<Record<string, unknown>>;
      }>;
    };

    const lines: string[] = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//SmartEdu//Study Plan Calendar//EN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:SmartEdu Study Plan',
    ];

    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
    const days = Array.isArray(overview.days) ? overview.days : [];

    for (const day of days) {
      for (const task of day.tasks || []) {
        const dtStart = formatIcsDateTime(day.date, String(task.start_time || '16:00'));
        const dtEnd = formatIcsDateTime(day.date, String(task.end_time || '17:00'));
        const subject = String(task.subject_name || '');
        const summary = subject ? `[${subject}] ${String(task.title || 'Study Task')}` : String(task.title || 'Study Task');
        lines.push(
          'BEGIN:VEVENT',
          `UID:smartedu-task-${task.id}@smartedu.app`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART:${dtStart}`,
          `DTEND:${dtEnd}`,
          `SUMMARY:${escapeIcsText(summary)}`,
          `DESCRIPTION:${escapeIcsText(String(task.description || `Status: ${task.status || 'pending'}`))}`,
          'END:VEVENT'
        );
      }

      for (const comm of day.commitments || []) {
        const dtStart = formatIcsDateTime(day.date, String(comm.start_time || '09:00'));
        const dtEnd = formatIcsDateTime(day.date, String(comm.end_time || '10:00'));
        lines.push(
          'BEGIN:VEVENT',
          `UID:smartedu-comm-${comm.id}-${day.date}@smartedu.app`,
          `DTSTAMP:${nowStamp}`,
          `DTSTART:${dtStart}`,
          `DTEND:${dtEnd}`,
          `SUMMARY:${escapeIcsText(String(comm.title || 'Commitment'))}`,
          `DESCRIPTION:${escapeIcsText(`Category: ${String(comm.category || 'fixed')}`)}`,
          'END:VEVENT'
        );
      }
    }

    lines.push('END:VCALENDAR');
    const icsPayload = lines.join('\r\n');
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="smartedu-study-plan.ics"');
    res.send(icsPayload);
  } catch (err) {
    sendAiRouteError(res, err);
  }
});

function parseScheduleImagePayload(raw: unknown): { base64: string; mimeType: string } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const rawB64 = typeof obj.base64 === 'string' ? obj.base64.trim() : '';
  const mime = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : 'image/jpeg';
  if (!rawB64) return undefined;
  const allowedMimes = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  const safeMime = allowedMimes.has(mime) ? (mime === 'image/jpg' ? 'image/jpeg' : mime) : 'image/jpeg';
  const cleanB64 = rawB64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  if (!cleanB64 || cleanB64.length > 12_000_000) return undefined;
  return { base64: cleanB64, mimeType: safeMime };
}

studyPlanRouter.post('/study-plan/ai/interview', requireAuth, rateLimit('ai', 30, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const coveredTopics = Array.isArray(req.body?.coveredTopics) ? req.body.coveredTopics : [];
    const language = req.body?.language === 'en' ? 'en' : 'ar';
    const image = parseScheduleImagePayload(req.body?.image);
    const result = await runStudyPlanInterviewTurn({
      userId: req.user!.id,
      messages,
      coveredTopics,
      language,
      image,
    });
    res.json(result);
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));

studyPlanRouter.post('/study-plan/ai/generate-draft', requireAuth, rateLimit('ai', 15, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const messages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const manualSummary = sanitizeText(req.body?.manualSummary, 4000);
    const extractedScheduleNotes = sanitizeText(req.body?.extractedScheduleNotes, 4000);
    const language = req.body?.language === 'en' ? 'en' : 'ar';
    const allowedStudyDays = Array.isArray(req.body?.allowedStudyDays)
      ? parseAllowedStudyDays(req.body.allowedStudyDays)
      : undefined;
    const result = await generateWeeklyPlanDraft({
      userId: req.user!.id,
      messages,
      manualSummary: [manualSummary, extractedScheduleNotes].filter(Boolean).join('\n'),
      language,
      allowedStudyDays,
    });
    res.json(result);
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));

studyPlanRouter.post('/study-plan/ai/ask', requireAuth, rateLimit('ai', 25, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const image = parseScheduleImagePayload(req.body?.image);
    const rawMsg = sanitizeText(req.body?.message, 2000);
    const language = req.body?.language === 'en' ? 'en' : 'ar';
    const message =
      rawMsg ||
      (image
        ? language === 'en'
          ? 'Please read my attached weekly schedule image and add its fixed classes/activities to my study plan.'
          : 'اقرأ صورة الجدول الأسبوعي دي وضيف المواعيد والحصص الموجودة فيها لجدولي.'
        : '');
    if (!message) {
      res.status(400).json({ error: 'Please write your request or attach a schedule image.', errorAr: 'اكتب طلبك أو ابعت صورة الجدول الأول عشان أقدر أساعدك.' });
      return;
    }
    const result = await askStudyPlanAiForChange({
      userId: req.user!.id,
      message,
      language,
      image,
    });
    res.json(result);
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));

studyPlanRouter.post('/study-plan/approve-plan', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const summary = activateStudyPlan(userId, req.body || { mode: 'manual' });
    res.json({
      ok: true,
      ...summary,
      messageAr: 'جدولك الأسبوعي جاهز! يلا نشوف هتعمل إيه الأسبوع ده.',
      messageEn: 'Your weekly study plan is active!',
      overview: getStudyPlanOverview(userId, 0),
      snapshot: getDashboardSnapshot(userId),
    });
  } catch (err) {
    sendAiRouteError(res, err);
  }
});

studyPlanRouter.post('/study-plan/reset-plan', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  db.prepare('UPDATE student_profiles SET study_plan_created = 0 WHERE user_id = ?').run(userId);
  res.json({ ok: true, overview: getStudyPlanOverview(userId, 0) });
});

studyPlanRouter.post('/study-plan/reschedule/preview', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    res.json(buildRescheduleProposal(req.user!.id));
  } catch (err) {
    sendAiRouteError(res, err);
  }
});

studyPlanRouter.post('/study-plan/drafts/:id/decision', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const draftId = Number(req.params.id);
    const decision = req.body?.decision === 'approve' ? 'approve' : 'reject';
    const result = applyDraftDecision(userId, draftId, decision);
    res.json({
      ...result,
      overview: getStudyPlanOverview(userId, Number(req.body?.weekOffset) || 0),
      snapshot: getDashboardSnapshot(userId),
    });
  } catch (err) {
    sendAiRouteError(res, err);
  }
});

studyPlanRouter.post('/study-plan/commitments', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const title = sanitizeText(req.body?.title, 150);
  const category = sanitizeText(req.body?.category, 30) || 'school';
  const startTime = sanitizeText(req.body?.startTime, 10);
  const endTime = sanitizeText(req.body?.endTime, 10);
  const isFixed = req.body?.isFixed === false ? 0 : 1;
  const daysOfWeek: number[] = Array.isArray(req.body?.daysOfWeek)
    ? req.body.daysOfWeek.map((d: unknown) => Math.max(0, Math.min(6, Number(d) || 0)))
    : [Math.max(0, Math.min(6, Number(req.body?.dayOfWeek) || 0))];

  if (!title) {
    res.status(400).json({ error: 'Title is required.', errorAr: 'اكتب اسم النشاط أو الموعد الأول.' });
    return;
  }
  const timeRes = validateTimeRange(startTime, endTime);
  if (!timeRes.valid || !timeRes.data) {
    res.status(400).json({ error: timeRes.errorEn, errorAr: timeRes.errorAr });
    return;
  }

  const ins = db.prepare(
    'INSERT INTO weekly_commitments (user_id, day_of_week, title, category, start_time, end_time, is_fixed, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const notesVal = sanitizeText(req.body?.notes, 250);
  const tx = db.transaction(() => {
    for (const d of daysOfWeek) {
      ins.run(userId, d, title, category, timeRes.data!.startTime, timeRes.data!.endTime, isFixed, notesVal);
    }
    if (Array.isArray(req.body?.availableWindows) && req.body.availableWindows.length > 0) {
      db.prepare('UPDATE student_profiles SET available_windows_json = ? WHERE user_id = ?').run(
        JSON.stringify(req.body.availableWindows),
        userId
      );
    }
    if (Array.isArray(req.body?.allowedStudyDays) && req.body.allowedStudyDays.length > 0) {
      db.prepare('UPDATE student_profiles SET allowed_study_days_json = ? WHERE user_id = ?').run(
        JSON.stringify(parseAllowedStudyDays(req.body.allowedStudyDays)),
        userId
      );
    }
  });
  tx();

  const conflicts = detectCommitmentConflicts(userId);
  res.status(201).json({
    ok: true,
    conflicts,
    messageAr:
      conflicts.length > 0
        ? 'اتحفظ تعديل الجدول، بس فيه تعارض في المواعيد مع جلسة مذاكرة، محتاجين نراجعه.'
        : 'اتحفظ تعديل الجدول بنجاح.',
    overview: getStudyPlanOverview(userId, 0),
  });
});

studyPlanRouter.patch('/study-plan/availability', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const windows = Array.isArray(req.body?.availableWindows)
    ? req.body.availableWindows.map((w: unknown) => String(w).trim()).filter((w: string) => /^\d{2}:\d{2}-\d{2}:\d{2}$/.test(w))
    : null;
  const allowedStudyDays = Array.isArray(req.body?.allowedStudyDays)
    ? parseAllowedStudyDays(req.body.allowedStudyDays)
    : null;
  const dailyAvailableMinutes =
    req.body?.dailyAvailableMinutes !== undefined
      ? Math.max(30, Math.min(720, Number(req.body.dailyAvailableMinutes) || 150))
      : null;

  db.transaction(() => {
    if (windows && windows.length > 0) {
      db.prepare('UPDATE student_profiles SET available_windows_json = ? WHERE user_id = ?').run(
        JSON.stringify(windows),
        userId
      );
    }
    if (allowedStudyDays && allowedStudyDays.length > 0) {
      db.prepare('UPDATE student_profiles SET allowed_study_days_json = ? WHERE user_id = ?').run(
        JSON.stringify(allowedStudyDays),
        userId
      );
    }
    if (dailyAvailableMinutes !== null) {
      db.prepare('UPDATE student_profiles SET daily_available_minutes = ? WHERE user_id = ?').run(
        dailyAvailableMinutes,
        userId
      );
    }
  })();

  res.json({
    ok: true,
    messageAr: 'تم تحديث أيام المذاكرة وأوقاتك المتاحة بنجاح!',
    messageEn: 'Study days and available windows updated!',
    overview: getStudyPlanOverview(userId, 0),
  });
});

studyPlanRouter.patch('/study-plan/commitments/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const commId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM weekly_commitments WHERE id = ? AND user_id = ?').get(commId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Commitment not found.', errorAr: 'الموعد مش موجود.' });
    return;
  }
  const title = sanitizeText(req.body?.title, 150) || String(existing.title);
  const startTime = sanitizeText(req.body?.startTime, 10) || String(existing.start_time);
  const endTime = sanitizeText(req.body?.endTime, 10) || String(existing.end_time);
  const timeRes = validateTimeRange(startTime, endTime);
  if (!timeRes.valid || !timeRes.data) {
    res.status(400).json({ error: timeRes.errorEn, errorAr: timeRes.errorAr });
    return;
  }
  const isFixed = req.body?.isFixed !== undefined ? (req.body.isFixed ? 1 : 0) : Number(existing.is_fixed);
  const dayOfWeek = req.body?.dayOfWeek !== undefined ? Math.max(0, Math.min(6, Number(req.body.dayOfWeek))) : Number(existing.day_of_week);

  db.prepare('UPDATE weekly_commitments SET day_of_week = ?, title = ?, start_time = ?, end_time = ?, is_fixed = ? WHERE id = ? AND user_id = ?').run(
    dayOfWeek,
    title,
    timeRes.data.startTime,
    timeRes.data.endTime,
    isFixed,
    commId,
    userId
  );

  const conflicts = detectCommitmentConflicts(userId);
  res.json({
    ok: true,
    conflicts,
    messageAr: conflicts.length > 0 ? 'فيه تعارض في المواعيد، محتاجين نراجعه.' : 'اتحفظ تعديل الجدول.',
    overview: getStudyPlanOverview(userId, 0),
  });
});

studyPlanRouter.delete('/study-plan/commitments/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM weekly_commitments WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true, overview: getStudyPlanOverview(req.user!.id, 0) });
});

studyPlanRouter.post('/study-plan/projects', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const title = sanitizeText(req.body?.title, 160);
  const deadline = sanitizeText(req.body?.deadline, 15) || addDaysIso(todayIso(), 4);
  if (!title) {
    res.status(400).json({ error: 'Title required.', errorAr: 'اكتب عنوان المشروع أو التكليف.' });
    return;
  }
  const pRes = db
    .prepare(`
      INSERT INTO study_projects (user_id, subject_id, title, project_type, description, deadline, priority, estimated_minutes, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `)
    .run(
      userId,
      req.body?.subjectId ? Number(req.body.subjectId) : null,
      title,
      sanitizeText(req.body?.projectType, 30) || 'project',
      sanitizeText(req.body?.description, 500),
      deadline,
      sanitizeText(req.body?.priority, 20) || 'high',
      Math.max(20, Number(req.body?.estimatedMinutes) || 90)
    );
  const projectId = Number(pRes.lastInsertRowid);
  res.status(201).json({
    ok: true,
    projectId,
    messageAr: 'تمت إضافة التكليف أو المشروع لخطتك!',
    overview: getStudyPlanOverview(userId, 0),
  });
});

studyPlanRouter.patch('/study-plan/projects/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const projectId = Number(req.params.id);
  const status = sanitizeText(req.body?.status, 20);
  if (status && ['active', 'partial', 'completed', 'postponed'].includes(status)) {
    const pct = status === 'completed' ? 100 : status === 'partial' ? 50 : 0;
    db.prepare('UPDATE study_projects SET status = ?, progress_percent = ? WHERE id = ? AND user_id = ?').run(
      status,
      pct,
      projectId,
      userId
    );
  }
  res.json({ ok: true, overview: getStudyPlanOverview(userId, 0) });
});

studyPlanRouter.delete('/study-plan/projects/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM study_projects WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true, overview: getStudyPlanOverview(req.user!.id, 0) });
});

studyPlanRouter.post('/study-plan/projects/:id/ai-stages', requireAuth, rateLimit('ai', 15, 60_000), asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await proposeProjectStagesWithAI({
      userId: req.user!.id,
      projectId: Number(req.params.id),
    });
    res.json(result);
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));

studyPlanRouter.post('/study-plan/inbox', requireAuth, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const rawText = sanitizeText(req.body?.rawText, 500);
    if (!rawText && !sanitizeText(req.body?.title, 150)) {
      res.status(400).json({ error: 'Enter details.', errorAr: 'اكتب الحاجة الجديدة اللي عايز تضيفها.' });
      return;
    }

    let title = sanitizeText(req.body?.title, 150);
    let itemType = sanitizeText(req.body?.itemType, 30);
    let subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
    let deadline = req.body?.deadline ? sanitizeText(req.body.deadline, 15) : null;
    let estimatedMinutes = Number(req.body?.estimatedMinutes) || 30;
    let priority = sanitizeText(req.body?.priority, 20) || 'medium';
    let aiClassified = 0;

    if (rawText && (!title || req.body?.useAi !== false)) {
      const classified = await classifyInboxItemWithAI({ userId, rawText });
      title = title || classified.title;
      itemType = itemType || classified.itemType;
      subjectId = subjectId || classified.subjectId;
      deadline = deadline || classified.deadline;
      estimatedMinutes = classified.estimatedMinutes;
      priority = classified.priority;
      aiClassified = classified.aiClassified ? 1 : 0;
    }

    db.prepare(`
      INSERT INTO daily_inbox (user_id, raw_text, title, item_type, subject_id, deadline, estimated_minutes, priority, status, ai_classified)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'unscheduled', ?)
    `).run(userId, rawText || title, title, itemType || 'homework', subjectId, deadline, estimatedMinutes, priority, aiClassified);

    res.status(201).json({
      ok: true,
      messageAr: 'تم الحفظ في صندوق الإضافات وتقدر تجدولها بضغطة!',
      overview: getStudyPlanOverview(userId, 0),
    });
  } catch (err) {
    sendAiRouteError(res, err);
  }
}));

studyPlanRouter.post('/study-plan/inbox/:id/schedule', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const inboxId = Number(req.params.id);
  const item = db.prepare('SELECT * FROM daily_inbox WHERE id = ? AND user_id = ?').get(inboxId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!item) {
    res.status(404).json({ error: 'Inbox item not found.', errorAr: 'العنصر غير موجود.' });
    return;
  }

  const targetDate = sanitizeText(req.body?.scheduledDate, 15) || todayIso();
  const catMap: Record<string, string> = {
    new_lesson: 'study',
    homework: 'homework',
    project: 'project',
    exam: 'exam_prep',
    personal: 'personal',
  };
  const cat = catMap[String(item.item_type)] || 'study';

  if (item.item_type === 'project' || item.item_type === 'exam') {
    db.prepare(`
      INSERT INTO study_projects (user_id, subject_id, title, project_type, description, deadline, priority, estimated_minutes, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')
    `).run(
      userId,
      item.subject_id || null,
      item.title,
      item.item_type === 'exam' ? 'exam' : 'project',
      item.raw_text,
      item.deadline || addDaysIso(todayIso(), 3),
      item.priority || 'high',
      item.estimated_minutes || 60
    );
  }

  const created = createStudyTaskSafe(userId, {
    title: String(item.title),
    description: String(item.raw_text || ''),
    subjectId: item.subject_id ? Number(item.subject_id) : null,
    inboxItemId: inboxId,
    scheduledDate: targetDate,
    durationMinutes: Number(item.estimated_minutes) || 30,
    taskType: cat,
    category: cat,
    deadline: item.deadline ? String(item.deadline) : null,
    priority: String(item.priority || 'medium'),
    source: 'inbox',
  });

  if (!created.ok) {
    res.status(409).json({ error: created.errorEn, errorAr: created.errorAr });
    return;
  }

  db.prepare("UPDATE daily_inbox SET status = 'scheduled' WHERE id = ? AND user_id = ?").run(inboxId, userId);
  res.json({
    ok: true,
    messageAr: 'اتضافت للجدول في أنسب وقت فاضي!',
    overview: getStudyPlanOverview(userId, 0),
    snapshot: getDashboardSnapshot(userId),
  });
});

studyPlanRouter.delete('/study-plan/inbox/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('DELETE FROM daily_inbox WHERE id = ? AND user_id = ?').run(Number(req.params.id), req.user!.id);
  res.json({ ok: true, overview: getStudyPlanOverview(req.user!.id, 0) });
});

studyPlanRouter.post('/study-plan/daily-followup', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const items = Array.isArray(req.body?.items)
    ? (req.body.items as Array<{ taskId: number; status: string; completionPercent?: number }>)
    : [];

  let completedNow = 0;
  let unfinishedCount = 0;

  for (const item of items) {
    if (!item?.taskId) continue;
    if (item.status === 'completed') {
      const done = completeTaskWorkflow(userId, item.taskId);
      if (done.ok) {
        db.prepare('UPDATE tasks SET completion_percent = 100 WHERE id = ? AND user_id = ?').run(item.taskId, userId);
        completedNow += 1;
      }
    } else if (['partial', 'missed', 'postponed'].includes(item.status)) {
      const pct = item.status === 'partial' ? Math.min(90, Math.max(10, Number(item.completionPercent) || 50)) : 0;
      db.prepare('UPDATE tasks SET status = ?, completion_percent = ? WHERE id = ? AND user_id = ?').run(
        item.status,
        pct,
        item.taskId,
        userId
      );
      unfinishedCount += 1;
    }
  }

  recalculateStudentState(userId);
  const proposal = unfinishedCount > 0 ? buildRescheduleProposal(userId) : null;

  res.json({
    ok: true,
    completedNow,
    unfinishedCount,
    proposal,
    messageAr:
      unfinishedCount > 0
        ? 'تمام، حفظنا متابعة اليوم. في شوية حاجات ملحقتش تخلصها، تحب نرتبهم تاني في باقي الأسبوع؟'
        : 'عاش يا بطل! خلصت مراجعة اليوم كله بنجاح.',
    overview: getStudyPlanOverview(userId, 0),
    snapshot: getDashboardSnapshot(userId),
  });
});

studyPlanRouter.patch('/study-plan/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const p = req.body || {};
  const nTasks = p.notify_tasks ?? p.notifyTasks;
  const nMissed = p.notify_missed ?? p.notifyMissed;
  const nReminders = p.notify_plan_reminders ?? p.notifyPlanReminders;
  const nDeadlines = p.notify_deadlines ?? p.notifyDeadlines;
  const nAi = p.notify_ai ?? p.notifyAi;

  db.prepare(`
    UPDATE student_preferences
    SET notify_tasks = COALESCE(?, notify_tasks),
        notify_missed = COALESCE(?, notify_missed),
        notify_plan_reminders = COALESCE(?, notify_plan_reminders),
        notify_deadlines = COALESCE(?, notify_deadlines),
        notify_ai = COALESCE(?, notify_ai),
        updated_at = datetime('now')
    WHERE user_id = ?
  `).run(
    nTasks !== undefined ? (nTasks ? 1 : 0) : null,
    nMissed !== undefined ? (nMissed ? 1 : 0) : null,
    nReminders !== undefined ? (nReminders ? 1 : 0) : null,
    nDeadlines !== undefined ? (nDeadlines ? 1 : 0) : null,
    nAi !== undefined ? (nAi ? 1 : 0) : null,
    userId
  );
  res.json({
    ok: true,
    messageAr: 'اتحفظت تفضيلات التنبيهات بنجاح!',
    preferences: db.prepare('SELECT * FROM student_preferences WHERE user_id = ?').get(userId),
    overview: getStudyPlanOverview(userId, 0),
  });
});

studyPlanRouter.post('/recommendations/:id/accept', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const recId = Number(req.params.id);
  const rec = db.prepare('SELECT * FROM ai_recommendations WHERE id = ? AND user_id = ?').get(recId, userId) as
    | Record<string, unknown>
    | undefined;
  if (!rec) {
    res.status(404).json({ error: 'Recommendation not found.', errorAr: 'التوصية غير موجودة.' });
    return;
  }
  if (rec.status === 'accepted') {
    res.status(400).json({ error: 'Already added to study plan.', errorAr: 'تمت إضافتها للخطة بالفعل.' });
    return;
  }

  const profile = db.prepare('SELECT preferred_language FROM student_profiles WHERE user_id = ?').get(userId) as
    | { preferred_language: string }
    | undefined;
  const isAr = profile?.preferred_language === 'ar';
  const slot = findFreeSlotForUser(userId, todayIso(), Number(rec.duration_minutes) || 20);
  const created = createStudyTaskSafe(userId, {
    title: String(isAr ? rec.action_title_ar : rec.action_title_en),
    description: String(isAr ? rec.reason_ar : rec.reason_en),
    subjectId: rec.subject_id ? Number(rec.subject_id) : null,
    scheduledDate: slot.date,
    startTime: slot.startTime,
    endTime: slot.endTime,
    durationMinutes: Number(rec.duration_minutes) || 20,
    taskType: 'review',
    priority: 'high',
    source: 'ai',
  });

  if (!created.ok || !created.task) {
    res.status(409).json({ error: created.errorEn, errorAr: created.errorAr });
    return;
  }

  db.prepare("UPDATE ai_recommendations SET status = 'accepted', created_task_id = ? WHERE id = ?").run(
    created.task.id,
    recId
  );

  res.json({ ok: true, task: created.task, snapshot: getDashboardSnapshot(userId) });
});

// ---------- WEEKLY GOALS & SMART QUESTS ----------
studyPlanRouter.get('/quests', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const quests = db
    .prepare(`
      SELECT sq.*, s.name as subject_name, s.name_ar as subject_name_ar, wg.title as goal_title, wg.completed_count, wg.target_count
      FROM smart_quests sq
      LEFT JOIN subjects s ON s.id = sq.subject_id
      LEFT JOIN weekly_goals wg ON wg.id = sq.weekly_goal_id
      WHERE sq.user_id = ?
      ORDER BY sq.id DESC
    `)
    .all(userId) as Array<Record<string, unknown>>;

  const allMissions = db
    .prepare('SELECT * FROM quest_missions WHERE user_id = ? ORDER BY step_order ASC')
    .all(userId) as Array<Record<string, unknown>>;
  const missionMap = new Map<number, Array<Record<string, unknown>>>();
  for (const m of allMissions) {
    const qid = Number(m.quest_id);
    const list = missionMap.get(qid);
    if (list) list.push(m);
    else missionMap.set(qid, [m]);
  }

  const enriched = quests.map((q) => ({
    ...q,
    missions: missionMap.get(Number(q.id)) || [],
  }));

  const goals = db
    .prepare(`
      SELECT wg.*, s.name as subject_name, s.name_ar as subject_name_ar
      FROM weekly_goals wg
      LEFT JOIN subjects s ON s.id = wg.subject_id
      WHERE wg.user_id = ?
      ORDER BY wg.id DESC
    `)
    .all(userId);

  res.json({ quests: enriched, goals });
});

studyPlanRouter.post('/goals', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const title = sanitizeText(req.body?.title, 160);
  if (!title) {
    res.status(400).json({ error: 'Please enter a weekly goal.', errorAr: 'يرجى إدخال الهدف الأسبوعي.' });
    return;
  }
  const subjectId = req.body?.subjectId ? Number(req.body.subjectId) : null;
  const targetCount = Math.min(14, Math.max(2, Number(req.body?.targetCount) || 5));
  const today = todayIso();
  const weekEnd = addDaysIso(today, 6);

  let questId = 0;
  const tx = db.transaction(() => {
    const gRes = db
      .prepare(`
        INSERT INTO weekly_goals (user_id, subject_id, title, description, target_count, week_start, week_end)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(userId, subjectId, title, sanitizeText(req.body?.description, 300), targetCount, today, weekEnd);
    const goalId = Number(gRes.lastInsertRowid);

    const qRes = db
      .prepare(`
        INSERT INTO smart_quests (user_id, weekly_goal_id, subject_id, title, description, xp_reward)
        VALUES (?, ?, ?, ?, ?, 300)
      `)
      .run(userId, goalId, subjectId, `Quest: ${title}`, `Interactive 5-stage journey for "${title}"`);
    questId = Number(qRes.lastInsertRowid);

    const mIns = db.prepare(`
      INSERT INTO quest_missions (quest_id, user_id, step_order, mission_type, title, description, xp_reward, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const stages = [
      [1, 'concepts', 'Review Core Concepts', 'Clarify definitions and key rules', 50, 'active'],
      [2, 'practice', 'Guided Practice', 'Solve core exercises', 60, 'locked'],
      [3, 'quiz', 'Check Mastery Quiz', 'Complete a targeted quiz', 70, 'locked'],
      [4, 'review', 'Review Mistakes', 'Close weak points', 60, 'locked'],
      [5, 'challenge', 'Final Challenge', 'Demonstrate full mastery', 100, 'locked'],
    ] as const;

    const firstMissionId = Number(
      mIns.run(questId, userId, stages[0][0], stages[0][1], stages[0][2], stages[0][3], stages[0][4], stages[0][5]).lastInsertRowid
    );
    for (let i = 1; i < stages.length; i++) {
      const st = stages[i];
      mIns.run(questId, userId, st[0], st[1], st[2], st[3], st[4], st[5]);
    }

    createStudyTaskSafe(userId, {
      title: `${title}: ${stages[0][2]}`,
      subjectId,
      weeklyGoalId: goalId,
      questMissionId: firstMissionId,
      scheduledDate: today,
      durationMinutes: 25,
      taskType: 'study',
      priority: 'high',
      source: 'onboarding',
    });
  });
  tx();

  res.status(201).json({ ok: true, questId, snapshot: getDashboardSnapshot(userId) });
});

studyPlanRouter.post('/quests/missions/:id/complete', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const missionId = Number(req.params.id);
  const mission = db.prepare('SELECT * FROM quest_missions WHERE id = ? AND user_id = ?').get(missionId, userId) as
    | Record<string, unknown>
    | undefined;

  if (!mission) {
    res.status(404).json({ error: 'Mission not found.', errorAr: 'المهمة غير موجودة.' });
    return;
  }
  if (mission.status === 'locked') {
    res.status(400).json({
      error: 'Complete the previous mission first to unlock this stage.',
      errorAr: 'أكمل المرحلة السابقة أولاً لفتح هذه المرحلة.',
    });
    return;
  }
  if (mission.status === 'completed') {
    res.status(400).json({ error: 'Mission already completed.', errorAr: 'تم إكمال هذه المرحلة بالفعل.' });
    return;
  }

  const linkedTask = db
    .prepare("SELECT id FROM tasks WHERE quest_mission_id = ? AND user_id = ? AND status != 'completed' LIMIT 1")
    .get(missionId, userId) as { id: number } | undefined;

  if (linkedTask) {
    const result = completeTaskWorkflow(userId, linkedTask.id);
    res.json({ ...result, snapshot: getDashboardSnapshot(userId) });
    return;
  }

  const tx = db.transaction(() => {
    const nowIso = new Date().toISOString();
    db.prepare("UPDATE quest_missions SET status = 'completed', completed_at = ? WHERE id = ?").run(nowIso, missionId);
    const quest = db.prepare('SELECT * FROM smart_quests WHERE id = ?').get(mission.quest_id) as Record<string, unknown>;
    if (quest.weekly_goal_id) {
      db.prepare(`
        UPDATE weekly_goals
        SET completed_count = MIN(target_count, completed_count + 1),
            status = CASE WHEN completed_count + 1 >= target_count THEN 'completed' ELSE status END
        WHERE id = ?
      `).run(quest.weekly_goal_id);
    }
    const nextM = db
      .prepare("SELECT id FROM quest_missions WHERE quest_id = ? AND step_order > ? AND status = 'locked' ORDER BY step_order ASC LIMIT 1")
      .get(mission.quest_id, mission.step_order) as { id: number } | undefined;
    if (nextM) {
      db.prepare("UPDATE quest_missions SET status = 'active' WHERE id = ?").run(nextM.id);
    } else {
      db.prepare("UPDATE smart_quests SET status = 'completed' WHERE id = ?").run(mission.quest_id);
    }
    db.prepare('INSERT INTO points (user_id, amount, source_type, source_id, reason_en, reason_ar) VALUES (?, ?, ?, ?, ?, ?)').run(
      userId,
      Number(mission.xp_reward) || 50,
      'quest_mission',
      missionId,
      `Completed mission: ${mission.title}`,
      `إتمام مرحلة: ${mission.title}`
    );
    recalculateStudentState(userId);
  });
  tx();

  res.json({
    ok: true,
    buddyMessageEn: 'Mission conquered! Next stage unlocked.',
    buddyMessageAr: 'تم اجتياز المرحلة! تم فتح المرحلة التالية.',
    snapshot: getDashboardSnapshot(userId),
  });
});

// ---------- MIND SPACE ADAPTIVE STATE ----------
studyPlanRouter.post('/mind-space', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const state = sanitizeText(req.body?.state, 30);
  const validStates = ['focused', 'distracted', 'tired', 'need_break', 'ready_challenge'];
  if (!validStates.includes(state)) {
    res.status(400).json({ error: 'Invalid study state.', errorAr: 'حالة غير صالحة.' });
    return;
  }

  db.prepare("UPDATE student_profiles SET mind_state = ?, mind_state_updated_at = datetime('now') WHERE user_id = ?").run(
    state,
    userId
  );

  let adapted = null;
  if (state === 'need_break' && req.body?.adaptPlan !== false) {
    adapted = adaptStudyPlanWorkflow(userId, 'need_break');
  }

  res.json({
    ok: true,
    state,
    adapted,
    snapshot: getDashboardSnapshot(userId),
  });
});
