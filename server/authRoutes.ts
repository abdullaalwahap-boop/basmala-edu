import { Router } from 'express';
import type { Request, Response } from 'express';
import crypto from 'crypto';
import { db, getCachedTaxonomy, isOwnerEmail as isOwnerEmailFn, effectiveRole, getPlatformSetting } from './db.ts';
import {
  createSession,
  deleteSession,
  hashPassword,
  rateLimit,
  requireAuth,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from './auth.ts';
import type { AuthenticatedRequest } from './auth.ts';
import { addDaysIso, getDashboardSnapshot, initializeStudentOnboarding, reseedSubjectsForSystemChange, todayIso } from './engine.ts';
import { syncAppliedTechStarterDataOnSpecialtyChange } from './appliedTechRoutes.ts';
import { isAiConfigured, sendAiRouteError } from './ai.ts';
import {
  getMailerStatus,
  isMailerConfigured,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from './mailer.ts';
import { sanitizeText, validateDateStr, validateEmail, validatePassword } from './validation.ts';
import { asyncHandler } from './http.ts';

export const authRouter = Router();

authRouter.get('/taxonomy', (_req: Request, res: Response) => {
  // Reference data: let the CDN answer it so repeat visits do not invoke the function.
  res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400');
  res.json(getCachedTaxonomy());
});

authRouter.get('/auth/config', (_req: Request, res: Response) => {
  const mode = getPlatformSetting('registration_mode', 'open') === 'invite_only' ? 'invite_only' : 'open';
  const inviteCode = getPlatformSetting('invite_code', '');
  const mailer = getMailerStatus();
  // Changes only when the owner edits platform settings, so a short CDN cache is safe.
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300, stale-while-revalidate=600');
  res.json({
    registrationMode: mode,
    inviteCodeRequired: mode === 'invite_only',
    hasInviteCode: Boolean(inviteCode),
    emailDeliveryConfigured: mailer.configured,
    emailProvider: mailer.provider,
    contactEmail: (process.env.CONTACT_EMAIL || process.env.OWNER_EMAIL || '').trim(),
  });
});

authRouter.post('/auth/signup', rateLimit('auth', 20, 60_000), asyncHandler(async (req: Request, res: Response) => {
  const fullName = sanitizeText(req.body?.fullName, 120);
  if (!fullName || fullName.length < 2) {
    res.status(400).json({
      error: 'Please enter your full name (at least 2 characters).',
      errorAr: 'يرجى إدخال الاسم الكامل (حرفين على الأقل).',
    });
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

  if (req.body?.confirmPassword !== undefined && req.body.confirmPassword !== req.body.password) {
    res.status(400).json({
      error: 'Passwords do not match.',
      errorAr: 'كلمتا المرور غير متطابقتين.',
    });
    return;
  }

  // Only the OWNER_EMAIL account is the owner. Everyone else is a student.
  const isOwnerEmail = isOwnerEmailFn(emailRes.data);
  const regMode = getPlatformSetting('registration_mode', 'open');
  if (regMode === 'invite_only' && !isOwnerEmail) {
    const expectedInvite = getPlatformSetting('invite_code', '').trim().toUpperCase();
    const providedInvite = sanitizeText(req.body?.inviteCode, 32).toUpperCase();
    if (!expectedInvite || providedInvite !== expectedInvite) {
      res.status(403).json({
        error: 'New signups require an existing account or a valid invite code from the platform owner.',
        errorAr: 'التسجيل الجديد مقيد حالياً. يجب الدخول بحساب مسجل مسبقاً أو إدخال كود دعوة من مالك المنصة.',
        inviteRequired: true,
      });
      return;
    }
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(emailRes.data);
  if (existing) {
    res.status(409).json({
      error: 'An account with this email already exists. Please log in instead.',
      errorAr: 'يوجد حساب مسجل بهذا البريد الإلكتروني بالفعل. سجّل الدخول مباشرة.',
    });
    return;
  }

  const preferredLang = req.body?.language === 'en' ? 'en' : 'ar';
  const hash = hashPassword(passRes.data);
  const assignedRole = isOwnerEmail ? 'admin' : 'student';
  const requireEmailVerification = isMailerConfigured() && !isOwnerEmail;
  const verificationCode = requireEmailVerification ? String(crypto.randomInt(100000, 999999)) : null;
  const verificationExpires = requireEmailVerification ? new Date(Date.now() + 30 * 60 * 1000).toISOString() : null;

  let userId = 0;
  const tx = db.transaction(() => {
    const uRes = db
      .prepare(
        'INSERT INTO users (email, password_hash, full_name, role, email_verified, verification_code, verification_expires, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
      )
      .run(
        emailRes.data!,
        hash,
        fullName,
        assignedRole,
        requireEmailVerification ? 0 : 1,
        verificationCode,
        verificationExpires
      );
    userId = Number(uRes.lastInsertRowid);
    db.prepare('INSERT INTO student_profiles (user_id, preferred_language, study_plan_created) VALUES (?, ?, 0)').run(
      userId,
      preferredLang
    );
    db.prepare('INSERT INTO student_preferences (user_id) VALUES (?)').run(userId);
    db.prepare('INSERT INTO streaks (user_id, current_streak, longest_streak) VALUES (?, 0, 0)').run(userId);
  });
  tx();

  const tax = getCachedTaxonomy();
  const defaultSys = tax.systems[0] as { id?: number } | undefined;
  const defaultGrade = defaultSys?.id
    ? (tax.grades.find((g) => Number((g as { system_id: number }).system_id) === Number(defaultSys.id)) as
        | { id?: number }
        | undefined)
    : undefined;

  // Wait until user completes OnboardingView (where they pick General vs Applied Tech) before setting onboarding_completed = 1.
  // Seed baseline profile fields cleanly with onboarding_completed = 0.
  db.prepare(`
    UPDATE student_profiles
    SET educational_system_id = ?,
        grade_id = ?,
        preferred_language = ?,
        onboarding_completed = 0
    WHERE user_id = ?
  `).run(defaultSys?.id ?? 1, defaultGrade?.id ?? 1, preferredLang, userId);

  if (requireEmailVerification && verificationCode) {
    const mailResult = await sendVerificationEmail({
      to: emailRes.data,
      fullName,
      code: verificationCode,
      lang: preferredLang,
    });
    if (!mailResult.sent) {
      db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      res.status(502).json({
        error: 'Could not send verification email to this address. Please check your real email and try again.',
        errorAr: 'تعذر إرسال رمز التأكيد إلى هذا البريد الإلكتروني. تأكد من كتابة بريد حقيقي صحيح وحاول مرة أخرى.',
      });
      return;
    }

    res.status(201).json({
      verificationRequired: true,
      email: emailRes.data,
      messageEn: 'A 6-digit verification code was sent to your email. Enter it below to activate your account.',
      messageAr: 'تم إرسال رمز تفعيل من 6 أرقام إلى بريدك الإلكتروني. أدخله بالأسفل لتفعيل حسابك.',
    });
    return;
  }

  const session = createSession(userId);
  res.cookie(SESSION_COOKIE_NAME, session.token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 14 * 86400 * 1000,
  });

  res.status(201).json({
    token: session.token,
    user: { id: userId, email: emailRes.data, fullName, role: assignedRole },
    onboardingCompleted: false,
    preferredLanguage: preferredLang,
  });
}));

authRouter.post('/auth/verify-email', rateLimit('auth', 20, 60_000), (req: Request, res: Response) => {
  const emailRes = validateEmail(req.body?.email);
  if (!emailRes.valid || !emailRes.data) {
    res.status(400).json({ error: emailRes.errorEn, errorAr: emailRes.errorAr });
    return;
  }
  const code = sanitizeText(req.body?.code, 16).toUpperCase();
  if (!code) {
    res.status(400).json({ error: 'Please enter the verification code.', errorAr: 'يرجى إدخال رمز التفعيل.' });
    return;
  }

  const user = db
    .prepare(
      'SELECT id, email, full_name, role, email_verified, verification_code, verification_expires, COALESCE(is_active, 1) as is_active FROM users WHERE email = ?'
    )
    .get(emailRes.data) as
    | {
        id: number;
        email: string;
        full_name: string;
        role: string;
        email_verified: number;
        verification_code: string | null;
        verification_expires: string | null;
        is_active: number;
      }
    | undefined;

  if (!user) {
    res.status(404).json({ error: 'Account not found.', errorAr: 'الحساب غير موجود.' });
    return;
  }
  if (user.is_active === 0) {
    res.status(403).json({ error: 'Account suspended.', errorAr: 'تم إيقاف هذا الحساب من قبل المالك.' });
    return;
  }
  if (!user.verification_code || user.verification_code.toUpperCase() !== code) {
    res.status(400).json({ error: 'Invalid verification code.', errorAr: 'رمز التفعيل غير صحيح.' });
    return;
  }
  if (!user.verification_expires || new Date(user.verification_expires).getTime() < Date.now()) {
    res.status(400).json({ error: 'Verification code expired. Request a new code.', errorAr: 'انتهت صلاحية رمز التفعيل. اطلب رمزاً جديداً.' });
    return;
  }

  db.prepare(
    "UPDATE users SET email_verified = 1, verification_code = NULL, verification_expires = NULL, last_login_at = datetime('now') WHERE id = ?"
  ).run(user.id);

  const profile = db
    .prepare('SELECT preferred_language, onboarding_completed FROM student_profiles WHERE user_id = ?')
    .get(user.id) as { preferred_language: string; onboarding_completed: number } | undefined;

  const session = createSession(user.id);
  res.cookie(SESSION_COOKIE_NAME, session.token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 14 * 86400 * 1000,
  });

  res.json({
    token: session.token,
    user: { id: user.id, email: user.email, fullName: user.full_name, role: effectiveRole(user.email, user.role) },
    onboardingCompleted: Boolean(profile?.onboarding_completed),
    preferredLanguage: profile?.preferred_language || 'ar',
  });
});

authRouter.post('/auth/resend-verification', rateLimit('auth', 8, 60_000), asyncHandler(async (req: Request, res: Response) => {
  const emailRes = validateEmail(req.body?.email);
  if (!emailRes.valid || !emailRes.data) {
    res.status(400).json({ error: emailRes.errorEn, errorAr: emailRes.errorAr });
    return;
  }
  const user = db.prepare('SELECT id, full_name, email_verified FROM users WHERE email = ?').get(emailRes.data) as
    | { id: number; full_name: string; email_verified: number }
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'Account not found.', errorAr: 'الحساب غير موجود.' });
    return;
  }
  if (user.email_verified === 1) {
    res.status(400).json({ error: 'Email is already verified.', errorAr: 'البريد الإلكتروني مفعل بالفعل.' });
    return;
  }
  if (!isMailerConfigured()) {
    res.status(503).json({
      error: 'Email service is not configured yet.',
      errorAr: 'خدمة إرسال البريد غير مفعلة حالياً.',
    });
    return;
  }
  const code = String(crypto.randomInt(100000, 999999));
  const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.prepare('UPDATE users SET verification_code = ?, verification_expires = ? WHERE id = ?').run(code, expires, user.id);

  const mail = await sendVerificationEmail({ to: emailRes.data, fullName: user.full_name, code, lang: 'ar' });
  if (!mail.sent) {
    res.status(502).json({ error: 'Failed to send verification email.', errorAr: 'فشل إرسال رمز التفعيل.' });
    return;
  }
  res.json({
    ok: true,
    messageEn: 'A new verification code has been sent to your email.',
    messageAr: 'تم إرسال رمز تفعيل جديد إلى بريدك الإلكتروني.',
  });
}));

