import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FolderKanban,
  Inbox,
  Lock,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import aiRobotScholar from '../../assets/images/ai_robot_scholar_1794604338351.jpg';
import { apiRequest, getAuthToken, getLocalizedError } from '../../api';
import {
  DashboardSnapshot,
  Language,
  NavSection,
  StudyPlanDay,
  StudyPlanOverview,
  TaskItem,
} from '../../types';
import { formatTimeShort, getCategoryMeta, getPriorityMeta } from './studyPlanHelpers';
import {
  AddOrEditTaskModal,
  AskAiModal,
  DailyFollowupModal,
  DailyInboxModal,
  DayScheduleModal,
  NotificationPrefsModal,
  RescheduleModal,
  TasksAndProjectsModal,
  UpdateScheduleModal,
} from './StudyPlanModals';

interface ActivePlanDashboardProps {
  lang: Language;
  overview: StudyPlanOverview;
  onWeekOffsetChange: (nextOffset: number) => void;
  onOverviewAndSnapshotUpdated: (overview: StudyPlanOverview, snapshot: DashboardSnapshot | null, toast?: string) => void;
  onBuddyEvent: (en: string, ar: string) => void;
  onNavigate: (nav: NavSection) => void;
  onOpenQuiz: (quizId: number) => void;
  onOpenMaterial?: (materialId: number) => void;
}

