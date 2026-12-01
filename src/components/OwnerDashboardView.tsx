import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  ShieldCheck,
  UserPlus,
  Search,
  KeyRound,
  Mail,
  CheckCircle2,
  AlertTriangle,
  Ban,
  Trash2,
  Eye,
  MessageSquare,
  Bug,
  Menu,
  Globe,
  RefreshCw,
  Send,
  Lock,
  Sparkles,
  X,
  Activity,
  Flame,
  ThumbsUp,
  GraduationCap,
  Download,
} from 'lucide-react';
import { apiRequest, getAuthToken, getLocalizedError } from '../api';
import { BackupCard } from './BackupCard';
import { DashboardSnapshot, Language } from '../types';
import { AtsReviewPanel } from './AtsReviewPanel';
import { NotificationsBell } from './NotificationsBell';
import { EmptyState, ErrorMessage, LoadingSpinner } from './ui/StateFeedback';

interface OwnerDashboardViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onRefreshSnapshot: (snap: DashboardSnapshot) => void;
}

interface AdminOverview {
  stats: {
    totalUsers: number;
    totalStudents: number;
    totalAdmins: number;
    activeAccounts: number;
    verifiedAccounts: number;
    materialsCount: number;
    tasksCompleted: number;
    tasksTotal: number;
    quizAttempts: number;
    avgQuizScore: number;
    feedbackCount: number;
    errorsCount: number;
    pendingReports: number;
    upcomingExamsCount?: number;
  };
  learningPulse?: {
    topLearners: Array<{
      id: number;
      full_name: string;
      email: string;
      current_streak: number;
      total_points: number;
      avg_quiz_score: number;
      completed_tasks: number;
    }>;
    needsAttention: Array<{
      id: number;
      full_name: string;
      email: string;
      overdue_tasks: number;
      avg_quiz_score: number;
      quizzes_taken: number;
      last_login_at: string | null;
    }>;
    weakTopicsHeatmap: Array<{
      topic_name: string;
      students_count: number;
      avg_score: number;
      subject_name_ar: string;
      subject_name_en: string;
    }>;
    feedbackSummary: {
      total: number;
      bugs: number;
      wishlist: number;
      opinions: number;
      completed: number;
    };
  };
  mailerStatus: {
    configured: boolean;
    provider: 'resend' | 'smtp' | 'none';
    fromAddress: string;
  };
  aiStatus?: {
    provider: 'gemini' | 'openai_compatible' | 'disabled';
    configured: boolean;
    model: string;
    freeTierOnly: boolean;
    autoBillingBlocked: boolean;
    quotaLimited: boolean;
    retryAfterSeconds: number;
    lastErrorCode: string | null;
    lastErrorAt: string | null;
    baseUrlConfigured: boolean;
  };
  platformSettings: {
    registrationMode: 'open' | 'invite_only';
    inviteCode: string;
    ownerEmail: string;
    branding?: {
      appName: string;
      creatorName: string;
      creatorRole: string;
      shareTitle: string;
      shareDescription: string;
    };
  };
}

interface AdminStudentRow {
  id: number;
  email: string;
  full_name: string;
  role: string;
  email_verified: number;
  is_active: number;
  last_login_at: string | null;
  created_at: string;
  preferred_language: string | null;
  system_name_en: string | null;
  system_name_ar: string | null;
  grade_name_en: string | null;
  grade_name_ar: string | null;
  current_streak: number;
  quest_xp: number;
  quest_level: number;
  total_points: number;
  subjects_count: number;
  materials_count: number;
  completed_tasks: number;
  total_tasks: number;
  quizzes_taken: number;
  avg_quiz_score: number;
}

interface FeedbackRow {
  id: number;
  user_id: number | null;
  full_name: string | null;
  email: string | null;
  category: string;
  feedback_type?: string;
  title?: string;
  rating: number | null;
  message: string;
  status?: string;
  admin_reply?: string;
  replied_at?: string | null;
  upvotes_count?: number;
  created_at: string;
}

interface ErrorLogRow {
  id: number;
  message: string;
  source: string;
  url: string;
  stack: string;
  created_at: string;
}

