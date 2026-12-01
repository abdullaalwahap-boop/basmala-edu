import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, getLocalizedError } from '../api';
import { Language } from '../types';
import { EmptyState, ErrorMessage, LoadingSpinner } from './ui/StateFeedback';

interface Row {
  id: number;
  nameAr: string;
  governorates: string;
  confidence: string;
  provisional: boolean;
  reviewed: boolean;
  reviewNote: string;
  students: number;
  cultural: unknown[];
  specializations: Array<{ nameAr: string; groupCode: string }>;
}

export const AtsReviewPanel: React.FC<{ lang: Language }> = ({ lang }) => {
  const isAr = lang === 'ar';
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'done'>('pending');
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [openId, setOpenId] = useState<number | null>(null);

  const load = () =>
    apiRequest<{ schoolTypes: Row[] }>('/api/admin/ats/school-types')
      .then((r) => setRows(r.schoolTypes))
      .catch((e) => setErr(getLocalizedError(e, lang)));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(
    () => (rows || []).filter((r) => (filter === 'all' ? true : filter === 'pending' ? !r.reviewed : r.reviewed)),
    [rows, filter]
  );

  const save = async (r: Row, reviewed: boolean) => {
    try {
      await apiRequest(`/api/admin/ats/school-types/${r.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ reviewed, reviewNote: notes[r.id] ?? r.reviewNote }),
      });
      await load();
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    }
  };

  if (!rows) return err ? <ErrorMessage message={err} /> : <LoadingSpinner />;
  const doneCount = rows.filter((r) => r.reviewed).length;

  return (
    <div className="space-y-3" data-testid="ats-review">
      {err && <ErrorMessage message={err} />}
      <div className="rounded-2xl bg-[#17144D]/90 border border-cyan-300/25 p-4 text-sm text-indigo-100 space-y-2">
        <div className="font-extrabold text-cyan-200">
          {isAr ? 'مراجعة بيانات مدارس التكنولوجيا التطبيقية' : 'Applied Technology school data review'}
        </div>
        <p className="text-xs text-indigo-200/85">
          {isAr
            ? `راجعتي ${doneCount} من ${rows.length}. أي نوع مدرسة لسه ما اتراجعش بيظهر للطلاب "بيانات مبدئية". أول ما تعلّمي على نوع إنه اتراجع، العلامة بتختفي.`
            : `Reviewed ${doneCount} of ${rows.length}. Unreviewed types show "provisional data" to students.`}
        </p>
        <div className="flex gap-2">
          {(['pending', 'done', 'all'] as const).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                filter === f ? 'bg-cyan-500/30 border-cyan-300/60 text-white' : 'border-white/15 text-indigo-200'
              }`}
            >
              {f === 'pending' ? (isAr ? 'لسه' : 'Pending') : f === 'done' ? (isAr ? 'اتراجع' : 'Reviewed') : isAr ? 'الكل' : 'All'}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 && <EmptyState title={isAr ? 'مفيش حاجة هنا' : 'Nothing here'} subtitle="" />}
      {shown.map((r) => (
        <div key={r.id} className="rounded-2xl bg-[#17144D]/90 border border-white/10 p-4 space-y-2">
          <button type="button" className="w-full text-start cursor-pointer" onClick={() => setOpenId(openId === r.id ? null : r.id)}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-white text-sm">{r.nameAr}</span>
              <span className={`text-[10px] px-2 py-0.5 rounded-full ${r.reviewed ? 'bg-emerald-500/20 text-emerald-200' : 'bg-amber-500/20 text-amber-200'}`}>
                {r.reviewed ? (isAr ? 'اتراجع' : 'Reviewed') : isAr ? 'مبدئي' : 'Provisional'}
              </span>
            </div>
            <div className="text-[11px] text-indigo-200/80">
              {r.governorates || '-'} · {isAr ? 'تخصصات' : 'Specializations'}: {r.specializations.length} · {isAr ? 'طلاب' : 'Students'}: {r.students}
            </div>
          </button>
          {openId === r.id && (
            <div className="space-y-2 text-xs text-indigo-100">
              <div>
                <b>{isAr ? 'المواد الثقافية: ' : 'Cultural subjects: '}</b>
                {r.cultural.map((c) => (typeof c === 'string' ? c : JSON.stringify(c))).join('، ') || '-'}
              </div>
              <div>
                <b>{isAr ? 'التخصصات: ' : 'Specializations: '}</b>
                {r.specializations.map((x) => x.nameAr).join('، ') || '-'}
              </div>
              <textarea
                value={notes[r.id] ?? r.reviewNote}
                onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                placeholder={isAr ? 'ملاحظة المراجعة (اختياري)' : 'Review note (optional)'}
                className="w-full px-3 py-2 rounded-xl bg-[#100C2E] border border-white/15 text-xs text-white"
                rows={2}
              />
              <div className="flex gap-2">
                <button type="button" onClick={() => save(r, true)} className="px-3 py-1.5 rounded-xl bg-emerald-500/80 text-white font-bold cursor-pointer">
                  {isAr ? 'تمت المراجعة' : 'Mark reviewed'}
                </button>
                <button type="button" onClick={() => save(r, false)} className="px-3 py-1.5 rounded-xl border border-white/20 text-indigo-100 cursor-pointer">
                  {isAr ? 'رجّعها مبدئي / احفظ الملاحظة' : 'Keep provisional / save note'}
                </button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
};