export const ActivePlanDashboard: React.FC<ActivePlanDashboardProps> = ({
  lang,
  overview,
  onWeekOffsetChange,
  onOverviewAndSnapshotUpdated,
  onBuddyEvent,
  onNavigate,
  onOpenQuiz,
  onOpenMaterial,
}) => {
  const isAr = lang === 'ar';
  const ArrowIcon = isAr ? ArrowLeft : ArrowRight;

  // Interactive Modal States
  const [selectedDay, setSelectedDay] = useState<StudyPlanDay | null>(null);
  const [showTaskModal, setShowTaskModal] = useState<{ open: boolean; editing: TaskItem | null; defaultDate?: string }>({
    open: false,
    editing: null,
  });
  const [showUpdateSchedule, setShowUpdateSchedule] = useState(false);
  const [showAskAi, setShowAskAi] = useState(false);
  const [showReschedule, setShowReschedule] = useState(false);
  const [tasksProjectsModal, setTasksProjectsModal] = useState<{ open: boolean; tab: 'tasks' | 'projects' }>({
    open: false,
    tab: 'tasks',
  });
  const [showInbox, setShowInbox] = useState(false);
  const [showFollowup, setShowFollowup] = useState(false);
  const [showNotifPrefs, setShowNotifPrefs] = useState(false);
  const [busyTaskId, setBusyTaskId] = useState<number | null>(null);
  const [exportingIcs, setExportingIcs] = useState(false);
  const [creatingPrep, setCreatingPrep] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleExportIcs = async () => {
    setExportingIcs(true);
    setActionError(null);
    try {
      const token = getAuthToken();
      const res = await fetch(`/api/study-plan/export.ics?weekOffset=${overview.weekOffset}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!res.ok) {
        throw new Error(isAr ? 'تعذر تصدير ملف التقويم.' : 'Failed to export calendar file.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'smartedu-study-plan.ics';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onOverviewAndSnapshotUpdated(
        overview,
        null,
        isAr ? 'تم تنزيل جدولك بصيغة التقويم (.ics)!' : 'Study plan exported as .ics calendar!'
      );
    } catch (err) {
      setActionError(getLocalizedError(err, lang));
    } finally {
      setExportingIcs(false);
    }
  };

  const handleCreateQuickPrep = async () => {
    setCreatingPrep(true);
    setActionError(null);
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const firstSubject = overview.subjects[0];
      const prepTitle = isAr
        ? `تحضير سريع 10د قبل حصة ${firstSubject?.name_ar || firstSubject?.name || 'الدرس القادم'}`
        : `10-Min Pre-Lesson Prep: ${firstSubject?.name || 'Next Class'}`;
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: prepTitle,
          subjectId: firstSubject?.id || undefined,
          taskType: 'review',
          durationMinutes: 10,
          scheduledDate: todayIso,
          priority: 'high',
        }),
      });
      const nextOv = await apiRequest<StudyPlanOverview>(`/api/study-plan/overview?weekOffset=${overview.weekOffset}`);
      onBuddyEvent(
        'Added a 10-min Pre-Lesson Prep block to today!',
        'تمت إضافة مهمة تحضير سريع 10 دقائق قبل الحصة لجدول اليوم!'
      );
      onOverviewAndSnapshotUpdated(
        nextOv,
        res.snapshot,
        isAr ? 'تمت إضافة مهمة تحضير 10 دقائق قبل الحصة لجدول اليوم!' : 'Added 10-Min Pre-Lesson Prep for today!'
      );
    } catch (err) {
      setActionError(getLocalizedError(err, lang));
    } finally {
      setCreatingPrep(false);
    }
  };

  const handleTaskStatusChange = async (
    taskId: number,
    status: 'completed' | 'partial' | 'postponed' | 'in_progress'
  ) => {
    setBusyTaskId(taskId);
    setActionError(null);
    try {
      const res = await apiRequest<{
        snapshot: DashboardSnapshot;
        buddyMessageEn?: string;
        buddyMessageAr?: string;
      }>(`/api/tasks/${taskId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      const nextOv = await apiRequest<StudyPlanOverview>(`/api/study-plan/overview?weekOffset=${overview.weekOffset}`);
      if (res.buddyMessageEn && res.buddyMessageAr) {
        onBuddyEvent(res.buddyMessageEn, res.buddyMessageAr);
      }
      onOverviewAndSnapshotUpdated(
        nextOv,
        res.snapshot,
        isAr ? res.buddyMessageAr : res.buddyMessageEn
      );
    } catch (err) {
      setActionError(getLocalizedError(err, lang));
    } finally {
      setBusyTaskId(null);
    }
  };

  const handleDraftDecision = async (draftId: number, decision: 'approve' | 'reject') => {
    try {
      const res = await apiRequest<{
        messageAr: string;
        messageEn: string;
        overview: StudyPlanOverview;
        snapshot: DashboardSnapshot;
      }>(`/api/study-plan/drafts/${draftId}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, weekOffset: overview.weekOffset }),
      });
      onOverviewAndSnapshotUpdated(res.overview, res.snapshot, isAr ? res.messageAr : res.messageEn);
    } catch (err) {
      setActionError(getLocalizedError(err, lang));
    }
  };

  // Dynamic encouraging progress copy
  const pct = overview.summary.completionPercent;
  const progressFeedback = isAr
    ? pct >= 80
      ? 'ممتاز يا بطل! فاضل لمسات بسيطة وتقفل الأسبوع.'
      : pct >= 50
        ? 'تقدم رائع! كمّل بنفس الرتم الحلو ده.'
        : overview.summary.totalActionableTasks === 0
          ? 'ضيف أول مهمة مذاكرة عشان نبدأ نحسب تقدمك!'
          : 'بداية قوية! كل مهمة بتخلصها بتفرق في مستواك.'
    : pct >= 80
      ? 'Amazing work! Almost done for the week.'
      : pct >= 50
        ? 'Great progress! Keep going!'
        : 'Steady start — every finished task boosts your progress!';

  // SVG Radial Gauge calculations
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (pct / 100) * circumference;

  // Sparkline points from real daily completion data
  const sparkPoints = overview.dailyCompletionHistory.map((d, i) => {
    const x = 8 + i * 22;
    const ratio = d.total > 0 ? d.completed / d.total : 0;
    const y = 38 - Math.round(ratio * 28);
    return { x, y, label: d.label, completed: d.completed, total: d.total };
  });
  const polylineStr = sparkPoints.map((p) => `${p.x},${p.y}`).join(' ');

  // Priority-sorted tasks for "My Tasks" card (keep focused: top 4 active/recent tasks)
  const myTasksPreview = [...overview.tasks]
    .sort((a, b) => {
      const doneA = a.status === 'completed' ? 1 : 0;
      const doneB = b.status === 'completed' ? 1 : 0;
      if (doneA !== doneB) return doneA - doneB;
      return a.scheduled_date.localeCompare(b.scheduled_date);
    })
    .slice(0, 4);

  const weekLabel =
    overview.weekOffset === 0
      ? isAr ? 'الأسبوع ده' : 'This Week'
      : overview.weekOffset === 1
        ? isAr ? 'الأسبوع الجاي' : 'Next Week'
        : overview.weekOffset === -1
          ? isAr ? 'الأسبوع اللي فات' : 'Last Week'
          : `${overview.weekStart}`;

  return (
    <div className="space-y-4 pb-8">
      {actionError && (
        <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100 flex items-center justify-between">
          <span>{actionError}</span>
          <button type="button" onClick={() => setActionError(null)} className="font-bold cursor-pointer">×</button>
        </div>
      )}

      {/* 1. HERO STATUS BANNER */}
      <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-l from-[#241B63]/95 via-[#2C2073]/90 to-[#1B144A]/95 border border-violet-300/25 shadow-[0_14px_38px_rgba(8,5,28,0.45)] px-5 py-4 sm:px-7 sm:py-5">
        <div className="flex flex-col lg:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src={aiRobotScholar}
              alt="SmartEdu Mascot"
              className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border-2 border-violet-300/45 shadow-lg shrink-0"
            />
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-[0_0_14px_rgba(16,185,129,0.5)] shrink-0">
                  <Check className="w-4 h-4 stroke-[3]" />
                </span>
                <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                  {isAr ? 'جدولك الأسبوعي جاهز!' : 'Your plan is ready!'}
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-indigo-100/85">
                {isAr
                  ? 'يلا نشوف هتعمل إيه الأسبوع ده — كل يوم متوزع على قد وقتك ومواعيدك.'
                  : "Here's your personalized study plan for this week."}
              </p>
            </div>
          </div>

          {/* Interactive Utility Pills + Primary View Details Button */}
          <div className="flex flex-wrap items-center justify-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowInbox(true)}
              className="relative inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-violet-300/25 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              <Inbox className="w-3.5 h-3.5 text-cyan-300" />
              <span>{isAr ? 'صندوق الإضافات' : 'Daily Inbox'}</span>
              {overview.inboxItems.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] tabular-nums">
                  {overview.inboxItems.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowFollowup(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-violet-300/25 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
              <span>{isAr ? 'تقييم اليوم' : 'Daily Review'}</span>
            </button>

            <button
              type="button"
              onClick={() => setTasksProjectsModal({ open: true, tab: 'projects' })}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-violet-300/25 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              <FolderKanban className="w-3.5 h-3.5 text-amber-300" />
              <span>{isAr ? 'المشاريع والتكليفات' : 'Projects'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportIcs}
              disabled={exportingIcs}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-300/40 text-xs font-bold text-cyan-100 cursor-pointer disabled:opacity-50"
              title={isAr ? 'تصدير للتقويم (.ics)' : 'Export Calendar (.ics)'}
            >
              <Download className="w-3.5 h-3.5 text-cyan-300" />
              <span>{exportingIcs ? '...' : isAr ? 'تصدير .ics' : 'Export .ics'}</span>
            </button>

            <button
              type="button"
              onClick={() => setTasksProjectsModal({ open: true, tab: 'tasks' })}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#A855F7] to-[#6366F1] text-white text-xs sm:text-sm font-bold shadow-[0_0_20px_rgba(168,85,247,0.45)] hover:brightness-105 cursor-pointer"
            >
              <span>{isAr ? 'عرض التفاصيل' : 'View Details'}</span>
              <ArrowIcon className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Conflict Alert Banner */}
      {overview.conflictWarnings.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-amber-100">
            <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
            <span>
              {isAr
                ? `فيه تعارض في المواعيد (${overview.conflictWarnings.length}) مع التزاماتك الثابتة، محتاجين نراجعه.`
                : `${overview.conflictWarnings.length} schedule conflict(s) detected with fixed commitments.`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowReschedule(true)}
              className="px-3.5 py-1.5 rounded-full bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-extrabold cursor-pointer"
            >
              {isAr ? 'اقترح حل بالذكاء الاصطناعي' : 'Resolve'}
            </button>
            <button
              type="button"
              onClick={() => setShowUpdateSchedule(true)}
              className="px-3.5 py-1.5 rounded-full bg-white/10 border border-amber-300/35 text-amber-100 text-xs font-bold cursor-pointer"
            >
              {isAr ? 'مراجعة الجدول' : 'Check Schedule'}
            </button>
          </div>
        </div>
      )}

      {/* Pending Approval Drafts Alert */}
      {overview.pendingDrafts.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-violet-500/20 border border-violet-300/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white">
            <Sparkles className="w-4 h-4 text-cyan-300 shrink-0" />
            <span>{isAr ? overview.pendingDrafts[0].summary_ar : overview.pendingDrafts[0].summary_en}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleDraftDecision(overview.pendingDrafts[0].id, 'approve')}
              className="px-4 py-1.5 rounded-full bg-emerald-500 text-white text-xs font-bold cursor-pointer"
            >
              {isAr ? 'موافق، اعتمد التعديل' : 'Approve'}
            </button>
            <button
              type="button"
              onClick={() => handleDraftDecision(overview.pendingDrafts[0].id, 'reject')}
              className="px-3.5 py-1.5 rounded-full bg-white/10 border border-white/20 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              {isAr ? 'تجاهل' : 'Dismiss'}
            </button>
          </div>
        </div>
      )}

      {/* 2. WEEKLY OVERVIEW — 4 LIVE SUMMARY CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => setTasksProjectsModal({ open: true, tab: 'tasks' })}
          className="text-start bg-[#181343]/95 rounded-2xl border border-violet-300/25 shadow-[0_8px_22px_rgba(8,5,28,0.35)] p-4 flex items-center gap-3.5 hover:border-violet-300/50 transition-all cursor-pointer"
        >
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] text-white flex items-center justify-center shadow-sm shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-2xl font-extrabold text-white tabular-nums leading-none">
              {overview.summary.studyTasksCount}
            </div>
            <div className="text-xs font-semibold text-indigo-200/80 mt-1 truncate">
              {isAr ? 'مهام الأسبوع ده' : 'Study Tasks'}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTasksProjectsModal({ open: true, tab: 'projects' })}
          className="text-start bg-[#181343]/95 rounded-2xl border border-amber-300/25 shadow-[0_8px_22px_rgba(8,5,28,0.35)] p-4 flex items-center gap-3.5 hover:border-amber-300/50 transition-all cursor-pointer"
        >
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400 to-orange-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <FolderKanban className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-2xl font-extrabold text-white tabular-nums leading-none">
              {overview.summary.pendingAssignmentsCount}
            </div>
            <div className="text-xs font-semibold text-indigo-200/80 mt-1 truncate">
              {isAr ? 'مشاريع وتكليفات' : 'Assignments'}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTasksProjectsModal({ open: true, tab: 'projects' })}
          className="text-start bg-[#181343]/95 rounded-2xl border border-emerald-300/25 shadow-[0_8px_22px_rgba(8,5,28,0.35)] p-4 flex items-center gap-3.5 hover:border-emerald-300/50 transition-all cursor-pointer"
        >
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-emerald-400 to-teal-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <Trophy className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-2xl font-extrabold text-white tabular-nums leading-none">
              {overview.summary.upcomingExamsCount}
            </div>
            <div className="text-xs font-semibold text-indigo-200/80 mt-1 truncate">
              {isAr ? 'امتحانات جاية' : 'Upcoming Exams'}
            </div>
          </div>
        </button>

        <div className="bg-[#181343]/95 rounded-2xl border border-cyan-300/25 shadow-[0_8px_22px_rgba(8,5,28,0.35)] p-4 flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-cyan-400 to-indigo-500 text-white flex items-center justify-center shadow-sm shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-display text-2xl font-extrabold text-white tabular-nums leading-none">
              {overview.summary.plannedStudyHours}
              <span className="text-sm font-bold ms-0.5">{isAr ? 'س' : 'h'}</span>
            </div>
            <div className="text-xs font-semibold text-indigo-200/80 mt-1 truncate">
              {isAr ? 'ساعات المذاكرة المخططة' : 'Planned Study Time'}
            </div>
          </div>
        </div>
      </div>

      {/* 3. WEEKLY SCHEDULE (SATURDAY TO FRIDAY) */}
      <div className="bg-[#181343]/95 rounded-[24px] border border-violet-300/25 shadow-[0_12px_32px_rgba(8,5,28,0.42)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-violet-500/25 border border-violet-300/30 text-cyan-300 flex items-center justify-center">
              <CalendarDays className="w-5 h-5" />
            </span>
            <div>
              <h3 className="font-display text-base sm:text-lg font-extrabold text-white">
                {isAr ? 'الجدول الأسبوعي (السبت ← الجمعة)' : 'Weekly Schedule (Sat – Fri)'}
              </h3>
              <p className="text-[11px] text-indigo-200/75">
                {isAr ? 'دوس على أي يوم عشان تشوف تفاصيله أو على أي نشاط عشان تعدله.' : 'Click any day to open its full schedule or click an activity to edit.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onWeekOffsetChange(overview.weekOffset - 1)}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-indigo-100 cursor-pointer"
              aria-label="Previous week"
            >
              {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
            <span className="px-3.5 py-1.5 rounded-xl bg-[#100C2E] border border-violet-300/30 text-xs font-bold text-cyan-200 tabular-nums">
              {weekLabel}
            </span>
            <button
              type="button"
              onClick={() => onWeekOffsetChange(overview.weekOffset + 1)}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-indigo-100 cursor-pointer"
              aria-label="Next week"
            >
              {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* 7-Day Calendar Grid (Sat -> Fri) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
          {overview.days.map((day) => {
            const isToday = day.isToday;
            return (
              <div
                key={day.date}
                className={`rounded-2xl border flex flex-col justify-between transition-all min-h-[210px] overflow-hidden ${
                  isToday
                    ? 'bg-[#211A59] border-cyan-400/60 shadow-[0_0_20px_rgba(34,211,238,0.18)]'
                    : 'bg-[#120E36]/90 border-white/10 hover:border-violet-300/35'
                }`}
              >
                <div>
                  {/* Day Header — Clickable to open full Day Schedule Drawer */}
                  <button
                    type="button"
                    onClick={() => setSelectedDay(day)}
                    className={`w-full px-3 py-2 text-center border-b cursor-pointer transition-colors ${
                      isToday
                        ? 'bg-gradient-to-r from-[#8B5CF6] to-[#22D3EE]/80 text-white border-cyan-300/40'
                        : 'bg-white/5 hover:bg-white/10 text-white border-white/10'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{isAr ? day.dayNameAr : day.dayNameEn}</div>
                    <div className={`text-[11px] tabular-nums ${isToday ? 'text-white/90' : 'text-indigo-200/75'}`}>
                      {isAr ? `${day.dayNum} ${day.monthAr}` : day.shortDateEn}
                    </div>
                  </button>

                  {/* Day Activities */}
                  <div className="p-2 space-y-1.5">
                    {day.commitments.map((c) => {
                      const meta = getCategoryMeta(c.category);
                      return (
                        <button
                          key={`comm-${c.id}`}
                          type="button"
                          onClick={() => setShowUpdateSchedule(true)}
                          className={`w-full text-start p-2 rounded-xl border text-[11px] transition-all hover:brightness-110 cursor-pointer ${meta.pillBg} ${meta.pillBorder} ${meta.pillText}`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-bold truncate">{c.title}</span>
                            <Lock className="w-2.5 h-2.5 opacity-75 shrink-0" />
                          </div>
                          <div className="text-[10px] opacity-85 tabular-nums mt-0.5">
                            {formatTimeShort(c.start_time)}–{formatTimeShort(c.end_time)}
                          </div>
                        </button>
                      );
                    })}

                    {day.tasks.map((task) => {
                      const meta = getCategoryMeta(task.category || task.task_type);
                      const isDone = task.status === 'completed';
                      const isPartial = task.status === 'partial';
                      const isPostponed = task.status === 'postponed' || task.status === 'missed';

                      return (
                        <button
                          key={`task-${task.id}`}
                          type="button"
                          onClick={() => setShowTaskModal({ open: true, editing: task })}
                          className={`w-full text-start p-2 rounded-xl border text-[11px] transition-all hover:brightness-110 cursor-pointer ${
                            isDone
                              ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-100'
                              : isPostponed
                                ? 'bg-rose-500/20 border-rose-400/35 text-rose-100'
                                : `${meta.pillBg} ${meta.pillBorder} ${meta.pillText}`
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className={`font-bold truncate ${isDone ? 'line-through opacity-75' : ''}`}>
                              {task.title}
                            </span>
                            {isDone ? (
                              <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" title="Completed" />
                            ) : isPartial ? (
                              <span className="text-[9px] font-extrabold text-amber-300 shrink-0">50%</span>
                            ) : isPostponed ? (
                              <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" title="Postponed" />
                            ) : (
                              <span className={`w-2 h-2 rounded-full ${meta.dotColor} shrink-0`} />
                            )}
                          </div>
                          <div className="text-[10px] opacity-85 tabular-nums mt-0.5">
                            {formatTimeShort(task.start_time)}–{formatTimeShort(task.end_time)}
                          </div>
                        </button>
                      );
                    })}

                    {day.projectsDue.map((p) => (
                      <button
                        key={`proj-${p.id}`}
                        type="button"
                        onClick={() => setTasksProjectsModal({ open: true, tab: 'projects' })}
                        className="w-full text-start p-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-[10px] font-extrabold text-amber-100 truncate cursor-pointer"
                      >
                        ★ {isAr ? 'تسليم:' : 'Due:'} {p.title}
                      </button>
                    ))}

                    {day.commitments.length === 0 && day.tasks.length === 0 && day.projectsDue.length === 0 && (
                      <div className="py-5 text-center text-[11px] text-indigo-300/60">
                        {isAr ? 'مفيش حاجة متسجلة' : 'Open day'}
                      </div>
                    )}
                  </div>
                </div>

                {/* Bottom Day Action */}
                <div className="p-2 pt-0">
                  <button
                    type="button"
                    onClick={() => setShowTaskModal({ open: true, editing: null, defaultDate: day.date })}
                    className={`w-full py-1.5 rounded-xl text-[11px] font-bold transition-colors cursor-pointer ${
                      isToday
                        ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 hover:bg-cyan-500/30'
                        : 'text-indigo-200/75 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    + {isAr ? 'إضافة نشاط' : 'Add Activity'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4. BOTTOM 3 CARDS: MY TASKS + QUICK ACTIONS + YOUR PROGRESS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Card A: My Tasks */}
        <div className="lg:col-span-5 bg-[#181343]/95 rounded-[24px] border border-violet-300/25 shadow-[0_10px_28px_rgba(8,5,28,0.4)] p-5 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-full bg-emerald-500 text-white flex items-center justify-center">
                <Check className="w-4 h-4 stroke-[3]" />
              </span>
              <h3 className="font-display text-base font-extrabold text-white">
                {isAr ? 'مهامي' : 'My Tasks'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setTasksProjectsModal({ open: true, tab: 'tasks' })}
              className="inline-flex items-center gap-1 text-xs font-bold text-cyan-300 hover:underline cursor-pointer"
            >
              <span>{isAr ? 'عرض الكل' : 'See All'}</span>
              <ArrowIcon className="w-3.5 h-3.5" />
            </button>
          </div>

          {myTasksPreview.length === 0 ? (
            <div className="py-8 text-center text-xs text-indigo-300">
              {isAr ? 'لسه مفيش مهام مضافة — دوس "إضافة مهمة" عشان تبدأ!' : 'No tasks yet. Click Add Task to get started!'}
            </div>
          ) : (
            <div className="space-y-2">
              {myTasksPreview.map((task) => {
                const isDone = task.status === 'completed';
                const pr = getPriorityMeta(task.priority, lang);
                return (
                  <div
                    key={task.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-[#100C2E] border border-white/10 hover:border-violet-300/35 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        disabled={busyTaskId === task.id || isDone}
                        onClick={() => handleTaskStatusChange(task.id, 'completed')}
                        className={`w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                          isDone
                            ? 'bg-emerald-500 border-emerald-500 text-white'
                            : 'border-violet-400/50 bg-transparent hover:border-emerald-400 text-transparent hover:text-emerald-300'
                        }`}
                        aria-label="Complete task"
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowTaskModal({ open: true, editing: task })}
                        className="min-w-0 text-start cursor-pointer"
                      >
                        <div className={`text-xs sm:text-sm font-bold truncate ${isDone ? 'line-through text-indigo-300/50' : 'text-white'}`}>
                          {task.title}
                        </div>
                        <div className="text-[11px] text-indigo-200/75 flex items-center gap-1.5 tabular-nums">
                          <span>
                            {isAr
                              ? task.subject_name_ar || task.subject_name || getCategoryMeta(task.category).labelAr
                              : task.subject_name || getCategoryMeta(task.category).labelEn}
                          </span>
                          <span>·</span>
                          <span>{task.scheduled_date}</span>
                        </div>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {task.material_id && onOpenMaterial && (
                        <button
                          type="button"
                          onClick={() => onOpenMaterial(task.material_id!)}
                          className="px-2 py-1 rounded-lg bg-violet-500/20 hover:bg-violet-500/35 text-violet-200 text-[10px] font-bold cursor-pointer"
                          title={task.material_title || ''}
                        >
                          {isAr ? 'الملف' : 'File'}
                        </button>
                      )}
                      {!isDone && (
                        <>
                          <button
                            type="button"
                            disabled={busyTaskId === task.id}
                            onClick={() => handleTaskStatusChange(task.id, 'partial')}
                            className="px-2 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-[10px] font-bold cursor-pointer"
                            title={isAr ? 'خلصت نصها' : 'Mark Partial'}
                          >
                            50%
                          </button>
                          <button
                            type="button"
                            disabled={busyTaskId === task.id}
                            onClick={() => handleTaskStatusChange(task.id, 'postponed')}
                            className="px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-[10px] font-bold cursor-pointer"
                            title={isAr ? 'تأجيل' : 'Postpone'}
                          >
                            {isAr ? 'تأجيل' : 'Later'}
                          </button>
                        </>
                      )}
                      <span className={`hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${pr.badge}`}>
                        {task.deadline ? task.deadline.slice(5) : pr.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Card B: Quick Actions */}
        <div className="lg:col-span-4 bg-[#181343]/95 rounded-[24px] border border-violet-300/25 shadow-[0_10px_28px_rgba(8,5,28,0.4)] p-5 flex flex-col justify-between space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-amber-300 font-bold text-base">⚡</span>
            <h3 className="font-display text-base font-extrabold text-white">
              {isAr ? 'إجراءات سريعة' : 'Quick Actions'}
            </h3>
          </div>

          <div className="grid grid-cols-2 gap-2.5 flex-1">
            <button
              type="button"
              onClick={() => setShowTaskModal({ open: true, editing: null })}
              className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/30 transition-all cursor-pointer group"
            >
              <span className="w-10 h-10 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                <Plus className="w-5 h-5" />
              </span>
              <span className="text-xs font-extrabold text-white">{isAr ? 'إضافة مهمة' : 'Add Task'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowUpdateSchedule(true)}
              className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/30 transition-all cursor-pointer group"
            >
              <span className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-400 to-indigo-500 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                <Calendar className="w-5 h-5" />
              </span>
              <span className="text-xs font-extrabold text-white">{isAr ? 'تعديل الجدول' : 'Update Schedule'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAskAi(true)}
              className="flex flex-col items-center justify-center gap-1.5 p-3.5 rounded-2xl bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-400/30 transition-all cursor-pointer group"
            >
              <span className="w-10 h-10 rounded-full bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                <Sparkles className="w-5 h-5" />
              </span>
              <span className="text-xs font-extrabold text-white text-center">{isAr ? 'اسأل الذكاء الاصطناعي' : 'Ask AI'}</span>
              <span className="text-[10px] font-semibold text-fuchsia-200 text-center">
                {isAr ? 'شـات أو صورة جدولك' : 'Chat or schedule photo'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowReschedule(true)}
              className="flex flex-col items-center justify-center gap-2 p-3.5 rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/30 transition-all cursor-pointer group"
            >
              <span className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-400 to-teal-600 text-white flex items-center justify-center shadow-sm group-hover:scale-105 transition-transform">
                <RefreshCw className="w-5 h-5" />
              </span>
              <span className="text-xs font-extrabold text-white">{isAr ? 'إعادة جدولة' : 'Reschedule'}</span>
            </button>

            <button
              type="button"
              disabled={creatingPrep}
              onClick={handleCreateQuickPrep}
              className="col-span-2 flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-cyan-500/20 to-violet-500/25 hover:from-cyan-500/30 hover:to-violet-500/35 border border-cyan-300/35 transition-all cursor-pointer disabled:opacity-50"
            >
              <Clock className="w-4 h-4 text-cyan-300 shrink-0" />
              <span className="text-xs font-extrabold text-cyan-100">
                {creatingPrep
                  ? '...'
                  : isAr
                  ? 'تحضير سريع 10د قبل الحصة القادمة'
                  : '10-Min Pre-Lesson Prep (Add Today)'}
              </span>
            </button>
          </div>
        </div>

        {/* Card C: Your Progress */}
        <div className="lg:col-span-3 bg-[#181343]/95 rounded-[24px] border border-violet-300/25 shadow-[0_10px_28px_rgba(8,5,28,0.4)] p-5 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-cyan-300" />
              <h3 className="font-display text-base font-extrabold text-white">
                {isAr ? 'تقدمك' : 'Your Progress'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowNotifPrefs(true)}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-indigo-200 cursor-pointer"
              title={isAr ? 'إعدادات تنبيهات الخطة' : 'Notification Preferences'}
            >
              <Bell className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative w-22 h-22 shrink-0 flex items-center justify-center">
              <svg className="w-22 h-22 -rotate-90" viewBox="0 0 88 88">
                <circle cx="44" cy="44" r={radius} stroke="#2A2259" strokeWidth="8" fill="none" />
                <circle
                  cx="44"
                  cy="44"
                  r={radius}
                  stroke="#22D3EE"
                  strokeWidth="8"
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-all duration-500"
                />
              </svg>
              <span className="absolute font-display text-lg font-extrabold text-white tabular-nums">
                {pct}%
              </span>
            </div>

            <div className="space-y-1 min-w-0">
              <div className="text-xs font-extrabold text-white leading-snug">{progressFeedback}</div>
              <div className="text-[11px] text-indigo-200/80 tabular-nums">
                {isAr
                  ? `خلصت ${overview.summary.completedTasksCount} من ${overview.summary.totalActionableTasks} مهمة`
                  : `${overview.summary.completedTasksCount} / ${overview.summary.totalActionableTasks} done`}
              </div>
            </div>
          </div>

          {/* Live Sat-Fri Completion Curve */}
          <div className="pt-1 border-t border-white/10 flex items-center justify-between gap-2">
            <svg viewBox="0 0 156 44" className="w-full h-11 overflow-visible">
              <polyline
                fill="none"
                stroke="#22D3EE"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polylineStr}
              />
              {sparkPoints.map((p, idx) => (
                <circle key={idx} cx={p.x} cy={p.y} r="3" fill="#A855F7" />
              ))}
            </svg>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-[11px] font-bold text-cyan-300 hover:underline whitespace-nowrap cursor-pointer"
            >
              {isAr ? 'التقارير' : 'Reports'}
            </button>
          </div>
        </div>
      </div>

      {/* ALL MODALS / DRAWERS */}
      {selectedDay && (
        <DayScheduleModal
          lang={lang}
          day={overview.days.find((d) => d.date === selectedDay.date) || selectedDay}
          onClose={() => setSelectedDay(null)}
          onAddActivityForDay={(date) => setShowTaskModal({ open: true, editing: null, defaultDate: date })}
          onEditTask={(task) => setShowTaskModal({ open: true, editing: task })}
          onUpdateTaskStatus={handleTaskStatusChange}
          onOpenMaterial={onOpenMaterial}
        />
      )}

      {showTaskModal.open && (
        <AddOrEditTaskModal
          lang={lang}
          overview={overview}
          editingTask={showTaskModal.editing}
          defaultDate={showTaskModal.defaultDate}
          onClose={() => setShowTaskModal({ open: false, editing: null })}
          onUpdated={onOverviewAndSnapshotUpdated}
        />
      )}

      {showUpdateSchedule && (
        <UpdateScheduleModal
          lang={lang}
          overview={overview}
          onClose={() => setShowUpdateSchedule(false)}
          onUpdated={onOverviewAndSnapshotUpdated}
        />
      )}

      {showAskAi && (
        <AskAiModal
          lang={lang}
          overview={overview}
          onClose={() => setShowAskAi(false)}
          onUpdated={onOverviewAndSnapshotUpdated}
        />
      )}

      {showReschedule && (
        <RescheduleModal
          lang={lang}
          overview={overview}
          onClose={() => setShowReschedule(false)}
          onUpdated={onOverviewAndSnapshotUpdated}
        />
      )}

      {tasksProjectsModal.open && (
        <TasksAndProjectsModal
          lang={lang}
          initialTab={tasksProjectsModal.tab}
          overview={overview}
          onClose={() => setTasksProjectsModal({ open: false, tab: 'tasks' })}
          onUpdated={onOverviewAndSnapshotUpdated}
          onUpdateTaskStatus={handleTaskStatusChange}
          onNavigate={onNavigate}
          onOpenQuiz={onOpenQuiz}
        />
      )}

      {showInbox && (
        <DailyInboxModal
          lang={lang}
          overview={overview}
          onClose={() => setShowInbox(false)}
          onUpdated={onOverviewAndSnapshotUpdated}
        />
      )}

      {showFollowup && (
        <DailyFollowupModal
          lang={lang}
          overview={overview}
          onClose={() => setShowFollowup(false)}
          onUpdated={onOverviewAndSnapshotUpdated}
        />
      )}

      {showNotifPrefs && (
        <NotificationPrefsModal
          lang={lang}
          preferences={overview.preferences}
          onClose={() => setShowNotifPrefs(false)}
          onSaved={(nextOv, toast) => onOverviewAndSnapshotUpdated(nextOv, null, toast)}
        />
      )}
    </div>
  );
};