export const OwnerDashboardView: React.FC<OwnerDashboardViewProps> = ({
  lang,
  snapshot,
  onToggleLang,
  onOpenMobileMenu,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';
  const [tab, setTab] = useState<'students' | 'pulse' | 'feedback' | 'access' | 'errors' | 'ats'>('students');
  const [fbFilter, setFbFilter] = useState<'all' | 'bug' | 'wishlist' | 'opinion'>('all');
  const [fbEdits, setFbEdits] = useState<Record<number, { status: string; adminReply: string }>>({});
  const [savingFbId, setSavingFbId] = useState<number | null>(null);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [students, setStudents] = useState<AdminStudentRow[]>([]);
  const [feedbackList, setFeedbackList] = useState<FeedbackRow[]>([]);
  const [errorLogs, setErrorLogs] = useState<ErrorLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'student' | 'admin'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'suspended' | 'unverified'>('all');

  // Create student modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'student' | 'admin'>('student');
  const [sendInviteEmail, setSendInviteEmail] = useState(true);
  const [creating, setCreating] = useState(false);

  // Inspect student modal
  const [inspectData, setInspectData] = useState<{
    user: AdminStudentRow & { daily_available_minutes?: number };
    subjects: Array<{ id: number; name: string; name_ar: string; progress_percent: number }>;
    recentQuizzes: Array<{ id: number; title: string; percentage: number; score: number; total_questions: number }>;
    recentTasks: Array<{ id: number; title: string; status: string; scheduled_date: string }>;
  } | null>(null);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<AdminStudentRow | null>(null);
  const [resetTempPass, setResetTempPass] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);

  // Registration & Branding settings
  const [regMode, setRegMode] = useState<'open' | 'invite_only'>('open');
  const [inviteCode, setInviteCode] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [brandAppName, setBrandAppName] = useState('SmartEdu');
  const [brandCreatorName, setBrandCreatorName] = useState('');
  const [brandCreatorRole, setBrandCreatorRole] = useState('');
  const [brandShareTitle, setBrandShareTitle] = useState('');
  const [brandShareDesc, setBrandShareDesc] = useState('');
  const [savingBranding, setSavingBranding] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [exportingCode, setExportingCode] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (roleFilter !== 'all') qs.set('role', roleFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);

      const [ov, st, fb, er] = await Promise.all([
        apiRequest<AdminOverview>('/api/admin/overview'),
        apiRequest<{ students: AdminStudentRow[] }>(`/api/admin/students?${qs.toString()}`),
        apiRequest<{ feedback: FeedbackRow[] }>('/api/admin/feedback'),
        apiRequest<{ errors: ErrorLogRow[] }>('/api/admin/errors'),
      ]);
      setOverview(ov);
      setStudents(st.students);
      setFeedbackList(fb.feedback);
      setErrorLogs(er.errors);
      setRegMode(ov.platformSettings.registrationMode);
      setInviteCode(ov.platformSettings.inviteCode);
      if (ov.platformSettings.branding) {
        setBrandAppName(ov.platformSettings.branding.appName || 'SmartEdu');
        setBrandCreatorName(ov.platformSettings.branding.creatorName || '');
        setBrandCreatorRole(ov.platformSettings.branding.creatorRole || '');
        setBrandShareTitle(ov.platformSettings.branding.shareTitle || '');
        setBrandShareDesc(ov.platformSettings.branding.shareDescription || '');
      }
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang, roleFilter, search, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; emailSent: boolean }>('/api/admin/students', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newName.trim(),
          email: newEmail.trim(),
          password: newPassword,
          role: newRole,
          language: 'ar',
          sendInviteEmail,
        }),
      });
      setShowCreateModal(false);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewRole('student');
      setNotice(
        res.emailSent
          ? isAr
            ? 'تم إنشاء حساب الطالب وإرسال بيانات الدخول إلى بريده الإلكتروني.'
            : 'Student account created and invite email delivered.'
          : isAr
            ? 'تم إنشاء حساب الطالب بنجاح. يمكنك مشاركة البريد وكلمة المرور معه للدخول فوراً.'
            : 'Student account created successfully.'
      );
      await loadAll();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (student: AdminStudentRow) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/students/${student.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: student.is_active !== 1 }),
      });
      setNotice(
        student.is_active === 1
          ? isAr
            ? `تم إيقاف حساب ${student.full_name}.`
            : `Suspended ${student.full_name}.`
          : isAr
            ? `تم تفعيل حساب ${student.full_name}.`
            : `Activated ${student.full_name}.`
      );
      await loadAll();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleToggleRole = async (student: AdminStudentRow) => {
    setError(null);
    setNotice(null);
    const nextRole = student.role === 'admin' ? 'student' : 'admin';
    try {
      await apiRequest(`/api/admin/students/${student.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      setNotice(
        isAr
          ? `تم تحديث صلاحية ${student.full_name} إلى ${nextRole === 'admin' ? 'مدير / مالك' : 'طالب'}.`
          : `Updated role for ${student.full_name} to ${nextRole}.`
      );
      await loadAll();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleDeleteStudent = async (student: AdminStudentRow) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/students/${student.id}`, { method: 'DELETE' });
      setNotice(isAr ? `تم حذف حساب ${student.full_name}.` : `Deleted ${student.full_name}.`);
      await loadAll();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleInspectStudent = async (studentId: number) => {
    try {
      const data = await apiRequest<NonNullable<typeof inspectData>>(`/api/admin/students/${studentId}`);
      setInspectData(data);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleResetStudentPassword = async (mode: 'manual' | 'send_email') => {
    if (!resetTarget) return;
    setResetSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/students/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify(
          mode === 'send_email' ? { mode: 'send_email' } : { mode: 'manual', newPassword: resetTempPass }
        ),
      });
      setNotice(
        mode === 'send_email'
          ? isAr
            ? `تم إرسال رمز استعادة كلمة المرور إلى بريد ${resetTarget.email}.`
            : `Password reset email sent to ${resetTarget.email}.`
          : isAr
            ? `تم تحديث كلمة مرور ${resetTarget.full_name} بنجاح.`
            : `Updated password for ${resetTarget.full_name}.`
      );
      setResetTarget(null);
      setResetTempPass('');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          registrationMode: regMode,
          inviteCode: inviteCode.trim(),
        }),
      });
      setNotice(isAr ? 'تم حفظ إعدادات الدخول والتسجيل.' : 'Registration settings saved.');
      await loadAll();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBranding(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          appName: brandAppName.trim() || 'SmartEdu',
          creatorName: brandCreatorName.trim(),
          creatorRole: brandCreatorRole.trim(),
          shareTitle: brandShareTitle.trim(),
          shareDescription: brandShareDesc.trim(),
        }),
      });
      if (brandShareTitle.trim()) {
        document.title = brandShareTitle.trim();
      }
      setNotice(
        isAr
          ? 'تم حفظ هوية المنصة واسم المالكة وبيانات رابط المشاركة بنجاح.'
          : 'Saved platform identity, creator attribution, and share preview metadata.'
      );
      await loadAll();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingBranding(false);
    }
  };

  const handleSendTestEmail = async () => {
    setTestingEmail(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ sentTo: string; provider: string }>('/api/admin/test-email', {
        method: 'POST',
      });
      setNotice(
        isAr
          ? `تم إرسال رسالة الاختبار بنجاح إلى ${res.sentTo} عبر ${res.provider}.`
          : `Test email sent to ${res.sentTo} via ${res.provider}.`
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setTestingEmail(false);
    }
  };

  const handleDownloadSourceZip = async () => {
    setExportingCode(true);
    setError(null);
    setNotice(null);
    try {
      const token = getAuthToken();
      const res = await fetch('/api/admin/export-code?includeData=1', {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        throw new Error(isAr ? 'تعذر تحميل ملف النسخة الكاملة المضغوطة.' : 'Failed to export complete archive.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'SmartEdu-Complete-Backup.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(
        isAr
          ? 'تم تحميل النسخة الكاملة للمالك (SmartEdu-Complete-Backup.zip) وتشمل الكود + قاعدة البيانات + الملفات المرفوعة + أداة التشغيل المحلي.'
          : 'Downloaded SmartEdu-Complete-Backup.zip (Code + Database + Uploads + Local Runner) successfully.'
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setExportingCode(false);
    }
  };

  const handleSaveFeedbackReply = async (fb: FeedbackRow) => {
    const draft = fbEdits[fb.id] || {
      status: fb.status || 'reviewing',
      adminReply: fb.admin_reply || '',
    };
    setSavingFbId(fb.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/feedback/${fb.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: draft.status,
          adminReply: draft.adminReply,
        }),
      });
      setNotice(
        isAr
          ? 'تم حفظ الرد وتحديث الحالة وإرسال إشعار للطالب.'
          : 'Saved reply, updated status, and notified student.'
      );
      await loadAll();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingFbId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#0D0A28] text-white">
      {/* Header */}
      <header className="sticky top-0 z-20 bg-[#130E36]/95 backdrop-blur border-b border-violet-300/20 px-3.5 sm:px-6 py-3 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 text-indigo-100 hover:text-white cursor-pointer shrink-0"
            aria-label="Open menu"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-violet-600 flex items-center justify-center shadow-lg shrink-0">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-lg font-extrabold text-white leading-tight truncate">
              {isAr ? 'لوحة المالك — إدارة الطلاب' : 'Owner Portal — Platform Control'}
            </h1>
            <p className="hidden sm:block text-xs text-indigo-200/80 truncate">
              {isAr ? 'متابعة جميع الطلاب، الحسابات، الصلاحيات، البريد والملاحظات' : 'Manage students, verified accounts, access rules & feedback'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {overview && (
            <span
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                overview.mailerStatus.configured
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                  : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              {overview.mailerStatus.configured
                ? isAr
                  ? `البريد مفعل (${overview.mailerStatus.provider})`
                  : `Email Active (${overview.mailerStatus.provider})`
                : isAr
                  ? 'البريد غير مفعل بعد'
                  : 'Email Not Configured'}
            </span>
          )}
          <button
            type="button"
            onClick={handleDownloadSourceZip}
            disabled={exportingCode}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] text-xs font-bold text-white bg-gradient-to-r from-[#7C3AED] to-[#06B6D4] hover:brightness-110 rounded-lg shadow-sm cursor-pointer disabled:opacity-60 whitespace-nowrap"
            title={
              isAr
                ? 'تحميل النسخة الكاملة (الكود + قاعدة البيانات + الملفات + أداة التشغيل المحلي)'
                : 'Download complete owner backup (.zip with code, DB, uploads & launcher)'
            }
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{exportingCode ? '...' : isAr ? 'النسخة الكاملة (ZIP)' : 'Full Backup ZIP'}</span>
            <span className="sm:hidden">{exportingCode ? '...' : 'ZIP'}</span>
          </button>
          <button
            type="button"
            onClick={loadAll}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
            title={isAr ? 'تحديث البيانات' : 'Refresh'}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[38px] text-xs font-medium text-indigo-100 bg-white/10 hover:bg-white/15 border border-white/15 rounded-lg cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isAr ? 'English' : 'العربية'}</span>
            <span className="sm:hidden">{isAr ? 'EN' : 'AR'}</span>
          </button>
          <NotificationsBell lang={lang} snapshot={snapshot} onRefreshSnapshot={onRefreshSnapshot} variant="square" />
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <BackupCard isAr={isAr} />
        {error && <ErrorMessage message={error} />}
        {notice && (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-4 py-3 text-sm text-emerald-100 flex items-center justify-between">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} className="text-emerald-200 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Overview KPIs */}
        {overview && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-4">
              <div className="flex items-center justify-between text-xs text-indigo-200/80 mb-1">
                <span>{isAr ? 'إجمالي الطلاب المسجلين' : 'Registered Students'}</span>
                <Users className="w-4 h-4 text-violet-300" />
              </div>
              <div className="text-2xl font-extrabold text-white">{overview.stats.totalStudents}</div>
              <div className="text-[11px] text-emerald-300 mt-1">
                {isAr
                  ? `${overview.stats.activeAccounts} حساب نشط · ${overview.stats.totalAdmins} مالك`
                  : `${overview.stats.activeAccounts} active · ${overview.stats.totalAdmins} admin`}
              </div>
            </div>

            <div className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-4">
              <div className="flex items-center justify-between text-xs text-indigo-200/80 mb-1">
                <span>{isAr ? 'المواد والمهام والامتحانات' : 'Materials, Tasks & Exams'}</span>
                <GraduationCap className="w-4 h-4 text-amber-300" />
              </div>
              <div className="text-2xl font-extrabold text-white">{overview.stats.tasksCompleted}</div>
              <div className="text-[11px] text-indigo-200 mt-1">
                {isAr
                  ? `${overview.stats.materialsCount} ملف · ${overview.stats.upcomingExamsCount || 0} امتحان قادم`
                  : `${overview.stats.materialsCount} files · ${overview.stats.upcomingExamsCount || 0} upcoming exams`}
              </div>
            </div>

            <div className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-4">
              <div className="flex items-center justify-between text-xs text-indigo-200/80 mb-1">
                <span>{isAr ? 'الاختبارات ومتوسط الدرجات' : 'Quizzes & Avg Score'}</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-300" />
              </div>
              <div className="text-2xl font-extrabold text-white">{overview.stats.avgQuizScore}%</div>
              <div className="text-[11px] text-indigo-200 mt-1">
                {isAr ? `من ${overview.stats.quizAttempts} محاولة اختبار` : `Across ${overview.stats.quizAttempts} attempts`}
              </div>
            </div>

            <div className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-4">
              <div className="flex items-center justify-between text-xs text-indigo-200/80 mb-1">
                <span>{isAr ? 'مشاكل وأمنيات وآراء الطلاب' : 'Student Voice & Errors'}</span>
                <MessageSquare className="w-4 h-4 text-cyan-300" />
              </div>
              <div className="text-2xl font-extrabold text-white">{overview.stats.feedbackCount}</div>
              <div className="text-[11px] text-indigo-200 mt-1">
                {overview.learningPulse
                  ? isAr
                    ? `${overview.learningPulse.feedbackSummary.bugs} مشكلة · ${overview.learningPulse.feedbackSummary.wishlist} ميزة مقترحة`
                    : `${overview.learningPulse.feedbackSummary.bugs} bugs · ${overview.learningPulse.feedbackSummary.wishlist} wishes`
                  : isAr
                    ? `${overview.stats.errorsCount} خطأ · ${overview.stats.pendingReports} بلاغ`
                    : `${overview.stats.errorsCount} errors · ${overview.stats.pendingReports} reports`}
              </div>
            </div>
          </div>
        )}

        {/* Navigation Tabs (Horizontally scrollable on mobile) */}
        <div className="flex items-center gap-2 border-b border-white/10 pb-3 overflow-x-auto no-scrollbar">
          {[
            { id: 'students', label: isAr ? `الطلاب والحسابات (${students.length})` : `Students (${students.length})`, icon: Users },
            { id: 'pulse', label: isAr ? 'نبض التعلم ونقاط الضعف' : 'Learning Pulse & Weaknesses', icon: Activity },
            { id: 'feedback', label: isAr ? `مشاكل وآراء وأمنيات الطلاب (${feedbackList.length})` : `Student Voice (${feedbackList.length})`, icon: MessageSquare },
            { id: 'access', label: isAr ? 'صلاحيات الدخول والبريد' : 'Access & Email Setup', icon: Lock },
            { id: 'ats', label: isAr ? 'مراجعة مدارس ATS' : 'ATS Schools Review', icon: Lock },
            { id: 'errors', label: isAr ? `أخطاء النظام (${errorLogs.length})` : `System Errors (${errorLogs.length})`, icon: Bug },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex items-center gap-2 px-3.5 sm:px-4 py-2 min-h-[40px] rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-white shadow-lg'
                    : 'bg-white/5 text-indigo-200 hover:bg-white/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: STUDENTS */}
        {tab === 'students' && (
          <div className="space-y-4">
            <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-4 h-4 text-indigo-300 absolute start-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={isAr ? 'ابحث باسم الطالب أو الإيميل...' : 'Search by student name or email...'}
                    className="w-full ps-9 pe-3 py-2 rounded-xl bg-[#17144D] border border-violet-300/25 text-sm text-white placeholder:text-indigo-300/60 focus:outline-none focus:border-violet-400"
                  />
                </div>
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as typeof roleFilter)}
                  className="px-3 py-2 rounded-xl bg-[#17144D] border border-violet-300/25 text-xs text-white"
                >
                  <option value="all">{isAr ? 'كل الأدوار' : 'All Roles'}</option>
                  <option value="student">{isAr ? 'الطلاب فقط' : 'Students'}</option>
                  <option value="admin">{isAr ? 'الملاك/المدراء' : 'Admins'}</option>
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                  className="px-3 py-2 rounded-xl bg-[#17144D] border border-violet-300/25 text-xs text-white"
                >
                  <option value="all">{isAr ? 'كل الحالات' : 'All Statuses'}</option>
                  <option value="active">{isAr ? 'نشط' : 'Active'}</option>
                  <option value="suspended">{isAr ? 'موقوف' : 'Suspended'}</option>
                  <option value="unverified">{isAr ? 'بانتظار التأكيد' : 'Unverified'}</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:opacity-95 text-xs font-bold text-white shadow-lg cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{isAr ? 'إنشاء حساب طالب جديد' : 'Add Student Account'}</span>
              </button>
            </div>

            {loading && students.length === 0 ? (
              <LoadingSpinner lang={lang} />
            ) : students.length === 0 ? (
              <EmptyState
                title={isAr ? 'لا يوجد طلاب مطابقون للبحث' : 'No matching students found'}
                subtitle={isAr ? 'جرّب تغيير كلمات البحث أو أنشئ حساب طالب جديد.' : 'Adjust filters or add a student account.'}
              />
            ) : (
              <>
                {/* Mobile Native Student Cards (< sm) */}
                <div className="sm:hidden space-y-3">
                  {students.map((st) => {
                    const isSelf = st.id === snapshot.user.id;
                    return (
                      <div key={st.id} className="rounded-2xl bg-[#130E36]/90 border border-violet-300/20 p-4 space-y-3">
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center font-bold text-white shrink-0">
                              {(st.full_name || 'S').slice(0, 1).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-sm text-white flex items-center gap-1.5 flex-wrap">
                                <span className="truncate">{st.full_name}</span>
                                {st.role === 'admin' && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/35 text-[10px]">
                                    {isAr ? 'مالك' : 'Owner'}
                                  </span>
                                )}
                              </div>
                              <div className="text-indigo-200/75 font-mono text-[11px] truncate">{st.email}</div>
                            </div>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                              st.is_active === 1 ? 'bg-emerald-500/20 text-emerald-200' : 'bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {st.is_active === 1 ? (isAr ? 'نشط' : 'Active') : isAr ? 'موقوف' : 'Suspended'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-[11px] text-indigo-100/90 bg-white/5 rounded-xl p-2.5">
                          <div>
                            <div className="text-indigo-300/70">{isAr ? 'النظام والصف' : 'Grade'}</div>
                            <div className="font-semibold truncate">{isAr ? st.system_name_ar || '—' : st.system_name_en || '—'}</div>
                          </div>
                          <div>
                            <div className="text-indigo-300/70">{isAr ? 'التقدم' : 'Progress'}</div>
                            <div className="font-semibold tabular-nums">
                              {st.total_points} XP · {st.current_streak}d
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                          <span className="text-[11px] text-indigo-300/75 tabular-nums">
                            {isAr
                              ? `${st.completed_tasks}/${st.total_tasks} مهام · ${st.materials_count} مواد`
                              : `${st.completed_tasks}/${st.total_tasks} tasks · ${st.materials_count} files`}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleInspectStudent(st.id)}
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 text-indigo-100 cursor-pointer"
                              title={isAr ? 'عرض التفاصيل' : 'View details'}
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(st);
                                setResetTempPass('');
                              }}
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-violet-500/20 hover:bg-violet-500/35 text-violet-200 cursor-pointer"
                              title={isAr ? 'إعادة تعيين كلمة المرور' : 'Reset password'}
                            >
                              <KeyRound className="w-4 h-4" />
                            </button>
                            {!isSelf && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleRole(st)}
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 cursor-pointer"
                                  title={isAr ? 'تبديل الصلاحية' : 'Toggle Role'}
                                >
                                  <ShieldCheck className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleActive(st)}
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-slate-500/20 hover:bg-slate-500/35 text-slate-200 cursor-pointer"
                                  title={st.is_active === 1 ? (isAr ? 'إيقاف الحساب' : 'Suspend') : isAr ? 'تفعيل الحساب' : 'Activate'}
                                >
                                  <Ban className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStudent(st)}
                                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
                                  title={isAr ? 'حذف الحساب' : 'Delete'}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Students Table (>= sm) */}
                <div className="hidden sm:block rounded-2xl bg-[#130E36]/90 border border-violet-300/20 overflow-x-auto">
                  <table className="w-full text-start text-xs">
                    <thead>
                      <tr className="border-b border-white/10 text-indigo-200/80">
                        <th className="py-3 px-4 text-start">{isAr ? 'الطالب' : 'Student'}</th>
                        <th className="py-3 px-3 text-start">{isAr ? 'الصف / النظام' : 'System / Grade'}</th>
                        <th className="py-3 px-3 text-start">{isAr ? 'الحالة' : 'Status'}</th>
                        <th className="py-3 px-3 text-start">{isAr ? 'النشاط والتقدم' : 'Progress'}</th>
                        <th className="py-3 px-3 text-start">{isAr ? 'آخر دخول / الإنشاء' : 'Activity'}</th>
                        <th className="py-3 px-4 text-end">{isAr ? 'إجراءات المالك' : 'Actions'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {students.map((st) => {
                        const isSelf = st.id === snapshot.user.id;
                        return (
                          <tr key={st.id} className="hover:bg-white/5 transition-colors">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2.5">
                                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center font-bold text-white shrink-0">
                                  {(st.full_name || 'S').slice(0, 1).toUpperCase()}
                                </div>
                                <div>
                                  <div className="font-bold text-white flex items-center gap-1.5">
                                    <span>{st.full_name}</span>
                                    {st.role === 'admin' && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/35 text-[10px]">
                                        {isAr ? 'مالك' : 'Owner'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-indigo-200/75 font-mono text-[11px]">{st.email}</div>
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3 text-indigo-100/90">
                              <div>{isAr ? st.system_name_ar || '—' : st.system_name_en || '—'}</div>
                              <div className="text-[11px] text-indigo-300/70">
                                {isAr ? st.grade_name_ar || '' : st.grade_name_en || ''}
                              </div>
                            </td>

                            <td className="py-3 px-3">
                              <div className="flex flex-col gap-1 items-start">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    st.is_active === 1
                                      ? 'bg-emerald-500/20 text-emerald-200'
                                      : 'bg-rose-500/20 text-rose-200'
                                  }`}
                                >
                                  {st.is_active === 1 ? (isAr ? 'نشط' : 'Active') : isAr ? 'موقوف' : 'Suspended'}
                                </span>
                                {st.email_verified === 0 && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-200">
                                    {isAr ? 'بانتظار تأكيد الإيميل' : 'Unverified Email'}
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-3 px-3 text-indigo-100">
                              <div className="font-semibold">
                                {st.total_points} XP · {st.current_streak}d 🔥
                              </div>
                              <div className="text-[11px] text-indigo-300/75">
                                {isAr
                                  ? `${st.completed_tasks}/${st.total_tasks} مهام · ${st.materials_count} مواد · ${st.quizzes_taken} اختبارات`
                                  : `${st.completed_tasks}/${st.total_tasks} tasks · ${st.materials_count} files · ${st.quizzes_taken} quizzes`}
                              </div>
                            </td>

                            <td className="py-3 px-3 text-[11px] text-indigo-200/75">
                              <div>{st.last_login_at ? st.last_login_at.slice(0, 10) : isAr ? 'لم يدخل بعد' : 'Never'}</div>
                              <div className="text-[10px] text-indigo-300/60">
                                {isAr ? 'انضم:' : 'Joined:'} {String(st.created_at || '').slice(0, 10)}
                              </div>
                            </td>

                            <td className="py-3 px-4">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleInspectStudent(st.id)}
                                  className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-indigo-100 cursor-pointer"
                                  title={isAr ? 'عرض التفاصيل' : 'View details'}
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResetTarget(st);
                                    setResetTempPass('');
                                  }}
                                  className="p-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/35 text-violet-200 cursor-pointer"
                                  title={isAr ? 'إعادة تعيين كلمة المرور' : 'Reset password'}
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                </button>
                                {!isSelf && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleRole(st)}
                                      className="p-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 cursor-pointer"
                                      title={isAr ? 'تبديل الصلاحية (طالب/مالك)' : 'Toggle Admin/Student role'}
                                    >
                                      <ShieldCheck className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleToggleActive(st)}
                                      className="p-1.5 rounded-lg bg-slate-500/20 hover:bg-slate-500/35 text-slate-200 cursor-pointer"
                                      title={st.is_active === 1 ? (isAr ? 'إيقاف الحساب' : 'Suspend') : isAr ? 'تفعيل الحساب' : 'Activate'}
                                    >
                                      <Ban className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteStudent(st)}
                                      className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
                                      title={isAr ? 'حذف الحساب' : 'Delete'}
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 2: ACCESS & EMAIL SETTINGS */}
        {tab === 'access' && overview && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={handleSaveSettings}
              className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-5 space-y-4"
            >
              <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-violet-300" />
                <span>{isAr ? 'سياسة التسجيل والدخول للطلاب' : 'Student Registration & Login Policy'}</span>
              </h2>
              <p className="text-xs text-indigo-200/80 leading-relaxed">
                {isAr
                  ? 'تحكم في طريقة دخول الطلاب للمنصة: هل يُسمح بالتسجيل المباشر (مع تأكيد البريد)، أم يُقيد التسجيل فقط بالطلاب الذين أنشأت حسابهم أو معهم كود دعوة؟'
                  : 'Control whether students can self-register or must use an account you provisioned / an invite code.'}
              </p>

              <div className="space-y-2.5">
                <label className="flex items-start gap-3 p-3 rounded-xl border border-white/15 bg-white/5 cursor-pointer">
                  <input
                    type="radio"
                    name="regMode"
                    checked={regMode === 'open'}
                    onChange={() => setRegMode('open')}
                    className="mt-1"
                  />
                  <div>
                    <div className="text-sm font-bold text-white">
                      {isAr ? 'تسجيل مفتوح (مع تأكيد الإيميل تلقائياً عند تفعيل البريد)' : 'Open Registration (Email Verified)'}
                    </div>
                    <div className="text-xs text-indigo-200/75 mt-0.5">
                      {isAr
                        ? 'يستطيع الطالب إنشاء حساب ببريده الحقيقي، وعند تفعيل البريد يتم التحقق منه برمز OTP.'
                        : 'Students can sign up with their real email; verified via OTP when email is configured.'}
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 rounded-xl border border-white/15 bg-white/5 cursor-pointer">
                  <input
                    type="radio"
                    name="regMode"
                    checked={regMode === 'invite_only'}
                    onChange={() => setRegMode('invite_only')}
                    className="mt-1"
                  />
                  <div>
                    <div className="text-sm font-bold text-white">
                      {isAr ? 'حسابات مسجلة أو بكود دعوة فقط (منع اختراع الحسابات)' : 'Existing Accounts / Invite Code Only'}
                    </div>
                    <div className="text-xs text-indigo-200/75 mt-0.5">
                      {isAr
                        ? 'لا يدخل إلا الطالب الذي أنشأت له حساباً من لوحة المالك أو يمتلك كود الدعوة الخاص بك.'
                        : 'Blocks random self-signups; students must use an account you created or your invite code.'}
                    </div>
                  </div>
                </label>
              </div>

              {regMode === 'invite_only' && (
                <div>
                  <label className="block text-xs font-semibold text-indigo-200 mb-1.5">
                    {isAr ? 'كود الدعوة (اختياري للطلاب الجدد)' : 'Platform Invite Code (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    placeholder="SMARTEDU-2026"
                    className="w-full px-3.5 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm font-mono uppercase text-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={savingSettings}
                className="px-5 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-xs font-bold text-white cursor-pointer disabled:opacity-60"
              >
                {savingSettings ? '...' : isAr ? 'حفظ سياسة التسجيل' : 'Save Policy'}
              </button>
            </form>

            {/* Read-only Email Delivery Diagnostics */}
            <div className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-5 space-y-4">
              <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                <Mail className="w-4 h-4 text-emerald-300" />
                <span>{isAr ? 'إرسال البريد الإلكتروني (استعادة كلمة المرور والتفعيل)' : 'Transactional Email Delivery'}</span>
              </h2>

              <div
                className={`p-3.5 rounded-xl border text-xs leading-relaxed ${
                  overview.mailerStatus.configured
                    ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                    : 'bg-amber-500/15 border-amber-400/35 text-amber-100'
                }`}
              >
                <div className="font-bold mb-1 flex items-center gap-1.5">
                  {overview.mailerStatus.configured ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                  <span>
                    {overview.mailerStatus.configured
                      ? isAr
                        ? `خدمة البريد مفعلة عبر: ${overview.mailerStatus.provider.toUpperCase()}`
                        : `Active provider: ${overview.mailerStatus.provider.toUpperCase()}`
                      : isAr
                        ? 'خدمة إرسال البريد غير مفعلة على الخادم بعد'
                        : 'Email provider not configured in environment yet'}
                  </span>
                </div>
                <p>
                  {isAr
                    ? 'لن يظهر كود استعادة كلمة المرور على الشاشة أبداً؛ سيتم إرساله فقط إلى بريد الطالب المسجل.'
                    : 'Password reset codes are never exposed in the UI and are strictly delivered to the user inbox.'}
                </p>
              </div>

              {!overview.mailerStatus.configured && (
                <div className="rounded-xl bg-[#0D0A28] border border-white/10 p-3.5 text-xs text-indigo-200/90 space-y-1.5">
                  <div className="font-bold text-white">
                    {isAr ? 'لتفعيل الإرسال من إعدادات الأسرار (Secrets):' : 'Configure via Environment Secrets:'}
                  </div>
                  <div>• <strong>Gmail SMTP:</strong> <code className="text-amber-300">SMTP_HOST=smtp.gmail.com</code>, <code className="text-amber-300">SMTP_PORT=587</code>, <code className="text-amber-300">SMTP_USER</code>, <code className="text-amber-300">SMTP_PASS</code></div>
                  <div>• <strong>Resend API:</strong> <code className="text-amber-300">RESEND_API_KEY</code> + <code className="text-amber-300">EMAIL_FROM</code></div>
                </div>
              )}

              <button
                type="button"
                onClick={handleSendTestEmail}
                disabled={testingEmail || !overview.mailerStatus.configured}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-xs font-bold text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {testingEmail
                    ? '...'
                    : isAr
                      ? `إرسال رسالة اختبار إلى ${snapshot.user.email}`
                      : `Send Test Email to ${snapshot.user.email}`}
                </span>
              </button>
            </div>

            {/* Read-only Zero-Cost AI & Service Continuity Status */}
            {overview.aiStatus && (
              <div className="lg:col-span-2 rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-cyan-300" />
                    <span>
                      {isAr
                        ? 'استمرارية SmartEdu بدون تكاليف إلزامية ومزود الذكاء الاصطناعي'
                        : 'Zero-Cost Continuity & Swappable AI Provider Status'}
                    </span>
                  </h2>
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-[11px] font-bold text-emerald-200">
                    {isAr ? 'ممنوع الترقية أو الفوترة التلقائية' : 'Zero Auto-Billing Enforced'}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-xl bg-[#0D0A28] border border-white/10 p-3.5 space-y-1">
                    <div className="text-indigo-200/70">{isAr ? 'المزود النشط (AI_PROVIDER)' : 'Active AI Provider'}</div>
                    <div className="text-sm font-extrabold text-white font-mono">
                      {overview.aiStatus.provider}
                    </div>
                    <div className="text-[11px] text-indigo-200/80">
                      {overview.aiStatus.configured
                        ? isAr
                          ? 'متصل وجاهز ضمن حدود الخطة المجانية'
                          : 'Configured within free/local limits'
                        : isAr
                          ? 'متوقف/غير مفعل — الوضع المحلي الأساسي يعمل 100%'
                          : 'Inactive — Core non-AI platform active 100%'}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0D0A28] border border-white/10 p-3.5 space-y-1">
                    <div className="text-indigo-200/70">{isAr ? 'النموذج المستخدم' : 'Configured Model'}</div>
                    <div className="text-sm font-extrabold text-cyan-200 font-mono">{overview.aiStatus.model}</div>
                    <div className="text-[11px] text-indigo-200/80">
                      {isAr
                        ? 'مقيّد بنماذج مجانية/مفتوحة المصدر فقط بدون استهلاك مدفوع تلقائي'
                        : 'Restricted to free-tier / open-source endpoints only'}
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#0D0A28] border border-white/10 p-3.5 space-y-1">
                    <div className="text-indigo-200/70">{isAr ? 'حالة الحصة المجانية' : 'Free-Tier Quota Guard'}</div>
                    <div className={`text-sm font-extrabold ${overview.aiStatus.quotaLimited ? 'text-amber-300' : 'text-emerald-300'}`}>
                      {overview.aiStatus.quotaLimited
                        ? isAr
                          ? `تم الوصول للحد مؤقتاً (${overview.aiStatus.retryAfterSeconds}ث)`
                          : `Cooldown active (${overview.aiStatus.retryAfterSeconds}s)`
                        : isAr
                          ? 'مستقر — لا توجد أخطاء حصة'
                          : 'Healthy — No active quota limit'}
                    </div>
                    {overview.aiStatus.quotaLimited && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest('/api/ai/retry-reset', { method: 'POST' }).catch(() => {});
                          await loadAll();
                        }}
                        className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/25 hover:bg-amber-500/40 text-amber-100 font-bold cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{isAr ? 'إعادة فحص الجاهزية' : 'Reset & Retry'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/25 p-3.5 text-xs text-emerald-100 leading-relaxed">
                  {isAr
                    ? 'ضمان الاستمرارية: تسجيل الدخول، لوحة التحكم، المواد والملفات المرفوعة، الخطط الدراسية، البطاقات (SM-2)، التقارير والنتائج السابقة، وغرف المذاكرة كلها مخزنة محلياً وتعمل دون توقف حتى لو نفدت حصة الذكاء الاصطناعي أو تغير المزود مستقبلاً عبر AI_PROVIDER=openai_compatible (مثل Ollama).'
                    : 'Continuity Guarantee: Auth, Dashboard, Materials, Study Plans, SM-2 Flashcards, Saved Summaries/Reports, and Study Hub all run natively and persist locally even if external AI quota runs out or switches to local Ollama via AI_PROVIDER=openai_compatible.'}
                </div>
              </div>
            )}
            {/* Platform Identity, Creator Attribution & Link Share Metadata */}
            <form
              onSubmit={handleSaveBranding}
              className="lg:col-span-2 rounded-2xl bg-[#17144D]/90 border border-cyan-300/25 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-cyan-300" />
                  <span>
                    {isAr
                      ? 'هوية المنصة وملكية المشروع وبطاقة مشاركة الرابط'
                      : 'Platform Ownership, Creator Attribution & Link Preview'}
                  </span>
                </h2>
                <span className="px-2.5 py-1 rounded-lg bg-cyan-500/15 border border-cyan-400/30 text-[11px] font-bold text-cyan-200">
                  {isAr ? 'ينعكس مباشرة على الموقع ووسوم المشاركة (OpenGraph)' : 'Live on Landing Page & Share Cards'}
                </span>
              </div>

              <p className="text-xs text-indigo-200/80 leading-relaxed">
                {isAr
                  ? 'اضبطي اسمك ووصف المنصة وعنوان بطاقة المشاركة التي تظهر عندما ترسلين رابط المشروع لأي شخص.'
                  : 'Customize the platform name, your creator attribution, and the OpenGraph title/description shown when sharing your link.'}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-indigo-200 mb-1">
                    {isAr ? 'اسم المنصة' : 'Platform Name'}
                  </label>
                  <input
                    type="text"
                    value={brandAppName}
                    onChange={(e) => setBrandAppName(e.target.value)}
                    placeholder="SmartEdu"
                    className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-indigo-200 mb-1">
                    {isAr ? 'اسم المالكة / المطوّرة (يظهر في الموقع)' : 'Creator / Owner Name'}
                  </label>
                  <input
                    type="text"
                    value={brandCreatorName}
                    onChange={(e) => setBrandCreatorName(e.target.value)}
                    placeholder={isAr ? 'اكتبي اسمك هنا' : 'Your full name'}
                    className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-indigo-200 mb-1">
                    {isAr ? 'الصفة أو الدور (اختياري)' : 'Role / Subtitle (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={brandCreatorRole}
                    onChange={(e) => setBrandCreatorRole(e.target.value)}
                    placeholder={isAr ? 'مثال: مؤسسة ومطورة المنصة' : 'e.g. Founder & Developer'}
                    className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-indigo-200 mb-1">
                    {isAr ? 'عنوان بطاقة المشاركة والمتصفح' : 'Browser & Share Card Title'}
                  </label>
                  <input
                    type="text"
                    value={brandShareTitle}
                    onChange={(e) => setBrandShareTitle(e.target.value)}
                    placeholder="SmartEdu — Personalized Learning Platform"
                    className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-indigo-200 mb-1">
                    {isAr ? 'وصف الرابط عند المشاركة' : 'Share Card Description'}
                  </label>
                  <input
                    type="text"
                    value={brandShareDesc}
                    onChange={(e) => setBrandShareDesc(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={savingBranding}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#06B6D4] to-[#6366F1] hover:brightness-110 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
              >
                {savingBranding ? '...' : isAr ? 'حفظ هوية المنصة وبيانات المشاركة' : 'Save Platform Identity'}
              </button>
            </form>
          </div>
        )}

        {/* TAB: LEARNING PULSE & WEAKNESSES HEATMAP */}
        {tab === 'pulse' && overview?.learningPulse && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Top Learners */}
              <div className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-5 space-y-3">
                <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Flame className="w-4 h-4 text-amber-300" />
                  <span>{isAr ? 'أكثر الطلاب نشاطاً وتفوقاً' : 'Top Performing Learners'}</span>
                </h2>
                {overview.learningPulse.topLearners.length === 0 ? (
                  <p className="text-xs text-indigo-200/70">
                    {isAr ? 'لا توجد بيانات طلاب كافية بعد.' : 'No student activity data yet.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {overview.learningPulse.topLearners.map((learner, idx) => (
                      <div
                        key={learner.id}
                        className="rounded-xl bg-[#0D0A28] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-6 h-6 rounded-full bg-amber-400/20 text-amber-300 font-extrabold flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="font-bold text-white truncate">{learner.full_name}</div>
                            <div className="text-[11px] text-indigo-300/75 truncate">
                              {learner.total_points} XP · {learner.current_streak}d 🔥 · {learner.completed_tasks}{' '}
                              {isAr ? 'مهمة' : 'tasks'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleInspectStudent(learner.id)}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-indigo-100 font-bold cursor-pointer shrink-0"
                        >
                          {isAr ? 'تفاصيل' : 'Inspect'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Students Needing Support */}
              <div className="rounded-2xl bg-[#17144D]/90 border border-rose-300/25 p-5 space-y-3">
                <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-300" />
                  <span>{isAr ? 'طلاب يحتاجون متابعة أو دعم' : 'Students Needing Support'}</span>
                </h2>
                {overview.learningPulse.needsAttention.length === 0 ? (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3 text-xs text-emerald-100">
                    {isAr
                      ? 'ممتاز! جميع الطلاب النشطين في مسار منتظم حالياً.'
                      : 'Great! All active students are on track right now.'}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {overview.learningPulse.needsAttention.map((st) => (
                      <div
                        key={st.id}
                        className="rounded-xl bg-[#0D0A28] border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-white truncate">{st.full_name}</div>
                          <div className="text-[11px] text-rose-200/85 mt-0.5 flex flex-wrap gap-2">
                            {st.overdue_tasks > 0 && (
                              <span>
                                {st.overdue_tasks} {isAr ? 'مهام متأخرة' : 'overdue tasks'}
                              </span>
                            )}
                            {st.quizzes_taken > 0 && st.avg_quiz_score < 65 && (
                              <span>
                                {isAr ? `متوسط الاختبار: ${st.avg_quiz_score}%` : `Quiz avg: ${st.avg_quiz_score}%`}
                              </span>
                            )}
                            {!st.last_login_at && <span>{isAr ? 'لم يدخل الحساب بعد' : 'Never logged in'}</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleInspectStudent(st.id)}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-indigo-100 cursor-pointer"
                            title={isAr ? 'عرض التفاصيل' : 'Inspect'}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Platform Weak Topics Heatmap */}
            <div className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-extrabold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-300" />
                  <span>
                    {isAr
                      ? 'خريطة أصعب الدروس ونقاط الضعف المشتركة بين الطلاب'
                      : 'Platform Weakest Topics Heatmap'}
                  </span>
                </h2>
                <span className="text-[11px] text-indigo-300/80">
                  {isAr ? 'تجميع تلقائي من نتائج اختبارات كل الطلاب' : 'Aggregated across all student quizzes'}
                </span>
              </div>

              {overview.learningPulse.weakTopicsHeatmap.length === 0 ? (
                <p className="text-xs text-indigo-200/75">
                  {isAr
                    ? 'لم تُسجَّل نقاط ضعف متكررة في الاختبارات بعد.'
                    : 'No recurring weak topics detected yet.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {overview.learningPulse.weakTopicsHeatmap.map((topic, i) => (
                    <div
                      key={`${topic.topic_name}-${i}`}
                      className="rounded-xl bg-[#0D0A28] border border-white/10 p-3.5 space-y-2 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-extrabold text-white truncate">{topic.topic_name}</span>
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-200 font-bold shrink-0">
                          {topic.students_count} {isAr ? 'طالب' : 'students'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-indigo-300/80">
                        <span>{isAr ? topic.subject_name_ar || topic.subject_name_en : topic.subject_name_en}</span>
                        <span className="font-bold text-amber-300">
                          {isAr ? `متوسط الدرجة: ${topic.avg_score}%` : `Avg score: ${topic.avg_score}%`}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400"
                          style={{ width: `${Math.min(100, Math.max(10, Number(topic.avg_score || 0)))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: FEEDBACK, PROBLEMS & WISHLIST COMMAND CENTER */}
        {tab === 'feedback' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'all' as const, label: isAr ? 'الكل' : 'All' },
                { id: 'bug' as const, label: isAr ? 'مشاكل الطلاب 🐞' : 'Problems 🐞' },
                { id: 'wishlist' as const, label: isAr ? 'أمنيات ومميزات' : 'Feature Wishes' },
                { id: 'opinion' as const, label: isAr ? 'آراء وتقييمات ⭐' : 'Reviews ⭐' },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFbFilter(chip.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition-all ${
                    fbFilter === chip.id
                      ? 'bg-[#7C3AED] border-violet-300/50 text-white'
                      : 'bg-white/5 border-white/10 text-indigo-200 hover:bg-white/10'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            {feedbackList.filter((f) => fbFilter === 'all' || (f.feedback_type || 'opinion') === fbFilter).length ===
            0 ? (
              <EmptyState
                title={isAr ? 'لا توجد مشاركات في هذا التصنيف بعد' : 'No student submissions here yet'}
                subtitle={
                  isAr
                    ? 'أي مشكلة أو رأي أو ميزة يرسلها الطلاب من صفحة صوت الطالب ستظهر لك هنا للرد عليها.'
                    : 'Problems, reviews, and wishlist requests from students appear here.'
                }
              />
            ) : (
              feedbackList
                .filter((f) => fbFilter === 'all' || (f.feedback_type || 'opinion') === fbFilter)
                .map((fb) => {
                  const fType = fb.feedback_type || 'opinion';
                  const draft = fbEdits[fb.id] || {
                    status: fb.status || 'reviewing',
                    adminReply: fb.admin_reply || '',
                  };
                  return (
                    <div
                      key={fb.id}
                      className="rounded-2xl bg-[#17144D]/90 border border-violet-300/20 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-bold text-white">{fb.full_name || (isAr ? 'طالب' : 'Student')}</span>
                          {fb.email && <span className="text-indigo-300/75 font-mono">{fb.email}</span>}
                          <span
                            className={`px-2 py-0.5 rounded-full font-bold ${
                              fType === 'bug'
                                ? 'bg-rose-500/20 text-rose-200'
                                : fType === 'wishlist'
                                ? 'bg-amber-500/20 text-amber-200'
                                : 'bg-violet-500/20 text-violet-200'
                            }`}
                          >
                            {fType === 'bug'
                              ? isAr
                                ? 'مشكلة'
                                : 'Problem'
                              : fType === 'wishlist'
                              ? isAr
                                ? 'ميزة مقترحة'
                                : 'Wishlist'
                              : isAr
                              ? 'رأي'
                              : 'Review'}
                          </span>
                          {fb.rating && <span className="text-amber-300 font-bold">{'★'.repeat(fb.rating)}</span>}
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 text-cyan-200 font-bold">
                            <ThumbsUp className="w-3 h-3" />
                            <span>{fb.upvotes_count || 0}</span>
                          </span>
                        </div>
                        <span className="text-[11px] text-indigo-300/70">{fb.created_at}</span>
                      </div>

                      {fb.title && <div className="text-sm font-extrabold text-white">{fb.title}</div>}
                      <p className="text-sm text-indigo-100 leading-relaxed">{fb.message}</p>

                      {/* Owner Reply & Status Control */}
                      <div className="pt-2 border-t border-white/10 grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                        <select
                          value={draft.status}
                          onChange={(e) =>
                            setFbEdits((prev) => ({
                              ...prev,
                              [fb.id]: { ...draft, status: e.target.value },
                            }))
                          }
                          className="md:col-span-3 px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/25 text-xs text-white"
                        >
                          <option value="pending">{isAr ? 'قيد المراجعة' : 'Pending'}</option>
                          <option value="reviewing">{isAr ? 'جاري الفحص' : 'Reviewing'}</option>
                          <option value="planned">{isAr ? 'مخطط لتنفيذها' : 'Planned'}</option>
                          <option value="implemented">{isAr ? 'تم تنفيذها 🎉' : 'Implemented'}</option>
                          <option value="resolved">{isAr ? 'تم حلها ✅' : 'Resolved'}</option>
                        </select>

                        <input
                          type="text"
                          value={draft.adminReply}
                          onChange={(e) =>
                            setFbEdits((prev) => ({
                              ...prev,
                              [fb.id]: { ...draft, adminReply: e.target.value },
                            }))
                          }
                          placeholder={isAr ? 'اكتب رد المالك ليصل إشعار للطالب...' : 'Write Owner reply (notifies student)...'}
                          className="md:col-span-7 px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/25 text-xs text-white placeholder:text-indigo-300/50"
                        />

                        <button
                          type="button"
                          disabled={savingFbId === fb.id}
                          onClick={() => handleSaveFeedbackReply(fb)}
                          className="md:col-span-2 py-2 px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
                        >
                          {savingFbId === fb.id ? '...' : isAr ? 'حفظ ورد' : 'Save & Reply'}
                        </button>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        )}

        {tab === 'ats' && <AtsReviewPanel lang={lang} />}

        {/* TAB 4: ERRORS */}
        {tab === 'errors' && (
          <div className="space-y-3">
            {errorLogs.length === 0 ? (
              <EmptyState
                title={isAr ? 'لا توجد أخطاء مسجلة' : 'No client errors logged'}
                subtitle={isAr ? 'التطبيق يعمل باستقرار تام.' : 'Everything is running smoothly.'}
              />
            ) : (
              errorLogs.map((er) => (
                <div key={er.id} className="rounded-2xl bg-[#17144D]/90 border border-rose-400/25 p-4 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-200 font-semibold">{er.source}</span>
                    <span className="text-indigo-300/70">{er.created_at}</span>
                  </div>
                  <div className="text-sm font-bold text-white">{er.message}</div>
                  {er.url && <div className="text-indigo-300 font-mono">URL: {er.url}</div>}
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* CREATE STUDENT MODAL */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#17144D] border border-violet-300/30 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">
                {isAr ? 'إنشاء حساب طالب جديد' : 'Create Student Account'}
              </h3>
              <button type="button" onClick={() => setShowCreateModal(false)} className="text-indigo-300 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateStudent} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-indigo-200 mb-1">{isAr ? 'اسم الطالب' : 'Full Name'}</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-indigo-200 mb-1">{isAr ? 'البريد الإلكتروني الحقيقي' : 'Email'}</label>
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-indigo-200 mb-1">
                  {isAr ? 'كلمة المرور المبدئية (8 أحرف + أرقام)' : 'Initial Password'}
                </label>
                <input
                  type="text"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm font-mono text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-indigo-200 mb-1">{isAr ? 'الصلاحية' : 'Role'}</label>
                <select
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as 'student' | 'admin')}
                  className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm text-white"
                >
                  <option value="student">{isAr ? 'طالب (Student)' : 'Student'}</option>
                  <option value="admin">{isAr ? 'مدير / مالك (Admin)' : 'Owner / Admin'}</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs text-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendInviteEmail}
                  onChange={(e) => setSendInviteEmail(e.target.checked)}
                />
                <span>
                  {isAr
                    ? 'إرسال بيانات الدخول لبريد الطالب تلقائياً (عند تفعيل البريد)'
                    : 'Send login credentials by email (when mailer is active)'}
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-xs font-semibold text-indigo-200 cursor-pointer"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-xs font-bold text-white cursor-pointer"
                >
                  {creating ? '...' : isAr ? 'إنشاء الحساب' : 'Create Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* RESET PASSWORD MODAL */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#17144D] border border-violet-300/30 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-white">
                {isAr ? `استعادة كلمة مرور: ${resetTarget.full_name}` : `Reset Password: ${resetTarget.full_name}`}
              </h3>
              <button type="button" onClick={() => setResetTarget(null)} className="text-indigo-300 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-indigo-200 font-mono">{resetTarget.email}</div>

            {overview?.mailerStatus?.configured && (
              <button
                type="button"
                disabled={resetSubmitting}
                onClick={() => handleResetStudentPassword('send_email')}
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center justify-center gap-2 cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>{isAr ? 'إرسال كود الاستعادة لبريد الطالب مباشرة' : 'Send Reset Code to Student Email'}</span>
              </button>
            )}

            <div className="border-t border-white/10 pt-3 space-y-2.5">
              <label className="block text-xs font-semibold text-indigo-200">
                {isAr ? 'أو تعيين كلمة مرور مؤقتة يدوياً:' : 'Or set temporary password manually:'}
              </label>
              <input
                type="text"
                value={resetTempPass}
                onChange={(e) => setResetTempPass(e.target.value)}
                placeholder="SmartEdu2026!"
                className="w-full px-3 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-sm font-mono text-white"
              />
              <button
                type="button"
                disabled={resetSubmitting || !resetTempPass.trim()}
                onClick={() => handleResetStudentPassword('manual')}
                className="w-full py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-50 text-xs font-bold text-white cursor-pointer"
              >
                {resetSubmitting ? '...' : isAr ? 'تحديث كلمة المرور الآن' : 'Update Password Now'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INSPECT STUDENT MODAL */}
      {inspectData && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl bg-[#17144D] border border-violet-300/30 p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-white">{inspectData.user.full_name}</h3>
                <div className="text-xs text-indigo-300 font-mono">{inspectData.user.email}</div>
              </div>
              <button type="button" onClick={() => setInspectData(null)} className="text-indigo-300 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <h4 className="text-xs font-bold text-indigo-200 mb-2">{isAr ? 'المواد الدراسية' : 'Subjects'}</h4>
              <div className="grid grid-cols-2 gap-2">
                {inspectData.subjects.map((sub) => (
                  <div key={sub.id} className="rounded-xl bg-[#0D0A28] border border-white/10 p-2.5 text-xs">
                    <div className="font-bold text-white">{isAr ? sub.name_ar : sub.name}</div>
                    <div className="text-indigo-300 mt-0.5">{sub.progress_percent}%</div>
                  </div>
                ))}
              </div>
            </div>

            {inspectData.recentQuizzes.length > 0 && (
              <div>
                <h4 className="text-xs font-bold text-indigo-200 mb-2">{isAr ? 'آخر الاختبارات' : 'Recent Quizzes'}</h4>
                <div className="space-y-1.5">
                  {inspectData.recentQuizzes.map((q) => (
                    <div key={q.id} className="flex items-center justify-between rounded-xl bg-[#0D0A28] border border-white/10 px-3 py-2 text-xs">
                      <span className="text-white truncate">{q.title || 'Quiz'}</span>
                      <span className="font-bold text-emerald-300">{q.percentage}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
