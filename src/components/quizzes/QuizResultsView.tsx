import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  Loader2,
  RotateCcw,
  Sparkles,
  Star,
  Target,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  AiWeakTopicBridge,
  DashboardSnapshot,
  Language,
  NavSection,
  QuizAttemptRich,
  QuizGradedDetail,
} from '../../types';

interface QuizResultsViewProps {
  lang: Language;
  attemptId: number;
  onBack: () => void;
  onRetakeQuiz: (quizId: number) => void;
  onOpenCreatedQuiz: (quizId: number) => void;
  onOpenMaterial: (materialId: number, page?: number) => void;
  onStudyWeakTopics: (bridge: AiWeakTopicBridge) => void;
  onNavigate: (nav: NavSection) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

interface TopicBreakdownItem {
  topic: string;
  correct: number;
  total: number;
  percentage: number;
}

function formatDurationClock(sec?: number) {
  const s = Math.max(0, Math.round(sec || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const QuizResultsView: React.FC<QuizResultsViewProps> = ({
  lang,
  attemptId,
  onBack,
  onRetakeQuiz,
  onOpenCreatedQuiz,
  onOpenMaterial,
  onStudyWeakTopics,
  onNavigate,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<QuizAttemptRich | null>(null);
  const [details, setDetails] = useState<QuizGradedDetail[]>([]);
  const [topicBreakdown, setTopicBreakdown] = useState<TopicBreakdownItem[]>([]);
  const [filterMode, setFilterMode] = useState<'all' | 'wrong' | 'correct'>('all');

  const [practicingMistakes, setPracticingMistakes] = useState(false);

  // Student-confirmed revision task modal
  const [planModalOpen, setPlanModalOpen] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDate, setTaskDate] = useState(new Date().toISOString().slice(0, 10));
  const [taskDuration, setTaskDuration] = useState(30);
  const [savingTask, setSavingTask] = useState(false);
  const [taskToast, setTaskToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<{
      attempt: QuizAttemptRich;
      details: QuizGradedDetail[];
      topicBreakdown: TopicBreakdownItem[];
    }>(`/api/quiz-attempts/${attemptId}`)
      .then((res) => {
        if (!active) return;
        setAttempt(res.attempt);
        setDetails(res.details || []);
        setTopicBreakdown(res.topicBreakdown || []);
        const weakList = res.attempt.weakTopics || [];
        const focusLabel = weakList.length > 0 ? weakList.slice(0, 2).join(' & ') : res.attempt.quiz_title;
        setTaskTitle(isAr ? `مراجعة: ${focusLabel}` : `Revise: ${focusLabel}`);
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
  }, [attemptId, isAr, lang]);

  const handlePracticeMistakes = async () => {
    if (!attempt || practicingMistakes) return;
    setPracticingMistakes(true);
    setError(null);
    try {
      const res = await apiRequest<{ quizId: number }>('/api/quizzes/practice-mistakes', {
        method: 'POST',
        body: JSON.stringify({ attemptId: attempt.id, language: lang }),
      });
      onOpenCreatedQuiz(res.quizId);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setPracticingMistakes(false);
    }
  };

  const handleConfirmAddRevisionTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attempt || !taskTitle.trim() || savingTask) return;
    setSavingTask(true);
    setError(null);
    try {
      const res = await apiRequest<{ snapshot: DashboardSnapshot }>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: taskTitle.trim(),
          subjectId: attempt.subject_id || null,
          materialId: attempt.material_id || null,
          quizId: attempt.quiz_id,
          scheduledDate: taskDate,
          durationMinutes: taskDuration,
          taskType: 'revision',
          priority: (attempt.percentage || 0) < 70 ? 'high' : 'medium',
          description: isAr
            ? `مراجعة بناءً على نتيجة كويز "${attempt.quiz_title}" (${Math.round(attempt.percentage)}%)`
            : `Revision based on quiz "${attempt.quiz_title}" (${Math.round(attempt.percentage)}%)`,
        }),
      });
      onRefreshSnapshot(res.snapshot);
      setPlanModalOpen(false);
      setTaskToast(isAr ? 'اتضافت مهمة المراجعة لخطتك الدراسية بنجاح!' : 'Revision task added to My Study Plan!');
      setTimeout(() => setTaskToast(null), 4000);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingTask(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-12 flex items-center justify-center gap-3 text-indigo-100">
        <Loader2 className="w-5 h-5 animate-spin text-violet-400" />
        <span className="text-sm font-bold">{isAr ? 'بنحمل النتيجة والتحليل المفصل...' : 'Loading quiz analysis...'}</span>
      </div>
    );
  }

