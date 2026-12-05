import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  BookmarkPlus,
  Calculator,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Flame,
  HelpCircle,
  Layers,
  Lightbulb,
  Loader2,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  Pause,
  Play,
  PlayCircle,
  RotateCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import aiRobotScholar from '../../assets/images/ai_robot_scholar_1794604338351.jpg';
import {
  AiSessionInteraction,
  AiStudySession,
  DashboardSnapshot,
  EducationalVideoItem,
  FlashcardItem,
  FocusSession,
  Language,
  LessonSummary,
  NavSection,
  QuickCheckQuestion,
  QuizSummaryItem,
  StudentAiPreferences,
  StudyModeType,
} from '../../types';
import { SpeakAiButton } from '../SpeakAiButton';
import { getSoundPreferences, playAiVoice, playSfx } from '../../utils/soundEngine';

const DEFAULT_PREFS: StudentAiPreferences = {
  languageMode: 'auto',
  chunkGranularity: 'balanced',
  detailLevel: 'balanced',
  examplesPerIdea: true,
  questionsAfterPart: true,
  gateAdvanceOnUnderstanding: false,
};

interface StudySessionWorkspaceProps {
  lang: Language;
  session: AiStudySession;
  interactions: AiSessionInteraction[];
  initialSummary?: LessonSummary | null;
  initialAutoQuiz?: QuizSummaryItem | null;
  initialPreferences?: StudentAiPreferences;
  onSessionChange: (nextSession: AiStudySession) => void;
  onInteractionsChange: (next: AiSessionInteraction[]) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onOpenFocusMode: (focusSession: FocusSession) => void;
  onOpenQuiz: (quizId: number) => void;
  onOpenMaterial: (materialId: number) => void;
  onNavigate: (nav: NavSection) => void;
}

