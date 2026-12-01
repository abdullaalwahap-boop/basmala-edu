import React, { useEffect, useState } from 'react';
import { Globe, ArrowLeft, ArrowRight, Eye, EyeOff, MailCheck, ShieldAlert } from 'lucide-react';
import { ApiError, apiRequest, getLocalizedError, setAuthToken } from '../api';
import { getTranslations } from '../i18n/translations';
import { Language, UserInfo } from '../types';
import { SmartEduLogo } from './Logo';

interface AuthViewsProps {
  mode: 'signup' | 'login' | 'forgot';
  lang: Language;
  onToggleLang: () => void;
  onSwitchMode: (mode: 'signup' | 'login' | 'forgot') => void;
  onBackLanding: () => void;
  onAuthSuccess: (user: UserInfo, onboardingCompleted: boolean, preferredLang?: Language) => void;
}

interface AuthConfig {
  registrationMode: 'open' | 'invite_only';
  inviteCodeRequired: boolean;
  emailDeliveryConfigured: boolean;
}

export const AuthViews: React.FC<AuthViewsProps> = ({
  mode,
  lang,
  onToggleLang,
  onSwitchMode,
  onBackLanding,
  onAuthSuccess,
}) => {
  const t = getTranslations(lang);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<Language>(lang);
  useEffect(() => { setPreferredLanguage(lang); }, [lang]);
  const [showPassword, setShowPassword] = useState(false);

  const [authConfig, setAuthConfig] = useState<AuthConfig>({
    registrationMode: 'open',
    inviteCodeRequired: false,
    emailDeliveryConfigured: false,
  });

  // Email verification OTP state (when real email delivery is active)
  const [verifyPendingEmail, setVerifyPendingEmail] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState('');

  // Forgot/Reset password states (strictly delivered to email inbox; never shown in UI)
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const BackArrow = lang === 'ar' ? ArrowRight : ArrowLeft;
  const validateClientEmail = (val: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(val.trim());

  useEffect(() => {
    apiRequest<AuthConfig>('/api/auth/config')
      .then((cfg) => setAuthConfig(cfg))
      .catch(() => {
        // default fallback
      });
  }, []);

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyPendingEmail) return;
    setError(null);
    setSuccessMsg(null);
    if (!verificationCode.trim()) {
      setError(lang === 'ar' ? 'يرجى إدخال رمز التفعيل المرسل إلى بريدك.' : 'Please enter the verification code sent to your email.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: UserInfo;
        onboardingCompleted: boolean;
        preferredLanguage: Language;
      }>('/api/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({
          email: verifyPendingEmail,
          code: verificationCode.trim(),
        }),
      });
      setAuthToken(res.token);
      onAuthSuccess(res.user, res.onboardingCompleted, res.preferredLanguage || preferredLanguage);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!verifyPendingEmail) return;
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ messageEn: string; messageAr: string }>('/api/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: verifyPendingEmail }),
      });
      setSuccessMsg(lang === 'ar' ? res.messageAr : res.messageEn);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (mode === 'signup') {
      if (fullName.trim().length < 2) {
        setError(lang === 'ar' ? 'يرجى إدخال الاسم الكامل.' : 'Please enter your full name.');
        return;
      }
      if (!validateClientEmail(email)) {
        setError(lang === 'ar' ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'Please enter a valid email address.');
        return;
      }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        setError(t.auth.passwordHint);
        return;
      }
      if (password !== confirmPassword) {
        setError(lang === 'ar' ? 'كلمتا المرور غير متطابقتين.' : 'Passwords do not match.');
        return;
      }
      if (authConfig.inviteCodeRequired && !inviteCode.trim()) {
        setError(
          lang === 'ar'
            ? 'التسجيل مقيد بكود دعوة من مالك المنصة. أدخل كود الدعوة أو سجّل الدخول بحسابك الموجود.'
            : 'Registration requires an invite code from the platform owner.'
        );
        return;
      }

      setLoading(true);
      try {
        const res = await apiRequest<{
          token?: string;
          user?: UserInfo;
          onboardingCompleted?: boolean;
          verificationRequired?: boolean;
          email?: string;
          messageEn?: string;
          messageAr?: string;
        }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify({
            fullName: fullName.trim(),
            email: email.trim(),
            password,
            confirmPassword,
            language: preferredLanguage,
            inviteCode: inviteCode.trim() || undefined,
          }),
        });

        if (res.verificationRequired && res.email) {
          setVerifyPendingEmail(res.email);
          setSuccessMsg(lang === 'ar' ? res.messageAr || '' : res.messageEn || '');
          return;
        }

        if (res.token && res.user) {
          setAuthToken(res.token);
          onAuthSuccess(res.user, Boolean(res.onboardingCompleted), preferredLanguage);
        }
      } catch (err) {
        setError(getLocalizedError(err, lang));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'login') {
      if (!validateClientEmail(email)) {
        setError(lang === 'ar' ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'Please enter a valid email address.');
        return;
      }
      if (!password) {
        setError(lang === 'ar' ? 'يرجى إدخال كلمة المرور.' : 'Please enter your password.');
        return;
      }

      setLoading(true);
      try {
        const res = await apiRequest<{
          token: string;
          user: UserInfo;
          onboardingCompleted: boolean;
          preferredLanguage: Language;
        }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), password }),
        });
        setAuthToken(res.token);
        onAuthSuccess(res.user, res.onboardingCompleted, res.preferredLanguage);
      } catch (err) {
        if (err instanceof ApiError && err.payload?.verificationRequired) {
          setVerifyPendingEmail(String(err.payload.email || email.trim()));
          setError(getLocalizedError(err, lang));
          return;
        }
        setError(getLocalizedError(err, lang));
      } finally {
        setLoading(false);
      }
      return;
    }

    // Forgot Password flow — code is delivered to registered email only
    if (mode === 'forgot') {
      if (!validateClientEmail(email)) {
        setError(lang === 'ar' ? 'يرجى إدخال بريد إلكتروني صحيح.' : 'Please enter a valid email address.');
        return;
      }
      setLoading(true);
      try {
        if (resetStep === 'request') {
          const res = await apiRequest<{
            ok: boolean;
            messageEn: string;
            messageAr: string;
          }>('/api/auth/forgot-password', {
            method: 'POST',
            body: JSON.stringify({ email: email.trim(), language: lang }),
          });
          setResetCode('');
          setResetStep('confirm');
          setSuccessMsg(lang === 'ar' ? res.messageAr : res.messageEn);
        } else {
          const res = await apiRequest<{ messageEn: string; messageAr: string }>('/api/auth/reset-password', {
            method: 'POST',
            body: JSON.stringify({
              email: email.trim(),
              resetCode: resetCode.trim(),
              newPassword,
            }),
          });
          setSuccessMsg(lang === 'ar' ? res.messageAr : res.messageEn);
          setTimeout(() => {
            setResetStep('request');
            setResetCode('');
            setNewPassword('');
            onSwitchMode('login');
          }, 1200);
        }
      } catch (err) {
        setError(getLocalizedError(err, lang));
      } finally {
        setLoading(false);
      }
    }
  };

  if (verifyPendingEmail) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] flex flex-col">
        <header className="px-6 py-4 flex items-center justify-between max-w-5xl w-full mx-auto">
          <button
            type="button"
            onClick={() => {
              setVerifyPendingEmail(null);
              setVerificationCode('');
              setError(null);
            }}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#0F172A] cursor-pointer"
          >
            <BackArrow className="w-4 h-4" />
            <SmartEduLogo variant="dark" label={t.brand} />
          </button>
        </header>

        <div className="flex-1 flex items-center justify-center px-6 py-10">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8">
            <div className="w-11 h-11 rounded-xl bg-violet-100 text-[#6D28D9] flex items-center justify-center mb-4">
              <MailCheck className="w-6 h-6" />
            </div>
            <h1 className="font-display text-2xl font-bold text-[#0F172A] mb-1.5">
              {lang === 'ar' ? 'تأكيد البريد الإلكتروني' : 'Verify Your Email'}
            </h1>
            <p className="text-sm text-slate-600 mb-5">
              {lang === 'ar'
                ? `أدخل رمز التفعيل المكون من 6 أرقام المرسل إلى ${verifyPendingEmail}`
                : `Enter the 6-digit verification code sent to ${verifyPendingEmail}`}
            </p>

            {error && (
              <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
            )}
            {successMsg && (
              <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
                {successMsg}
              </div>
            )}

            <form onSubmit={handleVerifyEmail} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.auth.resetCode}</label>
                <input
                  type="text"
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value)}
                  placeholder="123456"
                  className="w-full px-3.5 py-2.5 text-center tracking-widest font-mono text-lg bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#6D28D9]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
              >
                {loading ? '...' : lang === 'ar' ? 'تفعيل الحساب والدخول' : 'Verify & Enter'}
              </button>
            </form>

            <div className="mt-4 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={handleResendVerification}
                disabled={loading}
                className="font-semibold text-[#6D28D9] hover:underline cursor-pointer"
              >
                {lang === 'ar' ? 'إعادة إرسال الرمز' : 'Resend Code'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setVerifyPendingEmail(null);
                  setError(null);
                  onSwitchMode('login');
                }}
                className="text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {t.auth.backToLogin}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F7FB] flex flex-col">
      <header className="px-4 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between max-w-5xl w-full mx-auto">
        <button
          type="button"
          onClick={onBackLanding}
          className="inline-flex items-center gap-2 min-h-[40px] text-sm font-medium text-slate-600 hover:text-[#0F172A] cursor-pointer"
        >
          <BackArrow className="w-4 h-4" />
          <SmartEduLogo variant="dark" label={t.brand} />
        </button>

        <button
          type="button"
          onClick={onToggleLang}
          className="inline-flex items-center gap-2 px-3 py-2 min-h-[40px] text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:border-slate-300 cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5" />
          <span>{t.sidebar.switchLang}</span>
        </button>
      </header>

      <div className="flex-1 flex items-center justify-center px-4 sm:px-6 py-6 sm:py-10">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-sm">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#0F172A] mb-1.5">
            {mode === 'signup' ? t.auth.signupTitle : mode === 'login' ? t.auth.loginTitle : t.auth.forgotTitle}
          </h1>
          <p className="text-sm text-slate-600 mb-6">
            {mode === 'signup' ? t.auth.signupSub : mode === 'login' ? t.auth.loginSub : t.auth.forgotSub}
          </p>

          {mode === 'signup' && authConfig.inviteCodeRequired && (
            <div className="mb-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {lang === 'ar'
                  ? 'التسجيل مفتوح فقط بكود دعوة من مالك المنصة. إذا كان لديك حساب مسجل بالفعل اضغط على "تسجيل الدخول".'
                  : 'New registration is restricted to invite codes from the platform owner. If you already have an account, please log in.'}
              </span>
            </div>
          )}

          {error && (
            <div className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}
          {successMsg && (
            <div className="mb-5 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-sm text-emerald-700">
              {successMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.auth.fullName}</label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#6D28D9]"
                  placeholder={lang === 'ar' ? 'الاسم الكامل' : 'Your full name'}
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.auth.email}</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#6D28D9]"
                placeholder="student@gmail.com"
              />
            </div>

            {mode === 'signup' && authConfig.inviteCodeRequired && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {lang === 'ar' ? 'كود الدعوة من المالك' : 'Owner Invite Code'}
                </label>
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#6D28D9]"
                  placeholder="SMARTEDU-2026"
                />
              </div>
            )}

            {mode !== 'forgot' && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-semibold text-slate-700">{t.auth.password}</label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setSuccessMsg(null);
                        onSwitchMode('forgot');
                      }}
                      className="text-xs font-medium text-[#6D28D9] hover:underline cursor-pointer"
                    >
                      {t.auth.forgotLink}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#6D28D9]"
                    placeholder="••••••••"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 end-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {mode === 'signup' && <p className="text-xs text-slate-500 mt-1">{t.auth.passwordHint}</p>}
              </div>
            )}

            {mode === 'signup' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.auth.confirmPassword}</label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#6D28D9]/30 focus:border-[#6D28D9]"
                    placeholder="••••••••"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.auth.preferredLanguage}</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPreferredLanguage('en')}
                      className={`py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        preferredLanguage === 'en'
                          ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      English (LTR)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreferredLanguage('ar')}
                      className={`py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        preferredLanguage === 'ar'
                          ? 'bg-[#6D28D9] text-white border-[#6D28D9]'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      العربية (RTL)
                    </button>
                  </div>
                </div>
              </>
            )}

            {mode === 'forgot' && resetStep === 'confirm' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.auth.resetCode}</label>
                  <input
                    type="text"
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder={lang === 'ar' ? 'أدخل الرمز المرسل لبريدك' : 'Enter code from your email'}
                    className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t.auth.newPassword}</label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg"
                    placeholder="••••••••"
                  />
                  <p className="text-xs text-slate-500 mt-1">{t.auth.passwordHint}</p>
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#6D28D9] hover:bg-[#5B21B6] rounded-lg transition-colors disabled:opacity-60 cursor-pointer"
            >
              {loading
                ? '...'
                : mode === 'signup'
                  ? t.auth.signupBtn
                  : mode === 'login'
                    ? t.auth.loginBtn
                    : resetStep === 'request'
                      ? t.auth.sendCode
                      : t.auth.resetBtn}
            </button>
          </form>

          {mode === 'signup' && (
            <p className="mt-3 text-center text-[11px] text-slate-500">
              {lang === 'ar' ? 'بإنشاء حساب إنت موافق على ' : 'By signing up you agree to the '}
              <a href="/terms" target="_blank" rel="noopener" className="font-semibold text-[#6D28D9] underline">{lang === 'ar' ? 'شروط الاستخدام' : 'Terms of Use'}</a>
              {lang === 'ar' ? ' و' : ' and '}
              <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-[#6D28D9] underline">{lang === 'ar' ? 'سياسة الخصوصية' : 'Privacy Policy'}</a>
            </p>
          )}
          <div className="mt-6 text-center text-sm text-slate-600">
            {mode === 'signup' ? (
              <>
                {t.auth.haveAccount}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccessMsg(null);
                    onSwitchMode('login');
                  }}
                  className="font-semibold text-[#6D28D9] hover:underline cursor-pointer"
                >
                  {t.auth.loginBtn}
                </button>
              </>
            ) : mode === 'login' ? (
              <>
                {t.auth.noAccount}{' '}
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSuccessMsg(null);
                    onSwitchMode('signup');
                  }}
                  className="font-semibold text-[#6D28D9] hover:underline cursor-pointer"
                >
                  {t.auth.signupBtn}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setSuccessMsg(null);
                  setResetStep('request');
                  onSwitchMode('login');
                }}
                className="font-semibold text-[#6D28D9] hover:underline cursor-pointer"
              >
                {t.auth.backToLogin}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