authRouter.post('/auth/login', rateLimit('auth', 30, 60_000), (req: Request, res: Response) => {
  const emailRes = validateEmail(req.body?.email);
  if (!emailRes.valid || !emailRes.data) {
    res.status(400).json({ error: emailRes.errorEn, errorAr: emailRes.errorAr });
    return;
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    res.status(400).json({ error: 'Please enter your password.', errorAr: 'يرجى إدخال كلمة المرور.' });
    return;
  }

  const user = db
    .prepare(
      'SELECT id, email, password_hash, full_name, role, COALESCE(email_verified, 1) as email_verified, COALESCE(is_active, 1) as is_active FROM users WHERE email = ?'
    )
    .get(emailRes.data) as
    | {
        id: number;
        email: string;
        password_hash: string;
        full_name: string;
        role: string;
        email_verified: number;
        is_active: number;
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({
      error: 'Invalid email or password. Make sure you are signing in with an existing registered account.',
      errorAr: 'البريد الإلكتروني أو كلمة المرور غير صحيحة. تأكد من الدخول بحساب مسجل مسبقاً.',
    });
    return;
  }

  if (user.is_active === 0) {
    res.status(403).json({
      error: 'This account has been suspended by the platform owner.',
      errorAr: 'تم إيقاف هذا الحساب من قِبل مالك المنصة.',
    });
    return;
  }

  const resolvedRole = effectiveRole(user.email, user.role);
  if (isOwnerEmailFn(user.email) && user.role !== 'admin') {
    db.prepare("UPDATE users SET role = 'admin', email_verified = 1 WHERE id = ?").run(user.id);
  } else if (user.email_verified === 0 && isMailerConfigured()) {
    res.status(403).json({
      verificationRequired: true,
      email: user.email,
      error: 'Please verify your email address with the code sent to your inbox before logging in.',
      errorAr: 'يرجى تأكيد بريدك الإلكتروني أولاً باستخدام رمز التفعيل المرسل إليك.',
    });
    return;
  }

  db.prepare("UPDATE users SET last_login_at = datetime('now') WHERE id = ?").run(user.id);

  let profile = db.prepare('SELECT onboarding_completed, preferred_language FROM student_profiles WHERE user_id = ?').get(user.id) as
    | { onboarding_completed: number; preferred_language: string }
    | undefined;

  // Students who never finished onboarding must see it again (no silent default profile).
  // Only the owner/admin account is auto-initialised, since it does not study.
  if (resolvedRole !== 'admin' && !profile?.onboarding_completed) {
    if (!profile) {
      db.prepare('INSERT OR IGNORE INTO student_profiles (user_id, preferred_language, study_plan_created) VALUES (?, ?, 0)').run(user.id, 'ar');
      db.prepare('INSERT OR IGNORE INTO student_preferences (user_id) VALUES (?)').run(user.id);
      db.prepare('INSERT OR IGNORE INTO streaks (user_id, current_streak, longest_streak) VALUES (?, 0, 0)').run(user.id);
      profile = { onboarding_completed: 0, preferred_language: 'ar' };
    }
  } else if (!profile || !profile.onboarding_completed) {
    const tax = getCachedTaxonomy();
    const defaultSys = tax.systems[0] as { id?: number } | undefined;
    const defaultGrade = defaultSys?.id
      ? (tax.grades.find((g) => Number((g as { system_id: number }).system_id) === Number(defaultSys.id)) as
          | { id?: number }
          | undefined)
      : undefined;
    const langPref: 'en' | 'ar' = profile?.preferred_language === 'en' ? 'en' : 'ar';
    if (!profile) {
      db.prepare('INSERT OR IGNORE INTO student_profiles (user_id, preferred_language, study_plan_created) VALUES (?, ?, 0)').run(
        user.id,
        langPref
      );
      db.prepare('INSERT OR IGNORE INTO student_preferences (user_id) VALUES (?)').run(user.id);
      db.prepare('INSERT OR IGNORE INTO streaks (user_id, current_streak, longest_streak) VALUES (?, 0, 0)').run(user.id);
    }
    initializeStudentOnboarding(user.id, {
      educationalSystemId: defaultSys?.id ?? 1,
      gradeId: defaultGrade?.id ?? 1,
      preferredLanguage: langPref,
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
      weeklyGoalTitle: langPref === 'ar' ? 'تنظيم المذاكرة وبناء عادة يومية' : 'Build steady weekly study progress',
      upcomingExam: null,
      skipStudyPlanCreation: true,
    });
    profile = { onboarding_completed: 1, preferred_language: langPref };
  }

  const session = createSession(user.id);
  res.cookie(SESSION_COOKIE_NAME, session.token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 14 * 86400 * 1000,
  });

  res.json({
    token: session.token,
    user: { id: user.id, email: user.email, fullName: user.full_name, role: resolvedRole },
    onboardingCompleted: Boolean(profile?.onboarding_completed),
    preferredLanguage: profile?.preferred_language || 'ar',
  });
});