  if (!attempt) {
    return (
      <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-8 text-center space-y-4 text-white">
        <AlertCircle className="w-10 h-10 text-rose-300 mx-auto" />
        <div className="text-base font-extrabold">{error || (isAr ? 'النتيجة غير موجودة.' : 'Attempt not found.')}</div>
        <button
          type="button"
          onClick={onBack}
          className="px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold cursor-pointer"
        >
          {isAr ? 'رجوع' : 'Back'}
        </button>
      </div>
    );
  }

  const pct = Math.round(attempt.percentage || 0);
  const wrongCount = details.filter((d) => !d.is_correct).length;
  const correctCount = details.filter((d) => d.is_correct).length;
  const unansweredCount =
    attempt.unanswered_count !== undefined
      ? Number(attempt.unanswered_count)
      : details.filter((d) => !(d.user_answer || '').trim()).length;

  const r = 46;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ - (pct / 100) * circ;

  const verdictLabel =
    pct >= 85
      ? isAr
        ? 'ممتاز! ⭐'
        : 'Excellent! ⭐'
      : pct >= 65
        ? isAr
          ? 'كويس جداً! 👍'
          : 'Good Job! 👍'
        : isAr
          ? 'محتاج مراجعة سريعة 💪'
          : 'Needs Quick Review 💪';

  const weakTopics = attempt.weakTopics || [];
  const strongTopics = attempt.strongTopics || [];
  const recommendations = attempt.recommendations || [];

  const filteredDetails = details.filter((d) => {
    if (filterMode === 'wrong') return !d.is_correct;
    if (filterMode === 'correct') return Boolean(d.is_correct);
    return true;
  });

  // Collect primary material & pages referenced across wrong answers for AI Tutor bridge
  const wrongWithMaterial = details.find((d) => !d.is_correct && d.source_material_id);
  const referencedPages = Array.from(
    new Set(details.filter((d) => !d.is_correct && d.source_page).map((d) => String(d.source_page)))
  ).join(', ');

