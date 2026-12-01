import { Router } from 'express';
import type { NextFunction, Response } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { db, getOwnerEmail, getPlatformSetting, getPublicBranding, setPlatformSetting } from './db.ts';
import { hashPassword, requireAuth } from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { initializeStudentOnboarding, createNotification } from './engine.ts';
import {
  getMailerStatus,
  isMailerConfigured,
  sendPasswordResetEmail,
  sendStudentInviteEmail,
  sendTestEmail,
} from './mailer.ts';
import { sanitizeText, validateEmail, validatePassword } from './validation.ts';
import { getAiProviderStatus } from './aiProvider.ts';
import { asyncHandler } from './http.ts';
import { getBackupStatus, runBackup } from './backup.ts';

export const adminRouter = Router();

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({
      error: 'Owner / Admin access required.',
      errorAr: 'هذه الصفحة مخصصة لمالك المنصة فقط.',
    });
    return;
  }
  next();
}

adminRouter.use('/admin', requireAuth, requireAdmin);


adminRouter.get('/admin/ats/school-types', (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare(`
      SELECT t.*, (SELECT COUNT(*) FROM student_profiles sp WHERE sp.ats_school_type_id = t.id) AS students
      FROM ats_school_types t ORDER BY t.id
    `)
    .all() as Array<Record<string, unknown>>;
  const specs = db
    .prepare('SELECT school_type_id, name_ar, group_code FROM ats_specializations ORDER BY sort_order, id')
    .all() as Array<{ school_type_id: number; name_ar: string; group_code: string }>;
  res.json({
    schoolTypes: rows.map((r) => ({
      id: Number(r.id),
      nameAr: String(r.name_ar),
      governorates: String(r.governorates || ''),
      confidence: String(r.confidence || ''),
      provisional: Number(r.provisional) === 1,
      reviewed: Number(r.reviewed) === 1,
      reviewNote: String(r.review_note || ''),
      students: Number(r.students || 0),
      cultural: JSON.parse(String(r.cultural_json || '[]')),
      specializations: specs.filter((x) => x.school_type_id === Number(r.id)).map((x) => ({ nameAr: x.name_ar, groupCode: x.group_code })),
    })),
  });
});

adminRouter.patch('/admin/ats/school-types/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const row = db.prepare('SELECT id FROM ats_school_types WHERE id = ?').get(id);
  if (!row) {
    res.status(404).json({ error: 'School type not found.', errorAr: 'نوع المدرسة غير موجود.' });
    return;
  }
  const reviewed = req.body?.reviewed ? 1 : 0;
  const note = String(req.body?.reviewNote ?? '').slice(0, 500);
  // A school type reviewed by the owner is no longer provisional.
  db.prepare('UPDATE ats_school_types SET reviewed = ?, review_note = ?, provisional = ? WHERE id = ?').run(
    reviewed,
    note,
    reviewed ? 0 : 1,
    id
  );
  res.json({ ok: true });
});

