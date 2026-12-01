import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BookOpen,
  Calculator,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  FileText,
  Globe,
  HelpCircle,
  History,
  Layers,
  Loader2,
  Menu,
  Play,
  PlayCircle,
  Send,
  Settings,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import aiRobotScholar from '../assets/images/ai_robot_scholar_1794604338351.jpg';
import {
  AiSessionInteraction,
  AiStudySession,
  AiTutorDashboardData,
  AiWeakTopicBridge,
  DashboardSnapshot,
  FocusSession,
  Language,
  LessonSummary,
  NavSection,
  QuizSummaryItem,
  StudyModeType,
  SubjectItem,
  TaskItem,
} from '../types';
import { SubjectMaterialPicker } from './ai-tutor/SubjectMaterialPicker';
import { StudySessionWorkspace } from './ai-tutor/StudySessionWorkspace';
import { SoundControlsPill } from './SoundControlsPill';
import { SpeakAiButton } from './SpeakAiButton';
import { getSoundPreferences, playAiVoice, playSfx } from '../utils/soundEngine';

interface AiAssistantViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  initialPrompt?: string | null;
  initialMaterialId?: number | null;
  initialWeakTopicBridge?: AiWeakTopicBridge | null;
  onClearInitialPrompt: () => void;
  onClearWeakBridge?: () => void;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onOpenFocusMode: (focusSession: FocusSession) => void;
  onOpenQuiz: (quizId: number) => void;
  onOpenMaterial: (materialId: number) => void;
}