  return (
    <div className="space-y-5 text-white">
      {taskToast && (
        <div className="fixed bottom-5 end-5 z-50 px-4 py-3 rounded-2xl bg-emerald-600 text-white text-xs sm:text-sm font-bold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{taskToast}</span>
        </div>
      )}

      {/* TOP RESULTS SUMMARY HERO */}
      <div className="rounded-3xl bg-gradient-to-br from-[#231B5B]/95 to-[#130E36]/95 border border-violet-300/25 p-5 sm:p-7 shadow-2xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
          >
            {isAr ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
            <span>{isAr ? 'الرجوع للكويزات' : 'Back to Quizzes'}</span>
          </button>

          <div className="text-xs text-indigo-200/80 flex flex-wrap items-center gap-2">
            <span>{(isAr ? attempt.subject_name_ar || attempt.subject_name : attempt.subject_name) || (isAr ? 'تدريب عام' : 'Practice')}</span>
            {attempt.source_reference && (
              <>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-[240px]">{attempt.source_reference}</span>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Ring + Verdict */}
          <div className="lg:col-span-4 flex items-center gap-5">
            <div className="relative w-32 h-32 shrink-0">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 112 112">
                <defs>
                  <linearGradient id="resultRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#10B981" />
                    <stop offset="55%" stopColor="#38BDF8" />
                    <stop offset="100%" stopColor="#A855F7" />
                  </linearGradient>
                </defs>
                <circle cx="56" cy="56" r={r} stroke="rgba(255,255,255,0.12)" strokeWidth="10" fill="none" />
                <circle
                  cx="56"
                  cy="56"
                  r={r}
                  stroke="url(#resultRingGrad)"
                  strokeWidth="10"
                  strokeLinecap="round"
                  strokeDasharray={circ}
                  strokeDashoffset={dashOffset}
                  fill="none"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-display text-2xl font-extrabold tabular-nums text-white">{pct}%</span>
                <span className="text-[11px] font-bold text-amber-300">{verdictLabel}</span>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <h2 className="font-display text-lg font-extrabold text-white leading-snug">{attempt.quiz_title}</h2>
              <div className="space-y-1 text-indigo-100/90 tabular-nums">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    {correctCount} / {attempt.total_questions} {isAr ? 'إجابات صحيحة' : 'Correct'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>
                    {wrongCount} {isAr ? 'إجابات خاطئة' : 'Incorrect'}
                    {unansweredCount > 0 ? ` (${unansweredCount} ${isAr ? 'بدون إجابة' : 'unanswered'})` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-cyan-300 shrink-0" />
                  <span>
                    {isAr ? 'الوقت المستغرق:' : 'Duration:'} {formatDurationClock(attempt.completion_duration_seconds)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Strengths / Weaknesses / AI Recommendations */}
          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-[#100C2E]/90 border border-white/10 space-y-2.5 text-xs">
              <div className="font-extrabold text-emerald-300 flex items-center gap-1.5">
                <Star className="w-4 h-4 fill-emerald-400 text-emerald-300" />
                <span>{isAr ? 'أنت متمكن من:' : 'Strong Concepts:'}</span>
              </div>
              <p className="text-indigo-100/90 leading-relaxed">
                {strongTopics.length > 0
                  ? strongTopics.join(' · ')
                  : isAr
                    ? 'كمّل حل أسئلة أكتر عشان نحدد نقط قوتك بدقة.'
                    : 'Keep practicing to highlight your top strengths.'}
              </p>

              <div className="font-extrabold text-amber-300 flex items-center gap-1.5 pt-1.5 border-t border-white/10">
                <Flame className="w-4 h-4 text-amber-300" />
                <span>{isAr ? 'تحتاج لمراجعة:' : 'Needs Revision:'}</span>
              </div>
              <p className="text-indigo-100/90 leading-relaxed">
                {weakTopics.length > 0
                  ? weakTopics.join(' · ')
                  : isAr
                    ? 'ممتاز! مفيش نقط ضعف ظاهرة في الاختبار ده.'
                    : 'No weak spots detected in this quiz!'}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#100C2E]/90 border border-white/10 space-y-2 text-xs">
              <div className="font-extrabold text-cyan-200 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-cyan-300" />
                <span>{isAr ? 'توصيات ذكية مخصصة لمستواك' : 'Personalized Next Steps'}</span>
              </div>
              {recommendations.length > 0 ? (
                <div className="space-y-2">
                  <ul className="space-y-1.5 text-indigo-100/90 leading-relaxed list-disc ps-4">
                    {recommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                  {attempt.ai_analysis ? (
                    <p className="text-indigo-200/85 leading-relaxed pt-1 border-t border-white/10">{attempt.ai_analysis}</p>
                  ) : null}
                </div>
              ) : attempt.ai_analysis ? (
                <p className="text-indigo-100/90 leading-relaxed">{attempt.ai_analysis}</p>
              ) : (
                <p className="text-indigo-200/75 leading-relaxed">
                  {isAr
                    ? 'التحليل التفصيلي بالذكاء الاصطناعي غير متاح حالياً — تقدر تراجع كل سؤال وإجابته بالأسفل.'
                    : 'Detailed AI analysis is unavailable right now — review the question breakdown below.'}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* CROSS-MODULE ACTION BUTTONS */}
        <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-2.5">
          {wrongCount > 0 && (
            <button
              type="button"
              disabled={practicingMistakes}
              onClick={handlePracticeMistakes}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {practicingMistakes ? <Loader2 className="w-4 h-4 animate-spin" /> : <Target className="w-4 h-4" />}
              <span>{isAr ? 'تدريب على أخطائي' : 'Practice My Mistakes'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onRetakeQuiz(attempt.quiz_id)}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isAr ? 'إعادة الاختبار' : 'Retake Quiz'}</span>
          </button>

          {(weakTopics.length > 0 || wrongCount > 0) && (
            <button
              type="button"
              onClick={() =>
                onStudyWeakTopics({
                  subjectId: attempt.subject_id || null,
                  materialId: wrongWithMaterial?.source_material_id || attempt.material_id || null,
                  lessonTitle: attempt.lesson_title || attempt.quiz_title,
                  weakTopics: weakTopics.length > 0 ? weakTopics : [attempt.quiz_title],
                  sourcePages: referencedPages,
                })
              }
              className="px-4 py-2.5 rounded-xl bg-cyan-600/30 hover:bg-cyan-600/45 border border-cyan-400/40 text-xs font-bold text-cyan-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Bot className="w-4 h-4" />
              <span>{isAr ? 'ذاكر النقط الصعبة مع AI Assistant' : 'Study Weak Topics with AI'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setPlanModalOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/35 text-xs font-bold text-amber-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>{isAr ? 'أضف مهمة مراجعة لـ My Study Plan' : 'Add Revision Task to Plan'}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-indigo-100 inline-flex items-center gap-1.5 cursor-pointer ms-auto"
          >
            <BarChart3 className="w-4 h-4 text-violet-300" />
            <span>{isAr ? 'عرض في التقارير' : 'View in Reports'}</span>
          </button>
        </div>
      </div>

      {/* TOPIC BREAKDOWN */}
      {topicBreakdown.length > 0 && (
        <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-5 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-white">
            {isAr ? 'الأداء حسب المفاهيم وأهداف التعلم' : 'Performance by Concept / Learning Objective'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {topicBreakdown.map((tb) => (
              <div key={tb.topic} className="p-3.5 rounded-2xl bg-[#100C2E] border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-white truncate">{tb.topic}</span>
                  <span className="font-mono font-extrabold text-cyan-200 tabular-nums shrink-0">
                    {tb.correct}/{tb.total} ({tb.percentage}%)
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      tb.percentage >= 75 ? 'bg-emerald-400' : tb.percentage >= 50 ? 'bg-amber-400' : 'bg-rose-400'
                    }`}
                    style={{ width: `${tb.percentage}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* DETAILED TRACEABLE QUESTION REVIEW */}
      <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/20 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-base font-extrabold text-white">
            {isAr ? 'مراجعة الإجابات بالتفصيل والمصدر الأصلي' : 'Detailed Answer Review & Source Traceability'}
          </h3>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#100C2E] border border-white/10">
            {([
              { id: 'all', label: isAr ? `الكل (${details.length})` : `All (${details.length})` },
              { id: 'wrong', label: isAr ? `الأخطاء (${wrongCount})` : `Wrong (${wrongCount})` },
              { id: 'correct', label: isAr ? `الصح (${correctCount})` : `Correct (${correctCount})` },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                  filterMode === tab.id ? 'bg-violet-600 text-white' : 'text-indigo-200 hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-3.5">
          {filteredDetails.map((item, idx) => {
            const isCorrect = Boolean(item.is_correct);
            return (
              <div
                key={item.question_id}
                className={`p-4 sm:p-5 rounded-2xl border space-y-3 ${
                  isCorrect ? 'bg-[#100C2E]/85 border-emerald-400/25' : 'bg-[#170F38]/95 border-rose-400/30'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="text-[11px] font-bold text-indigo-200/80 flex flex-wrap items-center gap-2">
                      <span>{isAr ? `سؤال ${idx + 1}` : `Q${idx + 1}`}</span>
                      {item.learning_objective && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.learning_objective}</span>
                        </>
                      )}
                      {item.topic_tag && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{item.topic_tag}</span>
                        </>
                      )}
                    </div>
                    <div className="text-sm sm:text-base font-extrabold text-white leading-relaxed">{item.prompt}</div>
                  </div>
                  <div
                    className={`inline-flex items-center gap-1.5 text-xs font-extrabold shrink-0 ${
                      isCorrect ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {isCorrect ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                    <span>{isCorrect ? (isAr ? 'إجابة صحيحة' : 'Correct') : isAr ? 'إجابة خاطئة' : 'Incorrect'}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10">
                    <div className="text-indigo-200/75 font-semibold mb-1">{isAr ? 'إجابتك:' : 'Your Answer:'}</div>
                    <div className={`font-bold ${isCorrect ? 'text-emerald-200' : 'text-rose-200'}`}>
                      {item.user_answer?.trim() ? item.user_answer : isAr ? 'لم تتم الإجابة' : 'Unanswered'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-400/25">
                    <div className="text-emerald-200/80 font-semibold mb-1">{isAr ? 'الإجابة الصحيحة:' : 'Correct Answer:'}</div>
                    <div className="font-bold text-emerald-100">{item.correct_answer}</div>
                  </div>
                </div>

                {!isCorrect && item.incorrectReason && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-400/25 text-xs text-rose-100 leading-relaxed">
                    <span className="font-extrabold">{isAr ? 'ليه الإجابة غلط؟ ' : 'Why incorrect? '}</span>
                    {item.incorrectReason}
                  </div>
                )}

                {item.explanation && (
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-xs text-indigo-100/95 leading-relaxed">
                    <span className="font-extrabold text-cyan-200">{isAr ? 'الشرح والفكرة الصحيحة: ' : 'Why correct: '}</span>
                    {item.explanation}
                  </div>
                )}

                {/* Traceable Source Location */}
                <div className="p-3.5 rounded-xl bg-[#0B0820] border border-violet-300/15 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="font-bold text-violet-200 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {item.source_origin === 'material' && item.source_material_id
                          ? isAr
                            ? `مكان المعلومة في ملفاتك: ${item.materialName || 'ملفك'}${item.source_page ? ` — صفحة ${item.source_page}` : ''}${item.source_section ? ` (${item.source_section})` : ''}`
                            : `Where in my material: ${item.materialName || 'Material'}${item.source_page ? ` — Page ${item.source_page}` : ''}${item.source_section ? ` (${item.source_section})` : ''}`
                          : item.source_origin === 'ai_session'
                            ? isAr
                              ? `من جلسة AI Assistant${item.source_section ? ` — ${item.source_section}` : ''}`
                              : `From AI Assistant Session${item.source_section ? ` — ${item.source_section}` : ''}`
                            : isAr
                              ? 'تدريب تعليمي عام (Self-Study — غير مستخرج من كتاب مرفوع)'
                              : 'General Educational Practice (Self-Study)'}
                      </span>
                    </div>
                    {item.source_excerpt && (
                      <p className="text-[11px] text-indigo-200/80 italic line-clamp-2">“{item.source_excerpt}”</p>
                    )}
                  </div>

                  {item.source_material_id && (
                    <button
                      type="button"
                      onClick={() => onOpenMaterial(item.source_material_id!, item.source_page || undefined)}
                      className="px-3.5 py-2 rounded-xl bg-violet-600/35 hover:bg-violet-600/55 border border-violet-400/40 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{isAr ? 'افتح المصدر' : 'Open Source'}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* STUDENT-CONFIRMED ADD TO MY STUDY PLAN MODAL */}
      {planModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmAddRevisionTask}
            className="max-w-md w-full rounded-3xl bg-[#1A1446] border border-violet-300/30 p-6 shadow-2xl space-y-4 text-white"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-extrabold">
                {isAr ? 'تأكيد إضافة مهمة مراجعة للخطة' : 'Confirm Study Plan Revision Task'}
              </h3>
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-indigo-200/85">
              {isAr
                ? 'راجع بيانات مهمة المراجعة وعدّلها زي ما تحب قبل ما تنضاف في My Study Plan:'
                : 'Review and confirm task details before adding to My Study Plan:'}
            </p>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-indigo-100 mb-1">{isAr ? 'عنوان المهمة' : 'Task Title'}</label>
                <input
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#0D0A26] border border-white/15 text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-indigo-100 mb-1">{isAr ? 'اليوم المقترح' : 'Scheduled Date'}</label>
                  <input
                    type="date"
                    required
                    value={taskDate}
                    onChange={(e) => setTaskDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0D0A26] border border-white/15 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-indigo-100 mb-1">{isAr ? 'المدة (دقيقة)' : 'Duration (min)'}</label>
                  <input
                    type="number"
                    min={10}
                    max={180}
                    value={taskDuration}
                    onChange={(e) => setTaskDuration(Number(e.target.value) || 30)}
                    className="w-full px-3 py-2 rounded-xl bg-[#0D0A26] border border-white/15 text-xs text-white tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingTask || !taskTitle.trim()}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {savingTask ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarPlus className="w-4 h-4" />}
                <span>{isAr ? 'موافق، أضف للخطة' : 'Confirm & Add Task'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