function formatTimer(totalSec: number) {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const StudySessionWorkspace: React.FC<StudySessionWorkspaceProps> = ({
  lang,
  session,
  interactions,
  initialSummary,
  initialAutoQuiz,
  initialPreferences,
  onSessionChange,
  onInteractionsChange,
  onRefreshSnapshot,
  onOpenFocusMode,
  onOpenQuiz,
  onOpenMaterial,
}) => {
  const isAr = lang === 'ar';
  const [timerRunning, setTimerRunning] = useState(true);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(session.elapsed_seconds || 0);
  const elapsedRef = useRef(elapsedSeconds);
  elapsedRef.current = elapsedSeconds;

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Ask question / solve input
  const [showAskInput, setShowAskInput] = useState(false);
  const [questionText, setQuestionText] = useState('');
  const [solveInput, setSolveInput] = useState('');
  const [listening, setListening] = useState(false);

  // Quick check state
  const [activeCheckFeedback, setActiveCheckFeedback] = useState<{
    interactionId: number;
    isCorrect: boolean;
    feedbackText: string;
    reExplanation: string;
  } | null>(null);

  // Flashcards state
  const [flashcards, setFlashcards] = useState<FlashcardItem[]>([]);
  const [cardIndex, setCardIndex] = useState(0);
  const [cardFlipped, setCardFlipped] = useState(false);

  // Video state
  const [videos, setVideos] = useState<EducationalVideoItem[]>([]);
  const [videoSearchUrl, setVideoSearchUrl] = useState<string>('');
  const [videosLoading, setVideosLoading] = useState(false);
  const [activeVideo, setActiveVideo] = useState<EducationalVideoItem | null>(null);
  const [aiVideoAvailable, setAiVideoAvailable] = useState(false);

  // Note modal + Source preview
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [noteContent, setNoteContent] = useState('');
  const [sourcePreviewOpen, setSourcePreviewOpen] = useState(false);
  const [sourceChunks, setSourceChunks] = useState<Array<{ page_number: number; content: string }>>([]);

  // Summary & Auto-Quiz state
  const [summary, setSummary] = useState<LessonSummary | null>(initialSummary || null);
  const [autoQuiz, setAutoQuiz] = useState<QuizSummaryItem | null>(initialAutoQuiz || null);
  const [quizStatus, setQuizStatus] = useState<'idle' | 'ready' | 'insufficient' | 'failed'>(
    initialAutoQuiz ? 'ready' : 'idle'
  );
  const [quizError, setQuizError] = useState<string | null>(null);
  const [quizBannerDismissed, setQuizBannerDismissed] = useState(false);

  // Student Study Preferences state
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [aiPrefs, setAiPrefs] = useState<StudentAiPreferences>(initialPreferences || DEFAULT_PREFS);
  const [savingPrefs, setSavingPrefs] = useState(false);

  useEffect(() => {
    if (initialPreferences) {
      setAiPrefs(initialPreferences);
      return;
    }
    apiRequest<{ preferences: StudentAiPreferences }>('/api/ai-tutor/preferences')
      .then((res) => {
        if (res.preferences) setAiPrefs(res.preferences);
      })
      .catch(() => {});
  }, [initialPreferences]);

  const updateAiPreferences = async (patch: Partial<StudentAiPreferences>) => {
    const next = { ...aiPrefs, ...patch };
    setAiPrefs(next);
    setSavingPrefs(true);
    try {
      const res = await apiRequest<{ preferences: StudentAiPreferences }>('/api/ai-tutor/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (res.preferences) setAiPrefs(res.preferences);
      showToastMsg(isAr ? 'تم حفظ تفضيلات الشرح لهذا الدرس والجلسات القادمة' : 'Study preferences saved for this & future sessions');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingPrefs(false);
    }
  };

  useEffect(() => {
    setElapsedSeconds(session.elapsed_seconds || 0);
    setSummary(initialSummary || null);
    setAutoQuiz(initialAutoQuiz || null);
    setQuizStatus(initialAutoQuiz ? 'ready' : 'idle');
    setQuizError(null);
    setQuizBannerDismissed(false);
    setActiveCheckFeedback(null);
  }, [session.id, initialSummary, initialAutoQuiz]);

  // Live Study Timer
  useEffect(() => {
    if (!timerRunning) return;
    const interval = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(interval);
  }, [timerRunning]);

  // Sync elapsed seconds periodically
  useEffect(() => {
    const syncTimer = setInterval(() => {
      if (elapsedRef.current > (session.elapsed_seconds || 0)) {
        apiRequest(`/api/ai-tutor/sessions/${session.id}/progress`, {
          method: 'PATCH',
          body: JSON.stringify({ elapsedSeconds: elapsedRef.current }),
        }).catch(() => {});
      }
    }, 30000);
    return () => clearInterval(syncTimer);
  }, [session.id]);

  // Restore existing flashcards if present in interactions
  useEffect(() => {
    const fcInter = [...interactions].reverse().find((i) => i.interaction_type === 'flashcards' && i.question_json);
    if (fcInter?.question_json) {
      try {
        const parsed = JSON.parse(fcInter.question_json) as { flashcards?: FlashcardItem[] };
        if (Array.isArray(parsed.flashcards)) setFlashcards(parsed.flashcards);
      } catch {
        // ignore
      }
    }
  }, [interactions]);

  const showToastMsg = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((p) => (p === msg ? null : p)), 3500);
  };

  const parts = session.parts || [];
  const currentIdx = Math.min(Math.max(0, session.current_part_index || 0), Math.max(0, parts.length - 1));
  const currentPart = parts[currentIdx];

  const partInteractions = interactions.filter((i) => i.part_index === currentIdx);
  const partChecks = partInteractions.filter((i) => i.interaction_type === 'quick_check' && i.question_json);
  const latestCheck = partChecks[partChecks.length - 1] || null;

  const parseQuestion = (raw: string | null): QuickCheckQuestion | null => {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as QuickCheckQuestion;
    } catch {
      return null;
    }
  };

  const handleModeOrPartChange = async (opts: {
    partIndex?: number;
    markPartCompleted?: number;
    stage?: AiStudySession['stage'];
    studyMode?: StudyModeType;
  }) => {
    setError(null);
    try {
      const res = await apiRequest<{ session: AiStudySession }>(`/api/ai-tutor/sessions/${session.id}/progress`, {
        method: 'PATCH',
        body: JSON.stringify({
          currentPartIndex: opts.partIndex,
          markPartCompleted: opts.markPartCompleted,
          stage: opts.stage,
          studyMode: opts.studyMode,
          elapsedSeconds: elapsedRef.current,
        }),
      });
      onSessionChange(res.session);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleTutorAction = async (
    action: 'reexplain' | 'simplify' | 'example' | 'qa' | 'quick_check' | 'flashcards' | 'solve',
    promptOverride?: string
  ) => {
    if (busyAction) return;
    setError(null);
    setBusyAction(action);
    playSfx('aiSend');
    try {
      const res = await apiRequest<{
        interaction: AiSessionInteraction;
        flashcards?: FlashcardItem[] | null;
        aiPreferences?: StudentAiPreferences;
      }>(`/api/ai-tutor/sessions/${session.id}/interact`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          partIndex: currentIdx,
          prompt: promptOverride,
          language: lang,
        }),
      });
      onInteractionsChange([...interactions, res.interaction]);
      if (res.aiPreferences) {
        setAiPrefs(res.aiPreferences);
      }
      if (action === 'qa') {
        setQuestionText('');
        setShowAskInput(false);
      }
      if (action === 'solve') {
        setSolveInput('');
      }
      if (action === 'flashcards' && res.flashcards) {
        setFlashcards(res.flashcards);
        setCardIndex(0);
        setCardFlipped(false);
        playSfx('success');
      }
      if (action === 'quick_check') {
        setActiveCheckFeedback(null);
        await handleModeOrPartChange({ stage: 'practice' });
        playSfx('aiReady');
      } else if (['reexplain', 'simplify', 'example', 'qa', 'solve'].includes(action)) {
        playSfx('aiReady');
        if (getSoundPreferences().autoSpeakAi && res.interaction?.response_text) {
          playAiVoice(res.interaction.response_text, lang, { id: `tutor-inter-${res.interaction.id}` });
        }
      }
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnswerCheck = async (interactionId: number, option: string) => {
    if (busyAction) return;
    setError(null);
    setBusyAction(`check-${interactionId}`);
    try {
      const res = await apiRequest<{
        isCorrect: boolean;
        feedbackText: string;
        reExplanation: string;
        followUpInteraction: AiSessionInteraction | null;
        session: AiStudySession;
      }>(`/api/ai-tutor/sessions/${session.id}/check-answer`, {
        method: 'POST',
        body: JSON.stringify({ interactionId, answer: option, language: lang }),
      });

      const updatedInteractions = interactions.map((it) =>
        it.id === interactionId ? { ...it, student_answer: option, is_correct: res.isCorrect ? 1 : 0 } : it
      );
      if (res.followUpInteraction) {
        updatedInteractions.push(res.followUpInteraction);
      }
      onInteractionsChange(updatedInteractions);
      onSessionChange(res.session);
      setActiveCheckFeedback({
        interactionId,
        isCorrect: res.isCorrect,
        feedbackText: res.feedbackText,
        reExplanation: res.reExplanation,
      });
      playSfx(res.isCorrect ? 'correct' : 'wrong');
      if (getSoundPreferences().autoSpeakAi && res.feedbackText) {
        playAiVoice(res.feedbackText, lang, { id: `tutor-check-${interactionId}` });
      }
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleUnderstoodAndContinue = async () => {
    const hasAnsweredCorrect = partChecks.some((c) => c.is_correct === 1);
    if (!hasAnsweredCorrect && !latestCheck) {
      await handleTutorAction('quick_check');
      return;
    }

    if (aiPrefs.gateAdvanceOnUnderstanding && !hasAnsweredCorrect) {
      if (latestCheck && !latestCheck.student_answer) {
        setError(
          isAr
            ? 'أجب على سؤال الفهم السريع بالأسفل أولاً قبل الانتقال للجزء التالي.'
            : 'Please answer the Quick Check question below correctly before advancing.'
        );
        return;
      }
      await handleTutorAction('quick_check');
      return;
    }

    if (currentIdx + 1 < parts.length) {
      await handleModeOrPartChange({
        partIndex: currentIdx + 1,
        markPartCompleted: currentIdx,
        stage: currentIdx + 1 === parts.length - 1 ? 'review' : 'explain',
        studyMode: 'explain',
      });
      setActiveCheckFeedback(null);
    } else {
      await handleFinishLesson();
    }
  };

  const handleFinishLesson = async () => {
    if (busyAction) return;
    setError(null);
    setQuizError(null);
    setBusyAction('finish');
    try {
      const res = await apiRequest<{
        session: AiStudySession;
        summary: LessonSummary;
        autoQuiz?: QuizSummaryItem | null;
        quizStatus?: 'ready' | 'insufficient' | 'failed';
        quizError?: string | null;
        snapshot: DashboardSnapshot;
      }>(`/api/ai-tutor/sessions/${session.id}/finish`, {
        method: 'POST',
        body: JSON.stringify({ language: lang }),
      });
      onSessionChange(res.session);
      setSummary(res.summary);
      if (res.autoQuiz) {
        setAutoQuiz(res.autoQuiz);
        setQuizStatus('ready');
        setQuizBannerDismissed(false);
      } else if (res.quizStatus) {
        setQuizStatus(res.quizStatus);
        setQuizError(res.quizError || null);
      }
      onRefreshSnapshot(res.snapshot);
      playSfx('xp');
      showToastMsg(
        res.autoQuiz
          ? isAr
            ? 'اتعمل ملخص الدرس والكويز بتاع الدرس جاهز! 🎉'
            : 'Lesson summary saved and quiz is ready! 🎉'
          : isAr
            ? 'اتعمل ملخص الدرس واتحفظ في حسابك!'
            : 'Lesson summary generated and saved!'
      );
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartFocusMode = async () => {
    if (busyAction) return;
    setError(null);
    setBusyAction('focus');
    try {
      const res = await apiRequest<{
        focusSession: FocusSession;
        summary: LessonSummary;
        snapshot: DashboardSnapshot;
      }>(`/api/ai-tutor/sessions/${session.id}/prepare-focus`, {
        method: 'POST',
        body: JSON.stringify({ language: lang }),
      });
      setSummary(res.summary);
      onRefreshSnapshot(res.snapshot);
      onOpenFocusMode(res.focusSession);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateQuizFromSession = async (forceRetry = false) => {
    if (busyAction) return;
    setError(null);
    setQuizError(null);
    setBusyAction('quiz');
    try {
      const res = await apiRequest<{ quizId: number; quiz?: QuizSummaryItem }>(
        `/api/ai-tutor/sessions/${session.id}/create-quiz`,
        {
          method: 'POST',
          body: JSON.stringify({ language: lang, forceRetry }),
        }
      );
      if (res.quiz) {
        setAutoQuiz(res.quiz);
        setQuizStatus('ready');
        setQuizBannerDismissed(false);
      }
      if (!forceRetry) {
        onOpenQuiz(res.quizId);
      }
    } catch (err) {
      const msg = getLocalizedError(err, lang);
      setQuizStatus('failed');
      setQuizError(msg);
      setError(msg);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteContent.trim() || busyAction) return;
    setBusyAction('note');
    setError(null);
    try {
      await apiRequest(`/api/ai-tutor/sessions/${session.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({
          title: noteTitle.trim() || `${session.lesson_title} — ${currentPart?.title || 'ملاحظة'}`,
          content: noteContent.trim(),
          pageNumber: Number(currentPart?.sourcePages?.match(/\d+/)?.[0] || 1),
        }),
      });
      setNoteModalOpen(false);
      setNoteContent('');
      showToastMsg(isAr ? 'اتحفظت الملاحظة في موادي الدراسية ومركز المذاكرة!' : 'Note saved to My Materials & Study Hub!');
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusyAction(null);
    }
  };

  const loadVideosForLesson = async () => {
    setVideosLoading(true);
    setError(null);
    try {
      const subjectName = isAr ? session.subject_name_ar || session.subject_name || '' : session.subject_name || '';
      const q = `${currentPart?.title || session.lesson_title} ${session.lesson_title}`;
      const res = await apiRequest<{
        videos: EducationalVideoItem[];
        searchUrl: string;
        aiVideoAvailable: boolean;
      }>(`/api/ai-tutor/videos?topic=${encodeURIComponent(q)}&subject=${encodeURIComponent(subjectName)}&language=${lang}`);
      setVideos(res.videos);
      setVideoSearchUrl(res.searchUrl);
      setAiVideoAvailable(res.aiVideoAvailable);
      if (res.videos[0]) setActiveVideo(res.videos[0]);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setVideosLoading(false);
    }
  };

  useEffect(() => {
    if (session.study_mode === 'video' && videos.length === 0 && !videosLoading) {
      loadVideosForLesson();
    }
  }, [session.study_mode, session.id]);

  useEffect(() => {
    if (session.study_mode === 'flashcards' && flashcards.length === 0 && !busyAction) {
      handleTutorAction('flashcards');
    }
  }, [session.study_mode, session.id]);

  const handleOpenSourcePreview = async () => {
    if (!session.material_id) return;
    setSourcePreviewOpen(true);
    try {
      const res = await apiRequest<{ chunks: Array<{ page_number: number; content: string }> }>(
        `/api/ai-tutor/materials/${session.material_id}/preview`
      );
      setSourceChunks(res.chunks);
    } catch {
      // ignore
    }
  };

  // Optional Browser Speech Recognition for voice questions
  const SpeechRec =
    typeof window !== 'undefined'
      ? (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
          .SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition
      : undefined;

  const toggleVoiceInput = () => {
    if (!SpeechRec) return;
    if (listening) {
      setListening(false);
      return;
    }
    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = isAr ? 'ar-EG' : 'en-US';
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setQuestionText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const subjectLabel = isAr ? session.subject_name_ar || session.subject_name || '' : session.subject_name || '';
  const stageSteps: Array<{ id: AiStudySession['stage']; label: string }> = [
    { id: 'explain', label: isAr ? `الشرح (${currentIdx + 1}/${Math.max(1, parts.length)})` : `Explain (${currentIdx + 1}/${Math.max(1, parts.length)})` },
    { id: 'practice', label: isAr ? 'اختبار الفهم' : 'Practice' },
    { id: 'review', label: isAr ? 'المراجعة' : 'Review' },
    { id: 'summary', label: isAr ? 'الملخص' : 'Summary' },
  ];
  const stageIdx = summary ? 3 : stageSteps.findIndex((s) => s.id === session.stage);

  return (
    <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-4 sm:p-5 shadow-[0_14px_45px_rgba(10,6,34,0.6)] flex flex-col justify-between gap-4 text-white">
      {toast && (
        <div className="fixed bottom-5 end-5 z-50 px-4 py-3 rounded-2xl bg-emerald-600 text-white text-xs sm:text-sm font-bold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* TOP SESSION HEADER & SOURCE BREADCRUMB + STUDY TIMER */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-lg bg-violet-500/25 border border-violet-400/35 flex items-center justify-center shrink-0">
                <BookOpen className="w-4 h-4 text-violet-200" />
              </div>
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white truncate">
                {isAr ? `جلسة مذاكرة — ${subjectLabel || session.lesson_title}` : `Study Session — ${subjectLabel || session.lesson_title}`}
              </h2>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] sm:text-xs text-indigo-200/85">
              <span>{isAr ? 'من: موادي الدراسية' : 'From: My Materials'}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={handleOpenSourcePreview}
                className="font-semibold text-violet-200 hover:text-white underline decoration-violet-400/50 inline-flex items-center gap-1 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span className="truncate max-w-[200px]">{session.material_title || session.lesson_title}</span>
              </button>
              <span aria-hidden="true">·</span>
              <span className="text-cyan-200 font-semibold">{session.lesson_title}</span>
            </div>
          </div>

          {/* Study Timer + Preferences Toggle */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPrefsOpen((o) => !o)}
              className={`px-3 py-2 rounded-2xl border flex items-center gap-1.5 text-xs font-bold cursor-pointer transition-colors ${
                prefsOpen
                  ? 'bg-violet-600 border-violet-300 text-white'
                  : 'bg-[#100C2E] border-violet-300/25 text-indigo-100 hover:border-violet-400/50'
              }`}
              title={isAr ? 'تخصيص أسلوب الشرح والترجمة' : 'Customize tutoring preferences'}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-300" />
              <span className="hidden sm:inline">{isAr ? 'تفضيلات الشرح' : 'Preferences'}</span>
            </button>
            <button
              type="button"
              onClick={() => setTimerRunning((r) => !r)}
              className="px-3.5 py-2 rounded-2xl bg-[#100C2E] border border-violet-300/25 flex items-center gap-2 text-xs hover:border-violet-400/50 cursor-pointer"
              title={timerRunning ? (isAr ? 'إيقاف مؤقت' : 'Pause timer') : (isAr ? 'تشغيل المؤقت' : 'Resume timer')}
            >
              <Clock className="w-4 h-4 text-cyan-300" />
              <div className="text-start">
                <div className="text-[10px] text-indigo-200/70 leading-none">{isAr ? 'وقت المذاكرة' : 'Study Time'}</div>
                <div className="font-mono text-sm font-bold text-white tabular-nums mt-0.5">{formatTimer(elapsedSeconds)}</div>
              </div>
              {timerRunning ? <Pause className="w-3.5 h-3.5 text-indigo-300" /> : <Play className="w-3.5 h-3.5 text-emerald-300" />}
            </button>
          </div>
        </div>

        {/* Collapsible Study Preferences Bar */}
        {prefsOpen && (
          <div className="p-3.5 rounded-2xl bg-[#100C2E]/95 border border-violet-300/30 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="font-extrabold text-cyan-200 flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{isAr ? 'تفضيلات طريقة الشرح (تُحفظ تلقائياً لكل الجلسات)' : 'Tutoring Style Preferences (Saved Automatically)'}</span>
              </div>
              {savingPrefs && <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-300" />}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="space-y-1 block">
                <span className="text-[11px] text-indigo-200/80 block">{isAr ? 'لغة الشرح والترجمة' : 'Language Mode'}</span>
                <select
                  value={aiPrefs.languageMode}
                  onChange={(e) => updateAiPreferences({ languageMode: e.target.value as StudentAiPreferences['languageMode'] })}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-[#0D0A28] border border-white/15 text-xs text-white"
                >
                  <option value="auto">{isAr ? 'تلقائي حسب لغة الدرس' : 'Auto (match source & UI)'}</option>
                  <option value="source_translate_explain">{isAr ? 'النص الأصلي ثم الترجمة ثم الشرح' : 'Original + Translation + Explanation'}</option>
                  <option value="en_terms_ar_explain">{isAr ? 'مصطلحات إنجليزي + شرح عربي' : 'English Terms + Arabic Explain'}</option>
                  <option value="ar_only">{isAr ? 'شرح عربي فقط' : 'Arabic Only'}</option>
                  <option value="en_only">{isAr ? 'شرح إنجليزي فقط' : 'English Only'}</option>
                </select>
              </label>
              <label className="space-y-1 block">
                <span className="text-[11px] text-indigo-200/80 block">{isAr ? 'تقسيم الدرس' : 'Chunking Style'}</span>
                <select
                  value={aiPrefs.chunkGranularity}
                  onChange={(e) => updateAiPreferences({ chunkGranularity: e.target.value as StudentAiPreferences['chunkGranularity'] })}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-[#0D0A28] border border-white/15 text-xs text-white"
                >
                  <option value="balanced">{isAr ? 'متوازن' : 'Balanced Steps'}</option>
                  <option value="paragraph">{isAr ? 'فقرة بفقرة' : 'Paragraph by Paragraph'}</option>
                  <option value="topic">{isAr ? 'حسب الموضوعات' : 'Grouped by Topic'}</option>
                </select>
              </label>
              <label className="space-y-1 block">
                <span className="text-[11px] text-indigo-200/80 block">{isAr ? 'مستوى التفاصيل' : 'Detail Depth'}</span>
                <select
                  value={aiPrefs.detailLevel}
                  onChange={(e) => updateAiPreferences({ detailLevel: e.target.value as StudentAiPreferences['detailLevel'] })}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-[#0D0A28] border border-white/15 text-xs text-white"
                >
                  <option value="balanced">{isAr ? 'متوازن' : 'Balanced'}</option>
                  <option value="concise">{isAr ? 'مختصر ومباشر' : 'Concise'}</option>
                  <option value="detailed">{isAr ? 'تفصيلي جداً' : 'Detailed'}</option>
                </select>
              </label>
            </div>
            <div className="flex flex-wrap gap-3 pt-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-indigo-100">
                <input
                  type="checkbox"
                  checked={aiPrefs.examplesPerIdea}
                  onChange={(e) => updateAiPreferences({ examplesPerIdea: e.target.checked })}
                  className="accent-violet-500"
                />
                <span>{isAr ? 'مثال بعد كل فكرة' : 'Example after each idea'}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-indigo-100">
                <input
                  type="checkbox"
                  checked={aiPrefs.questionsAfterPart}
                  onChange={(e) => updateAiPreferences({ questionsAfterPart: e.target.checked })}
                  className="accent-violet-500"
                />
                <span>{isAr ? 'سؤال بعد كل جزء' : 'Question after each part'}</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] text-amber-200 font-semibold">
                <input
                  type="checkbox"
                  checked={aiPrefs.gateAdvanceOnUnderstanding}
                  onChange={(e) => updateAiPreferences({ gateAdvanceOnUnderstanding: e.target.checked })}
                  className="accent-amber-500"
                />
                <span>{isAr ? 'لا تنتقل للجزء التالي قبل اجتياز الفهم' : 'Gate next part until understanding check passes'}</span>
              </label>
            </div>
          </div>
        )}

        {/* 4-Stage Progress Bar matching visual design */}
        <div className="p-3 rounded-2xl bg-[#100C2E]/80 border border-white/10">
          <div className="flex items-center justify-between gap-2 mb-2">
            {stageSteps.map((st, idx) => {
              const reached = idx <= (stageIdx === -1 ? 0 : stageIdx);
              return (
                <div key={st.id} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full flex items-center">
                    <div
                      className={`h-1.5 flex-1 rounded-full transition-colors ${
                        reached ? 'bg-gradient-to-r from-[#A855F7] to-[#38BDF8]' : 'bg-white/10'
                      }`}
                    />
                  </div>
                  <span className={`text-[11px] font-semibold truncate ${reached ? 'text-white' : 'text-indigo-300/60'}`}>
                    {st.label}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Part quick-nav dots */}
          {parts.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10">
              <span className="text-[11px] text-indigo-200/70 me-1">{isAr ? 'أجزاء الدرس:' : 'Parts:'}</span>
              {parts.map((p, idx) => {
                const isActive = idx === currentIdx && !summary;
                const isDone = session.completedParts?.includes(idx);
                const maxCompletedIdx = session.completedParts && session.completedParts.length > 0
                  ? Math.max(...session.completedParts)
                  : -1;
                const isLockedByGate =
                  aiPrefs.gateAdvanceOnUnderstanding &&
                  !isDone &&
                  idx > currentIdx &&
                  idx > maxCompletedIdx + 1;
                const isNextLockedByGate =
                  aiPrefs.gateAdvanceOnUnderstanding &&
                  !isDone &&
                  idx > currentIdx &&
                  !session.completedParts?.includes(currentIdx);
                const disabledByGate = isLockedByGate || isNextLockedByGate;

                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={disabledByGate}
                    title={
                      disabledByGate
                        ? isAr
                          ? 'أكمل فهم الجزء الحالي أولاً قبل فتح الأجزاء التالية'
                          : 'Pass the current part understanding check before advancing'
                        : undefined
                    }
                    onClick={() => {
                      if (disabledByGate) return;
                      setSummary(null);
                      handleModeOrPartChange({ partIndex: idx, studyMode: 'explain' });
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors tabular-nums inline-flex items-center gap-1 ${
                      disabledByGate
                        ? 'bg-white/5 text-indigo-300/40 cursor-not-allowed'
                        : isActive
                          ? 'bg-violet-600 text-white cursor-pointer'
                          : isDone
                            ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 cursor-pointer'
                            : 'bg-white/5 text-indigo-200 hover:bg-white/10 cursor-pointer'
                    }`}
                  >
                    {disabledByGate ? <Lock className="w-3 h-3" /> : isDone ? <Check className="w-3 h-3" /> : null}
                    <span>{idx + 1}. {p.title.slice(0, 24)}{p.title.length > 24 ? '...' : ''}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-100 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* AUTO-GENERATED LESSON QUIZ READY CARD ("الكويز بتاع الدرس جاهز! 🎉") */}
      {autoQuiz && !quizBannerDismissed && (
        <div className="rounded-2xl bg-gradient-to-r from-[#5B21B6]/70 via-[#4338CA]/65 to-[#0E7490]/55 border border-violet-300/45 p-4 sm:p-5 shadow-[0_0_26px_rgba(139,92,246,0.35)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/45 flex items-center justify-center shrink-0">
              <Target className="w-5 h-5 text-emerald-300" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-sm sm:text-base font-extrabold text-white">
                {isAr ? 'الكويز بتاع الدرس جاهز! 🎉' : 'Your Lesson Quiz Is Ready! 🎉'}
              </div>
              <div className="text-xs text-indigo-100/90 flex flex-wrap items-center gap-2 tabular-nums">
                <span className="font-bold text-cyan-200">{autoQuiz.title}</span>
                {subjectLabel && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{subjectLabel}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>
                  {autoQuiz.question_count} {isAr ? 'أسئلة' : 'Questions'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{autoQuiz.difficulty}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenQuiz(autoQuiz.id)}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-xs font-extrabold text-white shadow-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-white" />
              <span>{isAr ? 'ابدأ الكويز' : 'Start Quiz'}</span>
            </button>
            <button
              type="button"
              onClick={() => setQuizBannerDismissed(true)}
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-indigo-100 cursor-pointer"
            >
              {isAr ? 'هعمله بعدين' : 'Do It Later'}
            </button>
          </div>
        </div>
      )}

      {!autoQuiz && quizStatus === 'failed' && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/35 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-100">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
            <span>{quizError || (isAr ? 'حصلت مشكلة أثناء تجهيز كويز الدرس.' : 'Could not prepare the lesson quiz automatically.')}</span>
          </div>
          <button
            type="button"
            disabled={busyAction === 'quiz'}
            onClick={() => handleCreateQuizFromSession(true)}
            className="px-3.5 py-1.5 rounded-xl bg-amber-500/30 hover:bg-amber-500/45 border border-amber-300/40 font-bold text-white cursor-pointer"
          >
            {busyAction === 'quiz' ? '...' : isAr ? 'إعادة المحاولة' : 'Retry'}
          </button>
        </div>
      )}

      {!autoQuiz && quizStatus === 'insufficient' && (
        <div className="rounded-2xl bg-white/5 border border-white/15 p-3.5 text-xs text-indigo-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-cyan-300 shrink-0" />
          <span>{quizError || (isAr ? 'المحتوى اللي اتذاكر قصير جداً لتوليد كويز موثوق.' : 'Studied content was too short for a reliable quiz.')}</span>
        </div>
      )}

      {/* ================================================================= */}
      {/* ACTIVE MODE BODY                                                  */}
      {/* ================================================================= */}

      {/* MODE: SUMMARY VIEW (When Finish Lesson clicked or Summarize mode) */}
      {(summary || session.study_mode === 'summarize') && (
        <div className="space-y-4">
          {!summary ? (
            <div className="p-6 rounded-2xl bg-[#110D33]/90 border border-violet-300/20 text-center space-y-3">
              <Sparkles className="w-8 h-8 text-violet-300 mx-auto" />
              <div className="text-base font-extrabold">{isAr ? 'جاهز أعملك ملخص الدرس من ملفك الأصلي؟' : 'Ready to build your source-grounded summary?'}</div>
              <p className="text-xs text-indigo-200/80 max-w-md mx-auto">
                {isAr
                  ? 'الملخص هيجمع التعريفات، القوانين، الأفكار الرئيسية، الأمثلة، والنقط اللي احتاجت مراجعة أثناء الجلسة مع ربطها بالصفحات الأصلية.'
                  : 'Your summary will capture key definitions, formulas, examples, and any concepts you struggled with, linked to source pages.'}
              </p>
              <button
                type="button"
                onClick={handleFinishLesson}
                disabled={busyAction === 'finish'}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-extrabold text-white shadow-lg cursor-pointer inline-flex items-center gap-2"
              >
                {busyAction === 'finish' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>{isAr ? 'أنشئ ملخص الدرس دلوقتي' : 'Generate Lesson Summary Now'}</span>
              </button>
            </div>
          ) : (
            <div className="p-5 rounded-2xl bg-[#110D33]/90 border border-violet-300/25 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                <div>
                  <div className="text-xs text-emerald-300 font-bold flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isAr ? 'ملخص الدرس محفوظ ومرتبط بملفك الأصلي' : 'Saved Source-Grounded Lesson Summary'}</span>
                  </div>
                  <h3 className="font-display text-lg font-extrabold text-white mt-0.5">{summary.lesson_title}</h3>
                  <div className="text-[11px] text-indigo-200/75 mt-0.5">
                    {session.material_title} · {isAr ? 'الصفحات:' : 'Pages:'} {summary.source_pages || '1'}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSummary(null);
                      handleModeOrPartChange({ studyMode: 'explain' });
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer"
                  >
                    {isAr ? 'الرجوع للشرح' : 'Back to Tutor'}
                  </button>
                  <button
                    type="button"
                    onClick={() => (autoQuiz ? onOpenQuiz(autoQuiz.id) : handleCreateQuizFromSession(false))}
                    disabled={busyAction === 'quiz'}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-600/30 border border-cyan-400/40 hover:bg-cyan-600/45 text-xs font-bold text-cyan-100 cursor-pointer inline-flex items-center gap-1.5"
                  >
                    {busyAction === 'quiz' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Target className="w-3.5 h-3.5" />}
                    <span>{autoQuiz ? (isAr ? 'افتح الكويز الجاهز' : 'Open Ready Quiz') : isAr ? 'حوّل لاختبار في Quizzes' : 'Send to Quizzes'}</span>
                  </button>
                </div>
              </div>

              {summary.overview && (
                <p className="text-sm text-indigo-100/95 leading-relaxed">{summary.overview}</p>
              )}

              {summary.definitions.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-extrabold text-violet-200">{isAr ? 'أهم التعريفات والمفاهيم' : 'Key Definitions'}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {summary.definitions.map((d, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs space-y-1">
                        <div className="font-bold text-white flex items-center justify-between gap-2">
                          <span>{d.term}</span>
                          <span className="text-[10px] text-indigo-300/80">{d.sourcePage}</span>
                        </div>
                        <p className="text-indigo-100/85 leading-relaxed">{d.definition}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {summary.formulas.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-extrabold text-cyan-200">{isAr ? 'القوانين والقواعد المهمة' : 'Key Formulas & Rules'}</div>
                  <div className="space-y-2">
                    {summary.formulas.map((f, idx) => (
                      <div key={idx} className="p-3 rounded-xl bg-[#0B0824] border border-cyan-400/25 flex flex-wrap items-center justify-between gap-2">
                        <code className="font-mono text-sm text-cyan-200 font-bold" dir="ltr">{f.formula}</code>
                        <span className="text-xs text-indigo-100/85">{f.meaning} · {f.sourcePage}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {summary.mainIdeas.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold text-violet-200">{isAr ? 'الأفكار الرئيسية' : 'Main Ideas'}</div>
                  <ul className="space-y-1.5 text-xs text-indigo-100/90 list-disc ps-5">
                    {summary.mainIdeas.map((m, idx) => (
                      <li key={idx}>
                        {m.idea} <span className="text-indigo-300/70">({m.sourcePage})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {summary.struggledPoints.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-400/30 space-y-1.5">
                  <div className="text-xs font-extrabold text-amber-200">
                    {isAr ? 'نقط محتاجة تركيز إضافي في Focus Mode:' : 'Points needing extra revision in Focus Mode:'}
                  </div>
                  {summary.struggledPoints.map((sp, idx) => (
                    <div key={idx} className="text-xs text-amber-100/90">
                      <span className="font-bold">{sp.concept}:</span> {sp.note}
                    </div>
                  ))}
                </div>
              )}

              {summary.supplementary_notes && (
                <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-[11px] text-indigo-200/85">
                  <span className="font-bold">{isAr ? 'توضيح إضافي خارج نص الملف:' : 'Supplementary clarification:'}</span>{' '}
                  {summary.supplementary_notes}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MODE: FLASHCARDS */}
      {!summary && session.study_mode === 'flashcards' && (
        <div className="p-5 rounded-2xl bg-[#110D33]/90 border border-violet-300/20 space-y-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-extrabold flex items-center gap-2">
              <Layers className="w-4 h-4 text-violet-300" />
              <span>{isAr ? 'مراجعة بالبطاقات التفاعلية (Flashcards)' : 'Interactive Review Flashcards'}</span>
            </div>
            <button
              type="button"
              onClick={() => handleTutorAction('flashcards')}
              disabled={busyAction === 'flashcards'}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {busyAction === 'flashcards' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
              <span>{isAr ? 'بطاقات جديدة' : 'Regenerate'}</span>
            </button>
          </div>

          {busyAction === 'flashcards' && flashcards.length === 0 ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-indigo-200">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{isAr ? 'بنجهز بطاقات المراجعة من ملفك...' : 'Building flashcards from your material...'}</span>
            </div>
          ) : flashcards[cardIndex] ? (
            <div className="space-y-4">
              <div
                onClick={() => {
                  setCardFlipped((f) => !f);
                  playSfx('flip');
                }}
                className="min-h-[190px] p-6 rounded-2xl bg-gradient-to-br from-[#231C5E] to-[#140F3D] border border-violet-400/35 flex flex-col items-center justify-center text-center cursor-pointer transition-transform hover:scale-[1.01]"
              >
                <div className="text-[11px] font-bold text-violet-300 mb-2">
                  {cardFlipped ? (isAr ? 'الإجابة والتوضيح' : 'Answer') : (isAr ? 'اضغط لكشف الإجابة' : 'Click to reveal answer')} · {cardIndex + 1}/{flashcards.length}
                </div>
                <div className="text-base sm:text-lg font-bold text-white leading-relaxed max-w-lg">
                  {cardFlipped ? flashcards[cardIndex].back : flashcards[cardIndex].front}
                </div>
                <div className="text-[11px] text-indigo-200/70 mt-3">{flashcards[cardIndex].sourcePage}</div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={cardIndex === 0}
                  onClick={() => {
                    setCardIndex((i) => Math.max(0, i - 1));
                    setCardFlipped(false);
                    playSfx('flip');
                  }}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                  <span>{isAr ? 'السابق' : 'Previous'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCardFlipped((f) => !f);
                    playSfx('flip');
                  }}
                  className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
                >
                  {cardFlipped ? (isAr ? 'أخفي الإجابة' : 'Hide Answer') : (isAr ? 'اكشف الإجابة' : 'Flip Card')}
                </button>
                <button
                  type="button"
                  disabled={cardIndex >= flashcards.length - 1}
                  onClick={() => {
                    setCardIndex((i) => Math.min(flashcards.length - 1, i + 1));
                    setCardFlipped(false);
                  }}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>{isAr ? 'التالي' : 'Next'}</span>
                  {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </button>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* MODE: WATCH A VIDEO */}
      {!summary && session.study_mode === 'video' && (
        <div className="p-5 rounded-2xl bg-[#110D33]/90 border border-violet-300/20 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-extrabold flex items-center gap-2">
              <PlayCircle className="w-4 h-4 text-cyan-300" />
              <span>{isAr ? 'فيديو تعليمي مرتبط بالدرس' : 'Educational Lesson Videos'}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadVideosForLesson}
                disabled={videosLoading}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                {videosLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCw className="w-3.5 h-3.5" />}
                <span>{isAr ? 'تحديث النتائج' : 'Refresh'}</span>
              </button>
              {videoSearchUrl && (
                <a
                  href={videoSearchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs font-semibold text-rose-100 inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>YouTube</span>
                </a>
              )}
            </div>
          </div>

          {!aiVideoAvailable && (
            <div className="text-[11px] text-indigo-200/75 px-3 py-2 rounded-xl bg-white/5 border border-white/10">
              {isAr
                ? 'نعرض لك هنا فيديوهات تعليمية حقيقية ومتحققة من YouTube مرتبطة بدرس ملفك.'
                : 'Showing verified real YouTube educational videos matched to your lesson topic.'}
            </div>
          )}

          {videosLoading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-indigo-200">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{isAr ? 'بندور على فيديوهات تعليمية مناسبة للدرس...' : 'Searching verified educational videos...'}</span>
            </div>
          ) : (
            <>
              {activeVideo && (
                <div className="space-y-2">
                  {activeVideo.embeddable && activeVideo.embedUrl ? (
                    <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black border border-white/15">
                      <iframe
                        src={activeVideo.embedUrl}
                        title={activeVideo.title}
                        className="w-full h-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  ) : (
                    <div className="p-4 rounded-2xl bg-[#0B0824] border border-white/15 flex items-center justify-between gap-3">
                      <div className="text-xs text-indigo-100">
                        {isAr ? 'الفيديو غير متاح للتضمين المباشر — تقدر تفتحه مباشرة من الرابط الأصلي:' : 'Embedding disabled by owner — open original video:'}
                      </div>
                      <a
                        href={activeVideo.watchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white inline-flex items-center gap-1.5 shrink-0"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>{isAr ? 'مشاهدة على YouTube' : 'Watch on YouTube'}</span>
                      </a>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="font-bold text-white">{activeVideo.title}</div>
                    <div className="text-indigo-200/80">
                      {activeVideo.channel} {activeVideo.duration ? `· ${activeVideo.duration}` : ''} · {activeVideo.relevanceReason}
                    </div>
                  </div>
                </div>
              )}

              {videos.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {videos.map((v) => (
                    <button
                      key={v.videoId}
                      type="button"
                      onClick={() => setActiveVideo(v)}
                      className={`p-2.5 rounded-xl border text-start flex items-center gap-3 cursor-pointer transition-colors ${
                        activeVideo?.videoId === v.videoId
                          ? 'bg-violet-600/25 border-violet-400'
                          : 'bg-white/5 border-white/10 hover:bg-white/10'
                      }`}
                    >
                      <img
                        src={v.thumbnail}
                        alt={v.title}
                        referrerPolicy="no-referrer"
                        className="w-20 h-12 rounded-lg object-cover shrink-0 bg-slate-900"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white line-clamp-2">{v.title}</div>
                        <div className="text-[11px] text-indigo-200/75 truncate mt-0.5">{v.channel}</div>
                      </div>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="text-center py-6 text-xs text-indigo-200/80">
                  {isAr ? 'مفيش نتائج مضمنة ظهرت دلوقتي. استخدم زر YouTube فوق للبحث المباشر.' : 'No embeddable matches loaded right now. Use the YouTube button above.'}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* MODE: HELP ME SOLVE */}
      {!summary && session.study_mode === 'solve' && (
        <div className="p-5 rounded-2xl bg-[#110D33]/90 border border-violet-300/20 space-y-4">
          <div className="text-sm font-extrabold flex items-center gap-2">
            <Calculator className="w-4 h-4 text-cyan-300" />
            <span>{isAr ? 'ساعدني أحل مسألة بالخطوات' : 'Step-by-Step Problem Solver'}</span>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (solveInput.trim()) handleTutorAction('solve', solveInput.trim());
            }}
            className="space-y-2.5"
          >
            <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
              {['∑', '∫', '√', 'π', 'Δ', 'θ', '²', '³', '→', '⇌', 'H₂O', 'Fe²⁺'].map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => setSolveInput((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${sym}`)}
                  className="px-2 py-0.5 rounded-lg bg-[#0B0824] hover:bg-violet-600/40 border border-violet-300/25 text-xs font-mono font-bold text-cyan-200 cursor-pointer"
                >
                  {sym}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              value={solveInput}
              onChange={(e) => setSolveInput(e.target.value)}
              placeholder={isAr ? 'اكتب المسألة أو السؤال اللي واقف قدامك وهنشرح طريقة الحل خطوة بخطوة من قوانين الدرس...' : 'Paste the exercise or equation you want help solving step by step...'}
              className="w-full p-3.5 rounded-xl bg-[#0B0824] border border-violet-300/25 text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-violet-400"
            />
            <button
              type="submit"
              disabled={!solveInput.trim() || busyAction === 'solve'}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-bold text-white inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {busyAction === 'solve' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{isAr ? 'حل معايا بالخطوات' : 'Walk Me Through Solution'}</span>
            </button>
          </form>

          {partInteractions
            .filter((i) => i.interaction_type === 'solve')
            .map((sol) => (
              <div key={sol.id} className="p-4 rounded-xl bg-[#0B0824]/80 border border-cyan-400/25 space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold text-cyan-200">{sol.prompt}</div>
                  <SpeakAiButton id={`tutor-solve-${sol.id}`} text={sol.response_text} lang={lang} compact />
                </div>
                <div className="text-xs sm:text-sm text-indigo-100 whitespace-pre-wrap leading-relaxed">{sol.response_text}</div>
              </div>
            ))}
        </div>
      )}

      {/* MODE: EXPLAIN & QUICK CHECK (Core Tutor Layout matching reference image!) */}
      {!summary && (session.study_mode === 'explain' || session.study_mode === 'test') && currentPart && (
        <div className="space-y-4">
          {/* PART EXPLANATION CARD */}
          <div className="relative rounded-2xl bg-gradient-to-br from-[#231B5B]/95 via-[#1C154D]/95 to-[#15103D]/95 border border-violet-300/25 p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-violet-500/25 border border-violet-300/35 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-violet-200" />
                </div>
                <div>
                  <h3 className="font-display text-base sm:text-lg font-extrabold text-white">
                    {isAr ? `الجزء ${currentIdx + 1}: ${currentPart.title}` : `Part ${currentIdx + 1}: ${currentPart.title}`}
                  </h3>
                  <div className="text-[11px] text-indigo-200/75">
                    {isAr ? `المصدر: ${currentPart.sourcePages}` : `Source: Page ${currentPart.sourcePages}`}
                  </div>
                </div>
              </div>
              <SpeakAiButton
                id={`tutor-part-${session.id}-${currentIdx}`}
                text={`${currentPart.title}. ${currentPart.explanation}. ${
                  currentPart.example ? (isAr ? `مثال: ${currentPart.example}` : `Example: ${currentPart.example}`) : ''
                }`}
                lang={lang}
                labelAr="اسمع الشرح"
                labelEn="Listen"
              />
            </div>

            {/* Explanation Body + Formulas + Mascot Side-by-Side */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
              <div className="md:col-span-9 space-y-3">
                <p className="text-sm text-indigo-50/95 leading-relaxed whitespace-pre-wrap">
                  {currentPart.explanation}
                </p>

                {currentPart.formulas && currentPart.formulas.length > 0 && (
                  <div className="p-3.5 rounded-2xl bg-[#0D0A28]/90 border border-violet-300/30 space-y-1.5 text-center">
                    {currentPart.formulas.map((f, idx) => (
                      <div key={idx} className="font-mono text-sm sm:text-base font-bold text-cyan-200" dir="ltr">
                        {f}
                      </div>
                    ))}
                  </div>
                )}

                {currentPart.keyPoints && currentPart.keyPoints.length > 0 && (
                  <ul className="space-y-1 text-xs sm:text-sm text-indigo-100/90 list-disc ps-5">
                    {currentPart.keyPoints.map((kp, idx) => (
                      <li key={idx}>{kp}</li>
                    ))}
                  </ul>
                )}

                {currentPart.example && (
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs text-indigo-100/90 leading-relaxed">
                    <span className="font-bold text-amber-200 inline-flex items-center gap-1 me-1.5">
                      <Lightbulb className="w-3.5 h-3.5" />
                      <span>{isAr ? 'مثال توضيحي:' : 'Example:'}</span>
                    </span>
                    {currentPart.example}
                  </div>
                )}

                {currentPart.supplementaryNote && (
                  <div className="text-[11px] text-amber-200/90 bg-amber-500/10 border border-amber-400/25 rounded-xl px-3 py-2">
                    <span className="font-bold">{isAr ? 'توضيح مكمّل:' : 'Supplementary note:'}</span>{' '}
                    {currentPart.supplementaryNote}
                  </div>
                )}
              </div>

              {/* Friendly Mascot Character Corner matching reference image */}
              <div className="md:col-span-3 flex flex-col items-center text-center gap-2">
                <div className="relative w-20 h-20 rounded-2xl overflow-hidden border-2 border-violet-400/45 shadow-[0_0_24px_rgba(139,92,246,0.45)]">
                  <img loading="lazy" decoding="async" src={aiRobotScholar} alt="SmartEdu Tutor" className="w-full h-full object-cover object-top" />
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-[#100C2E]/90 border border-violet-300/30 text-[11px] font-bold text-indigo-100">
                  {isAr ? 'فهمت الجزء ده؟' : 'Did you get this part?'}
                </div>
              </div>
            </div>

            {/* Interactive Student Control Buttons (matching reference image!) */}
            <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleUnderstoodAndContinue}
                disabled={Boolean(busyAction)}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{isAr ? 'فهمت تمام ✓' : 'Got It ✓'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleTutorAction('reexplain')}
                disabled={Boolean(busyAction)}
                className="px-3.5 py-2 rounded-xl bg-[#2E246E] hover:bg-[#3A2E88] border border-violet-300/25 text-xs font-bold text-indigo-100 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'reexplain' ? '...' : isAr ? 'مش فاهم' : 'Explain Again'}
              </button>

              <button
                type="button"
                onClick={() => handleTutorAction('simplify')}
                disabled={Boolean(busyAction)}
                className="px-3.5 py-2 rounded-xl bg-[#2E246E] hover:bg-[#3A2E88] border border-violet-300/25 text-xs font-bold text-indigo-100 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'simplify' ? '...' : isAr ? 'بسّطلي أكتر' : 'Simplify This'}
              </button>

              <button
                type="button"
                onClick={() => handleTutorAction('example')}
                disabled={Boolean(busyAction)}
                className="px-3.5 py-2 rounded-xl bg-[#2E246E] hover:bg-[#3A2E88] border border-violet-300/25 text-xs font-bold text-indigo-100 cursor-pointer disabled:opacity-50"
              >
                {busyAction === 'example' ? '...' : isAr ? 'عايز مثال إضافي' : 'Give Me an Example'}
              </button>

              <button
                type="button"
                onClick={() => setShowAskInput((s) => !s)}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5 text-cyan-300" />
                <span>{isAr ? 'اسأل عن الجزء ده' : 'Ask About This'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleTutorAction('quick_check')}
                disabled={Boolean(busyAction)}
                className="px-3.5 py-2 rounded-xl bg-violet-600/35 hover:bg-violet-600/50 border border-violet-400/35 text-xs font-bold text-violet-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>{isAr ? 'سؤال سريع' : 'Quick Check'}</span>
              </button>
            </div>

            {/* Inline Ask Question / Voice Input */}
            {showAskInput && (
              <div className="space-y-2 pt-2">
                <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
                  {['∑', '∫', '√', 'π', 'Δ', 'θ', '²', '³', '→', '⇌', 'H₂O', 'Fe²⁺'].map((sym) => (
                    <button
                      key={sym}
                      type="button"
                      onClick={() => setQuestionText((prev) => `${prev}${prev && !prev.endsWith(' ') ? ' ' : ''}${sym}`)}
                      className="px-2 py-0.5 rounded-lg bg-[#0D0A28] hover:bg-violet-600/40 border border-violet-300/25 text-[11px] font-mono font-bold text-cyan-200 cursor-pointer"
                    >
                      {sym}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (questionText.trim()) handleTutorAction('qa', questionText.trim());
                  }}
                  className="flex items-center gap-2"
                >
                <input
                  type="text"
                  value={questionText}
                  onChange={(e) => setQuestionText(e.target.value)}
                  placeholder={isAr ? 'اسأل أي سؤال عن الجزء ده...' : 'Ask any question about this part...'}
                  className="flex-1 px-3.5 py-2 rounded-xl bg-[#0D0A28] border border-violet-300/30 text-xs sm:text-sm text-white placeholder:text-indigo-300/50 focus:outline-none focus:border-violet-400"
                />
                {SpeechRec && (
                  <button
                    type="button"
                    onClick={toggleVoiceInput}
                    className={`p-2 rounded-xl border cursor-pointer ${
                      listening ? 'bg-rose-500/30 border-rose-400 text-rose-100' : 'bg-white/10 border-white/15 text-indigo-100'
                    }`}
                    title={isAr ? 'تسجيل صوتي للسؤال' : 'Voice question'}
                  >
                    {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!questionText.trim() || busyAction === 'qa'}
                  className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busyAction === 'qa' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{isAr ? 'اسأل' : 'Ask'}</span>
                </button>
              </form>
              </div>
            )}

            {/* Adaptive Tutor Responses for this Part (reexplain, simplify, example, qa) */}
            {partInteractions.filter((i) => ['reexplain', 'simplify', 'example', 'qa'].includes(i.interaction_type)).length > 0 && (
              <div className="space-y-2.5 pt-2">
                {partInteractions
                  .filter((i) => ['reexplain', 'simplify', 'example', 'qa'].includes(i.interaction_type))
                  .map((item) => (
                    <div key={item.id} className="p-3.5 rounded-2xl bg-[#100C2E]/90 border border-violet-300/20 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="text-[11px] font-bold text-cyan-200">
                          {item.interaction_type === 'reexplain'
                            ? isAr ? 'شرح بطريقة تانية:' : 'Alternative Explanation:'
                            : item.interaction_type === 'simplify'
                              ? isAr ? 'تبسيط أسهل:' : 'Simplified:'
                              : item.interaction_type === 'example'
                                ? isAr ? 'مثال إضافي:' : 'Additional Example:'
                                : `${isAr ? 'سؤالك:' : 'Your question:'} ${item.prompt}`}
                        </div>
                        <SpeakAiButton id={`tutor-inter-${item.id}`} text={item.response_text} lang={lang} compact />
                      </div>
                      <p className="text-xs sm:text-sm text-indigo-100/95 leading-relaxed whitespace-pre-wrap">
                        {item.response_text}
                      </p>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* QUICK CHECK INTERACTIVE MCQ CARD (matching lower-right card of reference image!) */}
          {(latestCheck || busyAction === 'quick_check') && (
            <div className="rounded-2xl bg-gradient-to-br from-[#231B5B]/95 to-[#161040]/95 border border-violet-300/25 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-lg bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center">
                    <Target className="w-4 h-4 text-cyan-200" />
                  </div>
                  <span className="font-display text-sm sm:text-base font-extrabold text-white">
                    {isAr ? 'اختبار فهم سريع (Quick Check)' : 'Quick Check'}
                  </span>
                </div>
                {latestCheck?.is_correct === 1 && (
                  <span className="text-xs font-bold text-emerald-300 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isAr ? 'إجابة صحيحة' : 'Verified'}</span>
                  </span>
                )}
              </div>

              {busyAction === 'quick_check' && !latestCheck ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-indigo-200">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isAr ? 'بنجهزلك سؤال سريع على الجزء ده...' : 'Preparing a Quick Check question...'}</span>
                </div>
              ) : (
                (() => {
                  const q = latestCheck ? parseQuestion(latestCheck.question_json) : null;
                  if (!q || !latestCheck) return null;
                  const answered = latestCheck.student_answer;
                  const optionLetters = ['A', 'B', 'C', 'D'];

                  return (
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
                      <div className="md:col-span-8 space-y-3">
                        <div className="text-sm font-bold text-white leading-relaxed">{q.prompt}</div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {q.options.map((opt, idx) => {
                            const isChosen = answered === opt;
                            const isCorrectOpt = opt.trim().toLowerCase() === q.correct_answer.trim().toLowerCase();
                            let btnStyle = 'bg-[#120D38] border-violet-300/25 hover:border-violet-400 text-indigo-100';
                            if (answered) {
                              if (isCorrectOpt) {
                                btnStyle = 'bg-gradient-to-r from-emerald-600/80 to-teal-600/80 border-emerald-300 text-white';
                              } else if (isChosen && !isCorrectOpt) {
                                btnStyle = 'bg-rose-600/40 border-rose-400 text-rose-100';
                              } else {
                                btnStyle = 'bg-[#120D38]/60 border-white/10 text-indigo-200/60';
                              }
                            }

                            return (
                              <button
                                key={idx}
                                type="button"
                                disabled={Boolean(answered) || Boolean(busyAction)}
                                onClick={() => handleAnswerCheck(latestCheck.id, opt)}
                                className={`p-3 rounded-xl border text-start text-xs sm:text-sm font-semibold flex items-center gap-2.5 transition-all cursor-pointer disabled:cursor-default ${btnStyle}`}
                              >
                                <span className="w-6 h-6 rounded-full bg-white/15 flex items-center justify-center text-[11px] font-extrabold shrink-0">
                                  {optionLetters[idx] || idx + 1}
                                </span>
                                <span className="flex-1">{opt}</span>
                                {answered && isCorrectOpt && <CheckCircle2 className="w-4 h-4 text-white shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Friendly Mascot Reaction Bubble matching lower-right of reference image! */}
                      <div className="md:col-span-4">
                        {activeCheckFeedback && activeCheckFeedback.interactionId === latestCheck.id ? (
                          <div
                            className={`p-3.5 rounded-2xl border space-y-2 ${
                              activeCheckFeedback.isCorrect
                                ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-100'
                                : 'bg-amber-500/15 border-amber-400/35 text-amber-100'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <img
                                src={aiRobotScholar}
                                alt="Tutor Feedback"
                                className="w-10 h-10 rounded-full object-cover border border-violet-300/40 shrink-0"
                              />
                              <p className="text-xs font-bold leading-relaxed">{activeCheckFeedback.feedbackText}</p>
                            </div>
                            {activeCheckFeedback.reExplanation && (
                              <p className="text-xs text-indigo-100/90 leading-relaxed border-t border-white/10 pt-2">
                                {activeCheckFeedback.reExplanation}
                              </p>
                            )}
                            {activeCheckFeedback.isCorrect && currentIdx + 1 < parts.length && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleModeOrPartChange({
                                    partIndex: currentIdx + 1,
                                    markPartCompleted: currentIdx,
                                    studyMode: 'explain',
                                  })
                                }
                                className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-extrabold text-white cursor-pointer"
                              >
                                {isAr ? 'كمّل الجزء اللي بعده ←' : 'Continue to Next Part →'}
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="p-3.5 rounded-2xl bg-[#110D33]/80 border border-white/10 flex items-center gap-2.5">
                            <img
                              src={aiRobotScholar}
                              alt="Tutor"
                              className="w-10 h-10 rounded-full object-cover border border-violet-300/40 shrink-0"
                            />
                            <p className="text-xs text-indigo-200/85">
                              {isAr ? 'اختار الإجابة الصح عشان نتأكد إن النقطة ثبتت معاك!' : 'Pick an option so we verify you nailed this concept!'}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()
              )}
            </div>
          )}
        </div>
      )}

      {/* BOTTOM ACTION BAR (Save Notes · Finish Lesson · Start Focus Mode) matching image_af4bcc10.png */}
      <div className="pt-2 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={() => {
            setNoteTitle(`${session.lesson_title} — ${currentPart?.title || (isAr ? 'ملاحظة' : 'Note')}`);
            setNoteContent(currentPart?.keyPoints?.join('\n') || currentPart?.explanation?.slice(0, 300) || '');
            setNoteModalOpen(true);
          }}
          className="p-3 rounded-2xl bg-[#221A57] hover:bg-[#2C226D] border border-violet-300/25 flex items-center gap-3 text-start cursor-pointer transition-colors"
        >
          <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
            <BookmarkPlus className="w-4 h-4 text-indigo-100" />
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-extrabold text-white">{isAr ? 'حفظ ملاحظاتي' : 'Save Notes'}</div>
            <div className="text-[11px] text-indigo-200/75 truncate">{isAr ? 'احفظ أهم النقط في ملفك' : 'Save key points to library'}</div>
          </div>
        </button>

        <button
          type="button"
          onClick={handleFinishLesson}
          disabled={busyAction === 'finish'}
          className="p-3 rounded-2xl bg-[#221A57] hover:bg-[#2C226D] border border-violet-300/25 flex items-center gap-3 text-start cursor-pointer transition-colors disabled:opacity-50"
        >
          <div className="w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
            {busyAction === 'finish' ? <Loader2 className="w-4 h-4 animate-spin text-violet-200" /> : <BookOpen className="w-4 h-4 text-violet-200" />}
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-extrabold text-white">{isAr ? 'خلصت الدرس' : 'Finish Lesson'}</div>
            <div className="text-[11px] text-indigo-200/75 truncate">{isAr ? 'إنهاء الدرس وإنشاء الملخص' : 'Generate grounded summary'}</div>
          </div>
        </button>

        <button
          type="button"
          onClick={handleStartFocusMode}
          disabled={busyAction === 'focus'}
          className="p-3 rounded-2xl bg-gradient-to-r from-[#8B5CF6] via-[#7C3AED] to-[#6366F1] hover:brightness-110 border border-white/25 shadow-[0_0_25px_rgba(139,92,246,0.55)] flex items-center gap-3 text-start cursor-pointer transition-all disabled:opacity-50"
        >
          <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
            {busyAction === 'focus' ? <Loader2 className="w-4 h-4 animate-spin text-white" /> : <Flame className="w-4 h-4 text-white" />}
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-extrabold text-white">{isAr ? 'ابدأ Focus Mode' : 'Start Focus Mode'}</div>
            <div className="text-[11px] text-indigo-100/90 truncate">{isAr ? 'الانتقال إلى Focus Mode للمراجعة' : 'Review summary with active recall'}</div>
          </div>
        </button>
      </div>

      {/* SAVE NOTE MODAL */}
      {noteModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveNote}
            className="max-w-lg w-full rounded-3xl bg-[#181343] border border-violet-300/25 p-5 shadow-2xl space-y-4 text-white"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-extrabold">{isAr ? 'احفظ ملاحظة من الدرس' : 'Save Lesson Note'}</h3>
              <button type="button" onClick={() => setNoteModalOpen(false)} className="p-1.5 rounded-lg bg-white/10 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={noteTitle}
              onChange={(e) => setNoteTitle(e.target.value)}
              placeholder={isAr ? 'عنوان الملاحظة' : 'Note title'}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0A28] border border-white/15 text-sm text-white"
            />
            <textarea
              rows={5}
              value={noteContent}
              onChange={(e) => setNoteContent(e.target.value)}
              placeholder={isAr ? 'اكتب الملاحظة أو القانون المهم...' : 'Write your study note...'}
              className="w-full p-3.5 rounded-xl bg-[#0D0A28] border border-white/15 text-sm text-white"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNoteModalOpen(false)} className="px-4 py-2 rounded-xl bg-white/10 text-xs font-bold cursor-pointer">
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={!noteContent.trim() || busyAction === 'note'}
                className="px-5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white cursor-pointer"
              >
                {busyAction === 'note' ? '...' : isAr ? 'حفظ الملاحظة' : 'Save Note'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SOURCE MATERIAL PREVIEW MODAL */}
      {sourcePreviewOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-2xl w-full max-h-[82vh] rounded-3xl bg-[#181343] border border-violet-300/25 shadow-2xl flex flex-col overflow-hidden text-white">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold">{session.material_title || session.lesson_title}</h3>
                <div className="text-xs text-indigo-200/75">{isAr ? 'النص الأصلي من موادي الدراسية' : 'Original Source Material'}</div>
              </div>
              <div className="flex items-center gap-2">
                {session.material_id && (
                  <button
                    type="button"
                    onClick={() => {
                      setSourcePreviewOpen(false);
                      onOpenMaterial(session.material_id!);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-violet-600 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{isAr ? 'افتح في موادي الدراسية' : 'Open in My Materials'}</span>
                  </button>
                )}
                <button type="button" onClick={() => setSourcePreviewOpen(false)} className="p-1.5 rounded-xl bg-white/10 cursor-pointer">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {sourceChunks.map((ch, idx) => (
                <div key={idx} className="p-3.5 rounded-2xl bg-[#100C2E] border border-white/10 space-y-1">
                  <div className="text-[11px] font-bold text-violet-300">
                    {isAr ? `صفحة ${ch.page_number}` : `Page ${ch.page_number}`}
                  </div>
                  <p className="text-xs sm:text-sm text-indigo-100/90 whitespace-pre-wrap leading-relaxed">{ch.content}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