authRouter.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.sessionToken) deleteSession(req.sessionToken);
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

authRouter.post('/auth/forgot-password', rateLimit('auth', 10, 60_000), asyncHandler(async (req: Request, res: Response) => {
  const emailRes = validateEmail(req.body?.email);
  if (!emailRes.valid || !emailRes.data) {
    res.status(400).json({ error: emailRes.errorEn, errorAr: emailRes.errorAr });
    return;
  }
  const user = db.prepare('SELECT id, full_name, COALESCE(is_active, 1) as is_active FROM users WHERE email = ?').get(emailRes.data) as
    | { id: number; full_name: string; is_active: number }
    | undefined;
  if (!isMailerConfigured()) {
    res.status(503).json({
      ok: false,
      emailConfigured: false,
      error: 'Email delivery is not configured on the server yet. Please contact the platform owner to reset your password.',
      errorAr:
        'استرجاع كلمة المرور مش متاح دلوقتي. كلّم صاحب المنصة عشان يساعدك.',
    });
    return;
  }

  // Same answer for unknown / suspended emails so nobody can discover who is registered.
  if (!user || user.is_active === 0) {
    res.json({
      ok: true,
      messageEn: 'If this email is registered, a verification code has been sent. Check your inbox (and Spam folder).',
      messageAr: 'لو البريد ده مسجل عندنا، هيوصلك رمز التحقق. شوف صندوق الوارد (أو الرسائل غير المرغوب فيها).',
    });
    return;
  }

  const resetToken = String(crypto.randomInt(100000, 999999));
  const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.prepare('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?').run(resetToken, expires, user.id);

  const mailResult = await sendPasswordResetEmail({
    to: emailRes.data,
    fullName: user.full_name,
    code: resetToken,
    lang: req.body?.language === 'en' ? 'en' : 'ar',
  });

  if (!mailResult.sent) {
    db.prepare('UPDATE users SET reset_token = NULL, reset_expires = NULL WHERE id = ?').run(user.id);
    console.error('[SmartEdu Email Delivery Failed]', mailResult.error);
    res.status(502).json({
      ok: false,
      error: 'Could not send reset code to your email right now. Please try again or contact the platform owner.',
      errorAr: 'تعذر إرسال رمز الاستعادة إلى بريدك الإلكتروني حالياً. يرجى المحاولة مرة أخرى أو التواصل مع مالك المنصة.',
    });
    return;
  }

  res.json({
    ok: true,
    deliveryMode: mailResult.provider,
    messageEn: 'Verification code sent to your email inbox. Check your inbox (and Spam folder) and enter it below.',
    messageAr: 'تم إرسال رمز التحقق إلى بريدك الإلكتروني. تفقد صندوق الوارد (أو الرسائل غير المرغوب فيها) وأدخل الرمز بالأسفل.',
  });
}));

