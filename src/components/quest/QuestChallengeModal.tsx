import React, { useState } from 'react';
import {
  X,
  CheckCircle2,
  XCircle,
  BookOpen,
  Sparkles,
  Award,
  Gem,
  RotateCcw,
  ArrowRight,
  ArrowLeft,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { Language, QuestBoardMissionItem, QuestOverviewPayload, DashboardSnapshot } from '../../types';

interface FeedbackItem {
  questionId: string;
  userAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  explanation: string;
  concept: string;
  sourceLabel: string;
  sourcePage: number | null;
  sourceMaterialId: number | null;
}

interface SubmitChallengeResponse {
  passed: boolean;
  alreadyRewarded: boolean;
  score: number;
  totalQuestions: number;
  percentage: number;
  xpEarned: number;
  gemsEarned: number;
  feedbackItems: FeedbackItem[];
  messageAr: string;
  overview: QuestOverviewPayload;
  snapshot: DashboardSnapshot;
}

interface QuestChallengeModalProps {
  mission: QuestBoardMissionItem;
  lang: Language;
  onClose: () => void;
  onCompleted: (overview: QuestOverviewPayload, snapshot: DashboardSnapshot, bannerMsg: string) => void;
  onOpenMaterial?: (materialId: number, page?: number) => void;
}

export const QuestChallengeModal: React.FC<QuestChallengeModalProps> = ({
  mission,
  lang,
  onClose,
  onCompleted,
  onOpenMaterial,
}) => {
  const isRtl = lang === 'ar';
  const questions = mission.questions || [];
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<SubmitChallengeResponse | null>(null);

  const currentQuestion = questions[currentIdx];
  const answeredCount = questions.filter((q) => Boolean(answers[q.id])).length;
  const allAnswered = questions.length > 0 && answeredCount === questions.length;

  const handleSelectOption = (qId: string, option: string) => {
    setAnswers((prev) => ({ ...prev, [qId]: option }));
  };

  const handleSubmit = async () => {
    if (!allAnswered || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<SubmitChallengeResponse>(`/api/quest/board/${mission.id}/submit-challenge`, {
        method: 'POST',
        body: JSON.stringify({ answers }),
      });
      setResult(res);
      onCompleted(res.overview, res.snapshot, res.messageAr);
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetry = () => {
    setAnswers({});
    setCurrentIdx(0);
    setResult(null);
    setErrorMsg(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#08061F]/80 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-3xl bg-[#161243] border border-purple-300/30 text-white shadow-[0_24px_64px_rgba(8,6,31,0.85)] overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-gradient-to-r from-[#312E81]/90 via-[#4C1D95]/85 to-[#1E1B4B]/90 border-b border-white/15 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>{lang === 'ar' ? 'تحدي معرفي موثق' : 'Verified Knowledge Challenge'}</span>
            </div>
            <h3 className="font-display text-base sm:text-lg font-extrabold text-white truncate mt-0.5">
              {mission.title}
            </h3>
            <p className="text-[11px] text-indigo-200 truncate">
              {mission.source_label}
              {mission.source_page ? ` · ${lang === 'ar' ? `صفحة ${mission.source_page}` : `Page ${mission.source_page}`}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0 cursor-pointer"
            aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs font-semibold text-rose-200">
              {errorMsg}
            </div>
          )}

          {questions.length === 0 ? (
            <div className="text-center py-8 text-sm text-indigo-200">
              {lang === 'ar' ? 'لا توجد أسئلة متاحة لهذا التحدي.' : 'No questions found for this challenge.'}
            </div>
          ) : !result ? (
            <>
              {/* Progress indicator */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-indigo-200 tabular-nums">
                  <span>
                    {lang === 'ar'
                      ? `سؤال ${currentIdx + 1} من ${questions.length}`
                      : `Question ${currentIdx + 1} of ${questions.length}`}
                  </span>
                  <span>
                    {lang === 'ar'
                      ? `مُجاب: ${answeredCount}/${questions.length}`
                      : `Answered: ${answeredCount}/${questions.length}`}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#A855F7] via-[#8B5CF6] to-[#38BDF8] transition-all duration-300"
                    style={{ width: `${Math.round(((currentIdx + 1) / questions.length) * 100)}%` }}
                  />
                </div>
              </div>

              {/* Active Question Card */}
              <div className="rounded-2xl bg-[#0F0C34]/80 border border-indigo-300/25 p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-cyan-200 font-semibold">
                  <span>{currentQuestion.concept}</span>
                  <span className="text-indigo-200">
                    {currentQuestion.source_label}
                    {currentQuestion.source_page
                      ? ` · ${lang === 'ar' ? `ص ${currentQuestion.source_page}` : `p.${currentQuestion.source_page}`}`
                      : ''}
                  </span>
                </div>

                <p className="font-display text-base sm:text-lg font-bold text-white leading-relaxed">
                  {currentQuestion.prompt}
                </p>

                <div className="space-y-2.5">
                  {currentQuestion.options.map((opt, idx) => {
                    const selected = answers[currentQuestion.id] === opt;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => handleSelectOption(currentQuestion.id, opt)}
                        className={`w-full text-start px-4 py-3 rounded-xl border text-sm font-semibold transition-all flex items-center gap-3 cursor-pointer ${
                          selected
                            ? 'bg-gradient-to-r from-[#7C3AED]/80 to-[#4F46E5]/80 border-amber-300/70 text-white shadow-[0_0_20px_rgba(124,58,237,0.45)]'
                            : 'bg-white/5 hover:bg-white/10 border-white/15 text-indigo-100'
                        }`}
                      >
                        <span
                          className={`w-6 h-6 rounded-full text-xs font-extrabold flex items-center justify-center shrink-0 tabular-nums ${
                            selected ? 'bg-amber-300 text-[#1E1B4B]' : 'bg-white/10 text-indigo-200'
                          }`}
                        >
                          {idx + 1}
                        </span>
                        <span className="flex-1">{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Footer Controls */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isRtl ? <ArrowRight className="w-4 h-4" /> : <ArrowLeft className="w-4 h-4" />}
                  <span>{lang === 'ar' ? 'السابق' : 'Previous'}</span>
                </button>

                <div className="flex items-center gap-1.5">
                  {questions.map((q, idx) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIdx(idx)}
                      className={`w-2.5 h-2.5 rounded-full transition-all cursor-pointer ${
                        idx === currentIdx
                          ? 'w-6 bg-amber-300'
                          : answers[q.id]
                            ? 'bg-emerald-400'
                            : 'bg-white/25'
                      }`}
                      aria-label={`Question ${idx + 1}`}
                    />
                  ))}
                </div>

                {currentIdx < questions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                    className="px-4 py-2 rounded-xl bg-[#6D28D9] hover:bg-[#7C3AED] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <span>{lang === 'ar' ? 'التالي' : 'Next'}</span>
                    {isRtl ? <ArrowLeft className="w-4 h-4" /> : <ArrowRight className="w-4 h-4" />}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!allAnswered || submitting}
                    onClick={handleSubmit}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#FBBF24] to-[#D97706] hover:brightness-105 disabled:opacity-45 text-[#1E1B4B] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-lg cursor-pointer"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                    <span>{lang === 'ar' ? 'تأكيد وإرسال' : 'Submit Challenge'}</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            /* Result Screen */
            <div className="space-y-5">
              <div
                className={`rounded-2xl p-5 border text-center space-y-3 ${
                  result.passed
                    ? 'bg-emerald-500/15 border-emerald-400/45'
                    : 'bg-amber-500/15 border-amber-400/45'
                }`}
              >
                <div className="font-display text-3xl font-extrabold tabular-nums text-white">
                  {result.score} / {result.totalQuestions}{' '}
                  <span className="text-lg font-bold text-indigo-200">({result.percentage}%)</span>
                </div>
                <p className="text-sm font-bold text-white leading-relaxed">{result.messageAr}</p>

                {result.passed && !result.alreadyRewarded && (
                  <div className="flex items-center justify-center gap-4 pt-1 text-xs font-extrabold tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-amber-300">
                      <Award className="w-4 h-4" />+{result.xpEarned} XP
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-cyan-300">
                      <Gem className="w-4 h-4" />+{result.gemsEarned} Gems
                    </span>
                  </div>
                )}
              </div>

              {/* Per-question explanation & authentic source */}
              <div className="space-y-3">
                {result.feedbackItems.map((item, idx) => (
                  <div
                    key={item.questionId}
                    className="rounded-2xl bg-[#0F0C34]/85 border border-white/15 p-4 space-y-2 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-white flex items-center gap-2">
                        {item.isCorrect ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        ) : (
                          <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                        )}
                        <span>
                          {lang === 'ar' ? `سؤال ${idx + 1}: ` : `Q${idx + 1}: `}
                          {item.concept}
                        </span>
                      </div>
                      {item.sourceMaterialId && onOpenMaterial && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenMaterial(item.sourceMaterialId!, item.sourcePage || undefined);
                          }}
                          className="text-[11px] font-bold text-cyan-300 hover:underline inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <BookOpen className="w-3 h-3" />
                          <span>
                            {lang === 'ar'
                              ? item.sourcePage
                                ? `افتح المصدر (ص ${item.sourcePage})`
                                : 'افتح المصدر'
                              : item.sourcePage
                                ? `Open source (p.${item.sourcePage})`
                                : 'Open source'}
                          </span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    {!item.isCorrect && (
                      <div className="text-rose-200">
                        {lang === 'ar' ? 'إجابتك: ' : 'Your answer: '}
                        <span className="font-semibold">{item.userAnswer}</span> ·{' '}
                        {lang === 'ar' ? 'الإجابة الصحيحة: ' : 'Correct: '}
                        <span className="font-bold text-emerald-300">{item.correctAnswer}</span>
                      </div>
                    )}
                    <p className="text-indigo-200 leading-relaxed">{item.explanation}</p>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-3 pt-1">
                {!result.passed && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'حاول مرة تانية' : 'Try Again'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-xs font-extrabold cursor-pointer"
                >
                  {lang === 'ar' ? 'العودة إلى Smart Quest' : 'Back to Smart Quest'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
