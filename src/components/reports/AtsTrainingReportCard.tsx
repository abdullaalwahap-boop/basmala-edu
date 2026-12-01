import React, { useEffect, useState } from 'react';
import { Briefcase } from 'lucide-react';
import { apiRequest } from '../../api';

interface Overview {
  totalTrainingHours?: number;
  competencies?: Array<{ status: string }>;
  trainingLogs?: unknown[];
}

/** Applied Technology only: training hours and competency progress inside Reports. */
export const AtsTrainingReportCard: React.FC<{ isAr: boolean }> = ({ isAr }) => {
  const [data, setData] = useState<Overview | null>(null);
  useEffect(() => {
    apiRequest<Overview>('/api/applied-tech/overview').then(setData).catch(() => setData(null));
  }, []);
  if (!data) return null;
  const comps = data.competencies || [];
  const mastered = comps.filter((c) => c.status === 'mastered').length;
  const practicing = comps.filter((c) => c.status === 'practicing').length;
  const pct = comps.length ? Math.round((mastered / comps.length) * 100) : 0;
  return (
    <div className="rounded-3xl bg-[#161240] border border-cyan-300/25 p-5 space-y-3" data-testid="ats-training-report">
      <div className="flex items-center gap-2 text-cyan-200 font-extrabold text-sm">
        <Briefcase className="w-4 h-4" />
        <span>{isAr ? 'التدريب الميداني والجدارات' : 'Field training & competencies'}</span>
      </div>
      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-2xl bg-white/5 p-3">
          <div className="text-xl font-black text-amber-300 tabular-nums">{data.totalTrainingHours ?? 0}</div>
          <div className="text-[11px] text-indigo-200/80">{isAr ? 'ساعة تدريب' : 'Training hours'}</div>
        </div>
        <div className="rounded-2xl bg-white/5 p-3">
          <div className="text-xl font-black text-emerald-300 tabular-nums">{mastered} / {comps.length}</div>
          <div className="text-[11px] text-indigo-200/80">{isAr ? 'جدارات متقنة' : 'Mastered'}</div>
        </div>
        <div className="rounded-2xl bg-white/5 p-3">
          <div className="text-xl font-black text-violet-300 tabular-nums">{practicing}</div>
          <div className="text-[11px] text-indigo-200/80">{isAr ? 'قيد التدريب' : 'In practice'}</div>
        </div>
      </div>
      <div className="h-2 rounded-full bg-white/10 overflow-hidden">
        <div className="h-full bg-gradient-to-r from-cyan-300 to-emerald-300" style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[11px] text-indigo-200/70">
        {isAr ? 'سجّل ساعاتك وجداراتك من «مساحة التخصص» وهتظهر هنا.' : 'Log hours and competencies in the specialty space and they appear here.'}
      </p>
    </div>
  );
};
