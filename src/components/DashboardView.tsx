import React, { useEffect, useRef, useState } from 'react';
import dashboardWorldArt from '../assets/images/dashboard_world_clean_1794605439215.jpg';
import aiRobotScholar from '../assets/images/ai_robot_scholar_1794604338351.jpg';
import questTreasureMap from '../assets/images/quest_treasure_map_1794604337738.jpg';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardCheck,
  Clock,
  Crown,
  FileText,
  Flame,
  FolderOpen,
  Globe,
  Headphones,
  Image as ImageIcon,
  Lightbulb,
  MapPin,
  Menu,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Rocket,
  Send,
  Sparkles,
  Star,
  Target,
  Video,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { playSfx } from '../utils/soundEngine';
import { SoundControlsPill } from './SoundControlsPill';
import { SpeakAiButton } from './SpeakAiButton';
import { getTranslations } from '../i18n/translations';
import { DashboardSnapshot, Language, NavSection } from '../types';

interface DashboardViewProps {
  snapshot: DashboardSnapshot;
  lang: Language;
  buddyMessage: string | null;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (section: NavSection) => void;
  onQuickAiPrompt: (prompt: string) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (msgEn: string, msgAr: string) => void;
  onOpenQuizResult: (attemptId: number) => void;
  onOpenLeaderboard?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  snapshot,
  lang,
  buddyMessage,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onQuickAiPrompt,
  onRefreshSnapshot,
  onBuddyEvent,
  onOpenQuizResult,
  onOpenLeaderboard,
}) => {
  const t = getTranslations(lang);
  const isAr = lang === 'ar';
  const DirArrow = isAr ? ArrowLeft : ArrowRight;

  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quickAsk, setQuickAsk] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  // Quick Task Creator
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [creatingTask, setCreatingTask] = useState(false);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleQuickCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTaskTitle.trim();
    if (!trimmed) return;
    setCreatingTask(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: trimmed,
          subjectId: snapshot.subjects[0]?.id || undefined,
          durationMinutes: 25,
        }),
      });
      setNewTaskTitle('');
      onRefreshSnapshot(res.snapshot);
      playSfx('success');
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    } finally {
      setCreatingTask(false);
    }
  };

  const handleTaskToggle = async (taskId: number, currentlyDone: boolean) => {
    if (currentlyDone) return;
    setErrorMsg(null);
    setBusyId(`task-${taskId}`);
    try {
      const res = await apiRequest<{
        snapshot: DashboardSnapshot;
        buddyMessageEn?: string;
        buddyMessageAr?: string;
      }>(`/api/tasks/${taskId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'completed' }),
      });
      onRefreshSnapshot(res.snapshot);
      if (res.buddyMessageEn && res.buddyMessageAr) {
        onBuddyEvent(res.buddyMessageEn, res.buddyMessageAr);
      } else {
        playSfx('xp');
      }
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const handleAcceptRecommendation = async (recId: number) => {
    setErrorMsg(null);
    setBusyId(`rec-${recId}`);
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>(`/api/recommendations/${recId}/accept`, {
        method: 'POST',
      });
      onRefreshSnapshot(res.snapshot);
      onBuddyEvent(
        'Added AI recommendation to your Study Plan!',
        'تمت إضافة التوصية الذكية إلى خطتك!'
      );
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const handleAdaptOverdue = async () => {
    setErrorMsg(null);
    setBusyId('adapt');
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot; messageEn: string; messageAr: string }>(
        '/api/study-plan/adapt',
        { method: 'POST', body: JSON.stringify({ reason: 'rebalance' }) }
      );
      onRefreshSnapshot(res.snapshot);
      onBuddyEvent(res.messageEn, res.messageAr);
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      playSfx('success');
      const fresh = await apiRequest<DashboardSnapshot>('/api/dashboard');
      onRefreshSnapshot(fresh);
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    }
  };

  const submitQuickAsk = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickAsk.trim() || t.dashboard.askPlaceholder;
    playSfx('aiSend');
    onQuickAiPrompt(trimmed);
  };

  const firstName = snapshot.user.full_name.split(' ')[0] || snapshot.user.full_name;
  const goalDone = snapshot.stats.weeklyGoalsDone;
  const goalTarget = Math.max(1, snapshot.stats.weeklyGoalsTarget);
  const goalPct = Math.min(100, Math.round((goalDone / goalTarget) * 100));
  const topLeaderboard = (snapshot.leaderboard || []).slice(0, 3);
  const pendingRec = snapshot.activeRecommendations[0] || null;

  const todayWeekday = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { weekday: 'short' });
  const todayMonthDay = new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric' });

  const latestQuizPct = snapshot.latestQuizAttempt
    ? Math.round(snapshot.latestQuizAttempt.percentage)
    : 0;
  const ringRadius = 32;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (latestQuizPct / 100) * ringCirc;

  const rawBars: number[] =
    snapshot.recentQuizScores.length > 0
      ? snapshot.recentQuizScores.map((s) => Math.max(8, Math.min(100, Math.round(s.percentage))))
      : snapshot.subjects.slice(0, 6).map((s) => Math.max(0, Math.min(100, Math.round(s.progress_percent))));
  const barsToShow = [...rawBars];
  while (barsToShow.length < 6) barsToShow.unshift(0);
  const finalBars = barsToShow.slice(-6);

  const mc = snapshot.materialCounts || {
    pdf: 0,
    link: 0,
    note: 0,
    image: 0,
    text: 0,
    total: 0,
  };

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-gradient-to-b from-[#DCE2FF] via-[#E5DFFF] to-[#DDD5FF] text-[#17153B] relative overflow-x-clip"
    >
      {/* Full-Width Dreamy Sky & Castle Backdrop (Unobstructed Bright Art) */}
      <div className="relative overflow-hidden">
        <img
          src={dashboardWorldArt}
          alt={isAr ? 'خلفية عالم SmartEdu' : 'SmartEdu sky world backdrop'}
          decoding="async"
          fetchPriority="high"
          className="absolute inset-0 w-full h-full object-cover object-[50%_28%] rtl:-scale-x-100 select-none pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#1E1759]/35 via-transparent to-[#E4DFFF] pointer-events-none"
        />

        <div className="relative z-10 max-w-[1380px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-4 sm:pt-5 pb-6 space-y-4">
          {/* TOP GREETING & UTILITY BAR */}
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onOpenMobileMenu}
                className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full bg-white/85 text-[#1E1B4B] shadow-md cursor-pointer shrink-0"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="min-w-0">
                <h1 className="font-display text-2xl sm:text-3xl font-black text-white drop-shadow-[0_2px_10px_rgba(15,10,45,0.65)] flex items-center gap-2 truncate">
                  <span>
                    {t.dashboard.hello} {firstName}!
                  </span>
                  <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
                </h1>
                <p className="text-xs sm:text-sm font-semibold text-white/95 drop-shadow-[0_1px_6px_rgba(15,10,45,0.65)] truncate">
                  {buddyMessage ||
                    (isAr
                      ? 'يلا نخلي النهارده خطوة جديدة نحو أهدافك!'
                      : "Let's make today another step towards your goals!")}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {snapshot.stats.overdueCount > 0 && (
                <button
                  type="button"
                  onClick={handleAdaptOverdue}
                  disabled={busyId === 'adapt'}
                  className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-400 hover:bg-amber-300 text-[#1E1B4B] text-xs font-extrabold shadow-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyId === 'adapt' ? 'animate-spin' : ''}`} />
                  <span>{t.dashboard.adaptPlan}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleLang}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/90 hover:bg-white border border-white text-[#1E1B4B] text-xs font-bold shadow-md cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5 text-violet-700" />
                <span>{isAr ? 'English' : 'العربية'}</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              <SoundControlsPill lang={lang} variant="glass-light" />

              {/* Notifications Dropdown */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => {
                    const next = !notifOpen;
                    setNotifOpen(next);
                    if (next) playSfx(snapshot.unreadNotifications > 0 ? 'notification' : 'tap');
                  }}
                  className="relative w-9 h-9 rounded-full bg-white/90 hover:bg-white border border-white text-[#1E1B4B] shadow-md flex items-center justify-center cursor-pointer"
                  aria-label={t.sidebar.notifications}
                >
                  <Bell className="w-4 h-4" />
                  {snapshot.unreadNotifications > 0 && (
                    <span className="absolute -top-1 -end-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow">
                      {snapshot.unreadNotifications}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute end-0 mt-2 w-[calc(100vw-1.75rem)] max-w-sm sm:w-96 rounded-2xl bg-white border border-violet-200 shadow-2xl p-4 z-50 text-start">
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 flex-wrap">
                      <span className="font-display text-sm font-extrabold text-[#1E1B4B]">
                        {t.dashboard.notifications}
                      </span>
                      <div className="flex items-center gap-2">
                        {snapshot.notifications.length > 0 && (
                          <SpeakAiButton
                            id="dashboard-notifications-read"
                            text={snapshot.notifications
                              .slice(0, 4)
                              .map((n) => `${isAr ? n.title_ar : n.title_en}: ${isAr ? n.message_ar : n.message_en}`)
                              .join('. ')}
                            lang={lang}
                            compact
                            labelAr="قراءة صوتية"
                            labelEn="Read Aloud"
                            className="!bg-violet-600 !text-white !border-violet-600"
                          />
                        )}
                        {snapshot.unreadNotifications > 0 && (
                          <button
                            type="button"
                            onClick={handleMarkAllRead}
                            className="text-xs font-bold text-violet-600 hover:underline cursor-pointer"
                          >
                            {t.dashboard.markAllRead}
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 mt-1">
                      {snapshot.notifications.length === 0 ? (
                        <p className="py-5 text-xs text-slate-500 text-center">
                          {isAr ? 'لا توجد إشعارات جديدة' : 'All caught up!'}
                        </p>
                      ) : (
                        snapshot.notifications.slice(0, 6).map((n) => (
                          <div key={n.id} className="py-2.5 text-xs">
                            <div className="font-bold text-[#1E1B4B]">
                              {isAr ? n.title_ar : n.title_en}
                            </div>
                            <div className="text-slate-600 mt-0.5 leading-snug">
                              {isAr ? n.message_ar : n.message_en}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="w-9 h-9 rounded-full bg-gradient-to-br from-violet-600 to-indigo-600 text-white text-xs font-extrabold flex items-center justify-center cursor-pointer ring-2 ring-white shadow-md"
                title={snapshot.user.full_name}
              >
                {snapshot.user.full_name.slice(0, 1).toUpperCase()}
              </button>
            </div>
          </header>

          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-500/95 text-white text-xs font-bold flex items-center justify-between shadow-lg">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {snapshot.profile.system_code === 'applied_tech' && (
            <div className="rounded-2xl bg-[#16113D]/90 border border-cyan-400/30 p-4 text-white flex flex-wrap items-center justify-between gap-3" data-testid="my-school">
              <div className="min-w-0">
                <div className="text-[11px] font-bold text-cyan-200">{isAr ? 'مدرستي' : 'My school'}</div>
                <div className="text-sm font-extrabold truncate">
                  {snapshot.profile.ats_school_name || snapshot.profile.ats_custom_school || (isAr ? 'مدرسة التكنولوجيا التطبيقية' : 'Applied Technology School')}
                </div>
                <div className="text-xs text-indigo-200/90">
                  {snapshot.profile.ats_specialization_name
                    ? `${isAr ? 'التخصص: ' : 'Specialization: '}${snapshot.profile.ats_specialization_name}`
                    : isAr
                      ? 'التخصص: لسه ما اتحددش (تقدر تختاره من الإعدادات)'
                      : 'Specialization: not chosen yet (set it in Settings)'}
                </div>
                {Number(snapshot.profile.ats_provisional) === 1 && (
                  <div className="text-[10px] text-amber-200/90 mt-0.5">{isAr ? 'بيانات مبدئية' : 'Provisional data'}</div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('applied-tech')}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-cyan-500/20 border border-cyan-300/40 text-cyan-50 hover:bg-cyan-500/30 cursor-pointer"
              >
                {isAr ? 'افتح مساحة التخصص ←' : 'Open specialty workspace →'}
              </button>
            </div>
          )}

          {(snapshot.stats.materialsCount === 0 || (snapshot.stats.totalTasksCount ?? 0) === 0 || (snapshot.stats.quizzesTakenCount ?? 0) === 0) && (
            <div className="rounded-2xl bg-[#16113D]/90 border border-cyan-400/30 p-4 text-white" data-testid="start-here">
              <div className="text-sm font-extrabold mb-2">{snapshot.profile.system_code === 'applied_tech' ? (isAr ? 'ابدأ من هنا ٤ خطوات بسيطة' : 'Start here 4 simple steps') : isAr ? 'ابدأ من هنا ٣ خطوات بسيطة' : 'Start here 3 simple steps'}</div>
              <div className="flex flex-wrap gap-2">
                {[
                  { done: snapshot.stats.materialsCount > 0, ar: '١. ارفع أول ملف أو شيت', en: '1. Upload your first file', go: 'materials' as NavSection },
                  { done: (snapshot.stats.totalTasksCount ?? 0) > 0, ar: '٢. أضف مهمة في خطتك', en: '2. Add a task to your plan', go: 'study-plan' as NavSection },
                  { done: (snapshot.stats.quizzesTakenCount ?? 0) > 0, ar: '٣. حل أول كويز', en: '3. Take your first quiz', go: 'quizzes' as NavSection },
                  ...(snapshot.profile.system_code === 'applied_tech'
                    ? [{ done: false, ar: '٤. افتح مساحة تخصصك وجرّب المختبر', en: '4. Open your specialty space and try the lab', go: 'applied-tech' as NavSection }]
                    : []),
                ].map((st) => (
                  <button
                    key={st.en}
                    type="button"
                    onClick={() => onNavigate(st.go)}
                    className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer border ${st.done ? 'bg-emerald-500/20 border-emerald-300/40 text-emerald-100' : 'bg-white/10 border-white/20 text-white hover:bg-white/15'}`}
                  >
                    {st.done ? '✓ ' : ''}
                    {isAr ? st.ar : st.en}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* HERO ART SPACE ON START + 3 FLOATING KPI CARDS ON END (Matching image_81de8525.png) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 items-end gap-4 pt-6 sm:pt-14 pb-2">
            {/* Keep columns 1-5 clear so girl + glowing book + floating AI robot shine */}
            <div className="hidden lg:block lg:col-span-5" />

            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {/* Weekly Goal */}
              <div className="rounded-3xl bg-gradient-to-br from-[#6C5CE7]/92 to-[#503FD6]/95 border border-white/55 p-4 text-white shadow-[0_14px_28px_rgba(35,25,105,0.28)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 h-9 rounded-2xl bg-white/20 border border-white/30 flex items-center justify-center shrink-0">
                    <Target className="w-5 h-5 text-cyan-200" />
                  </div>
                  <span className="text-xs font-bold text-indigo-100">{t.dashboard.weeklyGoals}</span>
                </div>
                <div className="font-display text-2xl sm:text-[26px] font-black tabular-nums leading-none">
                  {goalDone} <span className="text-base font-bold opacity-80">/ {goalTarget}</span>
                </div>
                <div className="h-2 w-full rounded-full bg-white/25 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-cyan-300 to-emerald-300 transition-all duration-300"
                    style={{ width: `${goalPct}%` }}
                  />
                </div>
              </div>

              {/* Study Streak */}
              <div className="rounded-3xl bg-gradient-to-br from-[#2B7A9E]/92 to-[#1E507B]/95 border border-white/55 p-4 text-white shadow-[0_14px_28px_rgba(25,65,105,0.26)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 h-9 rounded-2xl bg-emerald-400/25 border border-emerald-200/40 flex items-center justify-center shrink-0">
                    <Flame className="w-5 h-5 text-amber-300" />
                  </div>
                  <span className="text-xs font-bold text-cyan-100">{t.dashboard.studyStreak}</span>
                </div>
                <div className="font-display text-2xl sm:text-[26px] font-black tabular-nums leading-none">
                  {snapshot.stats.currentStreak}{' '}
                  <span className="text-sm font-bold text-cyan-100">{t.dashboard.days}</span>
                </div>
                <div className="text-[11px] font-medium text-cyan-100/90 tabular-nums">
                  {isAr ? `أطول سلسلة: ${snapshot.stats.longestStreak} يوم` : `Best: ${snapshot.stats.longestStreak} days`}
                </div>
              </div>

              {/* Total Points */}
              <div className="rounded-3xl bg-gradient-to-br from-[#9D63B8]/92 via-[#B46E9D]/92 to-[#DF9E46]/95 border border-white/55 p-4 text-white shadow-[0_14px_28px_rgba(120,65,140,0.26)] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 h-9 rounded-2xl bg-amber-300/30 border border-amber-200/50 flex items-center justify-center shrink-0">
                    <Star className="w-5 h-5 text-amber-200 fill-amber-200" />
                  </div>
                  <span className="text-xs font-bold text-amber-50">{t.dashboard.totalPoints}</span>
                </div>
                <div className="font-display text-2xl sm:text-[26px] font-black tabular-nums leading-none flex items-center gap-1.5">
                  <span>{snapshot.stats.totalPoints.toLocaleString()}</span>
                  <Star className="w-4 h-4 text-amber-200 fill-amber-200" />
                </div>
                <div className="text-[11px] font-medium text-amber-50/90">
                  {isAr ? 'نقاط الإنجاز' : 'Mastery XP'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* MAIN CARDS AREA */}
      <div className="relative z-10 max-w-[1380px] mx-auto px-3.5 sm:px-6 lg:px-8 pb-6 space-y-4">
        {/* ROW 1: AI ASSISTANT (ROBOT IMAGE) | MY STUDY PLAN | SMART QUEST (TREASURE MAP IMAGE) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* AI Assistant Cosmic Card with Original AI Robot Scholar Image (4 cols) */}
          <div className="lg:col-span-4 rounded-3xl bg-gradient-to-br from-[#372B8C]/95 via-[#513DB8]/95 to-[#2A206E] border border-white/45 p-5 text-white shadow-[0_16px_38px_rgba(45,35,120,0.25)] flex flex-col justify-between gap-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
              <div>
                <h2 className="font-display text-base font-extrabold text-white">
                  {t.dashboard.aiAssistantTitle}
                </h2>
                <p className="text-[11.5px] text-indigo-100/85">{t.dashboard.aiAssistantSub}</p>
              </div>
            </div>

            <div className="flex items-center gap-3.5">
              <img
                src={aiRobotScholar}
                alt={isAr ? 'المعلم الذكي' : 'AI Robot Scholar'}
                decoding="async"
                className="w-24 h-24 rounded-2xl object-cover border-2 border-violet-300/50 shadow-lg shrink-0"
              />
              <div className="flex-1 min-w-0 space-y-2.5">
                <form onSubmit={submitQuickAsk} className="flex items-center gap-1.5 bg-white/95 rounded-2xl p-1.5 shadow-inner">
                  <input
                    type="text"
                    value={quickAsk}
                    onChange={(e) => setQuickAsk(e.target.value)}
                    placeholder={t.dashboard.askPlaceholder}
                    className="flex-1 min-w-0 bg-transparent px-2 py-1 text-xs text-[#1E1B4B] placeholder:text-slate-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="w-8 h-8 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#6366F1] text-white flex items-center justify-center shrink-0 cursor-pointer hover:brightness-110"
                    aria-label={t.dashboard.startChat}
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => onNavigate('ai-assistant')}
                  className="w-full py-2 px-4 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:brightness-110 border border-white/25 text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 shadow-lg cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>{t.dashboard.startChat}</span>
                  <DirArrow className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* My Study Plan Frosted Card (4 cols) */}
          <div className="lg:col-span-4 rounded-3xl bg-white/95 border border-white p-5 shadow-[0_14px_34px_rgba(45,35,120,0.12)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-violet-100 text-violet-600 flex items-center justify-center shrink-0">
                  <Calendar className="w-4 h-4" />
                </div>
                <h2 className="font-display text-base font-extrabold text-[#1E1B4B]">
                  {t.dashboard.todaysPlan}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('study-plan')}
                className="text-xs font-bold text-violet-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{t.dashboard.viewAll}</span>
                <DirArrow className="w-3 h-3" />
              </button>
            </div>

            <div className="flex items-start justify-between gap-3">
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="text-xs font-extrabold text-[#3D376B]">
                  {t.dashboard.todayTasksHeading}
                </div>
                {snapshot.todayTasks.length === 0 ? (
                  <p className="text-xs text-slate-500 py-1.5">{t.dashboard.noTasksToday}</p>
                ) : (
                  <div className="space-y-1 max-h-28 overflow-y-auto pe-1">
                    {snapshot.todayTasks.slice(0, 3).map((task) => {
                      const done = task.status === 'completed';
                      return (
                        <button
                          key={task.id}
                          type="button"
                          disabled={done || busyId === `task-${task.id}`}
                          onClick={() => handleTaskToggle(task.id, done)}
                          className="w-full flex items-center gap-2 text-start py-1 px-1.5 rounded-xl hover:bg-violet-50/70 transition-colors cursor-pointer disabled:cursor-default"
                        >
                          {done ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                          ) : (
                            <Circle className="w-4 h-4 text-violet-300 hover:text-violet-600 shrink-0" />
                          )}
                          <span
                            className={`text-xs font-semibold truncate ${
                              done ? 'line-through text-slate-400' : 'text-[#1E1B4B]'
                            }`}
                          >
                            {task.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-col items-center gap-1.5 shrink-0">
                <div className="rounded-2xl bg-[#F5F3FF] border border-violet-200/80 px-3 py-2 text-center">
                  <div className="text-[11px] font-bold text-violet-600">{todayWeekday}</div>
                  <div className="text-xs font-extrabold text-[#1E1B4B] whitespace-nowrap">{todayMonthDay}</div>
                </div>
                <div className="flex items-center gap-1 text-violet-500">
                  <Calendar className="w-4 h-4" />
                  <Clock className="w-4 h-4 text-rose-400" />
                </div>
              </div>
            </div>

            <form onSubmit={handleQuickCreateTask} className="flex items-center gap-1.5">
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder={isAr ? 'أضف مهمة سريعة...' : 'Quick add a task...'}
                className="flex-1 min-w-0 px-3 py-1.5 rounded-full bg-[#F5F3FF] border border-violet-200/80 text-xs text-[#1E1B4B] placeholder:text-slate-400 focus:outline-none focus:border-violet-500"
              />
              <button
                type="submit"
                disabled={creatingTask || !newTaskTitle.trim()}
                className="w-8 h-8 rounded-full bg-violet-600 hover:bg-violet-700 disabled:opacity-45 text-white flex items-center justify-center shrink-0 cursor-pointer"
                title={t.dashboard.addTask}
              >
                <Plus className="w-4 h-4" />
              </button>
            </form>

            {pendingRec ? (
              <button
                type="button"
                disabled={busyId === `rec-${pendingRec.id}`}
                onClick={() => handleAcceptRecommendation(pendingRec.id)}
                className="w-full py-2 px-3 rounded-full bg-amber-100 hover:bg-amber-200 border border-amber-300 text-amber-900 text-xs font-extrabold cursor-pointer truncate"
              >
                + {t.dashboard.addToPlan}: {isAr ? pendingRec.reason_ar : pendingRec.reason_en}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('study-plan')}
                className="w-full py-2 px-4 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#6366F1] hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow cursor-pointer"
              >
                <span>{t.dashboard.viewPlan}</span>
                <DirArrow className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Smart Quest Treasure Card with Original Treasure Map Illustration (4 cols) */}
          <div className="lg:col-span-4 rounded-3xl bg-gradient-to-br from-[#2B206D] via-[#3A2885] to-[#1D154E] border border-violet-300/40 p-5 text-white shadow-[0_16px_38px_rgba(45,35,120,0.25)] flex flex-col justify-between gap-3 relative overflow-hidden">
            <div className="flex items-center justify-between gap-2 relative z-10">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-400/20 border border-amber-300/40 text-amber-300 flex items-center justify-center">
                  <MapPin className="w-4 h-4" />
                </div>
                <h2 className="font-display text-base font-extrabold text-white">
                  {t.dashboard.questPreview}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('quests')}
                className="text-xs font-bold text-cyan-200 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>{t.dashboard.viewMap}</span>
                <DirArrow className="w-3 h-3" />
              </button>
            </div>

            <div className="relative rounded-2xl overflow-hidden border border-white/25 h-32">
              <img
                src={questTreasureMap}
                alt={isAr ? 'خريطة رحلة المغامرة الذكية' : 'Smart Quest Treasure Map'}
                decoding="async"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#181144]/75 via-transparent to-transparent" />
              <span className="absolute top-2.5 end-2.5 px-2.5 py-0.5 rounded-full bg-violet-600/90 border border-white/40 text-[11px] font-extrabold text-white tabular-nums shadow">
                {snapshot.stats.overallProgress}%
              </span>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('quests')}
              className="w-full py-2.5 px-4 rounded-full bg-gradient-to-r from-[#F59E0B] to-[#FBBF24] hover:brightness-105 text-[#1E1B4B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-lg cursor-pointer"
            >
              <span>{t.dashboard.reachTreasure}</span>
              <Award className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* ROW 2: MY MATERIALS | QUIZZES & PRACTICE | MY REPORTS | LEADERBOARD */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-4">
          {/* My Materials (3 cols) */}
          <div className="lg:col-span-3 rounded-3xl bg-white/95 border border-white p-5 shadow-[0_14px_34px_rgba(45,35,120,0.1)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-violet-600" />
                <h2 className="font-display text-sm font-extrabold text-[#1E1B4B]">
                  {t.dashboard.myMaterialsTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('materials')}
                className="text-xs font-bold text-violet-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>{t.dashboard.viewAll}</span>
                <DirArrow className="w-3 h-3" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: t.dashboard.matPdf, count: mc.pdf, icon: FileText, color: 'text-rose-500 bg-rose-50' },
                { label: t.dashboard.matLinks, count: mc.link, icon: Video, color: 'text-blue-500 bg-blue-50' },
                { label: t.dashboard.matNotes, count: mc.note, icon: BookOpen, color: 'text-amber-500 bg-amber-50' },
                { label: t.dashboard.matImages, count: mc.image, icon: ImageIcon, color: 'text-emerald-500 bg-emerald-50' },
                { label: t.dashboard.matText, count: mc.text, icon: Headphones, color: 'text-violet-500 bg-violet-50' },
                { label: t.dashboard.matMore, count: mc.total, icon: MoreHorizontal, color: 'text-indigo-500 bg-indigo-50' },
              ].map((tile) => {
                const Icon = tile.icon;
                return (
                  <button
                    key={tile.label}
                    type="button"
                    onClick={() => onNavigate('materials')}
                    className="rounded-2xl bg-[#F8F7FF] hover:bg-violet-50 border border-violet-100 p-2 text-center space-y-1 transition-colors cursor-pointer"
                  >
                    <div className={`w-7 h-7 mx-auto rounded-lg ${tile.color} flex items-center justify-center`}>
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="text-[11px] font-bold text-[#1E1B4B] truncate">{tile.label}</div>
                    <div className="text-[10px] font-mono font-bold text-slate-500 tabular-nums">{tile.count}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quizzes & Practice (3 cols) */}
          <div className="lg:col-span-3 rounded-3xl bg-white/95 border border-white p-5 shadow-[0_14px_34px_rgba(45,35,120,0.1)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-violet-600" />
                <h2 className="font-display text-sm font-extrabold text-[#1E1B4B]">
                  {t.dashboard.recentQuiz}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('quizzes')}
                className="text-xs font-bold text-violet-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>{t.dashboard.viewAll}</span>
                <DirArrow className="w-3 h-3" />
              </button>
            </div>

            <div className="flex items-center gap-4">
              <div className="relative w-20 h-20 shrink-0">
                <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                  <circle cx="40" cy="40" r={ringRadius} stroke="#EDE9FE" strokeWidth="7" fill="none" />
                  <circle
                    cx="40"
                    cy="40"
                    r={ringRadius}
                    stroke="#10B981"
                    strokeWidth="7"
                    strokeLinecap="round"
                    fill="none"
                    strokeDasharray={ringCirc}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center font-mono text-sm font-black text-[#1E1B4B] tabular-nums">
                  {latestQuizPct}%
                </div>
              </div>

              <div className="min-w-0 space-y-1">
                <div className="text-[11px] font-bold text-slate-500">{t.dashboard.yourLastQuiz}</div>
                <div className="text-sm font-extrabold text-[#1E1B4B]">
                  {snapshot.latestQuizAttempt
                    ? latestQuizPct >= 75
                      ? t.dashboard.excellent
                      : t.dashboard.keepPracticing
                    : t.dashboard.firstQuizHint}
                </div>
                {snapshot.latestQuizAttempt && (
                  <button
                    type="button"
                    onClick={() => onOpenQuizResult(snapshot.latestQuizAttempt!.id)}
                    className="text-[11px] font-bold text-violet-600 hover:underline cursor-pointer"
                  >
                    {t.dashboard.viewResult}
                  </button>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('quizzes')}
              className="w-full py-2 px-4 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#6366F1] hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{t.dashboard.takeNewQuiz}</span>
            </button>
          </div>

          {/* My Reports (3 cols) */}
          <div className="lg:col-span-3 rounded-3xl bg-white/95 border border-white p-5 shadow-[0_14px_34px_rgba(45,35,120,0.1)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-violet-600" />
                <h2 className="font-display text-sm font-extrabold text-[#1E1B4B]">
                  {t.dashboard.myReportsTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs font-bold text-violet-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>{t.dashboard.viewAll}</span>
                <DirArrow className="w-3 h-3" />
              </button>
            </div>

            <div className="flex items-end justify-between gap-3">
              <div className="flex items-end gap-1.5 h-16">
                {finalBars.map((val, idx) => (
                  <div
                    key={idx}
                    className={`w-3.5 rounded-t-md ${
                      val > 0
                        ? 'bg-gradient-to-t from-violet-600 to-cyan-400'
                        : 'bg-violet-100'
                    }`}
                    style={{ height: `${val > 0 ? Math.max(12, Math.round((val / 100) * 58)) : 6}px` }}
                  />
                ))}
              </div>
              <div className="text-end">
                <div className="font-mono text-xl font-black text-emerald-600 tabular-nums">
                  {snapshot.stats.overallProgress}%
                </div>
                <div className="text-[11px] font-bold text-slate-500">{t.dashboard.overallProgress}</div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-xl bg-[#F8F7FF] border border-violet-100 py-1.5 px-1">
                <div className="font-mono text-xs font-black text-[#1E1B4B] tabular-nums">
                  {Math.round(((snapshot.stats.totalStudyMinutes || 0) / 60) * 10) / 10}
                  {isAr ? 'س' : 'h'}
                </div>
                <div className="text-[10px] font-bold text-slate-500 truncate">
                  {isAr ? 'مذاكرة' : 'Studied'}
                </div>
              </div>
              <div className="rounded-xl bg-[#F8F7FF] border border-violet-100 py-1.5 px-1">
                <div className="font-mono text-xs font-black text-[#1E1B4B] tabular-nums">
                  {snapshot.stats.completedTasksTotal ?? 0}/{snapshot.stats.totalTasksCount ?? 0}
                </div>
                <div className="text-[10px] font-bold text-slate-500 truncate">
                  {isAr ? 'مهام' : 'Tasks'}
                </div>
              </div>
              <div className="rounded-xl bg-[#F8F7FF] border border-violet-100 py-1.5 px-1">
                <div className="font-mono text-xs font-black text-[#1E1B4B] tabular-nums">
                  {snapshot.stats.quizzesTakenCount ? `${snapshot.stats.avgQuizScore ?? 0}%` : '—'}
                </div>
                <div className="text-[10px] font-bold text-slate-500 truncate">
                  {isAr ? 'الاختبارات' : 'Quiz Avg'}
                </div>
              </div>
            </div>

            <div className="rounded-full bg-amber-100 border border-amber-200 px-3 py-1.5 text-center text-xs font-extrabold text-amber-900">
              {snapshot.profile.system_code === 'thanawiya' && snapshot.stats.projectedScore320 !== undefined && snapshot.stats.projectedScore320 > 0 ? (
                <span className="tabular-nums">
                  {isAr
                    ? `المتوقع: ${snapshot.stats.projectedScore320}/${snapshot.stats.targetScoreTotal || 320} · هدفك: ${snapshot.stats.targetScoreGoal || 304}${
                        snapshot.stats.nearestExamDaysLeft !== null && snapshot.stats.nearestExamDaysLeft !== undefined
                          ? ` · امتحان بعد ${snapshot.stats.nearestExamDaysLeft} يوم`
                          : ''
                      }`
                    : `Projected: ${snapshot.stats.projectedScore320}/${snapshot.stats.targetScoreTotal || 320} · Goal: ${snapshot.stats.targetScoreGoal || 304}${
                        snapshot.stats.nearestExamDaysLeft !== null && snapshot.stats.nearestExamDaysLeft !== undefined
                          ? ` · Exam in ${snapshot.stats.nearestExamDaysLeft}d`
                          : ''
                      }`}
                </span>
              ) : snapshot.stats.overallProgress >= 50 ? (
                t.dashboard.greatProgress
              ) : (
                t.dashboard.buildingMomentum
              )}
            </div>
          </div>

          {/* Leaderboard (3 cols) */}
          <div className="lg:col-span-3 rounded-3xl bg-white/95 border border-white p-5 shadow-[0_14px_34px_rgba(45,35,120,0.1)] flex flex-col justify-between gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Crown className="w-4 h-4 text-amber-500" />
                <h2 className="font-display text-sm font-extrabold text-[#1E1B4B]">
                  {t.dashboard.leaderboardTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => (onOpenLeaderboard ? onOpenLeaderboard() : onNavigate('study-hub'))}
                className="text-xs font-bold text-violet-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
              >
                <span>{t.dashboard.viewAll}</span>
                <DirArrow className="w-3 h-3" />
              </button>
            </div>

            {topLeaderboard.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                {isAr ? 'تتصدر القائمة فور إنجاز المهام والاختبارات!' : 'Complete tasks & quizzes to climb!'}
              </p>
            ) : (
              <div className="space-y-2">
                {topLeaderboard.map((entry, idx) => (
                  <div
                    key={entry.userId}
                    className={`flex items-center justify-between gap-2 px-3 py-2 rounded-2xl text-xs font-bold ${
                      idx === 0 || entry.isCurrentUser
                        ? 'bg-gradient-to-r from-[#2E236D] to-[#4C3BB5] text-white shadow'
                        : 'bg-[#F5F3FF] text-[#1E1B4B]'
                    }`}
                  >
                    <span className="truncate tabular-nums">
                      #{entry.rank} {entry.isCurrentUser ? t.dashboard.youLabel : (lang === 'ar' ? 'طالب' : 'Student')}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums shrink-0">
                      <Star className="w-3 h-3 text-amber-400 fill-amber-400" />
                      {entry.totalPoints.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* BOTTOM DREAMY STUDY TIP BAR (Directly beneath Row 2 — matching image_81de8525.png) */}
        <footer className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex-1 min-w-[260px] rounded-full bg-white/95 border border-white px-4 py-2.5 shadow-sm flex items-center gap-2.5 text-xs sm:text-sm text-[#1E1B4B]">
            <span className="w-7 h-7 rounded-full bg-amber-100 text-amber-500 flex items-center justify-center shrink-0">
              <Lightbulb className="w-4 h-4" />
            </span>
            <span className="truncate">
              <strong className="me-1.5">{t.dashboard.studyTipLabel}</strong>
              {t.dashboard.defaultTip}
            </span>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('mind-space')}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-white/95 hover:bg-white border border-white text-[#1E1B4B] text-xs sm:text-sm font-extrabold shadow-md cursor-pointer transition-all shrink-0"
          >
            <Rocket className="w-4 h-4 text-violet-600" />
            <span>{t.dashboard.dreamBigger}</span>
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
          </button>
        </footer>
      </div>
    </div>
  );
};
