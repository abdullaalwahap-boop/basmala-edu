import React, { useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Flame,
  Loader2,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { DashboardSnapshot, Language, SubjectItem } from '../../types';
import { playSfx } from '../../utils/soundEngine';

interface ExamRescueTabProps {
  lang: Language;
  subjects: SubjectItem[];
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
}

interface RescueBlock {
  blockTitle: string;
  durationMinutes: number;
  priority: 'critical' | 'high' | 'review';
  actionTip: string;
}

interface RescueResponse {
  examTitle: string;
  hoursAvailable: number;
  weakSpotsIncluded: string[];
  blocks: RescueBlock[];
  goldenRules: string[];
  tasksCreated: number;
  snapshot?: DashboardSnapshot;
}

export const ExamRescueTab: React.FC<ExamRescueTabProps> = ({
  lang,
  subjects,
  onRefreshSnapshot,
}) => {
  const isAr = lang === 'ar';
  const [examTitle, setExamTitle] = useState('');
  const [subjectId, setSubjectId] = useState<string>('');
  const [hoursAvailable, setHoursAvailable] = useState<number>(6);
  const [topicsText, setTopicsText] = useState('');
  const [loading, setLoading] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pushedCount, setPushedCount] = useState<number | null>(null);
  const [plan, setPlan] = useState<RescueResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runRescue = async (pushToPlan: boolean) => {
    if (examTitle.trim().length < 2) return;
    setErrorMsg(null);
    if (pushToPlan) setPushing(true);
    else {
      setLoading(true);
      setPushedCount(null);
    }
    playSfx('aiSend');
    try {
      const res = await apiRequest<RescueResponse>('/api/creative/exam-rescue', {
        method: 'POST',
        body: JSON.stringify({
          examTitle: examTitle.trim(),
          subjectId: subjectId ? Number(subjectId) : null,
          hoursAvailable,
          topicsText: topicsText.trim(),
          pushToPlan,
          lang,
        }),
      });
      setPlan(res);
      if (pushToPlan && res.snapshot) {
        onRefreshSnapshot(res.snapshot);
        setPushedCount(res.tasksCreated);
        playSfx('xp');
      } else {
        playSfx('aiReady');
      }
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
      playSfx('error');
    } finally {
      setLoading(false);
      setPushing(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-[#16113D] border border-violet-300/25 p-5 sm:p-6 space-y-4 shadow-xl">
        <div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/20 border border-rose-300/40 text-[11px] font-extrabold text-rose-200 mb-2">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{isAr ? 'مُنقِذ ليلة الامتحان بالساعة' : 'Emergency Exam Night Rescue Planner'}</span>
          </span>
          <h2 className="font-display text-lg sm:text-xl font-black text-white">
            {isAr
              ? 'الوقت ضيّق قبل الامتحان؟ ابنِ خطة إنقاذ ذكية مركّزة على الأهم ونقاط ضعفك'
              : 'Short on Time Before an Exam? Build a High-Yield Triage Plan Around Your Weak Spots'}
          </h2>
          <p className="text-xs text-indigo-200/85 mt-1">
            {isAr
              ? 'يرتب الفصول تلقائياً بقاعدة 80/20 ويدمج أخطاءك السابقة، وتقدر تضيفه مباشرة لجدولك اليومي بضغطة واحدة.'
              : 'Prioritizes your chapters using 80/20 focus + past mistakes, and pushes timed blocks straight into My Study Plan.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <input
            type="text"
            value={examTitle}
            onChange={(e) => setExamTitle(e.target.value)}
            placeholder={isAr ? 'اسم الامتحان (مثلاً: امتحان الفيزياء النهائي)...' : 'Exam name (e.g., Physics Midterm)...'}
            className="sm:col-span-5 rounded-xl bg-[#0D0A2B] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-indigo-200/50 focus:outline-none focus:border-cyan-400"
          />
          <select
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
            className="sm:col-span-3 rounded-xl bg-[#0D0A2B] border border-white/15 px-3 py-2.5 text-xs text-white focus:outline-none focus:border-cyan-400"
          >
            <option value="">{isAr ? 'كل المواد' : 'Any Subject'}</option>
            {subjects.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {isAr ? s.name_ar : s.name}
              </option>
            ))}
          </select>
          <div className="sm:col-span-4 flex items-center gap-1.5 bg-[#0D0A2B] border border-white/15 rounded-xl px-3 py-1.5">
            <Clock className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="text-[11px] font-bold text-indigo-100 whitespace-nowrap">
              {isAr ? 'الوقت المتاح:' : 'Hours Left:'}
            </span>
            <div className="flex items-center gap-1 ms-auto">
              {[4, 8, 12, 24].map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => {
                    setHoursAvailable(h);
                    playSfx('select');
                  }}
                  className={`px-2 py-1 rounded-lg text-[11px] font-mono font-extrabold cursor-pointer ${
                    hoursAvailable === h ? 'bg-violet-600 text-white' : 'text-indigo-200 hover:bg-white/10'
                  }`}
                >
                  {h}h
                </button>
              ))}
            </div>
          </div>
        </div>

        <textarea
          rows={2}
          value={topicsText}
          onChange={(e) => setTopicsText(e.target.value)}
          placeholder={
            isAr
              ? 'اكتب الفصول أو الدروس المطلوبة مفصولة بفاصلة أو سطر جديد (مثلاً: الديناميكا الحرارية، الموجات، الدوائر الكهربية)...'
              : 'List chapters or topics separated by commas (e.g., Thermodynamics, Waves, Circuits)...'
          }
          className="w-full rounded-xl bg-[#0D0A2B] border border-white/15 px-3.5 py-2.5 text-xs text-white placeholder:text-indigo-200/50 focus:outline-none focus:border-cyan-400"
        />

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => runRescue(false)}
            disabled={loading || examTitle.trim().length < 2}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-gradient-to-r from-[#F43F5E] to-[#8B5CF6] hover:brightness-110 text-xs font-extrabold text-white shadow-lg cursor-pointer disabled:opacity-50"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Flame className="w-4 h-4" />}
            <span>{isAr ? 'ابنِ خطة الإنقاذ الآن' : 'Build Rescue Plan Now'}</span>
          </button>
        </div>
        {errorMsg && (
          <div className="rounded-xl bg-rose-500/20 border border-rose-400/40 px-3.5 py-2.5 text-xs text-rose-100">
            {errorMsg}
          </div>
        )}
      </div>

      {plan && (
        <div className="rounded-3xl bg-gradient-to-br from-[#1C1652] to-[#120E36] border border-violet-300/35 p-5 sm:p-6 space-y-4 shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base sm:text-lg font-black text-white">
                {isAr ? `خطة إنقاذ: ${plan.examTitle} (${plan.hoursAvailable} ساعات)` : `Rescue Sprint: ${plan.examTitle} (${plan.hoursAvailable}h)`}
              </h3>
              {plan.weakSpotsIncluded.length > 0 && (
                <p className="text-[11px] text-amber-200 mt-0.5">
                  {isAr
                    ? `تم دمج نقاط ضعفك المسجلة تلقائياً: ${plan.weakSpotsIncluded.join('، ')}`
                    : `Auto-prioritized your recorded weak areas: ${plan.weakSpotsIncluded.join(', ')}`}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => runRescue(true)}
              disabled={pushing || pushedCount !== null}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-extrabold cursor-pointer shadow ${
                pushedCount !== null
                  ? 'bg-emerald-500/25 border border-emerald-300/50 text-emerald-200'
                  : 'bg-amber-400 hover:bg-amber-300 text-[#1E1B4B]'
              }`}
            >
              {pushing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : pushedCount !== null ? (
                <CheckCircle2 className="w-4 h-4" />
              ) : (
                <CalendarPlus className="w-4 h-4" />
              )}
              <span>
                {pushedCount !== null
                  ? isAr
                    ? `تمت إضافة ${pushedCount} جلسات لخطتك ✓`
                    : `Added ${pushedCount} Sprints to Study Plan ✓`
                  : isAr
                  ? 'أضف الجلسات لخطة مذاكرتي الآن (+25 XP)'
                  : 'Push Sprints to My Study Plan (+25 XP)'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {plan.blocks.map((blk, i) => (
              <div key={i} className="rounded-2xl bg-white/5 border border-white/15 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                      blk.priority === 'critical'
                        ? 'bg-rose-500/30 text-rose-200'
                        : blk.priority === 'high'
                        ? 'bg-amber-500/30 text-amber-200'
                        : 'bg-emerald-500/30 text-emerald-200'
                    }`}
                  >
                    {blk.priority === 'critical'
                      ? isAr
                        ? 'أولوية قصوى'
                        : 'Critical'
                      : blk.priority === 'high'
                      ? isAr
                        ? 'مهم'
                        : 'High Yield'
                      : isAr
                      ? 'مراجعة وتثبيت'
                      : 'Active Recall'}
                  </span>
                  <span className="font-mono text-xs font-bold text-cyan-300">{blk.durationMinutes} min</span>
                </div>
                <div className="text-xs sm:text-sm font-extrabold text-white">{blk.blockTitle}</div>
                <p className="text-[11px] text-indigo-100/85">{blk.actionTip}</p>
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-amber-400/10 border border-amber-300/30 p-3.5 space-y-1.5">
            <div className="text-xs font-extrabold text-amber-300 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{isAr ? 'القواعد الذهبية ليلة الامتحان:' : 'Golden Exam-Night Rules:'}</span>
            </div>
            {plan.goldenRules.map((rule, idx) => (
              <div key={idx} className="text-xs text-amber-50 flex items-start gap-1.5">
                <Sparkles className="w-3 h-3 text-amber-300 shrink-0 mt-0.5" />
                <span>{rule}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
