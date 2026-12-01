import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  Download,
  FileBarChart2,
  Globe,
  History,
  Loader2,
  Menu,
  Printer,
  Search,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { AtsTrainingReportCard } from './reports/AtsTrainingReportCard';
import { playSfx } from '../utils/soundEngine';
import { SoundControlsPill } from './SoundControlsPill';
import {
  AiWeakTopicBridge,
  DailyReportPayload,
  DashboardSnapshot,
  ImprovementAreaItem,
  Language,
  NavSection,
  ReportPeriodType,
  ReportsOverviewPayload,
  SubjectAnalysisPayload,
  TrendPeriodType,
} from '../types';
import { ReportsHeroIllustration } from './reports/ReportsArtwork';
import {
  DailyLearningReportPanel,
  OverviewDashboardGrid,
  StudyAndQuizAnalyticsPanel,
} from './reports/ReportsChartsAndCards';
import {
  ImprovementAndWeekendPanel,
  QuizAttemptReviewModal,
  SubjectAnalysisPanel,
  TimelineAndAchievementsPanel,
} from './reports/SubjectDiagnosisAndPlanPanels';

interface ReportsViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onToggleLang?: () => void;
  onOpenMobileMenu?: () => void;
  onNavigate?: (nav: NavSection) => void;
  onRefreshSnapshot?: (next: DashboardSnapshot) => void;
  onBuddyEvent?: (en: string, ar: string) => void;
  onOpenMaterial?: (matId: number, page?: number) => void;
  onOpenQuiz?: (quizId: number) => void;
  onOpenQuizAttempt?: (attemptId: number) => void;
  onStudyWeakTopics?: (bridge: AiWeakTopicBridge) => void;
  onQuickAiPrompt?: (prompt: string, matId?: number | null) => void;
}

type ReportsTab = 'overview' | 'daily' | 'analytics' | 'subject' | 'improvement' | 'timeline';

function localTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  lang,
  snapshot,
  onToggleLang,
  onOpenMobileMenu,
  onRefreshSnapshot,
  onBuddyEvent,
  onOpenMaterial,
  onOpenQuiz,
  onStudyWeakTopics,
  onQuickAiPrompt,
}) => {
  const isAr = lang === 'ar';

  const [activeTab, setActiveTab] = useState<ReportsTab>('overview');
  const [period, setPeriod] = useState<ReportPeriodType>('week');
  const [customStart, setCustomStart] = useState<string>(() => localTodayIso());
  const [customEnd, setCustomEnd] = useState<string>(() => localTodayIso());
  const [trendPeriod, setTrendPeriod] = useState<TrendPeriodType>('3m');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [overview, setOverview] = useState<ReportsOverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Daily tab state
  const [dailyDate, setDailyDate] = useState<string>(() => localTodayIso());
  const [dailyData, setDailyData] = useState<DailyReportPayload | null>(null);
  const [loadingDaily, setLoadingDaily] = useState(false);

  // Subject analysis state
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(
    () => snapshot.subjects[0]?.id || null
  );
  const [subjectAnalysis, setSubjectAnalysis] = useState<SubjectAnalysisPayload | null>(null);
  const [loadingSubject, setLoadingSubject] = useState(false);

  // Improvement / Weekend / Quiz review states
  const [focusedImprovementId, setFocusedImprovementId] = useState<number | null>(null);
  const [reviewAttemptId, setReviewAttemptId] = useState<number | null>(null);
  const [practicingMistakes, setPracticingMistakes] = useState(false);
  const [acceptingWeekendQuick, setAcceptingWeekendQuick] = useState(false);

  // AI Period Summary bar
  const [summaryPeriodType, setSummaryPeriodType] = useState<'daily' | 'weekly' | 'monthly' | 'long_term'>('weekly');
  const [aiSummaryText, setAiSummaryText] = useState<string | null>(null);
  const [loadingAiSummary, setLoadingAiSummary] = useState(false);

  // Notifications popover
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 280);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const loadOverview = useCallback(async () => {
    setLoadingOverview(true);
    setBannerError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('period', period);
      qs.set('trendPeriod', trendPeriod);
      if (period === 'custom') {
        qs.set('startDate', customStart);
        qs.set('endDate', customEnd);
      }
      if (debouncedSearch) qs.set('search', debouncedSearch);

      const res = await apiRequest<ReportsOverviewPayload>(`/api/reports/overview?${qs.toString()}`);
      setOverview(res);
    } catch (err) {
      setBannerError(getLocalizedError(err, lang));
    } finally {
      setLoadingOverview(false);
    }
  }, [period, trendPeriod, customStart, customEnd, debouncedSearch, lang]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const loadDaily = useCallback(async (dateStr: string) => {
    setLoadingDaily(true);
    try {
      const res = await apiRequest<DailyReportPayload>(`/api/reports/daily?date=${encodeURIComponent(dateStr)}`);
      setDailyData(res);
    } catch (err) {
      setDailyData(null);
      setBannerError(getLocalizedError(err, lang));
    } finally {
      setLoadingDaily(false);
    }
  }, [lang]);

  useEffect(() => {
    if (activeTab === 'daily') {
      void loadDaily(dailyDate);
    }
  }, [activeTab, dailyDate, loadDaily]);

  const loadSubjectAnalysis = useCallback(async (subjId: number) => {
    setLoadingSubject(true);
    try {
      const res = await apiRequest<SubjectAnalysisPayload>(`/api/reports/subjects/${subjId}/analysis`);
      setSubjectAnalysis(res);
    } catch (err) {
      setSubjectAnalysis(null);
      setBannerError(getLocalizedError(err, lang));
    } finally {
      setLoadingSubject(false);
    }
  }, [lang]);

  useEffect(() => {
    if (activeTab === 'subject' && selectedSubjectId) {
      void loadSubjectAnalysis(selectedSubjectId);
    }
  }, [activeTab, selectedSubjectId, loadSubjectAnalysis]);

  const handleGenerateAiSummary = async (pt: 'daily' | 'weekly' | 'monthly' | 'long_term') => {
    setSummaryPeriodType(pt);
    setLoadingAiSummary(true);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{ summary: string }>('/api/reports/ai-summary', {
        method: 'POST',
        body: JSON.stringify({ periodType: pt, language: lang }),
      });
      setAiSummaryText(res.summary);
      playSfx('aiReady');
    } catch (err) {
      playSfx('error');
      setBannerError(getLocalizedError(err, lang));
    } finally {
      setLoadingAiSummary(false);
    }
  };

  const handleExportMarkdown = () => {
    if (!overview) return;
    const lines: string[] = [];
    lines.push(`# SmartEdu Learning Report — ${snapshot.user.full_name}`);
    lines.push(`Period: ${isAr ? overview.periodBounds.labelAr : overview.periodBounds.labelEn}`);
    lines.push(`Generated: ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`);
    lines.push('');
    const studyHours = Math.round((overview.kpis.studyMinutes / 60) * 10) / 10;
    lines.push('## Key Metrics');
    lines.push(`- Total Study Time: ${studyHours} hrs (${overview.kpis.studyMinutes} min)`);
    lines.push(`- Completed Tasks: ${overview.kpis.completedTasks}/${overview.kpis.plannedTasks} (${overview.kpis.taskCompletionRate}%)`);
    lines.push(`- Quiz Average Score: ${overview.kpis.quizAverage}% (${overview.kpis.quizzesCompletedCount} quizzes)`);
    lines.push(`- Current Streak: ${snapshot.stats.currentStreak} days`);
    lines.push(`- Total XP: ${snapshot.stats.totalPoints}`);
    lines.push('');
    if (aiSummaryText) {
      lines.push('## AI Summary');
      lines.push(aiSummaryText);
      lines.push('');
    }
    if (overview.subjectPerformance.length > 0) {
      lines.push('## Subject Performance');
      for (const sm of overview.subjectPerformance) {
        const avgLabel = sm.quizAverage !== null ? `${sm.quizAverage}%` : 'N/A';
        lines.push(`- **${isAr ? sm.nameAr || sm.name : sm.name}**: ${sm.progressPercent}% progress | Avg Quiz ${avgLabel} | Tasks ${sm.tasksCompleted}/${sm.tasksTotal}`);
      }
      lines.push('');
    }
    if (overview.improvementAreas.length > 0) {
      lines.push('## Focus & Improvement Areas');
      for (const imp of overview.improvementAreas.slice(0, 8)) {
        lines.push(`- [${imp.status.toUpperCase()}] **${imp.concept_label}**: ${isAr ? imp.reason_ar : imp.reason_en}`);
      }
      lines.push('');
    }
    if (overview.weekendPlan.items.length > 0) {
      lines.push('## Suggested Weekend Plan');
      for (const wi of overview.weekendPlan.items) {
        lines.push(`- ${wi.scheduledDate} ${wi.startTime}-${wi.endTime} (${wi.durationMinutes} min): ${wi.title}`);
      }
      lines.push('');
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `smartedu-report-${period}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setBannerSuccess(isAr ? 'تم تنزيل ملخص التقرير بصيغة Markdown!' : 'Report summary downloaded (.md)!');
  };

  const handlePracticeMistakes = async (attemptId?: number) => {
    setPracticingMistakes(true);
    setBannerError(null);
    try {
      const res = await apiRequest<{ quizId: number }>('/api/quizzes/practice-mistakes', {
        method: 'POST',
        body: JSON.stringify({
          attemptId: attemptId || undefined,
          difficulty: 'medium',
          questionCount: 5,
          language: lang,
        }),
      });
      onBuddyEvent?.(
        'Generated targeted practice quiz from your real mistakes!',
        'جهّزنالك كويز تدريب مخصص على أخطائك السابقة!'
      );
      onOpenQuiz?.(res.quizId);
    } catch (err) {
      setBannerError(getLocalizedError(err, lang));
    } finally {
      setPracticingMistakes(false);
    }
  };

  const handlePracticeConcept = async (
    subjectId: number | null,
    conceptLabel: string,
    materialId?: number | null
  ) => {
    setPracticingMistakes(true);
    setBannerError(null);
    try {
      const res = await apiRequest<{ quizId: number }>('/api/quizzes/generate', {
        method: 'POST',
        body: JSON.stringify({
          sourceType: materialId ? 'material' : 'self_study',
          subjectId: subjectId || undefined,
          materialIds: materialId ? [materialId] : [],
          topicName: conceptLabel,
          difficulty: 'medium',
          questionCount: 5,
          language: lang,
          quizMode: 'practice',
          questionTypes: ['mcq', 'tf'],
        }),
      });
      onOpenQuiz?.(res.quizId);
    } catch (err) {
      setBannerError(getLocalizedError(err, lang));
    } finally {
      setPracticingMistakes(false);
    }
  };

  const handleAcceptWeekendQuick = async () => {
    if (!overview || overview.weekendPlan.items.length === 0) return;
    setAcceptingWeekendQuick(true);
    setBannerError(null);
    setBannerSuccess(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        createdCount: number;
        snapshot?: DashboardSnapshot;
        messageAr: string;
        messageEn: string;
      }>('/api/reports/weekend-plan/accept', {
        method: 'POST',
        body: JSON.stringify({ items: overview.weekendPlan.items }),
      });
      if (res.snapshot) onRefreshSnapshot?.(res.snapshot);
      const msg = isAr ? res.messageAr : res.messageEn;
      setBannerSuccess(msg);
      onBuddyEvent?.(res.messageEn, res.messageAr);
      await loadOverview();
    } catch (err) {
      setBannerError(getLocalizedError(err, lang));
    } finally {
      setAcceptingWeekendQuick(false);
    }
  };

  const handleSelectSubjectFromOverview = (subjId: number) => {
    setSelectedSubjectId(subjId);
    setActiveTab('subject');
  };

  const handleSelectImprovementFromOverview = (item: ImprovementAreaItem) => {
    setFocusedImprovementId(item.id);
    setActiveTab('improvement');
  };

  const firstName = snapshot.user.full_name.split(' ')[0] || snapshot.user.full_name;
  const heroMessage =
    overview && overview.kpis.completedTasks > 0
      ? isAr
        ? {
            title: `أحسنت يا ${firstName}!`,
            sub: `أنجزت ${overview.kpis.completedTasks} مهمة في ${overview.periodBounds.labelAr} — استمر بنفس القوة.`,
          }
        : {
            title: `Great work, ${firstName}!`,
            sub: `You completed ${overview.kpis.completedTasks} tasks (${overview.periodBounds.labelEn}).`,
          }
      : isAr
        ? {
            title: `مرحبًا يا ${firstName}!`,
            sub: 'هنا بتشوف تقدمك الحقيقي ونقاط التحسين وخطة الويك إند بوضوح.',
          }
        : {
            title: `Welcome, ${firstName}!`,
            sub: 'Track your real study sessions, diagnosis, and weekend improvement plan.',
          };

  const tabs: Array<{ id: ReportsTab; labelAr: string; labelEn: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', labelAr: 'نظرة عامة', labelEn: 'Overview', icon: BarChart3 },
    { id: 'daily', labelAr: 'التقرير اليومي', labelEn: 'Daily Report', icon: Calendar },
    { id: 'analytics', labelAr: 'تحليلات المذاكرة والكويزات', labelEn: 'Study & Quiz Analytics', icon: TrendingUp },
    { id: 'subject', labelAr: 'تحليل المواد والتشخيص', labelEn: 'Subject Diagnosis', icon: BookOpen },
    { id: 'improvement', labelAr: 'نقاط التحسين وخطة الويك إند', labelEn: 'Improvement & Weekend Plan', icon: Target },
    { id: 'timeline', labelAr: 'السجل والإنجازات', labelEn: 'Timeline & Badges', icon: History },
  ];

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen w-full relative overflow-hidden bg-gradient-to-br from-[#0B0A2B] via-[#17124A] to-[#0D0C33] text-white print-surface-reset"
    >
      {/* Subtle cosmic starfield + nebula atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 no-print"
        style={{
          backgroundImage:
            'radial-gradient(1.5px 1.5px at 14% 12%, rgba(255,255,255,0.65), transparent), radial-gradient(1.2px 1.2px at 42% 8%, rgba(196,181,253,0.7), transparent), radial-gradient(1.5px 1.5px at 78% 15%, rgba(253,224,71,0.55), transparent), radial-gradient(1px 1px at 88% 48%, rgba(56,189,248,0.6), transparent), radial-gradient(280px 180px at 78% 12%, rgba(139,92,246,0.22), transparent), radial-gradient(300px 220px at 18% 72%, rgba(59,130,246,0.16), transparent)',
        }}
      />

      <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 py-4 space-y-4">
        {/* Clean Print-Only Official Summary Header */}
        <div className="hidden print:block border-b-2 border-slate-300 pb-4 mb-4 text-slate-900">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-black text-slate-900">
                {isAr ? 'تقرير التقدم الدراسي · SmartEdu' : 'SmartEdu Academic Progress Report'}
              </h1>
              <p className="text-sm text-slate-600 mt-0.5">
                {isAr ? 'الطالب:' : 'Student:'} {snapshot.user.full_name} ·{' '}
                {isAr ? 'التاريخ:' : 'Date:'} {new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}
              </p>
            </div>
            <div className="text-end text-sm font-bold text-slate-800 tabular-nums">
              <div>{isAr ? `النقاط: ${snapshot.stats.totalPoints} XP` : `Total XP: ${snapshot.stats.totalPoints}`}</div>
              <div>{isAr ? `السلسلة: ${snapshot.stats.currentStreak} يوم` : `Streak: ${snapshot.stats.currentStreak} days`}</div>
            </div>
          </div>
        </div>

        {/* TOP COSMIC HEADER BAR */}
        <header className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 no-print">
          {/* Right/Start Block: Title + Mobile Menu + User */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              {onOpenMobileMenu && (
                <button
                  type="button"
                  onClick={onOpenMobileMenu}
                  className="sm:hidden p-2 rounded-xl bg-white/10 text-white cursor-pointer"
                  aria-label="Open menu"
                >
                  <Menu className="w-5 h-5" />
                </button>
              )}
              <div>
                <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight flex items-center gap-2">
                  <FileBarChart2 className="w-6 h-6 text-purple-300" />
                  <span>{isAr ? 'تقاريري' : 'My Reports'}</span>
                </h1>
                <p className="text-xs text-indigo-200/80">
                  {isAr ? 'تابع تقدمك واكتشف نقاط التحسين وخطتك الذكية' : 'Track your progress, AI diagnosis & weekend plan'}
                </p>
              </div>
            </div>

            {/* Mobile quick actions */}
            <div className="flex xl:hidden items-center gap-2">
              {onToggleLang && (
                <button
                  type="button"
                  onClick={onToggleLang}
                  className="p-2 rounded-xl bg-white/10 hover:bg-white/15 text-indigo-100 cursor-pointer"
                >
                  <Globe className="w-4 h-4" />
                </button>
              )}
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-purple-500 to-indigo-600 border border-white/30 flex items-center justify-center text-xs font-black">
                {snapshot.user.full_name.slice(0, 1).toUpperCase()}
              </div>
            </div>
          </div>

          {/* Center Hero Banner (Star Pill + Student Artwork) matching reference */}
          <div className="rounded-2xl bg-gradient-to-r from-[#241B63]/90 via-[#31227A]/80 to-[#1A164B]/90 border border-purple-400/30 px-4 py-2 flex items-center justify-between gap-4 shadow-[0_0_28px_rgba(139,92,246,0.28)]">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-amber-400/20 border border-amber-300/40 flex items-center justify-center shrink-0 shadow-[0_0_16px_rgba(251,191,36,0.45)]">
                <Sparkles className="w-5 h-5 text-amber-300" />
              </div>
              <div>
                <div className="text-sm font-black text-white">{heroMessage.title}</div>
                <div className="text-[11.5px] text-indigo-100/85">{heroMessage.sub}</div>
              </div>
            </div>
            <ReportsHeroIllustration className="hidden sm:block w-36 h-20 shrink-0 -my-2" />
          </div>

          {/* Controls: Search + Period Selector + Bell + Avatar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 sm:flex-initial min-w-[200px]">
              <Search className="w-4 h-4 text-indigo-300 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isAr ? 'ابحث عن أي درس أو مادة...' : 'Search subject or concept...'}
                className="w-full ps-9 pe-3 py-2 rounded-full bg-[#171647]/90 border border-indigo-400/30 text-xs text-white placeholder:text-indigo-300/60 focus:outline-none focus:border-purple-400"
              />
            </div>

            <select
              value={period}
              onChange={(e) => setPeriod(e.target.value as ReportPeriodType)}
              className="px-3 py-2 rounded-full bg-[#1D1A55] border border-purple-400/35 text-xs font-bold text-white cursor-pointer"
            >
              <option value="today">{isAr ? 'اليوم' : 'Today'}</option>
              <option value="week">{isAr ? 'هذا الأسبوع' : 'This Week'}</option>
              <option value="month">{isAr ? 'هذا الشهر' : 'This Month'}</option>
              <option value="3m">{isAr ? 'آخر 3 أشهر' : 'Last 3 Months'}</option>
              <option value="6m">{isAr ? 'آخر 6 أشهر' : 'Last 6 Months'}</option>
              <option value="year">{isAr ? 'هذه السنة' : 'This Year'}</option>
              <option value="all">{isAr ? 'كل الوقت' : 'All Time'}</option>
              <option value="custom">{isAr ? 'فترة مخصصة' : 'Custom Range'}</option>
            </select>

            {period === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                  className="px-2 py-1.5 rounded-xl bg-[#1D1A55] border border-indigo-400/35 text-[11px] text-white"
                />
                <span className="text-indigo-300 text-xs">→</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                  className="px-2 py-1.5 rounded-xl bg-[#1D1A55] border border-indigo-400/35 text-[11px] text-white"
                />
              </div>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-white/10 hover:bg-white/20 border border-cyan-300/35 text-xs font-bold text-cyan-100 cursor-pointer whitespace-nowrap"
              title={isAr ? 'طباعة أو حفظ التقرير PDF' : 'Print or Save Report as PDF'}
            >
              <Printer className="w-3.5 h-3.5 text-cyan-300" />
              <span>{isAr ? 'طباعة / PDF' : 'Print / PDF'}</span>
            </button>

            <div className="hidden xl:flex items-center gap-2">
              <SoundControlsPill lang={lang} />
              {onToggleLang && (
                <button
                  type="button"
                  onClick={onToggleLang}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
                  title={isAr ? 'تغيير اللغة' : 'Switch language'}
                >
                  <Globe className="w-4 h-4" />
                </button>
              )}

              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  className="relative p-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
                  aria-label="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {snapshot.unreadNotifications > 0 && (
                    <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {snapshot.unreadNotifications}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <div className="absolute end-0 mt-2 w-72 rounded-2xl bg-[#1C1852] border border-purple-400/35 shadow-2xl p-3 z-40 space-y-2">
                    <div className="text-xs font-extrabold text-white">
                      {isAr ? 'أحدث الإشعارات' : 'Notifications'}
                    </div>
                    {snapshot.notifications.length === 0 ? (
                      <p className="text-[11px] text-indigo-300">{isAr ? 'لا توجد إشعارات جديدة.' : 'No notifications.'}</p>
                    ) : (
                      snapshot.notifications.slice(0, 4).map((n) => (
                        <div key={n.id} className="rounded-xl bg-white/5 p-2 text-[11px]">
                          <div className="font-bold text-white">{isAr ? n.title_ar : n.title_en}</div>
                          <div className="text-indigo-200/80 mt-0.5">{isAr ? n.message_ar : n.message_en}</div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-white/10 border border-white/15">
                <div className="w-7 h-7 rounded-full bg-gradient-to-br from-purple-500 to-indigo-600 flex items-center justify-center text-xs font-black">
                  {snapshot.user.full_name.slice(0, 1).toUpperCase()}
                </div>
                <div className="text-start leading-tight">
                  <div className="text-[11.5px] font-bold text-white">{snapshot.user.full_name}</div>
                  <div className="text-[9.5px] text-indigo-200/75">{isAr ? 'الطالب' : 'Student'}</div>
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* SUB-NAVIGATION TABS + ON-DEMAND AI PERIOD SUMMARY TRIGGER */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav className="flex items-center gap-1.5 overflow-x-auto lg:flex-wrap lg:overflow-visible pb-1">
            {tabs.map((tb) => {
              const Icon = tb.icon;
              const active = activeTab === tb.id;
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setActiveTab(tb.id)}
                  className={`px-3.5 py-2 rounded-full text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-all border ${
                    active
                      ? 'bg-gradient-to-r from-[#A855F7] to-[#6366F1] border-white/50 text-white shadow-[0_0_18px_rgba(168,85,247,0.65)]'
                      : 'bg-[#171647]/80 border-indigo-400/20 text-indigo-200 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{isAr ? tb.labelAr : tb.labelEn}</span>
                </button>
              );
            })}
          </nav>

          {/* Compact AI Report Summary Bar Trigger + Export */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'daily', ar: 'ملخص اليوم', en: 'Daily AI' },
                { id: 'weekly', ar: 'الأسبوعي', en: 'Weekly AI' },
                { id: 'monthly', ar: 'الشهري', en: 'Monthly AI' },
                { id: 'long_term', ar: 'طويل المدى', en: 'Long-Term AI' },
              ] as const
            ).map((sp) => (
              <button
                key={sp.id}
                type="button"
                disabled={loadingAiSummary}
                onClick={() => handleGenerateAiSummary(sp.id)}
                className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer flex items-center gap-1 transition-all ${
                  aiSummaryText && summaryPeriodType === sp.id
                    ? 'bg-cyan-500/25 border-cyan-300/60 text-cyan-100'
                    : 'bg-white/5 border-indigo-400/25 text-indigo-200 hover:bg-white/10'
                }`}
              >
                <Sparkles className="w-3 h-3 text-cyan-300" />
                <span>{isAr ? sp.ar : sp.en}</span>
              </button>
            ))}

            {overview && (
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="px-2.5 py-1.5 rounded-full text-[11px] font-bold border border-emerald-400/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 cursor-pointer flex items-center gap-1 transition-all"
                title={isAr ? 'تصدير ملخص التقرير' : 'Export Markdown summary'}
              >
                <Download className="w-3 h-3 text-emerald-300" />
                <span>{isAr ? 'تصدير .md' : 'Export .md'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Status / Feedback Banners */}
        {aiSummaryText && (
          <div className="rounded-2xl bg-gradient-to-r from-[#1E1A5A]/95 to-[#162152]/95 border border-cyan-400/40 px-4 py-3 flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Sparkles className="w-4.5 h-4.5 text-cyan-300 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-[13px] text-indigo-50 leading-relaxed">{aiSummaryText}</div>
            </div>
            <button
              type="button"
              onClick={() => setAiSummaryText(null)}
              className="text-xs text-indigo-300 hover:text-white cursor-pointer shrink-0"
            >
              ✕
            </button>
          </div>
        )}

        {bannerSuccess && (
          <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/45 px-4 py-2.5 text-xs font-bold text-emerald-100 flex items-center justify-between">
            <span>✓ {bannerSuccess}</span>
            <button type="button" onClick={() => setBannerSuccess(null)} className="cursor-pointer">
              ✕
            </button>
          </div>
        )}

        {bannerError && (
          <div className="rounded-xl bg-rose-500/20 border border-rose-400/45 px-4 py-2.5 text-xs font-bold text-rose-100 flex items-center justify-between">
            <span>⚠ {bannerError}</span>
            <button type="button" onClick={() => setBannerError(null)} className="cursor-pointer">
              ✕
            </button>
          </div>
        )}

        {/* MAIN CONTENT BODY */}
        {loadingOverview && !overview ? (
          <div className="rounded-3xl bg-[#161542]/80 border border-indigo-400/25 p-16 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-8 h-8 animate-spin text-purple-300" />
            <span className="text-sm font-bold text-indigo-100">
              {isAr ? 'جاري تحليل تقاريرك التعليمية...' : 'Analyzing your SmartEdu learning records...'}
            </span>
          </div>
        ) : overview ? (
          <>
            {activeTab === 'overview' && snapshot.profile.system_code === 'applied_tech' && (
              <AtsTrainingReportCard isAr={lang === 'ar'} />
            )}

            {activeTab === 'overview' && (
              <OverviewDashboardGrid
                lang={lang}
                snapshot={snapshot}
                overview={overview}
                trendPeriod={trendPeriod}
                onChangeTrendPeriod={setTrendPeriod}
                onSelectSubject={handleSelectSubjectFromOverview}
                onSelectImprovement={handleSelectImprovementFromOverview}
                onAcceptWeekendPlanQuick={handleAcceptWeekendQuick}
                acceptingWeekend={acceptingWeekendQuick}
                onOpenWeekendBuilder={() => setActiveTab('improvement')}
                onOpenInsightsDetails={() => {
                  const target = overview.aiKeyInsight.target;
                  if (target.improvementId) {
                    setFocusedImprovementId(target.improvementId);
                    setActiveTab('improvement');
                  } else if (target.subjectId) {
                    setSelectedSubjectId(target.subjectId);
                    setActiveTab('subject');
                  } else {
                    setActiveTab('analytics');
                  }
                }}
                onOpenAchievementsTab={() => setActiveTab('timeline')}
              />
            )}

            {activeTab === 'daily' && (
              <DailyLearningReportPanel
                lang={lang}
                daily={dailyData}
                loading={loadingDaily}
                selectedDate={dailyDate}
                onChangeDate={setDailyDate}
                onOpenMaterial={(matId, page) => onOpenMaterial?.(matId, page)}
                onOpenQuizAttempt={(attemptId) => setReviewAttemptId(attemptId)}
              />
            )}

            {activeTab === 'analytics' && (
              <StudyAndQuizAnalyticsPanel
                lang={lang}
                overview={overview}
                practicingMistakes={practicingMistakes}
                onPracticeMistakes={handlePracticeMistakes}
                onReviewAttempt={(attId) => setReviewAttemptId(attId)}
              />
            )}

            {activeTab === 'subject' && (
              <SubjectAnalysisPanel
                lang={lang}
                subjects={snapshot.subjects}
                selectedSubjectId={selectedSubjectId}
                analysis={subjectAnalysis}
                loading={loadingSubject}
                onSelectSubject={(id) => setSelectedSubjectId(id)}
                onOpenMaterial={(matId, page) => onOpenMaterial?.(matId, page)}
                onOpenQuizAttempt={(attId) => setReviewAttemptId(attId)}
                onQuickAiPrompt={(prompt, matId) => onQuickAiPrompt?.(prompt, matId)}
                onPracticeConcept={handlePracticeConcept}
              />
            )}

            {activeTab === 'improvement' && (
              <ImprovementAndWeekendPanel
                lang={lang}
                overview={overview}
                focusedImprovementId={focusedImprovementId}
                onRefreshOverview={loadOverview}
                onOpenMaterial={(matId, page) => onOpenMaterial?.(matId, page)}
                onStudyWeakTopics={(bridge) => onStudyWeakTopics?.(bridge)}
                onPracticeConcept={handlePracticeConcept}
                onWeekendPlanAccepted={(msg) => {
                  setBannerSuccess(msg);
                  onBuddyEvent?.(msg, msg);
                }}
              />
            )}

            {activeTab === 'timeline' && (
              <TimelineAndAchievementsPanel
                lang={lang}
                overview={overview}
                subjects={snapshot.subjects}
                onOpenMaterial={(matId, page) => onOpenMaterial?.(matId, page)}
                onOpenQuizAttempt={(attId) => setReviewAttemptId(attId)}
              />
            )}
          </>
        ) : null}
      </div>

      {/* Full Quiz Attempt Question-by-Question Review Modal */}
      <QuizAttemptReviewModal
        lang={lang}
        attemptId={reviewAttemptId}
        onClose={() => setReviewAttemptId(null)}
        onOpenMaterial={(matId, page) => onOpenMaterial?.(matId, page)}
        onPracticeMistakes={(attId) => {
          setReviewAttemptId(null);
          void handlePracticeMistakes(attId);
        }}
      />
    </div>
  );
};