adminRouter.get('/admin/overview', (_req: AuthenticatedRequest, res: Response) => {
  const platformAgg = db
    .prepare(`
      SELECT
        (SELECT COUNT(*) FROM users) as totalUsers,
        (SELECT COUNT(*) FROM users WHERE role = 'student') as totalStudents,
        (SELECT COUNT(*) FROM users WHERE role = 'admin') as totalAdmins,
        (SELECT COUNT(*) FROM users WHERE COALESCE(is_active, 1) = 1) as activeAccounts,
        (SELECT COUNT(*) FROM users WHERE COALESCE(email_verified, 1) = 1) as verifiedAccounts,
        (SELECT COUNT(*) FROM materials WHERE COALESCE(is_deleted, 0) = 0) as materialsCount,
        (SELECT COUNT(*) FROM tasks WHERE status = 'completed') as tasksCompleted,
        (SELECT COUNT(*) FROM tasks) as tasksTotal,
        (SELECT COUNT(*) FROM quiz_attempts) as quizAttempts,
        (SELECT COALESCE(ROUND(AVG(percentage)), 0) FROM quiz_attempts) as avgQuizScore,
        (SELECT COUNT(*) FROM user_feedback) as feedbackCount,
        (SELECT COUNT(*) FROM client_error_logs) as errorsCount,
        (SELECT COUNT(*) FROM hub_reports WHERE status = 'pending') as pendingReports,
        (SELECT COUNT(*) FROM student_exams WHERE exam_date >= date('now')) as upcomingExamsCount
    `)
    .get() as Record<string, number>;

  const topLearners = db
    .prepare(`
      SELECT
        u.id,
        u.full_name,
        u.email,
        COALESCE(st.current_streak, 0) as current_streak,
        COALESCE(pts.total_points, 0) as total_points,
        COALESCE(qa.avg_quiz_score, 0) as avg_quiz_score,
        COALESCE(tk.completed_tasks, 0) as completed_tasks
      FROM users u
      LEFT JOIN streaks st ON st.user_id = u.id
      LEFT JOIN (
        SELECT user_id, SUM(amount) as total_points FROM points GROUP BY user_id
      ) pts ON pts.user_id = u.id
      LEFT JOIN (
        SELECT user_id, ROUND(AVG(percentage)) as avg_quiz_score FROM quiz_attempts GROUP BY user_id
      ) qa ON qa.user_id = u.id
      LEFT JOIN (
        SELECT user_id, COUNT(*) as completed_tasks FROM tasks WHERE status = 'completed' GROUP BY user_id
      ) tk ON tk.user_id = u.id
      WHERE u.role = 'student' AND COALESCE(u.is_active, 1) = 1
      ORDER BY total_points DESC, current_streak DESC
      LIMIT 5
    `)
    .all();

  const needsAttention = db
    .prepare(`
      SELECT
        u.id,
        u.full_name,
        u.email,
        COALESCE(ov.overdue_tasks, 0) as overdue_tasks,
        COALESCE(qa.avg_quiz_score, 0) as avg_quiz_score,
        COALESCE(qa.quizzes_taken, 0) as quizzes_taken,
        u.last_login_at
      FROM users u
      LEFT JOIN (
        SELECT user_id, COUNT(*) as overdue_tasks
        FROM tasks
        WHERE status = 'missed' OR (status = 'pending' AND scheduled_date < date('now'))
        GROUP BY user_id
      ) ov ON ov.user_id = u.id
      LEFT JOIN (
        SELECT user_id, ROUND(AVG(percentage)) as avg_quiz_score, COUNT(*) as quizzes_taken
        FROM quiz_attempts
        GROUP BY user_id
      ) qa ON qa.user_id = u.id
      WHERE u.role = 'student' AND COALESCE(u.is_active, 1) = 1
        AND (COALESCE(ov.overdue_tasks, 0) > 0 OR (COALESCE(qa.quizzes_taken, 0) > 0 AND COALESCE(qa.avg_quiz_score, 0) < 65) OR u.last_login_at IS NULL)
      ORDER BY overdue_tasks DESC, avg_quiz_score ASC
      LIMIT 8
    `)
    .all();

  const weakTopicsHeatmap = db
    .prepare(`
      SELECT
        w.topic_name,
        COUNT(DISTINCT w.user_id) as students_count,
        ROUND(AVG(w.average_score)) as avg_score,
        MAX(COALESCE(s.name_ar, s.name, '')) as subject_name_ar,
        MAX(COALESCE(s.name, '')) as subject_name_en
      FROM weaknesses w
      LEFT JOIN subjects s ON s.id = w.subject_id
      WHERE w.status = 'active' AND TRIM(w.topic_name) != ''
      GROUP BY LOWER(TRIM(w.topic_name))
      ORDER BY students_count DESC, avg_score ASC
      LIMIT 8
    `)
    .all();

  const feedbackSummary = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN feedback_type = 'bug' THEN 1 ELSE 0 END) as bugs,
        SUM(CASE WHEN feedback_type = 'wishlist' THEN 1 ELSE 0 END) as wishlist,
        SUM(CASE WHEN feedback_type = 'opinion' THEN 1 ELSE 0 END) as opinions,
        SUM(CASE WHEN status IN ('resolved', 'implemented') THEN 1 ELSE 0 END) as completed
      FROM user_feedback
    `)
    .get() as Record<string, number>;

  res.json({
    stats: {
      totalUsers: Number(platformAgg.totalUsers || 0),
      totalStudents: Number(platformAgg.totalStudents || 0),
      totalAdmins: Number(platformAgg.totalAdmins || 0),
      activeAccounts: Number(platformAgg.activeAccounts || 0),
      verifiedAccounts: Number(platformAgg.verifiedAccounts || 0),
      materialsCount: Number(platformAgg.materialsCount || 0),
      tasksCompleted: Number(platformAgg.tasksCompleted || 0),
      tasksTotal: Number(platformAgg.tasksTotal || 0),
      quizAttempts: Number(platformAgg.quizAttempts || 0),
      avgQuizScore: Number(platformAgg.avgQuizScore || 0),
      feedbackCount: Number(platformAgg.feedbackCount || 0),
      errorsCount: Number(platformAgg.errorsCount || 0),
      pendingReports: Number(platformAgg.pendingReports || 0),
      upcomingExamsCount: Number(platformAgg.upcomingExamsCount || 0),
    },
    learningPulse: {
      topLearners,
      needsAttention,
      weakTopicsHeatmap,
      feedbackSummary: {
        total: Number(feedbackSummary?.total || 0),
        bugs: Number(feedbackSummary?.bugs || 0),
        wishlist: Number(feedbackSummary?.wishlist || 0),
        opinions: Number(feedbackSummary?.opinions || 0),
        completed: Number(feedbackSummary?.completed || 0),
      },
    },
    mailerStatus: getMailerStatus(),
    aiStatus: getAiProviderStatus(),
    platformSettings: {
      registrationMode: getPlatformSetting('registration_mode', 'open') === 'invite_only' ? 'invite_only' : 'open',
      inviteCode: getPlatformSetting('invite_code', ''),
      ownerEmail: getOwnerEmail(),
      branding: getPublicBranding(),
    },
  });
});

adminRouter.get('/admin/students', (req: AuthenticatedRequest, res: Response) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const roleFilter = typeof req.query.role === 'string' ? req.query.role.trim() : 'all';
  const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';

  const rows = db
    .prepare(`
      SELECT
        u.id,
        u.email,
        u.full_name,
        u.role,
        COALESCE(u.email_verified, 1) as email_verified,
        COALESCE(u.is_active, 1) as is_active,
        u.last_login_at,
        u.created_at,
        sp.preferred_language,
        sp.study_style,
        sp.onboarding_completed,
        es.name_en as system_name_en,
        es.name_ar as system_name_ar,
        g.name_en as grade_name_en,
        g.name_ar as grade_name_ar,
        COALESCE(st.current_streak, 0) as current_streak,
        COALESCE(st.longest_streak, 0) as longest_streak,
        COALESCE(qp.total_xp, 0) as quest_xp,
        COALESCE(qp.level, 1) as quest_level,
        COALESCE(pts.total_points, 0) as total_points,
        COALESCE(subj.subjects_count, 0) as subjects_count,
        COALESCE(mat.materials_count, 0) as materials_count,
        COALESCE(tk.completed_tasks, 0) as completed_tasks,
        COALESCE(tk.total_tasks, 0) as total_tasks,
        COALESCE(qa.quizzes_taken, 0) as quizzes_taken,
        COALESCE(qa.avg_quiz_score, 0) as avg_quiz_score
      FROM users u
      LEFT JOIN student_profiles sp ON sp.user_id = u.id
      LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
      LEFT JOIN grades g ON g.id = sp.grade_id
      LEFT JOIN streaks st ON st.user_id = u.id
      LEFT JOIN quest_profiles qp ON qp.user_id = u.id
      LEFT JOIN (
        SELECT user_id, SUM(amount) as total_points FROM points GROUP BY user_id
      ) pts ON pts.user_id = u.id
      LEFT JOIN (
        SELECT user_id, COUNT(*) as subjects_count FROM subjects WHERE COALESCE(is_archived, 0) = 0 GROUP BY user_id
      ) subj ON subj.user_id = u.id
      LEFT JOIN (
        SELECT user_id, COUNT(*) as materials_count FROM materials WHERE COALESCE(is_deleted, 0) = 0 GROUP BY user_id
      ) mat ON mat.user_id = u.id
      LEFT JOIN (
        SELECT user_id, SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed_tasks, COUNT(*) as total_tasks
        FROM tasks GROUP BY user_id
      ) tk ON tk.user_id = u.id
      LEFT JOIN (
        SELECT user_id, COUNT(*) as quizzes_taken, ROUND(AVG(percentage)) as avg_quiz_score
        FROM quiz_attempts GROUP BY user_id
      ) qa ON qa.user_id = u.id
      ORDER BY CASE WHEN u.role = 'admin' THEN 0 ELSE 1 END, u.id DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const filtered = rows.filter((r) => {
    if (roleFilter === 'admin' && r.role !== 'admin') return false;
    if (roleFilter === 'student' && r.role !== 'student') return false;
    if (statusFilter === 'active' && Number(r.is_active) !== 1) return false;
    if (statusFilter === 'suspended' && Number(r.is_active) !== 0) return false;
    if (statusFilter === 'unverified' && Number(r.email_verified) !== 0) return false;
    if (search) {
      const hay = `${String(r.full_name || '')} ${String(r.email || '')} ${String(r.system_name_ar || '')} ${String(r.grade_name_ar || '')}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  res.json({ students: filtered });
});

adminRouter.get('/admin/students/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  if (!id) {
    res.status(400).json({ error: 'Invalid user id.' });
    return;
  }
  const user = db
    .prepare(`
      SELECT
        u.id, u.email, u.full_name, u.role,
        COALESCE(u.email_verified, 1) as email_verified,
        COALESCE(u.is_active, 1) as is_active,
        u.last_login_at, u.created_at,
        sp.preferred_language, sp.study_style, sp.daily_available_minutes,
        es.name_en as system_name_en, es.name_ar as system_name_ar,
        g.name_en as grade_name_en, g.name_ar as grade_name_ar
      FROM users u
      LEFT JOIN student_profiles sp ON sp.user_id = u.id
      LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
      LEFT JOIN grades g ON g.id = sp.grade_id
      WHERE u.id = ?
    `)
    .get(id);

  if (!user) {
    res.status(404).json({ error: 'Student not found.', errorAr: 'الطالب غير موجود.' });
    return;
  }

  const subjects = db
    .prepare('SELECT id, name, name_ar, progress_percent FROM subjects WHERE user_id = ? AND COALESCE(is_archived, 0) = 0')
    .all(id);
  const recentQuizzes = db
    .prepare(`
      SELECT qa.id, qa.percentage, qa.score, qa.total_questions, qa.completed_at, q.title
      FROM quiz_attempts qa
      LEFT JOIN quizzes q ON q.id = qa.quiz_id
      WHERE qa.user_id = ?
      ORDER BY qa.id DESC LIMIT 5
    `)
    .all(id);
  const recentTasks = db
    .prepare('SELECT id, title, status, scheduled_date, duration_minutes FROM tasks WHERE user_id = ? ORDER BY id DESC LIMIT 8')
    .all(id);

  res.json({ user, subjects, recentQuizzes, recentTasks });
});

adminRouter.post('/admin/students', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const fullName = sanitizeText(req.body?.fullName, 120);
  if (!fullName || fullName.length < 2) {
    res.status(400).json({ error: 'Please enter a valid full name.', errorAr: 'يرجى إدخال الاسم الكامل (حرفين على الأقل).' });
    return;
  }

  const emailRes = validateEmail(req.body?.email);
  if (!emailRes.valid || !emailRes.data) {
    res.status(400).json({ error: emailRes.errorEn, errorAr: emailRes.errorAr });
    return;
  }

  const passRes = validatePassword(req.body?.password);
  if (!passRes.valid || !passRes.data) {
    res.status(400).json({ error: passRes.errorEn, errorAr: passRes.errorAr });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(emailRes.data);
  if (existing) {
    res.status(409).json({
      error: 'An account with this email already exists.',
      errorAr: 'يوجد حساب مسجل بهذا البريد الإلكتروني بالفعل.',
    });
    return;
  }

  // Owner rights cannot be handed out from the dashboard: only OWNER_EMAIL is the owner.
  const role = 'student';
  const preferredLang: 'ar' | 'en' = req.body?.language === 'en' ? 'en' : 'ar';
  const hash = hashPassword(passRes.data);

  let userId = 0;
  const tx = db.transaction(() => {
    const uRes = db
      .prepare('INSERT INTO users (email, password_hash, full_name, role, email_verified, is_active) VALUES (?, ?, ?, ?, 1, 1)')
      .run(emailRes.data!, hash, fullName, role);
    userId = Number(uRes.lastInsertRowid);
    db.prepare('INSERT INTO student_profiles (user_id, preferred_language, study_plan_created) VALUES (?, ?, 0)').run(
      userId,
      preferredLang
    );
    db.prepare('INSERT INTO student_preferences (user_id) VALUES (?)').run(userId);
    db.prepare('INSERT INTO streaks (user_id, current_streak, longest_streak) VALUES (?, 0, 0)').run(userId);
  });
  tx();

  const defaultSys = db.prepare('SELECT id FROM educational_systems ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
  const defaultGrade = defaultSys
    ? (db.prepare('SELECT id FROM grades WHERE system_id = ? ORDER BY id ASC LIMIT 1').get(defaultSys.id) as { id: number } | undefined)
    : undefined;

  initializeStudentOnboarding(userId, {
    educationalSystemId: defaultSys?.id ?? 1,
    gradeId: defaultGrade?.id ?? 1,
    preferredLanguage: preferredLang,
    studyStyle: 'active_recall',
    dailyAvailableMinutes: 150,
    availableWindows: ['16:00-18:30', '19:30-21:30'],
    unavailableWindows: ['08:00-14:30'],
    personalActivities: [],
    subjects: [
      { name: 'Mathematics', nameAr: 'الرياضيات' },
      { name: 'Physics', nameAr: 'الفيزياء' },
      { name: 'English', nameAr: 'اللغة الإنجليزية' },
    ],
    weeklyGoalTitle: preferredLang === 'ar' ? 'إتقان الفصل الثالث' : 'Master Chapter 3 & Core Skills',
    upcomingExam: null,
    skipStudyPlanCreation: true,
  });

  let emailSent = false;
  if (req.body?.sendInviteEmail !== false && isMailerConfigured()) {
    const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const mail = await sendStudentInviteEmail({
      to: emailRes.data,
      fullName,
      tempPassword: passRes.data,
      loginUrl: baseUrl,
      ownerName: req.user!.fullName,
    });
    emailSent = mail.sent;
  }

  res.status(201).json({
    ok: true,
    user: { id: userId, email: emailRes.data, fullName, role },
    emailSent,
  });
}));

adminRouter.patch('/admin/students/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT id, email, role, is_active FROM users WHERE id = ?').get(id) as
    | { id: number; email: string; role: string; is_active: number }
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'Student not found.', errorAr: 'الطالب غير موجود.' });
    return;
  }

  const ownerEmail = getOwnerEmail();
  const isTargetPrimaryOwner = target.email.toLowerCase() === ownerEmail;

  if (req.body?.role !== undefined) {
    const nextRole = req.body.role === 'admin' ? 'admin' : 'student';
    if (nextRole === 'admin' && !isTargetPrimaryOwner) {
      res.status(400).json({
        error: 'Only the OWNER_EMAIL account can be the owner.',
        errorAr: 'المالك الوحيد هو الحساب المحدد في OWNER_EMAIL.',
      });
      return;
    }
    if ((target.id === req.user!.id || isTargetPrimaryOwner) && nextRole !== 'admin') {
      res.status(400).json({
        error: 'Cannot demote the primary owner account.',
        errorAr: 'لا يمكن إزالة صلاحية المالك الأساسي.',
      });
      return;
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(nextRole, id);
  }

  if (req.body?.isActive !== undefined) {
    const nextActive = req.body.isActive ? 1 : 0;
    if ((target.id === req.user!.id || isTargetPrimaryOwner) && nextActive === 0) {
      res.status(400).json({
        error: 'Cannot suspend the owner account.',
        errorAr: 'لا يمكن إيقاف حساب المالك.',
      });
      return;
    }
    db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(nextActive, id);
    if (nextActive === 0) {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
  }

  if (req.body?.emailVerified !== undefined) {
    const nextVer = req.body.emailVerified ? 1 : 0;
    db.prepare('UPDATE users SET email_verified = ?, verification_code = NULL, verification_expires = NULL WHERE id = ?').run(
      nextVer,
      id
    );
  }

  res.json({ ok: true });
});

adminRouter.post('/admin/students/:id/reset-password', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT id, email, full_name FROM users WHERE id = ?').get(id) as
    | { id: number; email: string; full_name: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Student not found.', errorAr: 'الطالب غير موجود.' });
    return;
  }

  if (req.body?.mode === 'send_email') {
    if (!isMailerConfigured()) {
      res.status(503).json({
        error: 'Email service is not configured yet.',
        errorAr: 'خدمة إرسال البريد غير مفعلة على الخادم حالياً. يمكنك تعيين كلمة مرور مؤقتة يدوياً بالأسفل.',
      });
      return;
    }
    const resetToken = String(crypto.randomInt(100000, 999999));
    const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    db.prepare('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?').run(resetToken, expires, id);
    const mail = await sendPasswordResetEmail({
      to: target.email,
      fullName: target.full_name,
      code: resetToken,
      lang: 'ar',
    });
    if (!mail.sent) {
      res.status(502).json({
        error: mail.error || 'Failed to send email.',
        errorAr: 'فشل إرسال البريد الإلكتروني للطالب.',
      });
      return;
    }
    res.json({ ok: true, delivery: 'email' });
    return;
  }

  const passRes = validatePassword(req.body?.newPassword);
  if (!passRes.valid || !passRes.data) {
    res.status(400).json({ error: passRes.errorEn, errorAr: passRes.errorAr });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires = NULL WHERE id = ?').run(
    hashPassword(passRes.data),
    id
  );
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  res.json({ ok: true, delivery: 'manual' });
}));

adminRouter.delete('/admin/students/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const target = db.prepare('SELECT id, email FROM users WHERE id = ?').get(id) as
    | { id: number; email: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.id === req.user!.id || target.email.toLowerCase() === getOwnerEmail()) {
    res.status(403).json({
      error: 'Cannot delete the platform owner account.',
      errorAr: 'لا يمكن حذف حساب مالك المنصة.',
    });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  res.json({ ok: true });
});

adminRouter.patch('/admin/settings', (req: AuthenticatedRequest, res: Response) => {
  if (req.body?.registrationMode !== undefined) {
    const mode = req.body.registrationMode === 'invite_only' ? 'invite_only' : 'open';
    setPlatformSetting('registration_mode', mode);
  }
  if (req.body?.inviteCode !== undefined) {
    const code = sanitizeText(req.body.inviteCode, 32).toUpperCase();
    setPlatformSetting('invite_code', code);
  }
  if (req.body?.appName !== undefined) {
    setPlatformSetting('brand_app_name', sanitizeText(req.body.appName, 60));
  }
  if (req.body?.creatorName !== undefined) {
    setPlatformSetting('brand_creator_name', sanitizeText(req.body.creatorName, 80));
  }
  if (req.body?.creatorRole !== undefined) {
    setPlatformSetting('brand_creator_role', sanitizeText(req.body.creatorRole, 120));
  }
  if (req.body?.shareTitle !== undefined) {
    setPlatformSetting('brand_share_title', sanitizeText(req.body.shareTitle, 120));
  }
  if (req.body?.shareDescription !== undefined) {
    setPlatformSetting('brand_share_description', sanitizeText(req.body.shareDescription, 280));
  }
  res.json({
    ok: true,
    platformSettings: {
      registrationMode: getPlatformSetting('registration_mode', 'open') === 'invite_only' ? 'invite_only' : 'open',
      inviteCode: getPlatformSetting('invite_code', ''),
      ownerEmail: getOwnerEmail(),
      branding: getPublicBranding(),
    },
  });
});

adminRouter.get('/admin/feedback', (_req: AuthenticatedRequest, res: Response) => {
  const feedback = db
    .prepare(`
      SELECT
        f.*,
        u.full_name,
        u.email,
        COALESCE(upv.upvotes_count, 0) as upvotes_count
      FROM user_feedback f
      LEFT JOIN users u ON u.id = f.user_id
      LEFT JOIN (
        SELECT feedback_id, COUNT(*) as upvotes_count FROM feedback_upvotes GROUP BY feedback_id
      ) upv ON upv.feedback_id = f.id
      ORDER BY upvotes_count DESC, f.id DESC
      LIMIT 150
    `)
    .all();
  res.json({ feedback });
});

adminRouter.patch('/admin/feedback/:id', (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id, user_id, title, message FROM user_feedback WHERE id = ?').get(id) as
    | { id: number; user_id: number | null; title: string; message: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Feedback entry not found.' });
    return;
  }

  const allowedStatuses = new Set(['pending', 'reviewing', 'planned', 'implemented', 'resolved']);
  const nextStatus = typeof req.body?.status === 'string' && allowedStatuses.has(req.body.status)
    ? req.body.status
    : 'reviewing';
  const adminReply = sanitizeText(req.body?.adminReply, 1000);

  db.prepare(
    "UPDATE user_feedback SET status = ?, admin_reply = ?, replied_at = datetime('now') WHERE id = ?"
  ).run(nextStatus, adminReply, id);

  if (existing.user_id) {
    createNotification(
      existing.user_id,
      'goal',
      'Owner responded to your feedback',
      'رد مالك المنصة على مقترحك أو مشكلتك',
      adminReply
        ? `Status: ${nextStatus} — "${adminReply.slice(0, 120)}"`
        : `Your submission status was updated to ${nextStatus}.`,
      adminReply
        ? `تم تحديث الحالة (${nextStatus}): "${adminReply.slice(0, 120)}"`
        : `تم تحديث حالة مشاركتك إلى: ${nextStatus}`,
      'student-voice'
    );
  }

  res.json({ ok: true });
});

adminRouter.get('/admin/errors', (_req: AuthenticatedRequest, res: Response) => {
  const errors = db.prepare('SELECT * FROM client_error_logs ORDER BY id DESC LIMIT 100').all();
  res.json({ errors });
});

adminRouter.post('/admin/test-email', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  if (!isMailerConfigured()) {
    res.status(503).json({
      error: 'No email provider configured.',
      errorAr: 'لم يتم إعداد خدمة البريد الإلكتروني (RESEND_API_KEY أو SMTP_HOST/USER/PASS) بعد.',
    });
    return;
  }
  const result = await sendTestEmail({ to: req.user!.email, fullName: req.user!.fullName });
  if (!result.sent) {
    res.status(502).json({
      error: result.error || 'Email test failed.',
      errorAr: `فشل إرسال رسالة الاختبار: ${result.error || 'خطأ في الإعدادات'}`,
    });
    return;
  }
  res.json({ ok: true, provider: result.provider, sentTo: req.user!.email });
}));

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const compressed = zlib.deflateRawSync(entry.data);
    const crc = crc32(entry.data);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    localParts.push(local, compressed);
    centralParts.push(central);
    offset += local.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function buildLocalEnvStarter(): string {
  const ownerEmail = getOwnerEmail();
  return [
    '# SmartEdu Local & Production Environment Configuration',
    '# -------------------------------------------------------------------------',
    '# Set your personal Google Gemini API key (https://ai.google.dev) on the server:',
    'AI_PROVIDER="gemini"',
    'GEMINI_API_KEY=""',
    'GEMINI_MODEL="gemini-3.5-flash-lite"',
    'APP_TIMEZONE="Africa/Cairo"',
    'DATABASE_PATH="./data/smart_edu.db"',
    '',
    '# Optional: Local Ollama / OpenAI-compatible endpoint override:',
    '# AI_PROVIDER="openai_compatible"',
    '# AI_BASE_URL="http://127.0.0.1:11434/v1"',
    '# AI_MODEL="llama3.2"',
    '# AI_API_KEY=""',
    '',
    `OWNER_EMAIL="${ownerEmail}"`,
    'PORT="3000"',
    'APP_URL="http://localhost:3000"',
    'SESSION_SECRET=""',
    '',
    '# Optional email settings (for password reset emails when online):',
    'RESEND_API_KEY=""',
    'SMTP_HOST=""',
    'SMTP_PORT="587"',
    'SMTP_SECURE="false"',
    'SMTP_USER=""',
    'SMTP_PASS=""',
    'EMAIL_FROM="Smart Edu <no-reply@smartedu.app>"',
    '',
  ].join('\n');
}

function buildWindowsStarterBat(): string {
  return [
    '@echo off',
    'title SmartEdu Offline & Local Server',
    'echo ==========================================',
    'echo   Starting SmartEdu Local Platform...',
    'echo ==========================================',
    'where node >nul 2>nul',
    'if %errorlevel% neq 0 (',
    '  echo [ERROR] Node.js is not installed! Please install Node.js LTS from https://nodejs.org',
    '  pause',
    '  exit /b 1',
    ')',
    'if not exist "node_modules" (',
    '  echo First-time setup: installing local packages (needs internet once)...',
    '  call npm install',
    ')',
    'echo Starting SmartEdu on http://localhost:3000 (Offline-ready)...',
    'start "" http://localhost:3000',
    'call npm run dev',
    'pause',
    '',
  ].join('\r\n');
}

function buildLocalReadmeAr(): string {
  return [
    'SmartEdu - دليل التشغيل المحلي على جهازك (VS Code / Windows)',
    '============================================================',
    '',
    '1) هذه النسخة مستقلة بالكامل وتشمل:',
    '   - كل كود المشروع الكامل (الواجهة + السيرفر + الاختبارات)',
    '   - قاعدة بياناتك الكاملة (data/smart_edu.db) وملفات المواد المرفوعة (data/uploads)',
    '   - ربط آمن من السيرفر بـ Gemini API عبر مفتاحك الشخصي في ملف .env',
    '',
    '2) خطوات التشغيل على Windows / VS Code:',
    '   - أنشئ مفتاح Gemini مجاني من https://aistudio.google.com/apikey',
    '   - افتح ملف .env وضع مفتاحك داخل GEMINI_API_KEY="..."',
    '   - افتح التيرمينال داخل VS Code وشغّل: npm install ثم npm run dev',
    '   - أو اضغط ضغطتين على ملف START-SMARTEDU.bat وسيفتح الموقع على http://localhost:3000',
    '',
    '3) بدائل اختيارية للذكاء الاصطناعي:',
    '   - لاستخدام موديل محلي عبر Ollama بدون إنترنت: اضبط AI_PROVIDER="openai_compatible" و AI_BASE_URL="http://127.0.0.1:11434/v1".',
    '   - أو اضبط AI_PROVIDER="local_offline" للتجربة الأوفلاين المدمجة.',
    '',
  ].join('\n');
}

function collectSourceFiles(rootDir: string, options: { includeData?: boolean } = {}): Array<{ name: string; data: Buffer }> {
  const includeData = Boolean(options.includeData);
  const skipDirs = new Set([
    'node_modules',
    'dist',
    'dev-dist',
    '.git',
    '.next',
    '.aistudio',
    '.vite',
    '.cache',
    ...(includeData ? [] : ['data']),
  ]);
  const skipFiles = new Set([
    '.env',
    '.env.local',
    '.env.production',
    '.env.development',
    '.DS_Store',
    'smartedu.db',
  ]);
  const archiveRoot = includeData ? 'SmartEdu-Complete' : 'SmartEdu-Code';
  const results: Array<{ name: string; data: Buffer }> = [];

  if (includeData) {
    try {
      db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // Proceed cleanly if WAL checkpoint is busy
    }
  }

  const walk = (dir: string, relBase: string) => {
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
      const relPath = relBase ? `${relBase}/${item.name}` : item.name;
      const fullPath = path.join(dir, item.name);

      if (item.isDirectory()) {
        if (skipDirs.has(item.name)) continue;
        walk(fullPath, relPath);
      } else if (item.isFile()) {
        const isAllowedBackupDb = includeData && relPath === 'data/smart_edu.db';
        if (
          skipFiles.has(item.name) ||
          (!isAllowedBackupDb &&
            (item.name.endsWith('.db') ||
              item.name.endsWith('.db-wal') ||
              item.name.endsWith('.db-shm') ||
              item.name.endsWith('.sqlite'))) ||
          item.name.endsWith('.zip') ||
          item.name.endsWith('.log')
        ) {
          continue;
        }
        results.push({
          name: `${archiveRoot}/${relPath}`,
          data: fs.readFileSync(fullPath),
        });
      }
    }
  };

  walk(rootDir, '');

  if (includeData) {
    results.push(
      { name: `${archiveRoot}/.env`, data: Buffer.from(buildLocalEnvStarter(), 'utf8') },
      { name: `${archiveRoot}/START-SMARTEDU.bat`, data: Buffer.from(buildWindowsStarterBat(), 'utf8') },
      { name: `${archiveRoot}/README-LOCAL-AR.txt`, data: Buffer.from(buildLocalReadmeAr(), 'utf8') }
    );
  }

  return results;
}

adminRouter.get('/admin/backup/status', (_req: AuthenticatedRequest, res: Response) => {
  res.json(getBackupStatus());
});

adminRouter.post('/admin/backup/run', asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
  await runBackup();
  res.json({ ok: true, ...getBackupStatus() });
}));

adminRouter.get('/admin/backup/download', asyncHandler(async (_req: AuthenticatedRequest, res: Response) => {
  const file = await runBackup();
  res.download(file, path.basename(file));
}));

adminRouter.get('/admin/export-code', (req: AuthenticatedRequest, res: Response) => {
  const includeData = req.query.includeData === '1' || req.query.includeData === 'true';
  const files = collectSourceFiles(process.cwd(), { includeData });
  const zipBuffer = createZipBuffer(files);
  const filename = includeData ? 'SmartEdu-Complete-Backup.zip' : 'SmartEdu-Source-Code.zip';
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', String(zipBuffer.length));
  res.send(zipBuffer);
});