authRouter.post('/auth/reset-password', rateLimit('auth', 15, 60_000), (req: Request, res: Response) => {
  const emailRes = validateEmail(req.body?.email);
  if (!emailRes.valid || !emailRes.data) {
    res.status(400).json({ error: emailRes.errorEn, errorAr: emailRes.errorAr });
    return;
  }
  const code = sanitizeText(req.body?.resetCode, 20).toUpperCase();
  const passRes = validatePassword(req.body?.newPassword);
  if (!passRes.valid || !passRes.data) {
    res.status(400).json({ error: passRes.errorEn, errorAr: passRes.errorAr });
    return;
  }

  const user = db.prepare('SELECT id, reset_token, reset_expires FROM users WHERE email = ?').get(emailRes.data) as
    | { id: number; reset_token: string | null; reset_expires: string | null }
    | undefined;

  if (!user || !user.reset_token || user.reset_token !== code) {
    res.status(400).json({ error: 'Invalid reset code.', errorAr: 'رمز التحقق غير صحيح.' });
    return;
  }
  if (!user.reset_expires || new Date(user.reset_expires).getTime() < Date.now()) {
    res.status(400).json({ error: 'Reset code expired.', errorAr: 'انتهت صلاحية رمز التحقق.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires = NULL WHERE id = ?').run(
    hashPassword(passRes.data),
    user.id
  );
  res.json({
    ok: true,
    messageEn: 'Password reset successfully. You can now log in.',
    messageAr: 'تم تحديث كلمة المرور بنجاح. يمكنك تسجيل الدخول الآن.',
  });
});

authRouter.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const passRes = validatePassword(req.body?.newPassword);
  if (!currentPassword) {
    res.status(400).json({ error: 'Please enter your current password.', errorAr: 'يرجى إدخال كلمة المرور الحالية.' });
    return;
  }
  if (!passRes.valid || !passRes.data) {
    res.status(400).json({ error: passRes.errorEn, errorAr: passRes.errorAr });
    return;
  }

  const user = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(userId) as
    | { id: number; password_hash: string }
    | undefined;
  if (!user || !verifyPassword(currentPassword, user.password_hash)) {
    res.status(401).json({
      error: 'Current password is incorrect.',
      errorAr: 'كلمة المرور الحالية غير صحيحة.',
    });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(passRes.data), userId);
  res.json({
    ok: true,
    messageEn: 'Password updated successfully.',
    messageAr: 'تم تحديث كلمة المرور بنجاح.',
  });
});

