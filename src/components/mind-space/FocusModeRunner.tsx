import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  Check,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Flame,
  Globe,
  Loader2,
  Menu,
  Pause,
  Play,
  RotateCcw,
  Send,
  Settings,
  Sparkles,
  Target,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { playSfx } from '../../utils/soundEngine';
import aiRobotScholar from '../../assets/images/ai_robot_scholar_1794604338351.jpg';
import { FocusSoundscapeWidget } from '../FocusSoundscapeWidget';
import { SoundControlsPill } from '../SoundControlsPill';
import { getTranslations } from '../../i18n/translations';
import {
  DashboardSnapshot,
  FocusSession,
  Language,
  LessonSummary,
  NavSection,
  TaskItem,
} from '../../types';

interface FocusModeRunnerProps {
  lang: Language;
  currentMindState: string;
  todayTasks: TaskItem[];
  subjects?: Array<{ id: number; name: string; name_ar: string }>;
  initialFocusSessionId?: number | null;
  onClearInitialFocus?: () => void;
  onBackToMindSpace: () => void;
  backLabel?: { en: string; ar: string };
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onOpenMaterial?: (materialId: number) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (msgEn: string, msgAr: string) => void;
}

export const FocusModeRunner: React.FC<FocusModeRunnerProps> = ({
  lang,
  currentMindState,
  todayTasks,
  subjects = [],
  initialFocusSessionId,
  onClearInitialFocus,
  onBackToMindSpace,
  backLabel,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onOpenMaterial,
  onRefreshSnapshot,
  onBuddyEvent,
}) => {
  const isAr = lang === 'ar';
  const t = getTranslations(lang);
  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  const [selectedState, setSelectedState] = useState(currentMindState || 'focused');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [focusSessions, setFocusSessions] = useState<FocusSession[]>([]);
  const [summaries, setSummaries] = useState<LessonSummary[]>([]);
  const [activeFocus, setActiveFocus] = useState<FocusSession | null>(null);
  const [activeSummary, setActiveSummary] = useState<LessonSummary | null>(null);
  const [loadingFocus, setLoadingFocus] = useState(true);

  const [durationMinutes, setDurationMinutes] = useState(25);
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [linkedTaskId, setLinkedTaskId] = useState<string>(todayTasks[0]?.id ? String(todayTasks[0].id) : '');
  const [freeSubjectId, setFreeSubjectId] = useState<string>(subjects[0]?.id ? String(subjects[0].id) : '');
  const [freeTitle, setFreeTitle] = useState('');
  const [startingStandalone, setStartingStandalone] = useState(false);
  const [completingSession, setCompletingSession] = useState(false);
  const [markTaskDoneOnFinish, setMarkTaskDoneOnFinish] = useState(true);
  const elapsedFocusRef = useRef(0);

  const [focusTab, setFocusTab] = useState<'recall' | 'summary'>('recall');
  const [revealedAnswer, setRevealedAnswer] = useState(false);
  const [recallInput, setRecallInput] = useState('');
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<{ isCorrect: boolean; feedback: string } | null>(null);
  const [atmosphere, setAtmosphere] = useState<'deep_cosmos' | 'rainy_library' | 'warm_cafe' | 'aurora_garden'>('deep_cosmos');

  const atmospheres: Record<
    'deep_cosmos' | 'rainy_library' | 'warm_cafe' | 'aurora_garden',
    { labelAr: string; labelEn: string; emoji: string; bg: string }
  > = {
    deep_cosmos: {
      labelAr: 'الفضاء العميق',
      labelEn: 'Deep Cosmos',
      emoji: '🌌',
      bg: 'radial-gradient(880px 420px at 80% 10%, rgba(124, 58, 237, 0.25), transparent), linear-gradient(155deg, #0D0A2B 0%, #191348 52%, #100C33 100%)',
    },
    rainy_library: {
      labelAr: 'مكتبة المطر',
      labelEn: 'Rainy Library',
      emoji: '🌧️',
      bg: 'radial-gradient(880px 420px at 20% 15%, rgba(56, 189, 248, 0.22), transparent), linear-gradient(155deg, #071929 0%, #0F2942 52%, #091326 100%)',
    },
    warm_cafe: {
      labelAr: 'كافيه الفجر الدافئ',
      labelEn: 'Warm Dawn Cafe',
      emoji: '☕',
      bg: 'radial-gradient(880px 420px at 78% 12%, rgba(245, 158, 11, 0.22), transparent), linear-gradient(155deg, #1E1325 0%, #2E1A36 52%, #180E24 100%)',
    },
    aurora_garden: {
      labelAr: 'حديقة الشفق',
      labelEn: 'Aurora Garden',
      emoji: '🌿',
      bg: 'radial-gradient(880px 420px at 75% 15%, rgba(16, 185, 129, 0.22), transparent), linear-gradient(155deg, #072226 0%, #0F3443 52%, #0B192C 100%)',
    },
  };

  const loadFocusOverview = useCallback(
    async (targetFocusId?: number | null) => {
      try {
        const res = await apiRequest<{ focusSessions: FocusSession[]; summaries: LessonSummary[] }>('/api/focus/overview');
        setFocusSessions(res.focusSessions);
        setSummaries(res.summaries);

        const pickId = targetFocusId ?? initialFocusSessionId;
        if (pickId) {
          const found = res.focusSessions.find((f) => f.id === pickId) || res.focusSessions[0] || null;
          if (found) {
            setActiveFocus(found);
            setDurationMinutes(found.duration_minutes || 25);
            setSecondsLeft(Math.max(60, (found.duration_minutes || 25) * 60 - (found.elapsed_seconds || 0)));
            const sum = res.summaries.find((s) => s.id === found.summary_id) || null;
            setActiveSummary(sum);
            setFocusTab('recall');
          }
        } else if (!activeFocus && res.focusSessions.length > 0) {
          const first = res.focusSessions[0];
          setActiveFocus(first);
          setDurationMinutes(first.duration_minutes || 25);
          setSecondsLeft((first.duration_minutes || 25) * 60);
          setActiveSummary(res.summaries.find((s) => s.id === first.summary_id) || null);
        }
      } catch (err) {
        setError(getLocalizedError(err, lang));
      } finally {
        setLoadingFocus(false);
      }
    },
    [initialFocusSessionId, lang]
  );

  useEffect(() => {
    loadFocusOverview(initialFocusSessionId);
  }, [loadFocusOverview, initialFocusSessionId]);

  useEffect(() => {
    setSelectedState(currentMindState || 'focused');
  }, [currentMindState]);

  useEffect(() => {
    if (!running) return;
    const isStandalone = activeFocus?.mode === 'standalone';
    const timer = setInterval(() => {
      elapsedFocusRef.current += 1;
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setRunning(false);
          playSfx('focusBell');
          setStatusMsg(
            isStandalone
              ? isAr
                ? 'انتهى وقت المؤقت! أحسنت — اضغط "إنهاء الجلسة وتسجيل النقاط" لحفظ إنجازك.'
                : 'Focus timer finished! Great job — click "Finish & Log Session" to save your progress.'
              : isAr
                ? 'انتهى وقت المؤقت! كمّل أسئلة الاسترجاع النشط عشان نثبت إن الدرس اتفهم.'
                : 'Focus timer finished! Complete the active-recall checks to verify comprehension.'
          );
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [running, isAr, activeFocus?.mode]);

  const handleSelectState = async (stateId: string) => {
    setError(null);
    setStatusMsg(null);
    setSelectedState(stateId);

    const minsForState =
      stateId === 'distracted' ? 15 : stateId === 'need_break' ? 10 : stateId === 'ready_challenge' ? 40 : 25;
    setDurationMinutes(minsForState);
    setSecondsLeft(minsForState * 60);
    setRunning(false);

    try {
      const res = await apiRequest<{
        snapshot: DashboardSnapshot;
        adapted?: { movedCount: number; messageEn: string; messageAr: string } | null;
      }>('/api/mind-space', {
        method: 'POST',
        body: JSON.stringify({ state: stateId, adaptPlan: true }),
      });
      onRefreshSnapshot(res.snapshot);
      if (res.adapted && res.adapted.movedCount > 0) {
        const msg = isAr ? res.adapted.messageAr : res.adapted.messageEn;
        setStatusMsg(msg);
        onBuddyEvent(res.adapted.messageEn, res.adapted.messageAr);
      } else {
        setStatusMsg(
          isAr
            ? 'اتحدثت حالة تركيزك واتظبط المؤقت بناءً عليها.'
            : 'Study state saved and timer adapted to your focus.'
        );
      }
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleLaunchSummaryInFocus = async (summaryId: number) => {
    setError(null);
    try {
      const res = await apiRequest<{ focusSession: FocusSession; summary: LessonSummary }>('/api/focus/sessions', {
        method: 'POST',
        body: JSON.stringify({ summaryId }),
      });
      setActiveFocus(res.focusSession);
      setActiveSummary(res.summary);
      setRevealedAnswer(false);
      setLastFeedback(null);
      setFocusTab('recall');
      loadFocusOverview(res.focusSession.id);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleStartStandaloneFocus = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setError(null);
    setStatusMsg(null);
    setStartingStandalone(true);
    try {
      const res = await apiRequest<{ focusSession: FocusSession; summary: LessonSummary | null }>('/api/focus/sessions', {
        method: 'POST',
        body: JSON.stringify({
          mode: 'standalone',
          subjectId: freeSubjectId ? Number(freeSubjectId) : null,
          taskId: linkedTaskId ? Number(linkedTaskId) : null,
          lessonTitle: freeTitle.trim() || undefined,
          durationMinutes,
          language: lang,
        }),
      });
      setActiveFocus(res.focusSession);
      setActiveSummary(null);
      setDurationMinutes(res.focusSession.duration_minutes || durationMinutes);
      setSecondsLeft((res.focusSession.duration_minutes || durationMinutes) * 60);
      elapsedFocusRef.current = 0;
      setRunning(true);
      playSfx('focusBell');
      setRevealedAnswer(false);
      setLastFeedback(null);
      setFocusTab('recall');
      setFreeTitle('');
      setStatusMsg(
        isAr
          ? `بدأت جلسة التركيز "${res.focusSession.lesson_title}" — التايمر شغال دلوقتي!`
          : `Started standalone focus session "${res.focusSession.lesson_title}" — Pomodoro timer running!`
      );
      loadFocusOverview(res.focusSession.id);
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setStartingStandalone(false);
    }
  };

  const handleCompleteFocusSession = async () => {
    if (!activeFocus || completingSession) return;
    setCompletingSession(true);
    setError(null);
    try {
      const res = await apiRequest<{ focusSession: FocusSession; snapshot: DashboardSnapshot }>(
        `/api/focus/sessions/${activeFocus.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'completed',
            elapsedSeconds: Math.max(elapsedFocusRef.current, activeFocus.elapsed_seconds || 0),
            completeLinkedTask: Boolean(markTaskDoneOnFinish && activeFocus.task_id),
          }),
        }
      );
      setRunning(false);
      setActiveFocus(res.focusSession);
      onRefreshSnapshot(res.snapshot);
      playSfx('xp');
      setStatusMsg(
        isAr
          ? `تم إنهاء جلسة التركيز بنجاح وإضافة نقاط الخبرة إلى رصيدك!`
          : `Focus session completed! XP points awarded to your progress.`
      );
      onBuddyEvent(
        `Completed a focused study block on ${res.focusSession.lesson_title}!`,
        `أحسنت! أنهيت جلسة تركيز كاملة على ${res.focusSession.lesson_title}!`
      );
      loadFocusOverview(res.focusSession.id);
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setCompletingSession(false);
    }
  };

  const handleSelectDuration = async (mins: number) => {
    setRunning(false);
    setDurationMinutes(mins);
    setSecondsLeft(mins * 60);
    if (activeFocus) {
      apiRequest(`/api/focus/sessions/${activeFocus.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ durationMinutes: mins }),
      }).catch(() => {});
    }
  };

  const handleToggleTimer = () => {
    const next = !running;
    setRunning(next);
    playSfx(next ? 'focusBell' : 'toggleOff');
    if (next && activeFocus && activeFocus.status === 'ready') {
      apiRequest(`/api/focus/sessions/${activeFocus.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'active' }),
      }).catch(() => {});
    }
  };

  const handleSubmitRecall = async (opts: { answer?: string; selfRatedCorrect?: boolean }) => {
    if (!activeFocus || submittingAnswer) return;
    const items = activeFocus.recallItems || [];
    const current = items[activeFocus.current_item_index || 0] || items[0];
    if (!current) return;

    setSubmittingAnswer(true);
    setError(null);
    try {
      const res = await apiRequest<{
        isCorrect: boolean;
        feedback: string;
        allMastered: boolean;
        focusSession: FocusSession;
        snapshot: DashboardSnapshot;
      }>(`/api/focus/sessions/${activeFocus.id}/answer`, {
        method: 'POST',
        body: JSON.stringify({
          itemId: current.id,
          answer: opts.answer,
          selfRatedCorrect: opts.selfRatedCorrect,
          language: lang,
        }),
      });
      setActiveFocus(res.focusSession);
      setLastFeedback({ isCorrect: res.isCorrect, feedback: res.feedback });
      setRecallInput('');
      setRevealedAnswer(false);
      onRefreshSnapshot(res.snapshot);
      playSfx(res.allMastered ? 'xp' : res.isCorrect ? 'correct' : 'wrong');
      if (res.allMastered) {
        onBuddyEvent(
          `Completed Focus Mode revision for ${activeFocus.lesson_title}!`,
          `برافو! أتممت مراجعة Focus Mode بنجاح لدرس ${activeFocus.lesson_title}!`
        );
      }
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setSubmittingAnswer(false);
    }
  };

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const recallItems = activeFocus?.recallItems || [];
  const currentItemIdx = Math.min(activeFocus?.current_item_index || 0, Math.max(0, recallItems.length - 1));
  const currentRecall = recallItems[currentItemIdx] || null;
  const masteredCount = recallItems.filter((r) => r.mastered).length;

  return (
    <div
      className="min-h-screen w-full text-white relative overflow-x-clip transition-all duration-700"
      style={{
        background: atmospheres[atmosphere].bg,
      }}
    >
      <div className="relative z-10 max-w-[1400px] mx-auto px-3.5 sm:px-6 py-4 space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 rounded-xl bg-white/10 text-white cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] flex items-center justify-center shadow-[0_0_20px_rgba(139,92,246,0.5)]">
              <Flame className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                {isAr ? 'Focus Mode · المراجعة النشطة' : 'Focus Mode · Active Recall Study'}
              </h1>
              <p className="text-xs text-indigo-200/80">
                {isAr
                  ? 'راجع ملخصات المساعد الذكي بالاسترجاع النشط ونظّم وقت تركيزك.'
                  : 'Review saved AI lesson summaries with active recall and focus timer.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => {
                onClearInitialFocus?.();
                onBackToMindSpace();
              }}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <BackArrow className="w-3.5 h-3.5" />
              <span>
                {backLabel
                  ? isAr
                    ? backLabel.ar
                    : backLabel.en
                  : isAr
                    ? 'العودة إلى Mind Space'
                    : 'Back to Mind Space'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('ai-assistant')}
              className="px-3.5 py-2 rounded-xl bg-violet-600/35 hover:bg-violet-600/55 border border-violet-300/35 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isAr ? 'ارجع للمساعد الذكي' : 'AI Assistant'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleLang}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-indigo-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>
            <SoundControlsPill lang={lang} />
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {statusMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-100 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Cinematic Study Atmosphere Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 p-2.5 rounded-2xl bg-[#110D33]/75 border border-white/10">
          <span className="text-[11px] font-extrabold text-cyan-200 px-2">
            {isAr ? '🎨 الجو السينمائي للتركيز:' : '🎨 Study Atmosphere:'}
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {(Object.keys(atmospheres) as Array<keyof typeof atmospheres>).map((key) => {
              const item = atmospheres[key];
              const active = atmosphere === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setAtmosphere(key)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                    active
                      ? 'bg-white/20 border border-cyan-300/60 text-white shadow'
                      : 'bg-white/5 border border-transparent text-indigo-200 hover:bg-white/10'
                  }`}
                >
                  <span>{item.emoji}</span>
                  <span>{isAr ? item.labelAr : item.labelEn}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/25 p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-300" />
                  <span>{t.mindSpacePage.timerTitle}</span>
                </h2>
                <div className="flex items-center gap-1">
                  {[15, 25, 40].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSelectDuration(m)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer ${
                        durationMinutes === m
                          ? 'bg-violet-600 text-white'
                          : 'bg-white/10 text-indigo-200 hover:bg-white/20'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>

              <div className="text-center py-3">
                <div className="font-mono text-5xl sm:text-6xl font-extrabold tracking-tight tabular-nums text-white">
                  {mins}:{secs}
                </div>
                <div className="flex items-center justify-center gap-3 mt-5">
                  <button
                    type="button"
                    onClick={handleToggleTimer}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-bold bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 rounded-xl shadow-lg cursor-pointer"
                  >
                    {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                    <span>{running ? t.mindSpacePage.pauseTimer : t.mindSpacePage.startTimer}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRunning(false);
                      setSecondsLeft(durationMinutes * 60);
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold bg-white/10 hover:bg-white/20 rounded-xl cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{t.mindSpacePage.resetTimer}</span>
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-white/10 space-y-2.5">
                <div className="text-xs font-extrabold text-cyan-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isAr ? 'ابدأ جلسة تركيز حرة (بومودورو)' : 'Start Free Pomodoro Focus Session'}</span>
                </div>
                <form onSubmit={handleStartStandaloneFocus} className="space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select
                      value={freeSubjectId}
                      onChange={(e) => setFreeSubjectId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#100C2E] border border-white/15 rounded-xl text-white"
                    >
                      <option value="">{isAr ? 'اختر المادة (اختياري)' : 'Subject (optional)'}</option>
                      {subjects.map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          {isAr ? sub.name_ar || sub.name : sub.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={linkedTaskId}
                      onChange={(e) => setLinkedTaskId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#100C2E] border border-white/15 rounded-xl text-white"
                    >
                      <option value="">{isAr ? 'ربط بمهمة اليوم (اختياري)' : 'Link today task (optional)'}</option>
                      {todayTasks.map((tk) => (
                        <option key={tk.id} value={tk.id}>
                          {tk.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="text"
                    value={freeTitle}
                    onChange={(e) => setFreeTitle(e.target.value)}
                    placeholder={isAr ? 'هتذاكر إيه في الجلسة دي؟ (مثال: مراجعة قوانين الحركة)' : 'What are you focusing on? (optional title)'}
                    className="w-full px-3 py-2 text-xs bg-[#100C2E] border border-white/15 rounded-xl text-white placeholder:text-indigo-300/50"
                  />
                  <button
                    type="submit"
                    disabled={startingStandalone}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#06B6D4] to-[#6366F1] hover:brightness-110 text-xs font-extrabold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {startingStandalone ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isAr ? `ابدأ جلسة تركيز (${durationMinutes} دقيقة)` : `Launch ${durationMinutes}m Focus Session`}</span>
                  </button>
                </form>
              </div>
            </div>

            <FocusSoundscapeWidget lang={lang} />

            <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-5 shadow-xl space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-violet-300" />
                  <span>{isAr ? 'ملخصات وجلسات المراجعة المحفوظة' : 'Saved Lesson Summaries'}</span>
                </h2>
                <span className="text-[11px] text-indigo-300/80 tabular-nums">{summaries.length}</span>
              </div>

              {loadingFocus ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-indigo-200">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isAr ? 'بنحمل ملخصاتك...' : 'Loading summaries...'}</span>
                </div>
              ) : summaries.length === 0 && focusSessions.length === 0 ? (
                <div className="p-4 rounded-2xl bg-white/5 border border-white/10 text-xs text-indigo-200/85 space-y-2.5">
                  <p>
                    {isAr
                      ? 'لسه مفيش ملخصات دروس مجهزة لـ Focus Mode. ابدأ درس مع المساعد الذكي واضغط "ابدأ Focus Mode".'
                      : 'No lesson summaries prepared yet. Study a lesson in AI Assistant first.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('ai-assistant')}
                    className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
                  >
                    {isAr ? 'افتح AI Assistant' : 'Open AI Assistant'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {summaries.map((sum) => {
                    const linkedFocus = focusSessions.find((f) => f.summary_id === sum.id);
                    const isSelected = activeSummary?.id === sum.id || activeFocus?.summary_id === sum.id;
                    return (
                      <button
                        key={sum.id}
                        type="button"
                        onClick={() => handleLaunchSummaryInFocus(sum.id)}
                        className={`w-full p-3 rounded-2xl border text-start flex items-center justify-between gap-2.5 cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-violet-600/30 border-violet-300'
                            : 'bg-[#110D33]/80 border-white/10 hover:border-violet-400/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{sum.lesson_title}</div>
                          <div className="text-[10.5px] text-indigo-200/75 truncate tabular-nums">
                            {isAr ? sum.subject_name_ar || sum.subject_name : sum.subject_name} ·{' '}
                            {linkedFocus
                              ? `${linkedFocus.correct_count}/${Math.max(1, linkedFocus.recallItems.length)} ${isAr ? 'متقن' : 'recalled'}`
                              : isAr ? 'جاهز للمراجعة' : 'Ready'}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-lg shrink-0 ${
                            linkedFocus?.status === 'completed'
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : 'bg-violet-500/25 text-violet-200'
                          }`}
                        >
                          {linkedFocus?.status === 'completed' ? (isAr ? 'مكتمل' : 'Done') : isAr ? 'راجع' : 'Review'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-5 shadow-xl space-y-3">
              <h2 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                <Brain className="w-4 h-4 text-cyan-300" />
                <span>{t.mindSpacePage.checkInTitle}</span>
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {t.mindSpacePage.states.map((st) => {
                  const active = selectedState === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => handleSelectState(st.id)}
                      className={`p-3 rounded-xl border text-start transition-colors cursor-pointer ${
                        active
                          ? 'border-violet-400 bg-violet-600/25 text-white'
                          : 'border-white/10 bg-[#110D33]/75 hover:border-violet-400/35 text-indigo-100'
                      }`}
                    >
                      <div className="font-bold text-xs">{st.label}</div>
                      <div className="text-[10.5px] text-indigo-200/75 mt-0.5 line-clamp-2">{st.desc}</div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-indigo-300/70">{t.mindSpacePage.disclaimer}</p>
            </div>
          </div>

          <div className="lg:col-span-7">
            {activeFocus ? (
              <div className="rounded-3xl bg-[#181343]/95 border border-violet-300/25 p-5 sm:p-6 shadow-2xl space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-cyan-300">
                      {isAr ? 'جلسة مراجعة Focus Mode متصلة بالملخص' : 'AI-Prepared Focus Revision Session'}
                    </div>
                    <h2 className="font-display text-lg sm:text-xl font-extrabold text-white mt-0.5 truncate">
                      {activeFocus.lesson_title}
                    </h2>
                    <div className="text-xs text-indigo-200/80 mt-0.5 flex flex-wrap items-center gap-2">
                      <span>{isAr ? activeFocus.subject_name_ar || activeFocus.subject_name : activeFocus.subject_name}</span>
                      {activeFocus.material_title && (
                        <>
                          <span aria-hidden="true">·</span>
                          {onOpenMaterial && activeFocus.material_id ? (
                            <button
                              type="button"
                              onClick={() => onOpenMaterial(activeFocus.material_id!)}
                              className="text-violet-300 hover:underline cursor-pointer"
                            >
                              {activeFocus.material_title}
                            </button>
                          ) : (
                            <span>{activeFocus.material_title}</span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-1 p-1 rounded-xl bg-[#100C2E] border border-white/10">
                      <button
                        type="button"
                        onClick={() => setFocusTab('recall')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                          focusTab === 'recall' ? 'bg-violet-600 text-white' : 'text-indigo-200 hover:text-white'
                        }`}
                      >
                        {isAr ? 'استرجاع نشط' : 'Active Recall'}
                      </button>
                      {activeSummary && (
                        <button
                          type="button"
                          onClick={() => setFocusTab('summary')}
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                            focusTab === 'summary' ? 'bg-violet-600 text-white' : 'text-indigo-200 hover:text-white'
                          }`}
                        >
                          {isAr ? 'ملخص الدرس' : 'Lesson Summary'}
                        </button>
                      )}
                    </div>

                    {activeFocus.status !== 'completed' ? (
                      <button
                        type="button"
                        disabled={completingSession}
                        onClick={handleCompleteFocusSession}
                        className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-55"
                      >
                        {completingSession ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                        <span>{isAr ? 'إنهاء الجلسة وكسب XP' : 'Complete & Earn XP'}</span>
                      </button>
                    ) : (
                      <span className="px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/35 text-xs font-bold text-emerald-200 inline-flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        <span>{isAr ? 'جلسة مكتملة' : 'Completed'}</span>
                      </span>
                    )}
                  </div>
                </div>

                {activeFocus.task_id && activeFocus.status !== 'completed' && (
                  <label className="flex items-center gap-2 text-xs text-cyan-200/90 cursor-pointer bg-cyan-500/10 border border-cyan-400/25 rounded-xl px-3.5 py-2">
                    <input
                      type="checkbox"
                      checked={markTaskDoneOnFinish}
                      onChange={(e) => setMarkTaskDoneOnFinish(e.target.checked)}
                      className="accent-cyan-400"
                    />
                    <span>
                      {isAr
                        ? 'عند إنهاء جلسة التركيز، حدّد المهمة المرتبطة كمكتملة تلقائياً'
                        : 'Also mark the linked Today Task as completed when finishing this session'}
                    </span>
                  </label>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-indigo-100">
                      {isAr
                        ? `نقاط المراجعة المتقنة: ${masteredCount} من ${Math.max(1, recallItems.length)}`
                        : `Mastered recall points: ${masteredCount} of ${Math.max(1, recallItems.length)}`}
                    </span>
                    <span className="font-mono font-bold text-cyan-300 tabular-nums">
                      {recallItems.length > 0 ? Math.round((masteredCount / recallItems.length) * 100) : 0}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#38BDF8] transition-all"
                      style={{ width: `${recallItems.length > 0 ? (masteredCount / recallItems.length) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                {focusTab === 'recall' ? (
                  currentRecall ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap gap-1.5">
                        {recallItems.map((it, idx) => (
                          <button
                            key={it.id}
                            type="button"
                            onClick={() => {
                              setActiveFocus({ ...activeFocus, current_item_index: idx });
                              setRevealedAnswer(false);
                              setLastFeedback(null);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer tabular-nums inline-flex items-center gap-1 ${
                              idx === currentItemIdx
                                ? 'bg-violet-600 border-violet-300 text-white'
                                : it.mastered
                                  ? 'bg-emerald-500/20 border-emerald-400/35 text-emerald-200'
                                  : it.needsRepeat
                                    ? 'bg-amber-500/20 border-amber-400/35 text-amber-200'
                                    : 'bg-white/5 border-white/10 text-indigo-200'
                            }`}
                          >
                            {it.mastered && <Check className="w-3 h-3" />}
                            <span>{idx + 1}. {it.concept.slice(0, 22)}</span>
                          </button>
                        ))}
                      </div>

                      <div className="p-5 rounded-2xl bg-gradient-to-br from-[#231B5B] to-[#130E3B] border border-violet-300/30 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-cyan-200">
                            {currentRecall.needsRepeat
                              ? isAr ? `نقطة محتاجة إعادة تثبيت · ${currentRecall.concept}` : `Revisit Concept · ${currentRecall.concept}`
                              : currentRecall.concept}
                          </span>
                          <span className="text-[11px] text-indigo-300/80">
                            {isAr ? `صفحة ${currentRecall.sourcePages}` : `Page ${currentRecall.sourcePages}`}
                          </span>
                        </div>

                        <div className="text-base sm:text-lg font-extrabold text-white leading-relaxed">
                          {currentRecall.prompt}
                        </div>

                        {revealedAnswer ? (
                          <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/35 space-y-2">
                            <div className="text-xs font-bold text-emerald-200 flex items-center gap-1.5">
                              <Eye className="w-3.5 h-3.5" />
                              <span>{isAr ? 'الإجابة النموذجية من ملخصك:' : 'Model Answer from Summary:'}</span>
                            </div>
                            <p className="text-sm text-white font-semibold leading-relaxed">{currentRecall.hiddenAnswer}</p>
                            <div className="flex flex-wrap gap-2 pt-2">
                              <button
                                type="button"
                                disabled={submittingAnswer}
                                onClick={() => handleSubmitRecall({ selfRatedCorrect: true })}
                                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
                              >
                                {isAr ? 'افتكرتها صح ✓' : 'I Recalled It ✓'}
                              </button>
                              <button
                                type="button"
                                disabled={submittingAnswer}
                                onClick={() => handleSubmitRecall({ selfRatedCorrect: false })}
                                className="px-4 py-2 rounded-xl bg-amber-600/80 hover:bg-amber-600 text-xs font-bold text-white cursor-pointer"
                              >
                                {isAr ? 'محتاج أكررها تاني' : 'Need Another Pass'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {currentRecall.options && currentRecall.options.length >= 2 && (
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {currentRecall.options.map((opt, idx) => (
                                  <button
                                    key={idx}
                                    type="button"
                                    disabled={submittingAnswer}
                                    onClick={() => handleSubmitRecall({ answer: opt })}
                                    className="p-3 rounded-xl bg-[#100C2E] border border-violet-300/25 hover:border-violet-400 text-start text-xs sm:text-sm font-semibold text-indigo-100 cursor-pointer"
                                  >
                                    {opt}
                                  </button>
                                ))}
                              </div>
                            )}

                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                if (recallInput.trim()) handleSubmitRecall({ answer: recallInput.trim() });
                              }}
                              className="flex flex-col sm:flex-row gap-2"
                            >
                              <input
                                type="text"
                                value={recallInput}
                                onChange={(e) => setRecallInput(e.target.value)}
                                placeholder={isAr ? 'اكتب اللي فاكرو الأول قبل ما تكشف الإجابة...' : 'Type your recall answer before revealing...'}
                                className="flex-1 px-4 py-2.5 rounded-xl bg-[#0D0A28] border border-white/15 text-xs sm:text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-violet-400"
                              />
                              <button
                                type="submit"
                                disabled={!recallInput.trim() || submittingAnswer}
                                className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                              >
                                {submittingAnswer ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                                <span>{isAr ? 'تحقق من إجابتي' : 'Check Answer'}</span>
                              </button>
                            </form>

                            <button
                              type="button"
                              onClick={() => {
                                playSfx('flip');
                                setRevealedAnswer(true);
                              }}
                              className="text-xs font-semibold text-violet-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <EyeOff className="w-3.5 h-3.5" />
                              <span>{isAr ? 'اكشف الإجابة المخفية وقارن بنفسك' : 'Reveal hidden answer to self-check'}</span>
                            </button>
                          </div>
                        )}

                        {lastFeedback && (
                          <div
                            className={`p-3.5 rounded-2xl border flex items-center gap-3 ${
                              lastFeedback.isCorrect
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                                : 'bg-amber-500/15 border-amber-400/35 text-amber-100'
                            }`}
                          >
                            <img
                              src={aiRobotScholar}
                              alt="Coach"
                              className="w-10 h-10 rounded-full object-cover border border-violet-300/40 shrink-0"
                            />
                            <p className="text-xs sm:text-sm font-semibold leading-relaxed">{lastFeedback.feedback}</p>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="p-6 rounded-2xl bg-white/5 text-center text-xs text-indigo-200">
                      {isAr ? 'افتح تبويب "ملخص الدرس" لاستعراض كل المفاهيم والقوانين.' : 'Switch to Lesson Summary tab to review concepts.'}
                    </div>
                  )
                ) : activeSummary ? (
                  <div className="space-y-4 max-h-[520px] overflow-y-auto pe-1">
                    {activeSummary.overview && (
                      <p className="text-sm text-indigo-100/95 leading-relaxed">{activeSummary.overview}</p>
                    )}
                    {activeSummary.definitions.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold text-violet-200">{isAr ? 'التعريفات الأساسية' : 'Key Definitions'}</div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {activeSummary.definitions.map((d, i) => (
                            <div key={i} className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs space-y-1">
                              <div className="font-bold text-white">{d.term}</div>
                              <p className="text-indigo-100/85">{d.definition}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                    {activeSummary.formulas.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-extrabold text-cyan-200">{isAr ? 'القوانين والقواعد' : 'Formulas & Rules'}</div>
                        {activeSummary.formulas.map((f, i) => (
                          <div key={i} className="p-3 rounded-xl bg-[#0D0A28] border border-cyan-400/25 flex flex-wrap justify-between gap-2 text-xs">
                            <code className="font-mono font-bold text-cyan-200" dir="ltr">{f.formula}</code>
                            <span className="text-indigo-100/85">{f.meaning}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-8 text-center space-y-4 shadow-2xl">
                <div className="w-20 h-20 rounded-3xl overflow-hidden border-2 border-violet-400/45 mx-auto shadow-[0_0_24px_rgba(139,92,246,0.4)]">
                  <img loading="lazy" decoding="async" src={aiRobotScholar} alt="Focus Coach" className="w-full h-full object-cover object-top" />
                </div>
                <h2 className="font-display text-xl font-extrabold text-white">
                  {isAr ? 'جاهز لجلسة تركيز ومراجعة نشطة؟' : 'Ready for Deep Focus & Active Recall?'}
                </h2>
                <p className="text-xs sm:text-sm text-indigo-100/80 max-w-md mx-auto leading-relaxed">
                  {isAr
                    ? 'تقدر تبدأ جلسة بومودورو حرة مباشرة من اللوحة الجانبية (اختار المادة أو المهمة واضغط ابدأ)، أو تختار ملخص درس من المساعد الذكي.'
                    : 'Launch a free Pomodoro focus session right from the left panel, or pick a saved AI lesson summary.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleStartStandaloneFocus()}
                    disabled={startingStandalone}
                    className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#06B6D4] to-[#6366F1] text-xs sm:text-sm font-extrabold text-white shadow-lg inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>{isAr ? `ابدأ جلسة تركيز سريعة (${durationMinutes} دقيقة)` : `Start Quick ${durationMinutes}m Focus`}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('ai-assistant')}
                    className="px-5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs sm:text-sm font-extrabold text-white inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Target className="w-4 h-4" />
                    <span>{isAr ? 'ابدأ درس في AI Assistant' : 'Study a Lesson in AI Assistant'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