export const AiAssistantView: React.FC<AiAssistantViewProps> = ({
  lang,
  snapshot,
  initialPrompt,
  initialMaterialId,
  initialWeakTopicBridge,
  onClearInitialPrompt,
  onClearWeakBridge,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onRefreshSnapshot,
  onOpenFocusMode,
  onOpenQuiz,
  onOpenMaterial,
}) => {
  const isAr = lang === 'ar';
  const [dash, setDash] = useState<AiTutorDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Flow state: null (dashboard), selecting subject, or active study session
  const [selectedSubject, setSelectedSubject] = useState<SubjectItem | null>(null);
  const [selectedTask, setSelectedTask] = useState<TaskItem | null>(null);
  const [desiredMode, setDesiredMode] = useState<StudyModeType>('explain');

  const [activeSession, setActiveSession] = useState<AiStudySession | null>(null);
  const [sessionInteractions, setSessionInteractions] = useState<AiSessionInteraction[]>([]);
  const [sessionSummary, setSessionSummary] = useState<LessonSummary | null>(null);
  const [sessionAutoQuiz, setSessionAutoQuiz] = useState<QuizSummaryItem | null>(null);
  const [resumingId, setResumingId] = useState<number | null>(null);

  // Header notifications dropdown
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);

  // Quick Q&A fallback when navigated from Dashboard Quick Prompt
  const [quickChatReply, setQuickChatReply] = useState<string | null>(null);
  const [quickAskInput, setQuickAskInput] = useState('');
  const [quickSubjectId, setQuickSubjectId] = useState<number | null>(null);
  const [quickConversationId, setQuickConversationId] = useState<number | null>(null);
  const [quickSending, setQuickSending] = useState(false);

  const loadDashboard = useCallback(async () => {
    setError(null);
    try {
      const data = await apiRequest<AiTutorDashboardData>('/api/ai-tutor/dashboard');
      setDash(data);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const lastMaterialIdRef = useRef<number | null>(null);
  const lastWeakBridgeKeyRef = useRef<string | null>(null);
  const lastInitialPromptRef = useRef<string | null>(null);

  // Handle incoming material shortcut from My Materials ("اسأل AI عن الملف")
  useEffect(() => {
    if (!initialMaterialId) {
      lastMaterialIdRef.current = null;
      return;
    }
    if (!dash) return;
    if (lastMaterialIdRef.current === initialMaterialId) return;
    lastMaterialIdRef.current = initialMaterialId;

    let cancelled = false;
    const matSubj = dash.subjects.find((s) =>
      snapshot.subjects.some((ss) => ss.id === s.id)
    );
    apiRequest<{ material: { id: number; title: string; subject_id: number | null } }>(
      `/api/ai-tutor/materials/${initialMaterialId}/preview`
    )
      .then((res) => {
        if (cancelled) return;
        const subj = dash.subjects.find((s) => s.id === res.material.subject_id) || matSubj || dash.subjects[0] || null;
        if (subj) {
          setSelectedSubject(subj);
          setSelectedTask({
            id: 0,
            subject_id: subj.id,
            material_id: res.material.id,
            title: res.material.title,
            description: '',
            scheduled_date: dash.today,
            start_time: '',
            end_time: '',
            duration_minutes: 25,
            task_type: 'study',
            status: 'pending',
            priority: 'medium',
            source: 'material',
          });
          setActiveSession(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialMaterialId, dash, snapshot.subjects]);

  // Handle incoming weak-topic bridge from Quizzes ("ذاكر النقط الصعبة مع AI Assistant")
  useEffect(() => {
    if (!initialWeakTopicBridge) {
      lastWeakBridgeKeyRef.current = null;
      return;
    }
    if (!dash) return;
    const bridgeKey = `${initialWeakTopicBridge.subjectId || 0}:${initialWeakTopicBridge.materialId || 0}:${initialWeakTopicBridge.weakTopics.join('|')}`;
    if (lastWeakBridgeKeyRef.current === bridgeKey) return;
    lastWeakBridgeKeyRef.current = bridgeKey;

    let cancelled = false;
    const topicsStr = initialWeakTopicBridge.weakTopics.join('، ');
    const targetSubj =
      dash.subjects.find((s) => s.id === initialWeakTopicBridge.subjectId) || dash.subjects[0] || null;

    if (initialWeakTopicBridge.materialId && targetSubj) {
      setSelectedSubject(targetSubj);
      setSelectedTask({
        id: 0,
        subject_id: targetSubj.id,
        material_id: initialWeakTopicBridge.materialId,
        title: initialWeakTopicBridge.lessonTitle || topicsStr,
        description: topicsStr,
        scheduled_date: dash.today,
        start_time: '',
        end_time: '',
        duration_minutes: 25,
        task_type: 'revision',
        status: 'pending',
        priority: 'high',
        source: 'quiz',
      });
      setActiveSession(null);
    }

    const promptMsg = isAr
      ? `اشرحلي ببساطة النقط اللي غلطت فيها في الكويز (${topicsStr})${
          initialWeakTopicBridge.sourcePages ? ` من صفحات ${initialWeakTopicBridge.sourcePages}` : ''
        } واديني مثال توضيحي وسؤال سريع أتأكد بيه إني فهمتها.`
      : `Explain the weak concepts I missed in my quiz (${topicsStr})${
          initialWeakTopicBridge.sourcePages ? ` from pages ${initialWeakTopicBridge.sourcePages}` : ''
        }, give me a clear example, and test me with a quick check.`;

    setQuickSending(true);
    apiRequest<{ conversationId?: number; reply: string; snapshot: DashboardSnapshot }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({
        message: promptMsg,
        language: lang,
        subjectId: initialWeakTopicBridge.subjectId || targetSubj?.id || null,
        materialId: initialWeakTopicBridge.materialId || null,
      }),
    })
      .then((res) => {
        if (cancelled) return;
        setQuickChatReply(res.reply);
        onRefreshSnapshot(res.snapshot);
        playSfx('aiReady');
        if (getSoundPreferences().autoSpeakAi) {
          playAiVoice(res.reply, lang, { id: 'ai-assistant-quick-reply' });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        playSfx('error');
        setError(getLocalizedError(err, lang));
      })
      .finally(() => {
        if (cancelled) return;
        setQuickSending(false);
        onClearWeakBridge?.();
      });
    return () => {
      cancelled = true;
    };
  }, [initialWeakTopicBridge, dash, isAr, lang, onClearWeakBridge, onRefreshSnapshot]);

  // Handle incoming quick prompt from Dashboard / StudyHub
  useEffect(() => {
    if (!initialPrompt) {
      lastInitialPromptRef.current = null;
      return;
    }
    if (lastInitialPromptRef.current === initialPrompt) return;
    lastInitialPromptRef.current = initialPrompt;

    let cancelled = false;
    setQuickSending(true);
    apiRequest<{ reply: string; snapshot: DashboardSnapshot }>('/api/ai/chat', {
      method: 'POST',
      body: JSON.stringify({
        message: initialPrompt,
        language: lang,
        materialId: initialMaterialId || null,
      }),
    })
      .then((res) => {
        if (cancelled) return;
        setQuickChatReply(res.reply);
        onRefreshSnapshot(res.snapshot);
        playSfx('aiReady');
        if (getSoundPreferences().autoSpeakAi) {
          playAiVoice(res.reply, lang, { id: 'ai-assistant-quick-reply' });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        playSfx('error');
        setError(getLocalizedError(err, lang));
      })
      .finally(() => {
        if (cancelled) return;
        setQuickSending(false);
        onClearInitialPrompt();
      });
    return () => {
      cancelled = true;
    };
  }, [initialPrompt, initialMaterialId, lang, onClearInitialPrompt, onRefreshSnapshot]);

  const handleOpenTaskSubject = (task: TaskItem) => {
    const subj = dash?.subjects?.find((s) => s.id === task.subject_id) || dash?.subjects?.[0] || null;
    if (!subj) return;
    setActiveSession(null);
    setSessionSummary(null);
    setSelectedSubject(subj);
    setSelectedTask(task);
  };

  const handlePickSubject = (subj: SubjectItem) => {
    setActiveSession(null);
    setSessionSummary(null);
    setSelectedTask(null);
    setSelectedSubject(subj);
  };

  const handleResumeSession = async (sessionId: number, modeOverride?: StudyModeType) => {
    setResumingId(sessionId);
    setError(null);
    try {
      const res = await apiRequest<{
        session: AiStudySession;
        interactions: AiSessionInteraction[];
        summary: LessonSummary | null;
        autoQuiz?: QuizSummaryItem | null;
      }>(`/api/ai-tutor/sessions/${sessionId}`);

      let sess = res.session;
      if (modeOverride && modeOverride !== sess.study_mode) {
        const up = await apiRequest<{ session: AiStudySession }>(`/api/ai-tutor/sessions/${sessionId}/progress`, {
          method: 'PATCH',
          body: JSON.stringify({ studyMode: modeOverride }),
        });
        sess = up.session;
      }

      setSelectedSubject(null);
      setSelectedTask(null);
      setActiveSession(sess);
      setSessionInteractions(res.interactions);
      setSessionSummary(modeOverride && modeOverride !== 'summarize' ? null : res.summary);
      setSessionAutoQuiz(res.autoQuiz || null);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setResumingId(null);
    }
  };

  const handleSelectStudyMode = async (mode: StudyModeType) => {
    setDesiredMode(mode);
    if (activeSession) {
      if (mode === 'summarize' && sessionSummary) {
        await apiRequest(`/api/ai-tutor/sessions/${activeSession.id}/progress`, {
          method: 'PATCH',
          body: JSON.stringify({ studyMode: mode }),
        }).catch(() => {});
        setActiveSession({ ...activeSession, study_mode: mode });
        return;
      }
      setSessionSummary(null);
      try {
        const res = await apiRequest<{ session: AiStudySession }>(`/api/ai-tutor/sessions/${activeSession.id}/progress`, {
          method: 'PATCH',
          body: JSON.stringify({ studyMode: mode }),
        });
        setActiveSession(res.session);
      } catch (err) {
        setError(getLocalizedError(err, lang));
      }
      return;
    }

    // If no session open yet, open today's first task subject or first available subject
    if (!selectedSubject && dash) {
      const todaySubjId = dash.todayTasks[0]?.subject_id;
      const subj = dash.subjects.find((s) => s.id === todaySubjId) || dash.subjects[0] || null;
      if (subj) {
        setSelectedSubject(subj);
        if (dash.todayTasks[0]) setSelectedTask(dash.todayTasks[0]);
      }
    }
  };

  const handleQuickAskSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickAskInput.trim();
    if (!q || quickSending) return;
    setQuickSending(true);
    setError(null);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{ conversationId?: number; reply: string; snapshot: DashboardSnapshot }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: q,
          language: lang,
          subjectId: quickSubjectId,
          conversationId: quickConversationId,
        }),
      });
      if (res.conversationId) setQuickConversationId(res.conversationId);
      setQuickChatReply(res.reply);
      setQuickAskInput('');
      onRefreshSnapshot(res.snapshot);
      playSfx('aiReady');
      if (getSoundPreferences().autoSpeakAi) {
        playAiVoice(res.reply, lang, { id: 'ai-assistant-quick-reply' });
      }
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setQuickSending(false);
    }
  };

  const handleMarkNotificationsRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      playSfx('success');
      const snap = await apiRequest<DashboardSnapshot>('/api/dashboard');
      onRefreshSnapshot(snap);
    } catch {
      // ignore
    }
  };

  const firstName = snapshot.user.full_name.split(' ')[0] || snapshot.user.full_name;
  const hour = new Date().getHours();
  const greetingAr = hour < 12 ? `صباح الخير يا ${firstName}!` : hour < 17 ? `أهلاً يا ${firstName}!` : `مساء الخير يا ${firstName}!`;
  const greetingEn = hour < 12 ? `Good morning, ${firstName}!` : hour < 17 ? `Good afternoon, ${firstName}!` : `Good evening, ${firstName}!`;

  const studyModes: Array<{
    id: StudyModeType;
    titleEn: string;
    titleAr: string;
    subAr: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'explain', titleEn: 'Explain the Lesson', titleAr: 'اشرحلي الدرس', subAr: 'شرح خطوة بخطوة', icon: Play },
    { id: 'summarize', titleEn: 'Summarize', titleAr: 'لخّصلي المحتوى', subAr: 'أفكار وقوانين', icon: FileText },
    { id: 'test', titleEn: 'Test My Understanding', titleAr: 'اختبر فهمي', subAr: 'أسئلة فورية', icon: HelpCircle },
    { id: 'video', titleEn: 'Watch a Video', titleAr: 'فيديو توضيحي', subAr: 'شرح مرئي حقيقي', icon: PlayCircle },
    { id: 'flashcards', titleEn: 'Review with Flashcards', titleAr: 'راجع معايا', subAr: 'بطاقات استرجاع', icon: Layers },
    { id: 'solve', titleEn: 'Help Me Solve', titleAr: 'ساعدني أحل', subAr: 'حل مسائل بالخطوات', icon: Calculator },
  ];

  const todayTasks = dash?.todayTasks || [];
  const activeSubjects = dash?.subjects || [];
  const recentSessions = dash?.recentSessions || [];
  const savedSummaries = dash?.savedSummaries || [];

  return (
    <div
      className="min-h-screen w-full text-white relative overflow-x-hidden"
      style={{
        background:
          'radial-gradient(900px 420px at 78% 12%, rgba(124, 58, 237, 0.28), transparent), radial-gradient(640px 420px at 14% 78%, rgba(56, 189, 248, 0.14), transparent), linear-gradient(155deg, #0D0A2B 0%, #191348 48%, #100C33 100%)',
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

      <div className="relative z-10 max-w-[1400px] mx-auto px-3.5 sm:px-6 py-4 space-y-4">
        {/* TOP HEADER BAR matching reference image */}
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

            <div className="w-11 h-11 rounded-2xl overflow-hidden border border-violet-300/40 shadow-[0_0_20px_rgba(139,92,246,0.45)] shrink-0">
              <img loading="lazy" decoding="async" src={aiRobotScholar} alt="AI Assistant" className="w-full h-full object-cover object-top" />
            </div>
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white tracking-tight">
                {isAr ? 'AI Assistant · المساعد الذكي' : 'AI Assistant'}
              </h1>
              <p className="text-xs text-indigo-200/80">
                {isAr ? 'رفيقك الشخصي للمذاكرة خطوة بخطوة' : 'Your Personal Study Buddy'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Language Switch */}
            <button
              type="button"
              onClick={onToggleLang}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-indigo-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>

            <SoundControlsPill lang={lang} variant="dark-square" />

            {/* Notifications Bell */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  const next = !notifOpen;
                  setNotifOpen(next);
                  if (next) {
                    playSfx(snapshot.unreadNotifications > 0 ? 'notification' : 'tap');
                  }
                }}
                className="relative p-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
                aria-label={isAr ? 'الإشعارات' : 'Notifications'}
              >
                <Bell className="w-4 h-4" />
                {snapshot.unreadNotifications > 0 && (
                  <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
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

            {/* Settings */}
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="p-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
              aria-label={isAr ? 'الإعدادات' : 'Settings'}
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Real Current Date Pill */}
            <div className="px-3.5 py-2 rounded-2xl bg-[#1D1652] border border-violet-300/25 flex items-center gap-2 text-xs">
              <CalendarDays className="w-4 h-4 text-cyan-300 shrink-0" />
              <div className="leading-tight">
                <div className="font-bold text-white">
                  {isAr ? `النهارده: ${dash?.weekdayAr || ''}` : `Today: ${dash?.weekdayEn || ''}`}
                </div>
                <div className="text-[10.5px] text-indigo-200/80 tabular-nums">
                  {isAr ? dash?.formattedDateAr || dash?.today : dash?.formattedDateEn || dash?.today}
                </div>
              </div>
            </div>
          </div>
        </header>

        {dash && !dash.aiConfigured && (
          <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-100 flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              {isAr
                ? 'ميزات الذكاء الاصطناعي (الشرح الذكي، التلخيص، وتوليد الأسئلة) غير مفعلة حالياً على الخادم. أما رفع الملفات، الملاحظات، البطاقات اليدوية، والخطة الدراسية فتعمل بشكل طبيعي.'
                : 'AI tutoring, summaries, and quiz generation are not enabled on the server right now. Manual materials, notes, flashcards, and Study Plan organization continue working normally.'}
            </span>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={async () => {
                setError(null);
                await apiRequest('/api/ai/retry-reset', { method: 'POST' }).catch(() => {});
                await loadDashboard();
              }}
              className="px-3 py-1 rounded-lg bg-rose-500/30 hover:bg-rose-500/45 text-white font-bold cursor-pointer"
            >
              {isAr ? 'إعادة المحاولة' : 'Retry'}
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-20 flex items-center justify-center gap-2 text-sm text-indigo-200">
            <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
            <span>{isAr ? 'بنجهز مساعدك الذكي وجدول النهارده...' : 'Loading your personal AI study dashboard...'}</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* ============================================================== */}
            {/* LEFT COLUMN: AI GREETING + TODAY'S PLAN + STUDY MODES + RESUME */}
            {/* ============================================================== */}
            <aside className="lg:col-span-4 space-y-4">
              {/* Mascot Welcome Card */}
              <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-4 flex items-center gap-3.5 shadow-xl">
                <div className="w-16 h-16 rounded-2xl overflow-hidden border-2 border-violet-400/45 shadow-[0_0_24px_rgba(139,92,246,0.45)] shrink-0">
                  <img loading="lazy" decoding="async" src={aiRobotScholar} alt="Study Buddy" className="w-full h-full object-cover object-top" />
                </div>
                <div className="p-3 rounded-2xl bg-[#241C61]/90 border border-violet-300/20 text-xs sm:text-[13px] leading-relaxed text-indigo-50 flex-1">
                  <div className="font-extrabold text-white">{isAr ? greetingAr : greetingEn}</div>
                  <div className="text-indigo-200/90 mt-0.5">
                    {isAr ? 'جاهز نذاكر؟ دي مهامك النهارده من جدولك:' : "Ready to study? Here's your plan for today:"}
                  </div>
                </div>
              </div>

              {/* Today's Plan from My Study Plan */}
              <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-4 space-y-3 shadow-xl">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-sm font-extrabold text-white">
                    {isAr ? `خطة النهارده — ${dash?.weekdayAr}` : `Today's Plan — ${dash?.weekdayEn}`}
                  </h2>
                  <button
                    type="button"
                    onClick={() => onNavigate('study-plan')}
                    className="text-[11px] font-semibold text-violet-300 hover:text-white cursor-pointer"
                  >
                    {isAr ? 'افتح الخطة' : 'Open Plan'}
                  </button>
                </div>

                {todayTasks.length === 0 ? (
                  <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 text-xs text-indigo-200/80 space-y-2">
                    <p>{isAr ? 'مفيش مهام مجدولة النهارده في خطتك الدراسية.' : 'No tasks scheduled for today in My Study Plan.'}</p>
                    <p className="text-[11px] text-indigo-300/75">
                      {isAr ? 'تقدر تختار أي مادة من موادك تحت وتبدأ تذاكر على طول!' : 'Pick any subject from your library below to start studying!'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {todayTasks.map((tk) => {
                      const subjLabel = isAr ? tk.subject_name_ar || tk.subject_name || '' : tk.subject_name || '';
                      const done = tk.status === 'completed';
                      const isCurrentSelected = selectedTask?.id === tk.id || activeSession?.task_id === tk.id;
                      return (
                        <button
                          key={tk.id}
                          type="button"
                          onClick={() => handleOpenTaskSubject(tk)}
                          className={`w-full p-2.5 rounded-2xl border text-start flex items-center justify-between gap-2.5 transition-all cursor-pointer ${
                            isCurrentSelected
                              ? 'bg-gradient-to-r from-[#7C3AED]/45 to-[#4F46E5]/45 border-violet-300/60 shadow-[0_0_20px_rgba(124,58,237,0.35)]'
                              : 'bg-[#110D33]/80 border-white/10 hover:border-violet-400/40'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {done ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                              <Circle className="w-4 h-4 text-indigo-300/60 shrink-0" />
                            )}
                            <div
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0"
                              style={{ backgroundColor: tk.subject_color || '#7C3AED' }}
                            >
                              {(subjLabel || tk.title).slice(0, 1)}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">
                                {subjLabel ? `${subjLabel} — ` : ''}{tk.title}
                              </div>
                              <div className="text-[10.5px] text-indigo-200/75 flex items-center gap-1.5 tabular-nums">
                                <span>{tk.duration_minutes} {isAr ? 'د' : 'min'}</span>
                                {tk.start_time && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>{tk.start_time}</span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>{done ? (isAr ? 'مكتمل' : 'Done') : isAr ? 'اضغط للمذاكرة' : 'Start'}</span>
                              </div>
                            </div>
                          </div>
                          <div className="w-6 h-6 rounded-full bg-violet-500/30 flex items-center justify-center shrink-0">
                            <Play className="w-3 h-3 text-white fill-white" />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Other Subject Picker (from real My Materials) */}
                <div className="pt-2 border-t border-white/10">
                  <div className="text-[11px] font-bold text-indigo-200/80 mb-2">
                    {isAr ? 'أو اختار أي مادة تانية من موادك:' : 'Or pick any subject from My Materials:'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {activeSubjects.map((s) => {
                      const active = selectedSubject?.id === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => handlePickSubject(s)}
                          className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                            active
                              ? 'bg-violet-600 border-violet-300 text-white'
                              : 'bg-white/5 border-white/10 text-indigo-100 hover:bg-white/15'
                          }`}
                        >
                          <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color || '#8B5CF6' }} />
                          <span>{isAr ? s.name_ar || s.name : s.name}</span>
                          <span className="text-[10px] opacity-70 tabular-nums">({s.files_count || 0})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Choose Your Study Mode (6 cards matching reference image!) */}
              <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-4 space-y-3 shadow-xl">
                <h2 className="font-display text-sm font-extrabold text-white">
                  {isAr ? 'اختار طريقة المذاكرة' : 'Choose Your Study Mode'}
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 gap-2">
                  {studyModes.map((mode) => {
                    const Icon = mode.icon;
                    const active = activeSession ? activeSession.study_mode === mode.id && !sessionSummary : desiredMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => handleSelectStudyMode(mode.id)}
                        className={`p-2.5 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          active
                            ? 'bg-gradient-to-br from-violet-600/45 to-indigo-600/45 border-violet-300 text-white shadow-[0_0_16px_rgba(139,92,246,0.4)]'
                            : 'bg-[#110D33]/85 border-white/10 hover:border-violet-400/40 text-indigo-100'
                        }`}
                      >
                        <div className="w-8 h-8 rounded-xl bg-violet-500/25 border border-violet-300/25 flex items-center justify-center">
                          <Icon className="w-4 h-4 text-violet-200" />
                        </div>
                        <div className="text-[11px] font-bold leading-tight">{isAr ? mode.titleAr : mode.titleEn}</div>
                        <div className="text-[10px] text-indigo-200/75 leading-tight">{isAr ? mode.subAr : mode.titleAr}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Continue Studying (Previous Sessions & Summaries) */}
              {recentSessions.length > 0 && (
                <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-4 space-y-2.5 shadow-xl">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-white">
                    <History className="w-4 h-4 text-cyan-300" />
                    <span>{isAr ? 'كمّل مذاكرتك (جلساتك السابقة)' : 'Continue Studying'}</span>
                  </div>
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {recentSessions.slice(0, 5).map((rs) => (
                      <button
                        key={rs.id}
                        type="button"
                        onClick={() => handleResumeSession(rs.id)}
                        className={`w-full p-2.5 rounded-xl border text-start flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          activeSession?.id === rs.id
                            ? 'bg-violet-600/30 border-violet-400'
                            : 'bg-white/5 border-white/10 hover:bg-white/10'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{rs.lesson_title}</div>
                          <div className="text-[10.5px] text-indigo-200/75 truncate tabular-nums">
                            {isAr ? rs.subject_name_ar || rs.subject_name : rs.subject_name} ·{' '}
                            {rs.status === 'completed'
                              ? isAr ? 'مكتمل (عرض الملخص)' : 'Completed'
                              : `${isAr ? 'توقف عند الجزء' : 'Part'} ${rs.current_part_index + 1}/${Math.max(1, rs.total_parts)}`}
                          </div>
                        </div>
                        {resumingId === rs.id ? (
                          <Loader2 className="w-4 h-4 animate-spin text-violet-300 shrink-0" />
                        ) : (
                          <ChevronRight className="w-4 h-4 text-indigo-300 shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </aside>

            {/* ============================================================== */}
            {/* RIGHT COLUMN: ACTIVE SESSION / SUBJECT PICKER / WELCOME VIEW   */}
            {/* ============================================================== */}
            <section className="lg:col-span-8">
              {activeSession ? (
                <StudySessionWorkspace
                  lang={lang}
                  session={activeSession}
                  interactions={sessionInteractions}
                  initialSummary={sessionSummary}
                  initialAutoQuiz={sessionAutoQuiz}
                  initialPreferences={dash?.aiPreferences}
                  onSessionChange={(next) => {
                    setActiveSession(next);
                    loadDashboard();
                  }}
                  onInteractionsChange={setSessionInteractions}
                  onRefreshSnapshot={onRefreshSnapshot}
                  onOpenFocusMode={onOpenFocusMode}
                  onOpenQuiz={onOpenQuiz}
                  onOpenMaterial={onOpenMaterial}
                  onNavigate={onNavigate}
                />
              ) : selectedSubject ? (
                <div className="space-y-4">
                  {quickChatReply && (
                    <div className="p-4 rounded-2xl bg-[#181343]/95 border border-cyan-400/35 text-xs sm:text-sm text-indigo-100 whitespace-pre-wrap leading-relaxed shadow-lg space-y-2.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="text-xs font-extrabold text-cyan-200">
                          {isAr ? 'مراجعة النقط الصعبة من الكويز:' : 'Quiz Weak-Topics Remediation:'}
                        </div>
                        <SpeakAiButton id="ai-assistant-weak-reply" text={quickChatReply} lang={lang} compact />
                      </div>
                      <div>{quickChatReply}</div>
                    </div>
                  )}
                  <SubjectMaterialPicker
                    lang={lang}
                    subject={selectedSubject}
                    initialTask={selectedTask}
                    initialStudyMode={desiredMode}
                    onBack={() => {
                      setSelectedSubject(null);
                      setSelectedTask(null);
                    }}
                    onNavigate={onNavigate}
                    aiConfigured={dash?.aiConfigured}
                    onSessionStarted={(newSess, newInters) => {
                      setSelectedSubject(null);
                      setSelectedTask(null);
                      setActiveSession(newSess);
                      setSessionInteractions(newInters as AiSessionInteraction[]);
                      setSessionSummary(null);
                      setSessionAutoQuiz(null);
                      loadDashboard();
                    }}
                  />
                </div>
              ) : (
                /* Initial Personalized Guided Welcome Stage */
                <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-6 sm:p-8 shadow-2xl space-y-6">
                  <div className="flex flex-col md:flex-row items-center gap-6">
                    <div className="w-28 h-28 rounded-3xl overflow-hidden border-2 border-violet-400/50 shadow-[0_0_32px_rgba(139,92,246,0.5)] shrink-0">
                      <img loading="lazy" decoding="async" src={aiRobotScholar} alt="SmartEdu Tutor" className="w-full h-full object-cover object-top" />
                    </div>
                    <div className="space-y-2 text-center md:text-start">
                      <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
                        {isAr ? 'يلا نبدأ جلسة مذاكرة ذكية من ملفاتك الحقيقية' : 'Start an Interactive Tutoring Session From Your Materials'}
                      </h2>
                      <p className="text-xs sm:text-sm text-indigo-100/85 leading-relaxed max-w-2xl">
                        {isAr
                          ? 'اختار مادة من خطة النهارده أو من موادي الدراسية عشان أفتح مكتبتك، نحدد الدرس والصفحات، أشرحلك جزء بجزء وأختبر فهمك، وفي الآخر نطلع ملخص كامل تدخل بيه Focus Mode على طول.'
                          : 'Pick a subject from Today’s Plan or My Materials. I will read your actual uploaded files, teach part-by-part, check understanding interactively, generate a grounded summary, and launch Focus Mode for active recall.'}
                      </p>
                      <div className="pt-2 flex flex-wrap justify-center md:justify-start gap-2.5">
                        {todayTasks[0] ? (
                          <button
                            type="button"
                            onClick={() => handleOpenTaskSubject(todayTasks[0])}
                            className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs sm:text-sm font-extrabold text-white shadow-lg inline-flex items-center gap-2 cursor-pointer"
                          >
                            <Play className="w-4 h-4 fill-white" />
                            <span>
                              {isAr ? `ابدأ: ${todayTasks[0].title}` : `Start: ${todayTasks[0].title}`}
                            </span>
                          </button>
                        ) : activeSubjects[0] ? (
                          <button
                            type="button"
                            onClick={() => handlePickSubject(activeSubjects[0])}
                            className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs sm:text-sm font-extrabold text-white shadow-lg inline-flex items-center gap-2 cursor-pointer"
                          >
                            <BookOpen className="w-4 h-4" />
                            <span>
                              {isAr ? `تصفح ${activeSubjects[0].name_ar || activeSubjects[0].name}` : `Open ${activeSubjects[0].name}`}
                            </span>
                          </button>
                        ) : null}

                        {recentSessions[0] && (
                          <button
                            type="button"
                            onClick={() => handleResumeSession(recentSessions[0].id)}
                            className="px-4 py-2.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-indigo-100 inline-flex items-center gap-2 cursor-pointer"
                          >
                            <Clock className="w-4 h-4 text-cyan-300" />
                            <span>{isAr ? `كمّل: ${recentSessions[0].lesson_title}` : `Resume: ${recentSessions[0].lesson_title}`}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Quick Subject Cards */}
                  {activeSubjects.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-white/10">
                      <div className="text-xs font-bold text-indigo-200/90">
                        {isAr ? 'موادك المتاحة في موادي الدراسية:' : 'Your Subjects in My Materials:'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {activeSubjects.map((subj) => (
                          <button
                            key={subj.id}
                            type="button"
                            onClick={() => handlePickSubject(subj)}
                            className="p-3.5 rounded-2xl bg-[#110D33]/85 border border-white/10 hover:border-violet-400/50 text-start flex items-center justify-between gap-2.5 transition-all cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div
                                className="w-9 h-9 rounded-xl flex items-center justify-center text-white font-bold text-sm shrink-0"
                                style={{ backgroundColor: subj.color || '#7C3AED' }}
                              >
                                {(isAr ? subj.name_ar || subj.name : subj.name).slice(0, 1)}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-white truncate">
                                  {isAr ? subj.name_ar || subj.name : subj.name}
                                </div>
                                <div className="text-[11px] text-indigo-200/75 tabular-nums">
                                  {subj.files_count || 0} {isAr ? 'ملفات' : 'files'} · {subj.units_count || 0} {isAr ? 'وحدات' : 'units'}
                                </div>
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-indigo-300 shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Saved Summaries quick access */}
                  {savedSummaries.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-white/10">
                      <div className="text-xs font-bold text-indigo-200/90">
                        {isAr ? 'ملخصات الدروس المحفوظة:' : 'Saved Lesson Summaries:'}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {savedSummaries.slice(0, 4).map((sum) => (
                          <div
                            key={sum.id}
                            className="p-3 rounded-2xl bg-[#110D33]/80 border border-white/10 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">{sum.lesson_title}</div>
                              <div className="text-[10.5px] text-indigo-200/70 truncate">
                                {isAr ? sum.subject_name_ar || sum.subject_name : sum.subject_name} · {sum.source_pages}
                              </div>
                            </div>
                            {sum.study_session_id && (
                              <button
                                type="button"
                                onClick={() => handleResumeSession(sum.study_session_id!, 'summarize')}
                                className="px-2.5 py-1 rounded-lg bg-violet-600/35 hover:bg-violet-600/55 text-[11px] font-bold text-violet-100 shrink-0 cursor-pointer"
                              >
                                {isAr ? 'فتح' : 'View'}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quick Ask / Study Assistant bar */}
                  <div className="pt-2 border-t border-white/10 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-bold text-indigo-200/85">
                        {isAr ? 'سؤال سريع للمساعد الذكي أو اطلب إضافة مهمة لجدولك:' : 'Quick AI Question or Ask AI to Update Your Plan:'}
                      </div>
                      {activeSubjects.length > 0 && (
                        <select
                          value={quickSubjectId ?? ''}
                          onChange={(e) => {
                            const nextSubj = e.target.value ? Number(e.target.value) : null;
                            setQuickSubjectId(nextSubj);
                            setQuickConversationId(null);
                          }}
                          aria-label={isAr ? 'اختر المادة للسؤال السريع' : 'Subject for Quick Ask'}
                          className="px-2.5 py-1 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-[11px] font-semibold text-indigo-100 focus:outline-none focus:border-violet-400"
                        >
                          <option value="">{isAr ? 'كل المواد (عام)' : 'All Subjects (General)'}</option>
                          {activeSubjects.map((s) => (
                            <option key={s.id} value={s.id}>
                              {isAr ? s.name_ar || s.name : s.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
                      <span className="text-[10.5px] font-bold text-cyan-200/85 me-1">
                        {isAr ? 'رموز علمية:' : 'Symbols:'}
                      </span>
                      {['∑', '∫', '√', 'π', 'Δ', 'θ', '²', '³', '→', '⇌', 'H₂O', 'Fe²⁺'].map((sym) => (
                        <button
                          key={sym}
                          type="button"
                          onClick={() => setQuickAskInput((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${sym}`)}
                          className="px-2 py-1 rounded-lg bg-[#100C2E] hover:bg-violet-600/40 border border-violet-300/25 text-xs font-mono font-bold text-cyan-200 cursor-pointer transition-colors"
                        >
                          {sym}
                        </button>
                      ))}
                    </div>
                    {snapshot.profile.system_code === 'applied_tech' && (
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {(isAr
                          ? ['اشرحلي أهم مفاهيم تخصصي ببساطة', 'إزاي أثبت إني أتقنت جدارة عملية؟', 'اقترح تمرين عملي أعمله في المعمل']
                          : ['Explain the key ideas of my specialization simply', 'How do I prove I mastered a competency?', 'Suggest a lab exercise']
                        ).map((q) => (
                          <button key={q} type="button" onClick={() => setQuickAskInput(q)} className="px-2.5 py-1 rounded-full bg-cyan-500/10 border border-cyan-300/30 text-[11px] font-bold text-cyan-100 hover:bg-cyan-500/20 cursor-pointer">
                            {q}
                          </button>
                        ))}
                      </div>
                    )}
                    <form onSubmit={handleQuickAskSubmit} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={quickAskInput}
                        onChange={(e) => setQuickAskInput(e.target.value)}
                        placeholder={isAr ? 'اسأل عن أي مفهوم أو اطلب إضافة مهمة مراجعة لجدولك...' : 'Ask a quick study question or schedule a task...'}
                        className="flex-1 px-4 py-2.5 rounded-xl bg-[#0D0A28] border border-violet-300/25 text-xs sm:text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-violet-400"
                      />
                      <button
                        type="submit"
                        disabled={quickSending || !quickAskInput.trim()}
                        className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                      >
                        {quickSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                        <span>{isAr ? 'إرسال' : 'Send'}</span>
                      </button>
                    </form>
                    {quickChatReply && (
                      <div className="p-3.5 rounded-2xl bg-[#100C2E] border border-violet-300/25 text-xs sm:text-sm text-indigo-100 whitespace-pre-wrap leading-relaxed space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-cyan-200">
                            {isAr ? 'رد المعلم الذكي:' : 'AI Assistant Reply:'}
                          </span>
                          <SpeakAiButton id="ai-assistant-quick-reply" text={quickChatReply} lang={lang} compact />
                        </div>
                        <div>{quickChatReply}</div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