authRouter.delete('/auth/account', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const user = db.prepare('SELECT id, password_hash, email FROM users WHERE id = ?').get(userId) as
    | { id: number; password_hash: string; email: string }
    | undefined;
  if (!user || !password || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({
      error: 'Valid password is required to delete your account.',
      errorAr: 'يرجى إدخال كلمة المرور الصحيحة لتأكيد حذف الحساب.',
    });
    return;
  }
  if (user.email === 'demo@smartedu.app') {
    res.status(403).json({
      error: 'The shared demo student account cannot be deleted.',
      errorAr: 'لا يمكن حذف حساب الطالب التجريبي المشترك.',
    });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const profile = db
    .prepare('SELECT onboarding_completed, preferred_language FROM student_profiles WHERE user_id = ?')
    .get(req.user!.id) as { onboarding_completed: number; preferred_language: string } | undefined;
  res.json({
    user: req.user,
    onboardingCompleted: Boolean(profile?.onboarding_completed),
    preferredLanguage: profile?.preferred_language || 'ar',
    aiConfigured: isAiConfigured(),
  });
});

authRouter.get('/ats/school-types', requireAuth, (_req: AuthenticatedRequest, res: Response) => {
  const rows = db
    .prepare('SELECT id, name_ar, governorates, branch_count, provisional FROM ats_school_types ORDER BY name_ar')
    .all() as Array<Record<string, unknown>>;
  res.json({
    schoolTypes: rows.map((r) => ({
      id: Number(r.id),
      nameAr: String(r.name_ar),
      governorates: String(r.governorates),
      branchCount: Number(r.branch_count),
      provisional: Number(r.provisional) === 1,
    })),
  });
});

authRouter.get('/ats/school-types/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const id = Number(req.params.id);
  const t = db.prepare('SELECT * FROM ats_school_types WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!t) {
    res.status(404).json({ error: 'School type not found.', errorAr: 'نوع المدرسة غير موجود.' });
    return;
  }
  const specs = db
    .prepare('SELECT id, name_ar, name_en, group_code FROM ats_specializations WHERE school_type_id = ? ORDER BY sort_order, id')
    .all(id) as Array<Record<string, unknown>>;
  res.json({
    id,
    nameAr: String(t.name_ar),
    governorates: String(t.governorates),
    provisional: Number(t.provisional) === 1,
    cultural: JSON.parse(String(t.cultural_json || '[]')),
    year1Extra: JSON.parse(String(t.year1_extra_json || '[]')),
    specializations: specs.map((x) => ({
      id: Number(x.id),
      nameAr: String(x.name_ar),
      nameEn: String(x.name_en || ''),
      groupCode: String(x.group_code),
    })),
  });
});

