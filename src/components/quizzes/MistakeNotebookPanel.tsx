import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, Language, MistakeNotebookItem, SubjectItem } from '../../types';

interface MistakeNotebookPanelProps {
  lang: Language;
  subjects: SubjectItem[];
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (en: string, ar: string) => void;
  onPracticeAllMistakes: () => void;
  practicingMistakes: boolean;
}

export const MistakeNotebookPanel: React.FC<MistakeNotebookPanelProps> = ({
  lang,
  subjects,
  onRefreshSnapshot,
  onBuddyEvent,
  onPracticeAllMistakes,
  practicingMistakes,
}) => {
  const isAr = lang === 'ar';
  const [mistakes, setMistakes] = useState<MistakeNotebookItem[]>([]);
  const [stats, setStats] = useState({ total: 0, needsReview: 0, mastered: 0 });
  const [statusFilter, setStatusFilter] = useState<'all' | 'needs_review' | 'mastered'>('needs_review');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});

  const loadMistakes = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ status: statusFilter });
      if (subjectFilter !== 'all') qs.set('subjectId', subjectFilter);
      const res = await apiRequest<{
        mistakes: MistakeNotebookItem[];
        stats: { total: number; needsReview: number; mastered: number };
      }>(`/api/mistakes?${qs.toString()}`);
      setMistakes(res.mistakes || []);
      setStats(res.stats || { total: 0, needsReview: 0, mastered: 0 });
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang, statusFilter, subjectFilter]);

  useEffect(() => {
    loadMistakes();
  }, [loadMistakes]);

  const handleToggleStatus = async (item: MistakeNotebookItem) => {
    const nextStatus = item.status === 'mastered' ? 'needs_review' : 'mastered';
    setBusyId(`status-${item.id}`);
    try {
      const res = await apiRequest<{
        ok: boolean;
        status: 'needs_review' | 'mastered';
        xpAwarded: number;
        snapshot: DashboardSnapshot;
      }>(`/api/mistakes/${item.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onRefreshSnapshot(res.snapshot);
      if (res.xpAwarded > 0) {
        onBuddyEvent(
          `Mistake mastered! +${res.xpAwarded} XP earned.`,
          `أحسنت! أتقنت خطأً سابقاً وحصلت على +${res.xpAwarded} نقطة XP.`
        );
      }
      await loadMistakes();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const handleConvertToFlashcard = async (item: MistakeNotebookItem) => {
    setBusyId(`fc-${item.id}`);
    try {
      const res = await apiRequest<{ flashcardId: number; alreadyExists: boolean }>(
        `/api/mistakes/${item.id}/to-flashcard`,
        { method: 'POST' }
      );
      onBuddyEvent(
        res.alreadyExists
          ? 'This mistake is already saved in your Flashcards deck.'
          : 'Converted mistake into a spaced-repetition Flashcard!',
        res.alreadyExists
          ? 'هذا السؤال محفوظ بالفعل في بطاقات المراجعة.'
          : 'تم تحويل الخطأ إلى بطاقة مراجعة متباعدة بنجاح!'
      );
      await loadMistakes();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: number) => {
    setBusyId(`del-${id}`);
    try {
      await apiRequest(`/api/mistakes/${id}`, { method: 'DELETE' });
      await loadMistakes();
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Summary Strip */}
      <div className="rounded-3xl bg-[#181343]/90 border border-violet-300/25 p-4 sm:p-5 shadow-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <BookOpen className="w-5 h-5 text-amber-300 shrink-0" />
            <h2 className="font-display text-lg sm:text-xl font-extrabold text-white">
              {isAr ? 'دفتر الأخطاء الذكي' : 'Smart Mistake Notebook'}
            </h2>
          </div>
          <p className="text-xs text-indigo-200/80">
            {isAr
              ? 'يتسجّل هنا تلقائياً كل سؤال أخطأت فيه في اختباراتك لتراجعه وتتقنه وتكسب نقاط XP أو تحوله لبطاقة حفظ.'
              : 'Every missed quiz question is captured automatically so you can self-test, convert to flashcards, and master it.'}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-indigo-100 tabular-nums">
            <span>
              {isAr ? 'تحتاج مراجعة:' : 'Needs Review:'}{' '}
              <strong className="text-amber-300">{stats.needsReview}</strong>
            </span>
            <span aria-hidden="true" className="text-indigo-400">·</span>
            <span>
              {isAr ? 'تم إتقانها:' : 'Mastered:'}{' '}
              <strong className="text-emerald-300">{stats.mastered}</strong>
            </span>
            <span aria-hidden="true" className="text-indigo-400">·</span>
            <span>
              {isAr ? 'الإجمالي:' : 'Total:'} <strong>{stats.total}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {stats.needsReview > 0 && (
            <button
              type="button"
              disabled={practicingMistakes}
              onClick={onPracticeAllMistakes}
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] hover:brightness-110 text-xs font-extrabold text-white shadow-md inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {practicingMistakes ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>{isAr ? 'اختبار إصلاح الأخطاء' : 'Launch Repair Quiz'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#16113D] border border-white/15 w-fit">
          {(
            [
              { id: 'needs_review', labelEn: 'Needs Review', labelAr: 'تحتاج مراجعة' },
              { id: 'mastered', labelEn: 'Mastered', labelAr: 'تم إتقانها' },
              { id: 'all', labelEn: 'All', labelAr: 'الكل' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-gradient-to-r from-[#7C3AED] to-[#6366F1] text-white shadow'
                  : 'text-indigo-200 hover:text-white'
              }`}
            >
              {isAr ? tab.labelAr : tab.labelEn}
            </button>
          ))}
        </div>

        <select
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
          className="px-3.5 py-2 rounded-xl bg-[#16113D] border border-white/15 text-xs font-semibold text-white cursor-pointer"
        >
          <option value="all">{isAr ? 'كل المواد الدراسية' : 'All Subjects'}</option>
          {subjects.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {isAr ? s.name_ar || s.name : s.name}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-indigo-200">
          <Loader2 className="w-4 h-4 animate-spin text-violet-300" />
          <span>{isAr ? 'جاري تحميل دفتر الأخطاء...' : 'Loading mistake notebook...'}</span>
        </div>
      ) : mistakes.length === 0 ? (
        <div className="rounded-3xl bg-[#16113D]/80 border border-violet-300/20 p-8 text-center space-y-2">
          <CheckCircle2 className="w-8 h-8 text-emerald-300 mx-auto" />
          <div className="text-sm font-extrabold text-white">
            {statusFilter === 'needs_review'
              ? isAr
                ? 'رائع! مفيش أي أخطاء متبقية للمراجعة حالياً'
                : 'Clean slate! No pending mistakes to review.'
              : isAr
              ? 'لا توجد أخطاء مسجلة في هذا التصنيف بعد.'
              : 'No recorded mistakes in this filter yet.'}
          </div>
          <p className="text-xs text-indigo-200/75 max-w-md mx-auto">
            {isAr
              ? 'أي سؤال تغلط فيه مستقبلاً أثناء الاختبارات هيتسجل هنا تلقائياً لتراجعه بسهولة.'
              : 'Whenever you miss a question on a quiz, it lands right here for targeted mastery.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {mistakes.map((item) => {
            const isMastered = item.status === 'mastered';
            const isRevealed = Boolean(revealedIds[item.id]);
            const subLabel = isAr ? item.subject_name_ar || item.subject_name : item.subject_name;

            return (
              <div
                key={item.id}
                className={`rounded-2xl p-4 border space-y-3 transition-colors ${
                  isMastered
                    ? 'bg-[#12193A]/85 border-emerald-400/30'
                    : 'bg-[#181343]/90 border-violet-300/25'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[11px] text-indigo-200/80 flex-wrap">
                      {subLabel && <span className="font-bold text-cyan-300">{subLabel}</span>}
                      {subLabel && item.topic_tag && <span aria-hidden="true">·</span>}
                      {item.topic_tag && <span>{item.topic_tag}</span>}
                    </div>
                    <h3 className="text-sm font-extrabold text-white mt-1 leading-snug">{item.prompt}</h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDelete(item.id)}
                    disabled={busyId === `del-${item.id}`}
                    className="p-1.5 rounded-lg text-indigo-300/70 hover:text-rose-300 hover:bg-rose-500/15 cursor-pointer shrink-0"
                    title={isAr ? 'حذف من الدفتر' : 'Remove entry'}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                {/* Self-test toggle area */}
                <div className="rounded-xl bg-[#0F0B2E] border border-white/10 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-rose-300 font-semibold">
                      {isAr ? 'إجابتك السابقة:' : 'Your previous answer:'}{' '}
                      <span className="text-white/90">{item.user_answer}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setRevealedIds((p) => ({ ...p, [item.id]: !p[item.id] }))}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-bold text-cyan-200 cursor-pointer shrink-0"
                    >
                      {isRevealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      <span>{isRevealed ? (isAr ? 'إخفاء الحل' : 'Hide') : isAr ? 'اكشف الحل' : 'Reveal'}</span>
                    </button>
                  </div>

                  {isRevealed && (
                    <div className="pt-2 border-t border-white/10 space-y-1.5">
                      <div className="text-emerald-300 font-bold">
                        {isAr ? 'الإجابة الصحيحة:' : 'Correct Answer:'}{' '}
                        <span className="text-white">{item.correct_answer}</span>
                      </div>
                      {item.explanation && (
                        <p className="text-indigo-200/90 leading-relaxed">{item.explanation}</p>
                      )}
                    </div>
                  )}
                </div>

                {/* Actions Row */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyId === `status-${item.id}`}
                    onClick={() => handleToggleStatus(item)}
                    className={`flex-1 min-w-[140px] py-2 px-3 min-h-[38px] rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      isMastered
                        ? 'bg-white/10 hover:bg-white/15 text-indigo-100'
                        : 'bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-emerald-100'
                    }`}
                  >
                    {isMastered ? <RotateCcw className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                    <span>
                      {isMastered
                        ? isAr
                          ? 'إعادة للمراجعة'
                          : 'Reopen Review'
                        : isAr
                        ? 'أتقنتها! (+15 XP)'
                        : 'Mark Mastered (+15 XP)'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={busyId === `fc-${item.id}`}
                    onClick={() => handleConvertToFlashcard(item)}
                    className="py-2 px-3 min-h-[38px] rounded-xl bg-violet-500/20 hover:bg-violet-500/35 border border-violet-300/30 text-xs font-bold text-violet-100 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      {item.converted_flashcard_id
                        ? isAr
                          ? 'محفوظة كبطاقة'
                          : 'Saved as Card'
                        : isAr
                        ? 'تحويل لبطاقة'
                        : 'To Flashcard'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
