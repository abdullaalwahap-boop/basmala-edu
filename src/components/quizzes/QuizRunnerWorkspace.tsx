import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Grid3X3,
  HelpCircle,
  Loader2,
  Send,
  Sparkles,
  Target,
  Wind,
  XCircle,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { playSfx } from '../../utils/soundEngine';
import {
  DashboardSnapshot,
  Language,
  QuizAttemptRich,
  QuizQuestionRunnerItem,
  QuizSummaryItem,
} from '../../types';

interface QuizRunnerWorkspaceProps {
  lang: Language;
  quizId: number;
  onBack: () => void;
  onSubmitted: (attemptId: number, snapshot: DashboardSnapshot, buddyEn?: string, buddyAr?: string) => void;
  onOpenMaterial: (materialId: number, page?: number) => void;
}

interface ImmediateCheckResult {
  isCorrect: boolean;
  correctAnswer: string;
  explanation: string;
  incorrectReason: string;
  sourceMaterialId: number | null;
  materialTitle: string | null;
  sourcePage: number | null;
  sourceSection: string;
  sourceOrigin: string;
}

function formatClock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const QuizRunnerWorkspace: React.FC<QuizRunnerWorkspaceProps> = ({
  lang,
  quizId,
  onBack,
  onSubmitted,
  onOpenMaterial,
}) => {
  const isAr = lang === 'ar';
  const draftKey = `smartedu_quiz_draft_${quizId}`;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quiz, setQuiz] = useState<QuizSummaryItem | null>(null);
  const [questions, setQuestions] = useState<QuizQuestionRunnerItem[]>([]);
  const [attempt, setAttempt] = useState<QuizAttemptRich | null>(null);

  // Config before/during start
  const [quizMode, setQuizMode] = useState<'practice' | 'assessment'>('assessment');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<number>(0);

  // Active runner state
  const [started, setStarted] = useState(false);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [checkedMap, setCheckedMap] = useState<Record<number, ImmediateCheckResult>>({});

  const [checkingQ, setCheckingQ] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [calmWarmupActive, setCalmWarmupActive] = useState(false);
  const [calmSeconds, setCalmSeconds] = useState(30);
  const [bubbleSheetMode, setBubbleSheetMode] = useState(false);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const elapsedRef = useRef(elapsedSeconds);
  elapsedRef.current = elapsedSeconds;
  const attemptRef = useRef(attempt);
  attemptRef.current = attempt;
  const autoSubmittedRef = useRef(false);

  // Load quiz + questions + any in-progress attempt
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    autoSubmittedRef.current = false;

    apiRequest<{
      quiz: QuizSummaryItem;
      questions: QuizQuestionRunnerItem[];
      activeAttempt: QuizAttemptRich | null;
    }>(`/api/quizzes/${quizId}`)
      .then((res) => {
        if (!active) return;
        setQuiz(res.quiz);
        setQuestions(res.questions || []);
        setQuizMode(res.quiz.quiz_mode === 'practice' ? 'practice' : 'assessment');
        setTimeLimitMinutes(Number(res.quiz.time_limit_minutes || 0));

        // Restore local draft if any
        let localDraft: { answers?: Record<string, string>; elapsedSeconds?: number } | null = null;
        try {
          const raw = localStorage.getItem(draftKey);
          if (raw) localDraft = JSON.parse(raw);
        } catch {
          // ignore
        }

        if (res.activeAttempt) {
          setAttempt(res.activeAttempt);
          setQuizMode(res.activeAttempt.quiz_mode === 'practice' ? 'practice' : 'assessment');
          const mergedAnswers = {
            ...(res.activeAttempt.draftAnswers || {}),
            ...(localDraft?.answers || {}),
          };
          setAnswers(mergedAnswers);
          setElapsedSeconds(
            Math.max(
              Number(res.activeAttempt.completion_duration_seconds || 0),
              Number(localDraft?.elapsedSeconds || 0)
            )
          );
          setStarted(true);
        } else if (localDraft?.answers && Object.keys(localDraft.answers).length > 0) {
          setAnswers(localDraft.answers);
          setElapsedSeconds(Number(localDraft.elapsedSeconds || 0));
        }
      })
      .catch((err) => {
        if (active) setError(getLocalizedError(err, lang));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [quizId, draftKey, lang]);

  // Persist local draft immediately on answer changes
  useEffect(() => {
    if (!started) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({ answers, elapsedSeconds: elapsedRef.current }));
    } catch {
      // ignore storage quota errors
    }
  }, [answers, started, draftKey]);

  // Periodic server draft sync while active (answers are already kept in localStorage;
  // this is the backup copy, so a longer interval keeps the write traffic down)
  useEffect(() => {
    if (!started || !attempt?.id) return;
    const syncId = setInterval(() => {
      apiRequest(`/api/quiz-attempts/${attempt.id}/draft`, {
        method: 'PATCH',
        body: JSON.stringify({
          answers: answersRef.current,
          elapsedSeconds: elapsedRef.current,
        }),
      }).catch(() => {});
    }, 30000);
    return () => clearInterval(syncId);
  }, [started, attempt?.id]);

  // Timer tick + auto-submit when timed quiz expires
  useEffect(() => {
    if (!started || submitting) return;
    const tId = setInterval(() => {
      setElapsedSeconds((prev) => {
        const next = prev + 1;
        if (timeLimitMinutes > 0 && next >= timeLimitMinutes * 60 && !autoSubmittedRef.current) {
          autoSubmittedRef.current = true;
          handleFinalSubmit(true, next);
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(tId);
  }, [started, submitting, timeLimitMinutes]);

  // Optional 30s Calm Pre-Quiz Grounding Breath countdown
  useEffect(() => {
    if (!calmWarmupActive) return;
    const wId = setInterval(() => {
      setCalmSeconds((prev) => {
        if (prev <= 1) {
          setCalmWarmupActive(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(wId);
  }, [calmWarmupActive]);

  const handleStartQuiz = async (restart = false) => {
    if (!quiz) return;
    setError(null);
    try {
      // Save any pre-start config changes first
      await apiRequest(`/api/quizzes/${quiz.id}/config`, {
        method: 'PATCH',
        body: JSON.stringify({ quizMode, timeLimitMinutes }),
      }).catch(() => {});

      const res = await apiRequest<{ attempt: QuizAttemptRich }>(`/api/quizzes/${quiz.id}/start`, {
        method: 'POST',
        body: JSON.stringify({ quizMode, restart }),
      });

      setAttempt(res.attempt);
      if (restart) {
        setAnswers({});
        setElapsedSeconds(0);
        setCheckedMap({});
        try {
          localStorage.removeItem(draftKey);
        } catch {
          // ignore
        }
      }
      setStarted(true);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const handleSelectAnswer = (questionId: number, value: string) => {
    setAnswers((prev) => ({ ...prev, [String(questionId)]: value }));
  };

  const handleCheckPracticeQuestion = async () => {
    const q = questions[currentIdx];
    const currentAttempt = attemptRef.current;
    if (!q || !currentAttempt || checkingQ) return;
    const ans = answers[String(q.id)] || '';
    if (!ans.trim()) return;

    setCheckingQ(true);
    setError(null);
    try {
      const res = await apiRequest<ImmediateCheckResult>(`/api/quiz-attempts/${currentAttempt.id}/check-question`, {
        method: 'POST',
        body: JSON.stringify({
          questionId: q.id,
          answer: ans,
          language: lang,
        }),
      });
      setCheckedMap((prev) => ({ ...prev, [q.id]: res }));
      playSfx(res.isCorrect ? 'correct' : 'wrong');
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setCheckingQ(false);
    }
  };

  const handleFinalSubmit = async (autoTriggered = false, durationOverride?: number) => {
    if (!quiz || submitting) return;
    setSubmitting(true);
    setConfirmSubmitOpen(false);
    setError(null);

    try {
      const res = await apiRequest<{
        attemptId: number;
        snapshot: DashboardSnapshot;
        buddyMessageEn?: string;
        buddyMessageAr?: string;
      }>(`/api/quizzes/${quiz.id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          attemptId: attemptRef.current?.id || null,
          answers: answersRef.current,
          durationSeconds: durationOverride ?? elapsedRef.current,
          quizMode,
          language: lang,
        }),
      });

      try {
        localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }

      playSfx('xp');
      onSubmitted(res.attemptId, res.snapshot, res.buddyMessageEn, res.buddyMessageAr);
    } catch (err) {
      if (autoTriggered) {
        autoSubmittedRef.current = false;
      }
      playSfx('error');
      setError(getLocalizedError(err, lang));
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-12 flex items-center justify-center gap-3 text-indigo-100">
        <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
        <span className="text-sm font-bold">{isAr ? 'بنجهزلك الاختبار...' : 'Loading quiz...'}</span>
      </div>
    );
  }

  if (!quiz || questions.length === 0) {
    return (
      <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-8 text-center space-y-4 text-white">
        <AlertCircle className="w-10 h-10 text-rose-300 mx-auto" />
        <div className="text-base font-extrabold">{error || (isAr ? 'الاختبار غير متاح.' : 'Quiz unavailable.')}</div>
        <button
          type="button"
          onClick={onBack}
          className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold cursor-pointer"
        >
          {isAr ? 'رجوع لقائمة الكويزات' : 'Back to Quizzes'}
        </button>
      </div>
    );
  }

  const answeredCount = questions.filter((q) => (answers[String(q.id)] || '').trim().length > 0).length;
  const unansweredCount = questions.length - answeredCount;
  const remainingSeconds = timeLimitMinutes > 0 ? Math.max(0, timeLimitMinutes * 60 - elapsedSeconds) : null;
  const currentQ = questions[currentIdx];

  let parsedOptions: string[] = [];
  try {
    parsedOptions = JSON.parse(currentQ.options_json || '[]') as string[];
  } catch {
    parsedOptions = [];
  }
  if (currentQ.question_type === 'tf' && parsedOptions.length === 0) {
    parsedOptions = isAr ? ['صح', 'غلط'] : ['True', 'False'];
  }

  const currentAnswer = answers[String(currentQ.id)] || '';
  const currentCheck = checkedMap[currentQ.id];

  const sourceBadgeText =
    quiz.source_type === 'self_study'
      ? isAr
        ? 'تدريب تعليمي عام (Self-Study)'
        : 'General Educational Practice (Self-Study)'
      : quiz.source_type === 'ai_session'
        ? isAr
          ? 'مخصص من جلسة AI Assistant'
          : 'Ready From AI Assistant'
        : quiz.source_type === 'mistakes_practice'
          ? isAr
            ? 'تدريب على أخطائك السابقة'
            : 'Practice My Mistakes'
          : quiz.material_title || quiz.source_reference || (isAr ? 'من موادي الدراسية' : 'From My Materials');

  // PRE-START CONFIGURATION SCREEN (allows editing mode / timer for AI-ready or retaken quizzes!)
  if (!started) {
    return (
      <div className="max-w-3xl mx-auto rounded-3xl bg-gradient-to-b from-[#1D1652]/95 to-[#120D35]/95 border border-violet-300/25 p-6 sm:p-8 shadow-2xl space-y-6 text-white">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
          >
            {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            <span>{isAr ? 'رجوع' : 'Back'}</span>
          </button>
          <span className="text-xs font-semibold text-cyan-200">{sourceBadgeText}</span>
        </div>

        <div className="space-y-2">
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">{quiz.title}</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-indigo-200/85 tabular-nums">
            <span>{questions.length} {isAr ? 'أسئلة' : 'Questions'}</span>
            <span aria-hidden="true">·</span>
            <span>{quiz.difficulty}</span>
            {quiz.subject_name && (
              <>
                <span aria-hidden="true">·</span>
                <span>{isAr ? quiz.subject_name_ar || quiz.subject_name : quiz.subject_name}</span>
              </>
            )}
          </div>
        </div>

        {quiz.source_type === 'self_study' && (
          <div className="p-3.5 rounded-2xl bg-cyan-500/10 border border-cyan-400/25 text-xs text-cyan-100">
            {isAr
              ? 'هذا الاختبار للتدريب الحر (General Educational Practice) وغير مستخرج من ملفاتك الدراسية.'
              : 'This Self-Study quiz uses general educational practice questions rather than your uploaded files.'}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-[#100C2E] border border-white/10 space-y-2.5">
            <div className="text-xs font-extrabold text-indigo-100">{isAr ? 'اختر نظام الحل' : 'Choose Mode'}</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setQuizMode('practice')}
                className={`p-3 rounded-xl border text-start cursor-pointer transition-all ${
                  quizMode === 'practice'
                    ? 'bg-emerald-500/20 border-emerald-300 text-white'
                    : 'bg-white/5 border-white/10 text-indigo-200'
                }`}
              >
                <div className="text-xs font-extrabold">{isAr ? 'وضع التدريب' : 'Practice Mode'}</div>
                <div className="text-[10.5px] opacity-80 mt-0.5">
                  {isAr ? 'شرح وتصحيح فوري بعد كل سؤال' : 'Immediate check & source tip'}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setQuizMode('assessment')}
                className={`p-3 rounded-xl border text-start cursor-pointer transition-all ${
                  quizMode === 'assessment'
                    ? 'bg-violet-600/40 border-violet-300 text-white'
                    : 'bg-white/5 border-white/10 text-indigo-200'
                }`}
              >
                <div className="text-xs font-extrabold">{isAr ? 'وضع الامتحان' : 'Assessment Mode'}</div>
                <div className="text-[10.5px] opacity-80 mt-0.5">
                  {isAr ? 'تصحيح وتحليل كامل بعد التسليم' : 'Full grading after submission'}
                </div>
              </button>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-[#100C2E] border border-white/10 space-y-2.5">
            <div className="text-xs font-extrabold text-indigo-100 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-cyan-300" />
              <span>{isAr ? 'تحديد وقت للاختبار' : 'Time Limit'}</span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {[0, 5, 10, 15, 30, 60].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTimeLimitMinutes(m)}
                  className={`py-2 rounded-xl text-xs font-bold border cursor-pointer tabular-nums ${
                    timeLimitMinutes === m
                      ? 'bg-cyan-500/30 border-cyan-300 text-white'
                      : 'bg-white/5 border-white/10 text-indigo-200'
                  }`}
                >
                  {m === 0 ? (isAr ? 'مفتوح' : 'None') : `${m}m`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Calm Exam Grounding Warm-Up */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-[#0F766E]/25 to-[#1E3A8A]/35 border border-cyan-300/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wind className="w-4 h-4 text-cyan-300 shrink-0" />
              <div>
                <div className="text-xs font-extrabold text-white">
                  {isAr ? 'بروفة هادئة قبل الامتحان (30 ثانية تهدئة)' : 'Calm Exam Grounding Warm-Up (30s)'}
                </div>
                <div className="text-[11px] text-cyan-100/80">
                  {isAr
                    ? 'لو حاسس بتوتر من الوقت، خد 30 ثانية تنفس قبل ما المؤقت يبدأ.'
                    : 'Calm exam nerves with 30 seconds of paced breathing before the clock starts.'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setCalmSeconds(30);
                setCalmWarmupActive((v) => !v);
              }}
              className="px-3.5 py-2 rounded-xl bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-300/40 text-xs font-extrabold text-cyan-100 cursor-pointer shrink-0"
            >
              {calmWarmupActive
                ? isAr
                  ? 'إيقاف التهدئة'
                  : 'Stop Warm-Up'
                : isAr
                  ? 'ابدأ 30 ثانية تنفس 🌿'
                  : '30s Calm Breath 🌿'}
            </button>
          </div>

          {calmWarmupActive && (
            <div className="p-3.5 rounded-xl bg-[#0B122B]/80 border border-cyan-300/30 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-cyan-400/25 border-2 border-cyan-300 flex items-center justify-center font-mono text-xs font-extrabold text-white animate-pulse">
                  {calmSeconds}s
                </div>
                <div className="text-xs font-bold text-cyan-100">
                  {calmSeconds % 12 >= 8
                    ? isAr
                      ? 'شهيق هادئ لمدة 4 ثوانٍ...'
                      : 'Inhale gently for 4s...'
                    : calmSeconds % 12 >= 4
                      ? isAr
                        ? 'احبس النفس بهدوء لمدة 4 ثوانٍ...'
                        : 'Hold softly for 4s...'
                      : isAr
                        ? 'زفير طويل مريح لمدة 4 ثوانٍ...'
                        : 'Exhale slowly for 4s...'}
                </div>
              </div>
              <span className="text-[11px] text-emerald-200 font-semibold hidden sm:inline">
                {isAr ? 'إنت قدّها 💜' : 'You’ve got this 💜'}
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => {
              setCalmWarmupActive(false);
              handleStartQuiz(false);
            }}
            className="px-7 py-3 rounded-2xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-sm font-extrabold text-white shadow-[0_0_26px_rgba(139,92,246,0.65)] inline-flex items-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4" />
            <span>{isAr ? 'ابدأ الكويز دلوقتي' : 'Start Quiz Now'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-white">
      {/* TOP RUNNER BAR */}
      <div className="rounded-3xl bg-[#181343]/95 border border-violet-300/20 p-4 sm:p-5 shadow-xl space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/15 text-indigo-100 cursor-pointer shrink-0"
              title={isAr ? 'خروج مؤقت (إجاباتك محفوظة)' : 'Exit (draft auto-saved)'}
            >
              {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            </button>
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-extrabold text-white truncate">{quiz.title}</h2>
              <div className="text-[11px] text-indigo-200/80 flex flex-wrap items-center gap-2">
                <span>{sourceBadgeText}</span>
                <span aria-hidden="true">·</span>
                <span>{quizMode === 'practice' ? (isAr ? 'وضع التدريب' : 'Practice') : isAr ? 'وضع الامتحان' : 'Assessment'}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setBubbleSheetMode((b) => !b)}
              className={`px-3 py-2 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                bubbleSheetMode
                  ? 'bg-cyan-500/30 border-cyan-300 text-cyan-100 shadow-sm'
                  : 'bg-white/10 hover:bg-white/15 border-white/15 text-indigo-100'
              }`}
              title={isAr ? 'نظام البابل شيت للثانوية العامة' : 'Thanawiya Bubble Sheet View'}
            >
              <Grid3X3 className="w-3.5 h-3.5" />
              <span>{isAr ? 'بابل شيت (أ/ب/ج/د)' : 'Bubble Sheet'}</span>
            </button>

            {/* Timer */}
            <div
              className={`px-3.5 py-2 rounded-2xl border flex items-center gap-2 text-xs font-mono font-bold tabular-nums ${
                remainingSeconds !== null && remainingSeconds <= 60
                  ? 'bg-rose-500/20 border-rose-400 text-rose-100'
                  : 'bg-[#100C2E] border-violet-300/25 text-cyan-200'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>
                {remainingSeconds !== null
                  ? `${isAr ? 'المتبقي:' : 'Left:'} ${formatClock(remainingSeconds)}`
                  : formatClock(elapsedSeconds)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(true)}
              disabled={submitting}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              <span>{isAr ? 'تسليم الكويز' : 'Submit Quiz'}</span>
            </button>
          </div>
        </div>

        {/* Progress + Question Navigator */}
        <div className="space-y-2 pt-2 border-t border-white/10">
          <div className="flex items-center justify-between text-[11px] text-indigo-200/85 tabular-nums">
            <span>
              {isAr ? `السؤال ${currentIdx + 1} من ${questions.length}` : `Question ${currentIdx + 1} of ${questions.length}`}
            </span>
            <span>
              {isAr ? `تمت الإجابة: ${answeredCount}/${questions.length}` : `Answered: ${answeredCount}/${questions.length}`}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#A855F7] to-[#38BDF8] transition-all"
              style={{ width: `${Math.round((answeredCount / Math.max(1, questions.length)) * 100)}%` }}
            />
          </div>

          <div className="flex flex-wrap gap-1.5 pt-1">
            {questions.map((q, idx) => {
              const isCurr = idx === currentIdx;
              const isAns = (answers[String(q.id)] || '').trim().length > 0;
              const chk = checkedMap[q.id];
              let pillCls = 'bg-white/5 border-white/15 text-indigo-200 hover:bg-white/10';
              if (chk) {
                pillCls = chk.isCorrect
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                  : 'bg-rose-500/25 border-rose-400 text-rose-100';
              } else if (isCurr) {
                pillCls = 'bg-violet-600 border-violet-300 text-white shadow';
              } else if (isAns) {
                pillCls = 'bg-cyan-500/25 border-cyan-300/60 text-cyan-100';
              }

              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`w-8 h-8 rounded-xl border text-xs font-extrabold tabular-nums cursor-pointer transition-all ${pillCls}`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {bubbleSheetMode && (
        <div className="rounded-3xl bg-[#14103B]/95 border border-cyan-400/35 p-4 sm:p-5 space-y-3 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-cyan-200">
              <Grid3X3 className="w-4 h-4" />
              <span>
                {isAr
                  ? 'ورقة البابل شيت التفاعلية (اضغط لتظليل الإجابة أو الانتقال للسؤال)'
                  : 'Interactive Bubble Sheet (Click any bubble to mark & jump)'}
              </span>
            </div>
            <span className="text-[11px] text-indigo-200/80 tabular-nums">
              {answeredCount}/{questions.length} {isAr ? 'مظلل' : 'bubbled'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-60 overflow-y-auto pe-1">
            {questions.map((q, qIdx) => {
              let opts: string[] = [];
              try {
                opts = JSON.parse(q.options_json || '[]') as string[];
              } catch {
                opts = [];
              }
              if (q.question_type === 'tf' && opts.length === 0) {
                opts = isAr ? ['صح', 'غلط'] : ['True', 'False'];
              }
              const letters = isAr ? ['أ', 'ب', 'ج', 'د'] : ['A', 'B', 'C', 'D'];
              const ans = answers[String(q.id)] || '';
              return (
                <div
                  key={q.id}
                  onClick={() => setCurrentIdx(qIdx)}
                  className={`flex items-center justify-between gap-2 px-3 py-2 rounded-2xl border cursor-pointer transition-colors ${
                    qIdx === currentIdx
                      ? 'bg-violet-600/30 border-violet-300/60'
                      : 'bg-[#0E0B2D] border-white/10 hover:border-cyan-300/40'
                  }`}
                >
                  <span className="text-xs font-extrabold text-white tabular-nums w-8">س{qIdx + 1}</span>
                  {q.question_type === 'short' ? (
                    <span className="text-[10.5px] text-indigo-200/80">
                      {ans.trim() ? (isAr ? 'تمت الكتابة ✓' : 'Written ✓') : isAr ? 'مقالي' : 'Short'}
                    </span>
                  ) : (
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      {opts.slice(0, 4).map((opt, oIdx) => {
                        const isBubbled = ans === opt;
                        return (
                          <button
                            key={oIdx}
                            type="button"
                            onClick={() => {
                              handleSelectAnswer(q.id, opt);
                              setCurrentIdx(qIdx);
                              playSfx('tap');
                            }}
                            title={opt}
                            className={`w-7 h-7 rounded-full border text-[11px] font-extrabold flex items-center justify-center cursor-pointer transition-all ${
                              isBubbled
                                ? 'bg-cyan-400 border-white text-[#0D0A2B] shadow-[0_0_10px_rgba(34,211,238,0.65)] scale-105'
                                : 'bg-white/5 border-white/25 text-indigo-200 hover:border-cyan-300'
                            }`}
                          >
                            {letters[oIdx] || oIdx + 1}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* ACTIVE QUESTION CARD */}
      <div className="rounded-3xl bg-gradient-to-br from-[#231B5B]/95 to-[#15103B]/95 border border-violet-300/25 p-5 sm:p-7 shadow-2xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-200/80">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-extrabold text-violet-200">
              {currentQ.question_type === 'mcq'
                ? isAr
                  ? 'اختيار من متعدد'
                  : 'Multiple Choice'
                : currentQ.question_type === 'tf'
                  ? isAr
                    ? 'صح أم خطأ'
                    : 'True / False'
                  : isAr
                    ? 'إجابة قصيرة'
                    : 'Short Answer'}
            </span>
            {currentQ.topic_tag && (
              <>
                <span aria-hidden="true">·</span>
                <span>{currentQ.topic_tag}</span>
              </>
            )}
            {currentQ.difficulty && (
              <>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{currentQ.difficulty}</span>
              </>
            )}
          </div>

          <div className="text-[11px] text-cyan-200/90 flex items-center gap-1.5">
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            {currentQ.source_origin === 'material' && currentQ.source_material_id ? (
              <span>
                {isAr
                  ? `من ملفاتك${currentQ.source_page ? ` · صفحة ${currentQ.source_page}` : ''}`
                  : `From My Materials${currentQ.source_page ? ` · Page ${currentQ.source_page}` : ''}`}
              </span>
            ) : currentQ.source_origin === 'ai_session' ? (
              <span>{isAr ? 'من جلسة المذاكرة مع AI' : 'From AI Study Session'}</span>
            ) : (
              <span>{isAr ? 'تدريب تعليمي عام' : 'General Educational Practice'}</span>
            )}
          </div>
        </div>

        <h3 className="font-display text-lg sm:text-xl font-extrabold text-white leading-relaxed">{currentQ.prompt}</h3>

        {/* Answer Input Area */}
        {currentQ.question_type === 'short' ? (
          <div className="space-y-2">
            <textarea
              rows={4}
              dir="auto"
              value={currentAnswer}
              onChange={(e) => handleSelectAnswer(currentQ.id, e.target.value)}
              placeholder={isAr ? 'اكتب إجابتك هنا بوضوح...' : 'Type your answer clearly...'}
              className="w-full p-4 rounded-2xl bg-[#0D0A26] border border-violet-300/25 text-sm text-white placeholder:text-indigo-300/45 focus:outline-none focus:border-violet-400"
            />
            <div className="text-[11px] text-indigo-200/70">
              {isAr
                ? 'التصحيح ذكي وبيعتمد على فهم المعنى مش الحفظ الحرفي.'
                : 'Graded semantically based on understanding, not exact wording.'}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {parsedOptions.map((opt, idx) => {
              const selected = currentAnswer === opt;
              const letter = ['A', 'B', 'C', 'D'][idx] || String(idx + 1);
              let style = 'bg-[#110D33] border-violet-300/20 text-indigo-100 hover:border-violet-400/60';
              if (currentCheck) {
                const isRight = opt.trim().toLowerCase() === currentCheck.correctAnswer.trim().toLowerCase();
                if (isRight) {
                  style = 'bg-emerald-600/35 border-emerald-300 text-white';
                } else if (selected && !isRight) {
                  style = 'bg-rose-600/35 border-rose-400 text-rose-100';
                }
              } else if (selected) {
                style = 'bg-gradient-to-r from-[#7C3AED]/55 to-[#4F46E5]/55 border-violet-300 text-white shadow-[0_0_20px_rgba(139,92,246,0.35)]';
              }

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectAnswer(currentQ.id, opt)}
                  className={`p-4 rounded-2xl border text-start text-sm font-bold flex items-center gap-3 transition-all cursor-pointer ${style}`}
                >
                  <span className="w-7 h-7 rounded-full bg-white/15 flex items-center justify-center text-xs font-extrabold shrink-0">
                    {letter}
                  </span>
                  <span className="flex-1 leading-snug">{opt}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Practice Mode Immediate Check Control + Feedback */}
        {quizMode === 'practice' && (
          <div className="space-y-3 pt-1">
            {!currentCheck && (
              <button
                type="button"
                disabled={!currentAnswer.trim() || checkingQ}
                onClick={handleCheckPracticeQuestion}
                className="px-5 py-2.5 rounded-xl bg-cyan-600/35 hover:bg-cyan-600/50 border border-cyan-400/40 text-xs font-extrabold text-cyan-100 inline-flex items-center gap-2 cursor-pointer disabled:opacity-45"
              >
                {checkingQ ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4" />}
                <span>{isAr ? 'تحقق من إجابتي فوراً' : 'Check Answer Now'}</span>
              </button>
            )}

            {currentCheck && (
              <div
                className={`p-4 rounded-2xl border space-y-2.5 ${
                  currentCheck.isCorrect
                    ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-50'
                    : 'bg-rose-500/15 border-rose-400/40 text-rose-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-extrabold">
                    {currentCheck.isCorrect ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 text-emerald-300" />
                        <span>{isAr ? 'برافو! إجابة صحيحة 🎉' : 'Correct Answer! 🎉'}</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-5 h-5 text-rose-300" />
                        <span>
                          {isAr
                            ? `إجابة غير صحيحة — الصح هو: ${currentCheck.correctAnswer}`
                            : `Incorrect — Correct Answer: ${currentCheck.correctAnswer}`}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {!currentCheck.isCorrect && currentCheck.incorrectReason && (
                  <p className="text-xs text-rose-100/95 leading-relaxed">
                    <span className="font-bold">{isAr ? 'ليه الإجابة غلط: ' : 'Why incorrect: '}</span>
                    {currentCheck.incorrectReason}
                  </p>
                )}

                {currentCheck.explanation && (
                  <p className="text-xs text-indigo-100/95 leading-relaxed">
                    <span className="font-bold">{isAr ? 'الشرح: ' : 'Explanation: '}</span>
                    {currentCheck.explanation}
                  </p>
                )}

                {currentCheck.sourceOrigin === 'material' && currentCheck.sourceMaterialId && (
                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 text-[11px]">
                    <span className="text-cyan-200">
                      {isAr
                        ? `المصدر: ${currentCheck.materialTitle || 'ملفك'}${currentCheck.sourcePage ? ` — صفحة ${currentCheck.sourcePage}` : ''}`
                        : `Source: ${currentCheck.materialTitle || 'Material'}${currentCheck.sourcePage ? ` — Page ${currentCheck.sourcePage}` : ''}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenMaterial(currentCheck.sourceMaterialId!, currentCheck.sourcePage || undefined)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-bold cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{isAr ? 'افتح المصدر' : 'Open Source'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Question Prev / Next Footer */}
        <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {isAr ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            <span>{isAr ? 'السؤال السابق' : 'Previous'}</span>
          </button>

          {currentIdx < questions.length - 1 ? (
            <button
              type="button"
              onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>{isAr ? 'السؤال التالي' : 'Next Question'}</span>
              {isAr ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(true)}
              className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-xs font-extrabold text-white shadow-lg inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>{isAr ? 'مراجعة وتسليم الكويز' : 'Review & Submit Quiz'}</span>
            </button>
          )}
        </div>
      </div>

      {/* SUBMIT CONFIRMATION MODAL */}
      {confirmSubmitOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-md w-full rounded-3xl bg-[#1A1446] border border-violet-300/30 p-6 shadow-2xl space-y-4 text-white">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-violet-600/40 border border-violet-300/30 flex items-center justify-center">
                <HelpCircle className="w-5 h-5 text-violet-200" />
              </div>
              <div>
                <h3 className="font-display text-lg font-extrabold">{isAr ? 'تأكيد تسليم الكويز' : 'Submit Quiz?'}</h3>
                <p className="text-xs text-indigo-200/80">
                  {isAr
                    ? `جاوبت على ${answeredCount} من أصل ${questions.length} أسئلة.`
                    : `You answered ${answeredCount} out of ${questions.length} questions.`}
                </p>
              </div>
            </div>

            {unansweredCount > 0 && (
              <div className="p-3 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-xs text-amber-100">
                {isAr
                  ? `تنبيه: لسه في ${unansweredCount} سؤال بدون إجابة. تقدر ترجع تجاوبهم أو تسلم كده.`
                  : `Note: ${unansweredCount} question(s) are still unanswered.`}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold cursor-pointer"
              >
                {isAr ? 'ارجع للأسئلة' : 'Review Questions'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleFinalSubmit(false)}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                <span>{isAr ? 'تأكيد والتصحيح الآن' : 'Confirm & Grade'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