authRouter.post('/onboarding', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const educationalSystemId = Number(req.body?.educationalSystemId);
    const gradeId = Number(req.body?.gradeId);
    const preferredLanguage = req.body?.preferredLanguage === 'ar' ? 'ar' : 'en';
    const studyStyle = sanitizeText(req.body?.studyStyle, 40) || 'active_recall';
    const dailyAvailableMinutes = Math.min(480, Math.max(30, Number(req.body?.dailyAvailableMinutes) || 120));
    const weeklyGoalTitle = sanitizeText(req.body?.weeklyGoalTitle, 160);
    const subjects = Array.isArray(req.body?.subjects)
      ? req.body.subjects
          .map((s: unknown) => {
            if (typeof s === 'string') return { name: sanitizeText(s, 60) };
            const obj = s as Record<string, unknown>;
            return { name: sanitizeText(obj?.name, 60), nameAr: sanitizeText(obj?.nameAr, 60) };
          })
          .filter((s: { name: string }) => Boolean(s.name))
      : [];

    if (!educationalSystemId || !gradeId) {
      res.status(400).json({
        error: 'Please select your educational system and grade.',
        errorAr: 'يرجى اختيار النظام التعليمي والصف الدراسي.',
      });
      return;
    }
    if (subjects.length === 0) {
      res.status(400).json({
        error: 'Please add at least one study subject.',
        errorAr: 'يرجى إضافة مادة دراسية واحدة على الأقل.',
      });
      return;
    }
    const resolvedWeeklyGoalTitle =
      weeklyGoalTitle ||
      (preferredLanguage === 'ar' ? 'تنظيم المذاكرة وبناء عادة يومية' : 'Build steady weekly study progress');

    const availableWindows = Array.isArray(req.body?.availableWindows) && req.body.availableWindows.length > 0
      ? req.body.availableWindows.map((w: unknown) => sanitizeText(w, 20)).filter(Boolean)
      : ['16:00-18:30', '19:30-21:30'];
    const unavailableWindows = Array.isArray(req.body?.unavailableWindows)
      ? req.body.unavailableWindows.map((w: unknown) => sanitizeText(w, 20)).filter(Boolean)
      : ['08:00-14:30'];
    const personalActivities = Array.isArray(req.body?.personalActivities)
      ? req.body.personalActivities.map((a: unknown) => sanitizeText(a, 80)).filter(Boolean)
      : [];

    let upcomingExam: { subject: string; title: string; date: string } | null = null;
    if (req.body?.upcomingExam?.title) {
      const d = validateDateStr(req.body.upcomingExam.date);
      upcomingExam = {
        subject: sanitizeText(req.body.upcomingExam.subject, 60) || subjects[0].name,
        title: sanitizeText(req.body.upcomingExam.title, 120),
        date: d.valid && d.data ? d.data : addDaysIso(todayIso(), 5),
      };
    }

    const sysRow = db
      .prepare('SELECT id, code FROM educational_systems WHERE id = ?')
      .get(educationalSystemId) as { id: number; code: string } | undefined;
    const gradeRow = db
      .prepare('SELECT id, system_id FROM grades WHERE id = ?')
      .get(gradeId) as { id: number; system_id: number } | undefined;
    if (!sysRow || !gradeRow || gradeRow.system_id !== educationalSystemId) {
      res.status(400).json({
        error: 'Selected grade does not match the selected educational system.',
        errorAr: 'الصف الدراسي المختار لا يتطابق مع النظام التعليمي المحدد.',
      });
      return;
    }

    const isAppliedTech = sysRow.code === 'applied_tech';
    const isThanawiya = sysRow.code === 'thanawiya';
    let atsSchoolTypeId: number | null = null;
    let atsSpecializationId: number | null = null;
    let atsCustomSchool = '';
    let derivedSpecialty: string | undefined;
    if (isAppliedTech) {
      const st = Number(req.body?.schoolTypeId);
      if (st && db.prepare('SELECT id FROM ats_school_types WHERE id = ?').get(st)) atsSchoolTypeId = st;
      const sp = Number(req.body?.specializationId);
      if (atsSchoolTypeId && sp) {
        const spRow = db
          .prepare('SELECT id, group_code FROM ats_specializations WHERE id = ? AND school_type_id = ?')
          .get(sp, atsSchoolTypeId) as { id: number; group_code: string } | undefined;
        if (spRow) {
          atsSpecializationId = spRow.id;
          derivedSpecialty = spRow.group_code === 'other' ? 'programming_ai' : spRow.group_code;
        }
      }
      atsCustomSchool = sanitizeText(req.body?.customSchoolName, 120);
    }
    const specialty = isAppliedTech ? derivedSpecialty || sanitizeText(req.body?.specialty, 50) || 'programming_ai' : undefined;
    const dayMode = isAppliedTech && req.body?.dayMode === 'factory_day' ? 'factory_day' : 'school_day';
    const thanawiyaStream =
      isThanawiya && ['general', 'science_bio', 'science_math', 'literary'].includes(String(req.body?.thanawiyaStream))
        ? String(req.body.thanawiyaStream)
        : undefined;
    const targetScoreTotal =
      isThanawiya && req.body?.targetScoreTotal ? Math.min(500, Math.max(100, Number(req.body.targetScoreTotal))) : undefined;
    const targetScoreGoal =
      isThanawiya && req.body?.targetScoreGoal ? Math.min(500, Math.max(50, Number(req.body.targetScoreGoal))) : undefined;
    const targetCollege =
      isThanawiya && req.body?.targetCollege !== undefined ? sanitizeText(req.body.targetCollege, 100) : undefined;

    initializeStudentOnboarding(userId, {
      educationalSystemId,
      gradeId,
      preferredLanguage,
      studyStyle,
      dailyAvailableMinutes,
      availableWindows,
      unavailableWindows,
      personalActivities,
      subjects,
      weeklyGoalTitle: resolvedWeeklyGoalTitle,
      upcomingExam,
      skipStudyPlanCreation: req.body?.createStudyPlanNow !== true,
      specialty,
      dayMode,
      thanawiyaStream,
      targetScoreGoal,
      targetScoreTotal,
      targetCollege,
    });

    if (isAppliedTech && specialty) {
      syncAppliedTechStarterDataOnSpecialtyChange(userId, specialty, specialty);
    }
    if (isAppliedTech) {
      db.prepare(
        'UPDATE student_profiles SET ats_school_type_id = ?, ats_specialization_id = ?, ats_custom_school = ? WHERE user_id = ?'
      ).run(atsSchoolTypeId, atsSpecializationId, atsCustomSchool, userId);
    }

    res.json({ ok: true, snapshot: getDashboardSnapshot(userId) });
  } catch (err) {
    sendAiRouteError(res, err);
  }
});

