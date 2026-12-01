import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  Filter,
  FolderOpen,
  Globe,
  History,
  Loader2,
  Menu,
  Play,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Star,
  Target,
  Trophy,
  XCircle,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import aiRobotScholar from '../assets/images/ai_robot_scholar_1794604338351.jpg';
import {
  AiWeakTopicBridge,
  DashboardSnapshot,
  Language,
  NavSection,
  QuizzesOverviewPayload,
  QuizSourceKind,
  QuizSummaryItem,
} from '../types';
import { QuizCreatorModal } from './quizzes/QuizCreatorModal';
import { QuizRunnerWorkspace } from './quizzes/QuizRunnerWorkspace';
import { QuizResultsView } from './quizzes/QuizResultsView';
import { MistakeNotebookPanel } from './quizzes/MistakeNotebookPanel';
import { SoundControlsPill } from './SoundControlsPill';

interface QuizzesViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  initialQuizId?: number | null;
  initialAttemptId?: number | null;
  onClearInitial: () => void;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (en: string, ar: string) => void;
  onOpenMaterial: (materialId: number, page?: number) => void;
  onStudyWeakTopics: (bridge: AiWeakTopicBridge) => void;
}

function formatDurationClock(sec?: number | null) {
  const s = Math.max(0, Math.round(sec || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function MiniScoreRing({ percentage, size = 46 }: { percentage: number; size?: number }) {
  const pct = Math.max(0, Math.min(100, Math.round(percentage)));
  const stroke = 4.5;
  const r = (size - stroke * 2) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;
  const ringColor = pct >= 80 ? '#10B981' : pct >= 60 ? '#FBBF24' : '#38BDF8';

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg className="w-full h-full -rotate-90" viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.12)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={ringColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          fill="none"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[11px] font-extrabold text-white tabular-nums">
        {pct}%
      </span>
    </div>
  );
}

export const QuizzesView: React.FC<QuizzesViewProps> = ({
  lang,
  snapshot,
  initialQuizId,
  initialAttemptId,
  onClearInitial,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onRefreshSnapshot,
  onBuddyEvent,
  onOpenMaterial,
  onStudyWeakTopics,
}) => {
  const isAr = lang === 'ar';

  const [overview, setOverview] = useState<QuizzesOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Active subview state
  const [viewMode, setViewMode] = useState<'dashboard' | 'history' | 'mistakes' | 'runner' | 'results'>('dashboard');
  const [activeQuizId, setActiveQuizId] = useState<number | null>(null);
  const [activeAttemptId, setActiveAttemptId] = useState<number | null>(null);

  // Creator modal mode
  const [creatorMode, setCreatorMode] = useState<Exclude<QuizSourceKind, 'ai_session' | 'mistakes_practice'> | null>(
    null
  );

  // Search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [difficultyFilter, setDifficultyFilter] = useState<string>('all');

  const [practicingMistakes, setPracticingMistakes] = useState(false);

  // Notifications dropdown
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  const loadOverview = useCallback(async () => {
    setError(null);
    try {
      const data = await apiRequest<QuizzesOverviewPayload>('/api/quizzes/overview');
      setOverview(data);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Handle cross-module deep links (from AI Assistant, My Materials, Dashboard, Study Plan)
  useEffect(() => {
    if (initialQuizId) {
      setActiveQuizId(initialQuizId);
      setViewMode('runner');
      onClearInitial();
    } else if (initialAttemptId) {
      setActiveAttemptId(initialAttemptId);
      setViewMode('results');
      onClearInitial();
    }
  }, [initialQuizId, initialAttemptId, onClearInitial]);

  const handleMarkNotificationsRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      const snap = await apiRequest<DashboardSnapshot>('/api/dashboard');
      onRefreshSnapshot(snap);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handlePracticeMyMistakes = async (targetAttemptId?: number) => {
    if (practicingMistakes) return;
    setPracticingMistakes(true);
    setError(null);
    try {
      const res = await apiRequest<{ quizId: number }>('/api/quizzes/practice-mistakes', {
        method: 'POST',
        body: JSON.stringify({
          attemptId: targetAttemptId || null,
          language: lang,
        }),
      });
      await loadOverview();
      setActiveQuizId(res.quizId);
      setViewMode('runner');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setPracticingMistakes(false);
    }
  };

  const formatSourceTag = (sourceType: string) => {
    switch (sourceType) {
      case 'ai_session':
        return isAr ? 'المساعد الذكي' : 'AI Assistant';
      case 'material':
        return isAr ? 'موادي الدراسية' : 'My Materials';
      case 'self_study':
        return isAr ? 'مذاكرة ذاتية' : 'Self-Study';
      case 'mistakes_practice':
        return isAr ? 'تدريب أخطاء' : 'Mistakes Practice';
      case 'ai_curriculum':
        return isAr ? 'منهج ذكي' : 'AI Curriculum';
      default:
        return sourceType || 'Quiz';
    }
  };

  const firstName = snapshot.user.full_name.split(' ')[0] || snapshot.user.full_name;
  const quizzesList = overview?.quizzes || [];
  const readyFromAi = overview?.readyFromAi || [];
  const latestAttempt = overview?.latestAttempt || null;

  const filteredQuizzes = quizzesList.filter((q) => {
    const matchesSearch =
      !searchQuery.trim() ||
      q.title.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      q.topic_name.toLowerCase().includes(searchQuery.trim().toLowerCase()) ||
      (q.subject_name_ar || q.subject_name || '').toLowerCase().includes(searchQuery.trim().toLowerCase());
    const matchesSource = sourceFilter === 'all' || q.source_type === sourceFilter;
    const matchesSubject = subjectFilter === 'all' || String(q.subject_id || '') === subjectFilter;
    const matchesDiff = difficultyFilter === 'all' || q.difficulty === difficultyFilter;
    return matchesSearch && matchesSource && matchesSubject && matchesDiff;
  });

  // Large ring calculations for Latest Score panel
  const latestPct = latestAttempt ? Math.round(latestAttempt.percentage || 0) : 0;
  const bigR = 52;
  const bigCirc = 2 * Math.PI * bigR;
  const bigOffset = bigCirc - (latestPct / 100) * bigCirc;
  const latestVerdict =
    latestPct >= 85
      ? isAr
        ? 'ممتاز!'
        : 'Excellent!'
      : latestPct >= 65
        ? isAr
          ? 'جيد جداً!'
          : 'Great!'
        : isAr
          ? 'استمر!'
          : 'Keep Going!';

  return (
    <div
      className="min-h-screen w-full text-white relative overflow-x-hidden"
      style={{
        background:
          'radial-gradient(960px 440px at 80% 10%, rgba(124, 58, 237, 0.30), transparent), radial-gradient(660px 440px at 14% 78%, rgba(56, 189, 248, 0.14), transparent), linear-gradient(155deg, #0D0A2B 0%, #191348 48%, #100C33 100%)',
      }}
    >
      {/* Subtle cosmic starlight dots */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-75"
        style={{
          backgroundImage:
            'radial-gradient(1.5px 1.5px at 12% 18%, rgba(255,255,255,0.7), transparent), radial-gradient(1.5px 1.5px at 44% 8%, rgba(196,181,253,0.75), transparent), radial-gradient(1.5px 1.5px at 88% 24%, rgba(253,224,71,0.65), transparent), radial-gradient(1px 1px at 66% 62%, rgba(255,255,255,0.55), transparent), radial-gradient(1.5px 1.5px at 28% 82%, rgba(56,189,248,0.55), transparent)',
        }}
      />

      <div className="relative z-10 max-w-[1400px] mx-auto px-3.5 sm:px-6 py-4 space-y-5">
        {/* TOP SEARCH + UTILITY BAR matching image_18b4920d.png */}
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-1 min-w-[240px] max-w-xl">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 rounded-xl bg-white/10 text-white cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative flex-1">
              <Search className="w-4 h-4 text-indigo-300/75 absolute start-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (e.target.value.trim() && viewMode === 'dashboard') {
                    setViewMode('history');
                  }
                }}
                placeholder={isAr ? 'ابحث في الكويزات أو المواضيع أو المواد...' : 'Search anything...'}
                className="w-full ps-10 pe-4 py-2 rounded-full bg-[#1C1650]/85 border border-violet-300/20 text-xs sm:text-sm text-white placeholder:text-indigo-200/55 focus:outline-none focus:border-violet-400"
              />
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleLang}
              className="px-3 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-indigo-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>

            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                className="relative p-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
                aria-label={isAr ? 'الإشعارات' : 'Notifications'}
              >
                <Bell className="w-4 h-4" />
                {snapshot.unreadNotifications > 0 && (
                  <span className="absolute -top-0.5 -end-0.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                    {snapshot.unreadNotifications}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute end-0 mt-2 w-[calc(100vw-2rem)] max-w-sm sm:w-80 rounded-2xl bg-[#1A1447] border border-violet-300/25 shadow-2xl p-3.5 z-50 space-y-2.5">
                  <div className="flex items-center justify-between text-xs font-bold border-b border-white/10 pb-2">
                    <span>{isAr ? 'الإشعارات' : 'Notifications'}</span>
                    <button type="button" onClick={handleMarkNotificationsRead} className="text-violet-300 hover:underline cursor-pointer">
                      {isAr ? 'تحديد الكل كمقروء' : 'Mark all read'}
                    </button>
                  </div>
                  <div className="max-h-60 overflow-y-auto space-y-2">
                    {snapshot.notifications.length === 0 ? (
                      <div className="text-xs text-indigo-200/70 py-3 text-center">
                        {isAr ? 'مفيش إشعارات جديدة.' : 'No notifications.'}
                      </div>
                    ) : (
                      snapshot.notifications.slice(0, 6).map((n) => (
                        <div key={n.id} className="p-2.5 rounded-xl bg-white/5 text-xs space-y-0.5">
                          <div className="font-bold text-white">{isAr ? n.title_ar : n.title_en}</div>
                          <div className="text-[11px] text-indigo-200/80">{isAr ? n.message_ar : n.message_en}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <SoundControlsPill lang={lang} />

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="p-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
              aria-label={isAr ? 'الإعدادات' : 'Settings'}
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="w-9 h-9 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#4338CA] text-white text-sm font-extrabold flex items-center justify-center ring-2 ring-white/40 cursor-pointer"
              title={snapshot.user.full_name}
            >
              {firstName.slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>

        {/* AI Quiz Service Notice when unconfigured */}
        {overview && !overview.aiConfigured && (
          <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-300/30 text-xs text-amber-100 flex items-center gap-2.5">
            <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              {isAr
                ? 'توليد اختبارات جديدة بالذكاء الاصطناعي غير متاح حالياً على الخادم. يمكنك مراجعة اختباراتك ونتائجك السابقة وحل اختبارات الأخطاء بشكل طبيعي.'
                : 'AI quiz generation is currently unavailable on the server. You can review your past quizzes, scores, and saved mistake-practice sets normally.'}
            </span>
          </div>
        )}

        {/* Ready-made quizzes that need no AI and no uploaded files */}
        <button
          type="button"
          onClick={() => onNavigate('study-hub')}
          className="w-full text-start p-4 rounded-2xl bg-gradient-to-r from-emerald-500/15 to-cyan-500/15 border border-emerald-300/30 hover:border-emerald-300/60 cursor-pointer flex items-center justify-between gap-3"
        >
          <div>
            <div className="text-sm font-extrabold text-white">{isAr ? 'اختبارات جاهزة تحلها حالاً' : 'Ready-made quizzes you can take now'}</div>
            <div className="text-xs text-emerald-100/85 mt-0.5">
              {isAr ? 'أسئلة جاهزة ومصححة بدون ذكاء اصطناعي وبدون ما ترفع ملفات: افتح «مركز المذاكرة» ثم «التحديات».' : 'Pre-written, auto-graded questions: open Study Hub, then Challenges.'}
            </div>
          </div>
          <Play className="w-5 h-5 text-emerald-300 shrink-0 fill-emerald-300" />
        </button>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={async () => {
                setError(null);
                await apiRequest('/api/ai/retry-reset', { method: 'POST' }).catch(() => {});
                await loadOverview();
              }}
              className="px-3 py-1 rounded-lg bg-rose-500/30 hover:bg-rose-500/45 text-white font-bold cursor-pointer"
            >
              {isAr ? 'إعادة المحاولة' : 'Retry'}
            </button>
          </div>
        )}

        {/* ================================================================= */}
        {/* SUB-VIEWS: QUIZ RUNNER / DETAILED RESULTS / HISTORY / MISTAKES    */}
        {/* ================================================================= */}
        {viewMode !== 'runner' && viewMode !== 'results' && (
          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-[#16113D]/90 border border-violet-300/20 w-full sm:w-fit overflow-x-auto lg:flex-wrap lg:overflow-visible no-scrollbar">
            <button
              type="button"
              onClick={() => setViewMode('dashboard')}
              className={`flex-1 sm:flex-initial px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                viewMode === 'dashboard'
                  ? 'bg-gradient-to-r from-[#7C3AED] to-[#6366F1] text-white shadow'
                  : 'text-indigo-200 hover:text-white'
              }`}
            >
              {isAr ? 'لوحة الاختبارات' : 'Quizzes Hub'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('history')}
              className={`flex-1 sm:flex-initial px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                viewMode === 'history'
                  ? 'bg-gradient-to-r from-[#7C3AED] to-[#6366F1] text-white shadow'
                  : 'text-indigo-200 hover:text-white'
              }`}
            >
              {isAr ? 'سجل الاختبارات' : 'My History'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('mistakes')}
              className={`flex-1 sm:flex-initial px-3.5 py-2 min-h-[38px] rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5 ${
                viewMode === 'mistakes'
                  ? 'bg-gradient-to-r from-[#F59E0B] to-[#EA580C] text-white shadow'
                  : 'text-amber-200 hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>{isAr ? 'دفتر الأخطاء الذكي' : 'Mistake Notebook'}</span>
            </button>
          </div>
        )}

        {viewMode === 'runner' && activeQuizId ? (
          <QuizRunnerWorkspace
            lang={lang}
            quizId={activeQuizId}
            onBack={() => {
              setViewMode('dashboard');
              setActiveQuizId(null);
              loadOverview();
            }}
            onSubmitted={(attemptId, snap, bEn, bAr) => {
              onRefreshSnapshot(snap);
              if (bEn && bAr) onBuddyEvent(bEn, bAr);
              loadOverview();
              setActiveAttemptId(attemptId);
              setViewMode('results');
            }}
            onOpenMaterial={(matId, page) => onOpenMaterial(matId, page)}
          />
        ) : viewMode === 'results' && activeAttemptId ? (
          <QuizResultsView
            lang={lang}
            attemptId={activeAttemptId}
            onBack={() => {
              setViewMode('dashboard');
              setActiveAttemptId(null);
              loadOverview();
            }}
            onRetakeQuiz={(qId) => {
              setActiveQuizId(qId);
              setViewMode('runner');
            }}
            onOpenCreatedQuiz={(qId) => {
              loadOverview();
              setActiveQuizId(qId);
              setViewMode('runner');
            }}
            onOpenMaterial={(matId, page) => onOpenMaterial(matId, page)}
            onStudyWeakTopics={(bridge) => onStudyWeakTopics(bridge)}
            onNavigate={onNavigate}
            onRefreshSnapshot={onRefreshSnapshot}
          />
        ) : viewMode === 'mistakes' ? (
          <MistakeNotebookPanel
            lang={lang}
            subjects={snapshot.subjects}
            onRefreshSnapshot={onRefreshSnapshot}
            onBuddyEvent={onBuddyEvent}
            onPracticeAllMistakes={() => handlePracticeMyMistakes()}
            practicingMistakes={practicingMistakes}
          />
        ) : loading && !overview ? (
          <div className="py-20 flex items-center justify-center gap-2 text-sm text-indigo-200">
            <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
            <span>{isAr ? 'بنجهز مركز الاختبارات الذكية...' : 'Loading your Quizzes hub...'}</span>
          </div>
        ) : viewMode === 'history' ? (
          /* FULL PREVIOUS QUIZZES & FILTERABLE HISTORY VIEW */
          <div className="space-y-5">
            <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-5 sm:p-6 shadow-xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setViewMode('dashboard')}
                    className="p-2 rounded-xl bg-white/10 hover:bg-white/15 text-indigo-100 cursor-pointer"
                  >
                    {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
                  </button>
                  <div>
                    <h2 className="font-display text-xl font-extrabold text-white">
                      {isAr ? 'كويزاتي السابقة' : 'My Previous Quizzes'}
                    </h2>
                    <p className="text-xs text-indigo-200/80">
                      {isAr
                        ? 'راجع إجاباتك، أعد أي كويز، أو اتدرب على أخطائك بأسئلة جديدة.'
                        : 'Review past attempts, retake any quiz, or generate targeted mistake practice.'}
                    </p>
                  </div>
                </div>

                {(overview?.stats?.missedQuestionsCount || 0) > 0 && (
                  <button
                    type="button"
                    disabled={practicingMistakes}
                    onClick={() => handlePracticeMyMistakes()}
                    className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {practicingMistakes ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4" />}
                    <span>{isAr ? 'تدريب على كل أخطائي' : 'Practice My Mistakes'}</span>
                  </button>
                )}
              </div>

              {/* Filters */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/10 text-xs">
                <div className="flex items-center gap-2">
                  <Filter className="w-4 h-4 text-violet-300 shrink-0" />
                  <select
                    value={sourceFilter}
                    onChange={(e) => setSourceFilter(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0D0A26] border border-white/15 text-white"
                  >
                    <option value="all">{isAr ? 'كل المصادر' : 'All Sources'}</option>
                    <option value="ai_session">{isAr ? 'جاهز من المساعد الذكي' : 'Ready From AI Assistant'}</option>
                    <option value="ai_curriculum">{isAr ? 'توليد ذكي للمنهج' : 'AI Curriculum'}</option>
                    <option value="material">My Materials</option>
                    <option value="self_study">{isAr ? 'كويز مذاكرة ذاتية' : 'Self-Study Quiz'}</option>
                    <option value="mistakes_practice">{isAr ? 'تدريب على أخطائي' : 'Practice My Mistakes'}</option>
                  </select>
                </div>

                <select
                  value={subjectFilter}
                  onChange={(e) => setSubjectFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0D0A26] border border-white/15 text-white"
                >
                  <option value="all">{isAr ? 'كل المواد' : 'All Subjects'}</option>
                  {(overview?.subjects || []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {isAr ? s.name_ar || s.name : s.name}
                    </option>
                  ))}
                </select>

                <select
                  value={difficultyFilter}
                  onChange={(e) => setDifficultyFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#0D0A26] border border-white/15 text-white"
                >
                  <option value="all">{isAr ? 'كل المستويات' : 'All Difficulties'}</option>
                  <option value="easy">{isAr ? 'سهل' : 'Easy'}</option>
                  <option value="medium">{isAr ? 'متوسط' : 'Medium'}</option>
                  <option value="hard">{isAr ? 'صعب' : 'Hard'}</option>
                  <option value="mixed">{isAr ? 'متنوع' : 'Mixed'}</option>
                </select>
              </div>
            </div>

            {filteredQuizzes.length === 0 ? (
              <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-10 text-center space-y-3">
                <ClipboardCheck className="w-10 h-10 text-violet-300 mx-auto" />
                <div className="text-base font-extrabold text-white">
                  {isAr ? 'مفيش كويزات مطابقة للبحث ده' : 'No matching quizzes found'}
                </div>
                <p className="text-xs text-indigo-200/80">
                  {isAr
                    ? 'جرب تغير الفلتر أو أنشئ كويز جديد من ملفاتك أو مع AI Assistant.'
                    : 'Try clearing your filters or create a fresh quiz.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {filteredQuizzes.map((q) => {
                  const hasAttempt = q.latest_attempt_id !== null && q.latest_percentage !== null;
                  return (
                    <div
                      key={q.id}
                      className="p-4 rounded-2xl bg-[#181343]/90 border border-violet-300/20 flex items-center justify-between gap-3 hover:border-violet-300/45 transition-all"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-extrabold text-sm shrink-0"
                          style={{ backgroundColor: q.subject_color || '#7C3AED' }}
                        >
                          {(isAr ? q.subject_name_ar || q.subject_name || 'ك' : q.subject_name || 'Q').slice(0, 1)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-white truncate">{q.title}</div>
                          <div className="text-[11px] text-indigo-200/80 mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums">
                            <span>{q.question_count} {isAr ? 'أسئلة' : 'Qs'}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatSourceTag(q.source_type)}</span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{q.difficulty}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {hasAttempt && <MiniScoreRing percentage={q.latest_percentage!} size={42} />}
                        {hasAttempt && (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveAttemptId(q.latest_attempt_id!);
                              setViewMode('results');
                            }}
                            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-bold text-white cursor-pointer"
                          >
                            {isAr ? 'مراجعة' : 'Review'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setActiveQuizId(q.id);
                            setViewMode('runner');
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-[11px] font-extrabold text-white inline-flex items-center gap-1 cursor-pointer"
                        >
                          {hasAttempt ? <RotateCcw className="w-3 h-3" /> : <Play className="w-3 h-3 fill-white" />}
                          <span>{hasAttempt ? (isAr ? 'إعادة' : 'Retake') : isAr ? 'ابدأ' : 'Start'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* ================================================================= */
          /* MAIN QUIZZES COSMIC DASHBOARD matching image_18b4920d.png          */
          /* ================================================================= */
          <>
            {/* HERO BANNER: Title + Mascot Welcome */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-1">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#4F46E5] border border-violet-300/40 shadow-[0_0_28px_rgba(139,92,246,0.55)] flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-7 h-7 text-white" />
                </div>
                <div>
                  <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                    {isAr ? 'الاختبارات' : 'Quizzes'}
                  </h1>
                  <p className="text-xs sm:text-sm text-indigo-200/85 mt-0.5">
                    {isAr
                      ? 'اختبر فهمك الحقيقي، تابع مستواك، وحسّن نقاط ضعفك بذكاء!'
                      : 'Test your knowledge, track your progress, and improve smarter!'}
                  </p>
                </div>
              </div>

              {/* Mascot + Greeting Bubble */}
              <div className="flex items-center gap-3 self-end md:self-auto">
                <div className="px-4 py-2.5 rounded-2xl bg-[#221A5E]/90 border border-violet-300/30 shadow-lg text-end">
                  <div className="text-sm font-extrabold text-white">
                    {isAr ? `مرحباً بك يا ${firstName}!` : `Welcome, ${firstName}!`}
                  </div>
                  <div className="text-[11px] text-indigo-200/90 mt-0.5">
                    {isAr ? 'جاهز لاختبار مستواك النهارده؟' : 'Ready to test your knowledge?'}
                  </div>
                </div>
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border-2 border-violet-300/50 shadow-[0_0_28px_rgba(139,92,246,0.55)] shrink-0">
                  <img loading="lazy" decoding="async" src={aiRobotScholar} alt="SmartEdu Quiz Buddy" className="w-full h-full object-cover object-top" />
                </div>
              </div>
            </div>

            {/* READY FROM AI ASSISTANT BANNER (when a session quiz is newly waiting) */}
            {readyFromAi.length > 0 && (
              <div className="rounded-2xl bg-gradient-to-r from-[#5B21B6]/55 via-[#4338CA]/50 to-[#0E7490]/45 border border-violet-300/40 p-4 flex flex-wrap items-center justify-between gap-3 shadow-[0_0_24px_rgba(124,58,237,0.3)]">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5 text-emerald-300" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-emerald-200">
                      {isAr ? 'الكويز بتاع الدرس جاهز! 🎉' : 'Ready From AI Assistant! 🎉'}
                    </div>
                    <div className="text-sm font-extrabold text-white truncate">
                      {readyFromAi[0].title} · {readyFromAi[0].question_count} {isAr ? 'أسئلة' : 'Questions'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveQuizId(readyFromAi[0].id);
                      setViewMode('runner');
                    }}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>{isAr ? 'ابدأ الكويز دلوقتي' : 'Start Quiz'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* SECTION HEADER: CREATE NEW QUIZ */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-base font-extrabold text-white">
                  <Sparkles className="w-4 h-4 text-amber-300" />
                  <h2>{isAr ? 'إنشاء كويز جديد' : 'Create New Quiz'}</h2>
                </div>
                {overview && (
                  <div className="text-xs text-indigo-200/80 tabular-nums hidden sm:flex items-center gap-2">
                    <span>{overview.stats.totalQuizzes} {isAr ? 'كويز' : 'Quizzes'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{overview.stats.avgAccuracy}% {isAr ? 'متوسط الدقة' : 'Avg Accuracy'}</span>
                  </div>
                )}
              </div>

              {/* 4 CREATION CARDS matching image_18b4920d.png */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {/* CARD 1: Quiz From AI Assistant */}
                <div className="relative rounded-3xl bg-gradient-to-b from-[#2B206D]/90 to-[#181246]/95 border border-violet-300/35 p-5 flex flex-col justify-between gap-4 shadow-[0_12px_32px_rgba(124,58,237,0.3)] hover:border-violet-300/60 transition-all">
                  {readyFromAi.length > 0 && (
                    <span className="absolute -top-2.5 end-4 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 text-[10.5px] font-extrabold text-white shadow">
                      {isAr ? 'مقترح بعد جلسة AI' : 'Ready from AI'}
                    </span>
                  )}

                  <div className="flex flex-col items-center text-center gap-2.5 pt-1">
                    <div className="relative w-16 h-16">
                      <img
                        src={aiRobotScholar}
                        alt="Quiz From AI Assistant"
                        className="w-full h-full rounded-2xl object-cover object-top border border-violet-300/45 shadow-lg"
                      />
                      <span className="absolute -bottom-1 -end-1 w-6 h-6 rounded-full bg-emerald-500 border-2 border-[#181246] flex items-center justify-center">
                        <CheckCircle2 className="w-3.5 h-3.5 text-white" />
                      </span>
                    </div>
                    <h3 className="font-display text-base font-extrabold text-white">{isAr ? 'كويز من المساعد الذكي' : 'Quiz From AI Assistant'}</h3>
                    <p className="text-xs text-indigo-200/85 leading-relaxed">
                      {readyFromAi.length > 0
                        ? isAr
                          ? 'كويز مخصص للدرس اللي ذاكرته مع الـ AI تلقائياً'
                          : 'Auto-created quiz from your AI study session'
                        : isAr
                          ? 'أنشئ كويز ذكي على أي درس ومادة بالمستوى اللي يناسبك'
                          : 'Create an AI curriculum quiz for any subject & topic'}
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        if (readyFromAi[0]) {
                          setActiveQuizId(readyFromAi[0].id);
                          setViewMode('runner');
                        } else {
                          setCreatorMode('ai_curriculum');
                        }
                      }}
                      className="w-full py-2.5 px-4 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs font-extrabold text-white shadow-[0_0_20px_rgba(139,92,246,0.5)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-white" />
                      <span>{isAr ? 'ابدأ الآن' : 'Start Now'}</span>
                    </button>
                    {readyFromAi.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCreatorMode('ai_curriculum')}
                        className="w-full text-[11px] font-semibold text-violet-200 hover:text-white cursor-pointer"
                      >
                        {isAr ? '+ أو أنشئ كويز منهج جديد' : '+ Or create custom AI quiz'}
                      </button>
                    )}
                  </div>
                </div>

                {/* CARD 2: Quiz From My Materials */}
                <div className="rounded-3xl bg-gradient-to-b from-[#241B60]/90 to-[#161142]/95 border border-violet-300/25 p-5 flex flex-col justify-between gap-4 shadow-xl hover:border-cyan-300/45 transition-all">
                  <div className="flex flex-col items-center text-center gap-2.5 pt-1">
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-rose-500/20 via-violet-500/20 to-cyan-500/25 border border-white/15 flex items-center justify-center shadow-inner">
                      <FileText className="w-8 h-8 text-cyan-200" />
                    </div>
                    <h3 className="font-display text-base font-extrabold text-white">{isAr ? 'كويز من موادي' : 'Quiz From My Materials'}</h3>
                    <p className="text-xs text-indigo-200/85 leading-relaxed">
                      {isAr
                        ? 'كويز من ملفاتك وملاحظاتك المرفوعة مع ذكر رقم الصفحة'
                        : 'Source-grounded quiz strictly from your uploaded files'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCreatorMode('material')}
                    className="w-full py-2.5 px-4 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>{isAr ? 'اختيار ملف' : 'Select File'}</span>
                  </button>
                </div>

                {/* CARD 3: My Previous Quizzes */}
                <div className="rounded-3xl bg-gradient-to-b from-[#241B60]/90 to-[#161142]/95 border border-violet-300/25 p-5 flex flex-col justify-between gap-4 shadow-xl hover:border-violet-300/45 transition-all">
                  <div className="flex flex-col items-center text-center gap-2.5 pt-1">
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-500/25 to-fuchsia-500/20 border border-violet-300/30 flex items-center justify-center shadow-[0_0_20px_rgba(168,85,247,0.3)]">
                      <History className="w-8 h-8 text-violet-200" />
                    </div>
                    <h3 className="font-display text-base font-extrabold text-white">{isAr ? 'كويزاتي السابقة' : 'My Previous Quizzes'}</h3>
                    <p className="text-xs text-indigo-200/85 leading-relaxed">
                      {isAr
                        ? 'راجع كويزاتك القديمة، أعدها، واتدرب على أخطائك'
                        : 'Review past quizzes, retake tests, and drill mistakes'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setViewMode('history')}
                    className="w-full py-2.5 px-4 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{isAr ? 'عرض التاريخ' : 'View History'}</span>
                  </button>
                </div>

                {/* CARD 4: Self-Study Quiz */}
                <div className="rounded-3xl bg-gradient-to-b from-[#241B60]/90 to-[#161142]/95 border border-violet-300/25 p-5 flex flex-col justify-between gap-4 shadow-xl hover:border-fuchsia-300/45 transition-all">
                  <div className="flex flex-col items-center text-center gap-2.5 pt-1">
                    <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-400/20 to-violet-500/25 border border-white/15 flex items-center justify-center">
                      <BookOpen className="w-8 h-8 text-amber-200" />
                    </div>
                    <h3 className="font-display text-base font-extrabold text-white">{isAr ? 'كويز مذاكرة ذاتية' : 'Self-Study Quiz'}</h3>
                    <p className="text-xs text-indigo-200/85 leading-relaxed">
                      {isAr
                        ? 'اختبر نفسك في أي موضوع تحبه حتى بدون ملفات مرفوعة'
                        : 'Practice any topic freely with General Educational Practice'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setCreatorMode('self_study')}
                    className="w-full py-2.5 px-4 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-white" />
                    <span>{isAr ? 'ابدأ الآن' : 'Start Now'}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* BOTTOM 2 PANELS: RECENT QUIZZES + YOUR LATEST SCORE matching image_18b4920d.png */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
              {/* PANEL 1: Recent Quizzes (آخر كويزاتك) */}
              <div className="lg:col-span-6 rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-5 shadow-2xl flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-indigo-200" />
                    <h2 className="font-display text-base font-extrabold text-white">
                      {isAr ? 'آخر كويزاتك' : 'Recent Quizzes'}
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewMode('history')}
                    className="text-xs font-bold text-violet-300 hover:text-white inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>{isAr ? 'عرض الكل' : 'View All'}</span>
                    {isAr ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {quizzesList.length === 0 ? (
                  <div className="py-10 text-center space-y-2.5">
                    <ClipboardCheck className="w-9 h-9 text-indigo-300/60 mx-auto" />
                    <div className="text-sm font-bold text-white">
                      {isAr ? 'لسه معملتش كويزات هنا' : 'No quizzes created yet'}
                    </div>
                    <p className="text-xs text-indigo-200/75 max-w-xs mx-auto">
                      {isAr
                        ? 'اختار أي بطاقة فوق عشان تنشئ أول كويز من ملفاتك أو مع AI Assistant.'
                        : 'Pick any option above to generate your first smart quiz.'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 flex-1">
                    {quizzesList.slice(0, 3).map((q: QuizSummaryItem) => {
                      const hasScore = q.latest_percentage !== null && q.latest_attempt_id !== null;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            if (hasScore) {
                              setActiveAttemptId(q.latest_attempt_id!);
                              setViewMode('results');
                            } else {
                              setActiveQuizId(q.id);
                              setViewMode('runner');
                            }
                          }}
                          className="w-full p-3 rounded-2xl bg-[#110D33]/90 hover:bg-[#221A57] border border-white/10 hover:border-violet-300/40 flex items-center justify-between gap-3 text-start transition-all cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className="px-2.5 py-1 rounded-xl text-[11px] font-extrabold text-white shrink-0"
                              style={{ backgroundColor: q.subject_color || '#6D28D9' }}
                            >
                              {(isAr ? q.subject_name_ar || q.subject_name : q.subject_name) || (isAr ? 'عام' : 'General')}
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-extrabold text-white truncate">{q.title}</div>
                              <div className="text-[11px] text-indigo-200/75 truncate tabular-nums">
                                {isAr ? `من ${q.question_count} أسئلة` : `${q.question_count} Qs`} · {formatSourceTag(q.source_type)}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0">
                            {hasScore ? (
                              <>
                                <MiniScoreRing percentage={q.latest_percentage!} />
                                <span className="text-[11px] text-indigo-200/80 hidden sm:inline">
                                  {isAr ? 'الدرجة' : 'Score'}
                                </span>
                              </>
                            ) : (
                              <span className="px-3 py-1 rounded-full bg-violet-600/35 border border-violet-300/35 text-[11px] font-bold text-violet-100">
                                {isAr ? 'ابدأ الحل' : 'Take Quiz'}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* PANEL 2: Your Latest Score (نتيجتك الأخيرة) */}
              <div className="lg:col-span-6 rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-5 shadow-2xl flex flex-col justify-between gap-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-amber-300" />
                    <h2 className="font-display text-base font-extrabold text-white">
                      {isAr ? 'نتيجتك الأخيرة' : 'Your Latest Score'}
                    </h2>
                  </div>
                  {latestAttempt && (
                    <span className="text-[11px] text-indigo-200/80 truncate max-w-[200px]">{latestAttempt.quiz_title}</span>
                  )}
                </div>

                {!latestAttempt ? (
                  <div className="py-10 text-center space-y-2.5 flex-1 flex flex-col items-center justify-center">
                    <Target className="w-10 h-10 text-cyan-300/70" />
                    <div className="text-sm font-bold text-white">
                      {isAr ? 'لسه مفيش نتائج متسجلة' : 'No completed attempts yet'}
                    </div>
                    <p className="text-xs text-indigo-200/75 max-w-xs">
                      {isAr
                        ? 'أول ما تسلم كويز، هتظهر هنا درجتك، وقت الحل، ونقط قوتك وضعفك تلقائياً.'
                        : 'Finish a quiz to unlock your score breakdown, strengths, and mistake practice.'}
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                      {/* Large Ring */}
                      <div className="sm:col-span-4 flex justify-center">
                        <div className="relative w-32 h-32">
                          <svg className="w-full h-full -rotate-90" viewBox="0 0 124 124">
                            <defs>
                              <linearGradient id="latestRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                                <stop offset="0%" stopColor="#10B981" />
                                <stop offset="55%" stopColor="#38BDF8" />
                                <stop offset="100%" stopColor="#6366F1" />
                              </linearGradient>
                            </defs>
                            <circle cx="62" cy="62" r={bigR} stroke="rgba(255,255,255,0.12)" strokeWidth="10" fill="none" />
                            <circle
                              cx="62"
                              cy="62"
                              r={bigR}
                              stroke="url(#latestRingGrad)"
                              strokeWidth="10"
                              strokeLinecap="round"
                              strokeDasharray={bigCirc}
                              strokeDashoffset={bigOffset}
                              fill="none"
                            />
                          </svg>
                          <div className="absolute inset-0 flex flex-col items-center justify-center">
                            <span className="font-display text-2xl font-extrabold tabular-nums text-white">{latestPct}%</span>
                            <span className="text-[11px] font-bold text-amber-300 flex items-center gap-0.5">
                              <span>{latestVerdict}</span>
                              <Star className="w-3 h-3 fill-amber-300 text-amber-300" />
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Stats */}
                      <div className="sm:col-span-3 space-y-2.5 text-xs">
                        <div className="flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          <div>
                            <div className="font-extrabold text-white tabular-nums">
                              {latestAttempt.correct_count ?? latestAttempt.score} / {latestAttempt.total_questions}
                            </div>
                            <div className="text-[10.5px] text-indigo-200/75">{isAr ? 'إجابات صحيحة' : 'Correct'}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          <div>
                            <div className="font-extrabold text-white tabular-nums">
                              {latestAttempt.incorrect_count ?? Math.max(0, latestAttempt.total_questions - latestAttempt.score)} / {latestAttempt.total_questions}
                            </div>
                            <div className="text-[10.5px] text-indigo-200/75">{isAr ? 'إجابات خاطئة' : 'Incorrect'}</div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="w-4 h-4 text-indigo-300 shrink-0" />
                          <div>
                            <div className="font-extrabold text-white tabular-nums">
                              {formatDurationClock(latestAttempt.completion_duration_seconds)}
                            </div>
                            <div className="text-[10.5px] text-indigo-200/75">{isAr ? 'الوقت المستغرق' : 'Time Spent'}</div>
                          </div>
                        </div>
                      </div>

                      {/* Notes Box (أهم الملاحظات) */}
                      <div className="sm:col-span-5 p-3.5 rounded-2xl bg-[#110D33]/90 border border-white/10 space-y-2 text-xs">
                        <div className="font-extrabold text-indigo-100">{isAr ? 'أهم الملاحظات:' : 'Key Notes:'}</div>
                        <div className="space-y-1">
                          <div className="text-emerald-300 font-bold flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            <span>{isAr ? 'أنت متمكن من:' : 'Mastered:'}</span>
                          </div>
                          <div className="text-[11px] text-indigo-100/85 line-clamp-2">
                            {latestAttempt.strongTopics && latestAttempt.strongTopics.length > 0
                              ? latestAttempt.strongTopics.join(' · ')
                              : isAr
                                ? 'استمر في التقدم!'
                                : 'Keep building momentum!'}
                          </div>
                        </div>
                        <div className="space-y-1 pt-1 border-t border-white/10">
                          <div className="text-amber-300 font-bold flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            <span>{isAr ? 'تحتاج لمراجعة:' : 'Needs Review:'}</span>
                          </div>
                          <div className="text-[11px] text-indigo-100/85 line-clamp-2">
                            {latestAttempt.weakTopics && latestAttempt.weakTopics.length > 0
                              ? latestAttempt.weakTopics.join(' · ')
                              : isAr
                                ? 'مفيش نقط ضعف ظاهرة 🎉'
                                : 'No weak areas spotted 🎉'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* 3 Bottom Action Buttons matching image_18b4920d.png */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveAttemptId(latestAttempt.id);
                          setViewMode('results');
                        }}
                        className="py-2.5 px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{isAr ? 'مراجعة الإجابات' : 'Review Answers'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={practicingMistakes}
                        onClick={() => handlePracticeMyMistakes(latestAttempt.id)}
                        className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {practicingMistakes ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                        <span>{isAr ? 'تدريب على أخطائي' : 'Practice My Mistakes'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onNavigate('reports')}
                        className="py-2.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <BarChart3 className="w-3.5 h-3.5" />
                        <span>{isAr ? 'عرض في التقارير' : 'View in Reports'}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* QUIZ CREATOR MODAL */}
      {creatorMode && overview && (
        <QuizCreatorModal
          lang={lang}
          mode={creatorMode}
          overview={overview}
          onClose={() => setCreatorMode(null)}
          onQuizCreated={(newQuizId) => {
            setCreatorMode(null);
            loadOverview();
            setActiveQuizId(newQuizId);
            setViewMode('runner');
          }}
        />
      )}
    </div>
  );
};