authRouter.patch('/profile/language', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const lang = req.body?.language === 'ar' ? 'ar' : 'en';
  db.prepare('UPDATE student_profiles SET preferred_language = ? WHERE user_id = ?').run(lang, req.user!.id);
  res.json({ ok: true, preferredLanguage: lang });
});

authRouter.patch('/profile', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user!.id;
  const fullName = sanitizeText(req.body?.fullName, 120);
  if (fullName && fullName.length >= 2) {
    db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(fullName, userId);
  }
  const studyStyle = sanitizeText(req.body?.studyStyle, 40);
  const dailyAvailableMinutes = Number(req.body?.dailyAvailableMinutes);
  const availableWindows = Array.isArray(req.body?.availableWindows) ? req.body.availableWindows : null;
  const unavailableWindows = Array.isArray(req.body?.unavailableWindows) ? req.body.unavailableWindows : null;

  if (studyStyle) {
    db.prepare('UPDATE student_profiles SET study_style = ? WHERE user_id = ?').run(studyStyle, userId);
  }
  if (!Number.isNaN(dailyAvailableMinutes) && dailyAvailableMinutes >= 30 && dailyAvailableMinutes <= 600) {
    db.prepare('UPDATE student_profiles SET daily_available_minutes = ? WHERE user_id = ?').run(dailyAvailableMinutes, userId);
  }
  if (availableWindows) {
    db.prepare('UPDATE student_profiles SET available_windows_json = ? WHERE user_id = ?').run(
      JSON.stringify(availableWindows),
      userId
    );
  }
  if (unavailableWindows) {
    db.prepare('UPDATE student_profiles SET unavailable_windows_json = ? WHERE user_id = ?').run(
      JSON.stringify(unavailableWindows),
      userId
    );
  }

  const currentProfile = db
    .prepare(
      `SELECT sp.educational_system_id, sp.grade_id, sp.specialty, sp.thanawiya_stream, es.code as system_code
       FROM student_profiles sp
       LEFT JOIN educational_systems es ON es.id = sp.educational_system_id
       WHERE sp.user_id = ?`
    )
    .get(userId) as
    | {
        educational_system_id: number | null;
        grade_id: number | null;
        specialty: string | null;
        thanawiya_stream: string | null;
        system_code: string | null;
      }
    | undefined;

  const educationalSystemId = req.body?.educationalSystemId ? Number(req.body.educationalSystemId) : null;
  const gradeId = req.body?.gradeId ? Number(req.body.gradeId) : null;
  let specialty = sanitizeText(req.body?.specialty, 50);
  const dayMode = req.body?.dayMode === 'factory_day' ? 'factory_day' : req.body?.dayMode === 'school_day' ? 'school_day' : null;
  const prevSystemId = currentProfile?.educational_system_id || null;
  const prevSpecialty = currentProfile?.specialty || null;

  let effectiveSystemId = prevSystemId;
  let effectiveSystemCode = String(currentProfile?.system_code || 'thanawiya');

  if (educationalSystemId) {
    const sys = db.prepare('SELECT id, code FROM educational_systems WHERE id = ?').get(educationalSystemId) as
      | { id: number; code: string }
      | undefined;
    if (!sys) {
      res.status(400).json({ error: 'Selected educational system not found.', errorAr: 'النظام التعليمي غير موجود.' });
      return;
    }
    effectiveSystemId = sys.id;
    effectiveSystemCode = sys.code;
  }

  let resolvedGradeId: number | null = null;
  if (gradeId) {
    const gr = db.prepare('SELECT id, system_id FROM grades WHERE id = ?').get(gradeId) as
      | { id: number; system_id: number }
      | undefined;
    if (!gr) {
      res.status(400).json({ error: 'Selected grade not found.', errorAr: 'الصف الدراسي غير موجود.' });
      return;
    }
    if (effectiveSystemId && gr.system_id !== effectiveSystemId) {
      res.status(400).json({
        error: 'Selected grade does not belong to the chosen educational system.',
        errorAr: 'الصف الدراسي المختار لا يتبع النظام التعليمي المحدد.',
      });
      return;
    }
    resolvedGradeId = gr.id;
  } else if (educationalSystemId && educationalSystemId !== prevSystemId) {
    const firstGrade = db
      .prepare('SELECT id FROM grades WHERE system_id = ? ORDER BY id ASC LIMIT 1')
      .get(educationalSystemId) as { id: number } | undefined;
    if (firstGrade) {
      resolvedGradeId = firstGrade.id;
    }
  }

  const systemChanged = Boolean(educationalSystemId && educationalSystemId !== prevSystemId);
  if (educationalSystemId) {
    db.prepare('UPDATE student_profiles SET educational_system_id = ? WHERE user_id = ?').run(educationalSystemId, userId);
  }
  if (resolvedGradeId) {
    db.prepare('UPDATE student_profiles SET grade_id = ? WHERE user_id = ?').run(resolvedGradeId, userId);
  }

  if (effectiveSystemCode === 'applied_tech' && req.body?.schoolTypeId !== undefined) {
    const st = Number(req.body.schoolTypeId);
    const validSchool = st ? db.prepare('SELECT id FROM ats_school_types WHERE id = ?').get(st) : null;
    const spId = Number(req.body?.specializationId);
    const spRow = validSchool && spId
      ? (db.prepare('SELECT id, name_ar, group_code FROM ats_specializations WHERE id = ? AND school_type_id = ?').get(spId, st) as
          | { id: number; name_ar: string; group_code: string }
          | undefined)
      : undefined;
    db.prepare('UPDATE student_profiles SET ats_school_type_id = ?, ats_specialization_id = ?, ats_custom_school = ? WHERE user_id = ?').run(
      validSchool ? st : null,
      spRow ? spRow.id : null,
      validSchool ? '' : sanitizeText(req.body?.customSchoolName, 120),
      userId
    );
    if (spRow) {
      specialty = spRow.group_code === 'other' ? 'programming_ai' : spRow.group_code;
      const have = db.prepare('SELECT id FROM subjects WHERE user_id = ? AND name = ?').get(userId, spRow.name_ar);
      if (!have) {
        db.prepare('INSERT INTO subjects (user_id, name, name_ar, color, target_hours_weekly) VALUES (?, ?, ?, ?, 4)').run(
          userId,
          spRow.name_ar,
          spRow.name_ar,
          '#06B6D4'
        );
      }
    }
  }

  const normalizedPrevSpec = prevSpecialty && prevSpecialty !== 'general' ? prevSpecialty : null;

  if (effectiveSystemCode !== 'applied_tech') {
    db.prepare("UPDATE student_profiles SET specialty = 'general', day_mode = 'school_day' WHERE user_id = ?").run(userId);
  } else {
    const nextSpec = specialty || normalizedPrevSpec || 'programming_ai';
    if (specialty || systemChanged || prevSpecialty === 'general' || !prevSpecialty) {
      db.prepare('UPDATE student_profiles SET specialty = ? WHERE user_id = ?').run(nextSpec, userId);
    }
    if (nextSpec !== normalizedPrevSpec || systemChanged) {
      syncAppliedTechStarterDataOnSpecialtyChange(userId, normalizedPrevSpec, nextSpec);
    }
    if (dayMode) {
      db.prepare('UPDATE student_profiles SET day_mode = ? WHERE user_id = ?').run(dayMode, userId);
    }
  }

  const thanawiyaStream = ['general', 'science_bio', 'science_math', 'literary'].includes(
    String(req.body?.thanawiyaStream)
  )
    ? String(req.body.thanawiyaStream)
    : null;

  if (effectiveSystemCode !== 'thanawiya') {
    db.prepare(
      "UPDATE student_profiles SET thanawiya_stream = 'general', target_score_goal = 304, target_score_total = 320, target_college = '' WHERE user_id = ?"
    ).run(userId);
  } else {
    if (thanawiyaStream) {
      db.prepare('UPDATE student_profiles SET thanawiya_stream = ? WHERE user_id = ?').run(thanawiyaStream, userId);
    }
    if (req.body?.targetScoreGoal !== undefined && !Number.isNaN(Number(req.body.targetScoreGoal))) {
      const goalNum = Math.min(500, Math.max(50, Number(req.body.targetScoreGoal)));
      db.prepare('UPDATE student_profiles SET target_score_goal = ? WHERE user_id = ?').run(goalNum, userId);
    }
    if (req.body?.targetScoreTotal !== undefined && !Number.isNaN(Number(req.body.targetScoreTotal))) {
      const totalNum = Math.min(500, Math.max(100, Number(req.body.targetScoreTotal)));
      db.prepare('UPDATE student_profiles SET target_score_total = ? WHERE user_id = ?').run(totalNum, userId);
    }
    if (req.body?.targetCollege !== undefined) {
      db.prepare('UPDATE student_profiles SET target_college = ? WHERE user_id = ?').run(
        sanitizeText(req.body.targetCollege, 100),
        userId
      );
    }
  }

  if (systemChanged && req.body?.resetSubjectsForSystem === true) {
    reseedSubjectsForSystemChange(
      userId,
      effectiveSystemCode,
      specialty || prevSpecialty || 'programming_ai',
      thanawiyaStream || currentProfile?.thanawiya_stream || 'general'
    );
  }

  if (req.body?.preferences) {
    const p = req.body.preferences;
    db.prepare(`
      UPDATE student_preferences
      SET notify_tasks = ?, notify_quizzes = ?, notify_missed = ?, notify_goals = ?, notify_ai = ?, updated_at = datetime('now')
      WHERE user_id = ?
    `).run(
      p.notify_tasks ? 1 : 0,
      p.notify_quizzes ? 1 : 0,
      p.notify_missed ? 1 : 0,
      p.notify_goals ? 1 : 0,
      p.notify_ai ? 1 : 0,
      userId
    );
  }

  const preferences = db.prepare('SELECT * FROM student_preferences WHERE user_id = ?').get(userId);
  res.json({ ok: true, snapshot: getDashboardSnapshot(userId), preferences });
});

authRouter.post('/profile/reset-onboarding', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  db.prepare('UPDATE student_profiles SET onboarding_completed = 0 WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});

authRouter.get('/profile/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const preferences = db.prepare('SELECT * FROM student_preferences WHERE user_id = ?').get(req.user!.id);
  res.json({ preferences });
});
