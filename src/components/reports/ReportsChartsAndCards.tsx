import React from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  FileCheck2,
  FileText,
  Flame,
  HelpCircle,
  Loader2,
  Play,
  RotateCcw,
  Sparkles,
  TrendingUp,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  DailyReportPayload,
  DashboardSnapshot,
  ImprovementAreaItem,
  Language,
  ReportsOverviewPayload,
  TrendPeriodType,
} from '../../types';
import {
  AchievementMedallion,
  MiniSparkline,
  OverallProgressGauge,
  ScholarBotTabletIllustration,
  WeekendCalendarEmblem,
} from './ReportsArtwork';

export function formatMinutesCompact(minutes: number, lang: Language): string {
  const m = Math.max(0, Math.round(minutes || 0));
  const hrs = Math.floor(m / 60);
  const rem = m % 60;
  if (lang === 'ar') {
    if (hrs === 0) return `${rem} دقيقة`;
    if (rem === 0) return `${hrs} ساعة`;
    return `${hrs}h ${rem}m`;
  }
  if (hrs === 0) return `${rem}m`;
  if (rem === 0) return `${hrs}h`;
  return `${hrs}h ${rem}m`;
}

export function getStatusBadgeMeta(status: string, isAr: boolean) {
  switch (status) {
    case 'improved':
      return {
        label: isAr ? 'اتحسّن ✓' : 'Improved ✓',
        cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/40',
      };
    case 'improving':
      return {
        label: isAr ? 'بيتحسن ↗' : 'Improving ↗',
        cls: 'bg-teal-500/20 text-teal-200 border-teal-400/40',
      };
    case 'in_progress':
      return {
        label: isAr ? 'قيد التحسن (بانتظار اختبار)' : 'Reviewed (Awaiting Check)',
        cls: 'bg-sky-500/20 text-sky-200 border-sky-400/40',
      };
    case 'repeated_mistakes':
      return {
        label: isAr ? 'أخطاء متكررة' : 'Repeated Mistakes',
        cls: 'bg-rose-500/25 text-rose-200 border-rose-400/50',
      };
    case 'needs_practice':
      return {
        label: isAr ? 'تدريب إضافي' : 'Needs Practice',
        cls: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/45',
      };
    case 'awaiting_evidence':
      return {
        label: isAr ? 'بانتظار أدلة كافية' : 'Awaiting Evidence',
        cls: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/45',
      };
    default:
      return {
        label: isAr ? 'مراجعة مطلوبة' : 'Review Needed',
        cls: 'bg-amber-500/25 text-amber-200 border-amber-400/50',
      };
  }
}

const BAR_GRADIENTS = [
  'from-[#A855F7] to-[#6366F1]',
  'from-[#38BDF8] to-[#2563EB]',
  'from-[#EC4899] to-[#DB2777]',
  'from-[#FBBF24] to-[#D97706]',
  'from-[#34D399] to-[#059669]',
  'from-[#818CF8] to-[#4F46E5]',
];

interface OverviewSectionProps {
  lang: Language;
  snapshot?: DashboardSnapshot;
  overview: ReportsOverviewPayload;
  trendPeriod: TrendPeriodType;
  onChangeTrendPeriod: (tp: TrendPeriodType) => void;
  onSelectSubject: (subjectId: number) => void;
  onSelectImprovement: (item: ImprovementAreaItem) => void;
  onAcceptWeekendPlanQuick: () => void;
  acceptingWeekend: boolean;
  onOpenWeekendBuilder: () => void;
  onOpenInsightsDetails: () => void;
  onOpenAchievementsTab: () => void;
}

export const OverviewDashboardGrid: React.FC<OverviewSectionProps> = ({
  lang,
  snapshot,
  overview,
  trendPeriod,
  onChangeTrendPeriod,
  onSelectSubject,
  onSelectImprovement,
  onAcceptWeekendPlanQuick,
  acceptingWeekend,
  onOpenWeekendBuilder,
  onOpenInsightsDetails,
  onOpenAchievementsTab,
}) => {
  const isAr = lang === 'ar';
  const { kpis, weekendPlan, aiKeyInsight, subjectPerformance, improvementAreas, progressSeries, achievements } = overview;

  const noRealData = kpis.completedTasks === 0 && kpis.quizzesCompletedCount === 0 && kpis.studyMinutes === 0;
  const planItems = noRealData ? [] : weekendPlan.items;
  const fridayItems = planItems.filter((i) => i.dayKey === 'friday').slice(0, 2);
  const saturdayItems = planItems.filter((i) => i.dayKey === 'saturday' || i.dayKey === 'alternative').slice(0, 2);

  // Build smooth SVG polyline/area path for progressSeries
  const chartW = 340;
  const chartH = 120;
  const padX = 18;
  const padY = 16;
  const series = progressSeries.length > 0 ? progressSeries : [{ date: '', value: kpis.overallProgress || 0, quizAvg: null, tasksDone: 0, tasksTotal: 0 }];
  const pts = series.map((p, idx) => {
    const x =
      series.length === 1
        ? chartW / 2
        : padX + (idx / Math.max(1, series.length - 1)) * (chartW - padX * 2);
    const y = chartH - padY - (Math.max(0, Math.min(100, p.value)) / 100) * (chartH - padY * 2);
    return { ...p, x, y };
  });

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    pts.length > 0
      ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${chartH - padY} L ${pts[0].x.toFixed(1)} ${chartH - padY} Z`
      : '';
  const latestPoint = pts[pts.length - 1];

  const defaultBadges: Array<{ kind: 'rocket' | 'crown' | 'book' | 'star'; labelAr: string; labelEn: string; unlocked: boolean }> = [
    {
      kind: 'rocket',
      labelAr: 'صانع التقدم',
      labelEn: 'Progress Maker',
      unlocked: kpis.completedTasks >= 1 || achievements.unlocked.some((a) => a.code === 'first_step'),
    },
    {
      kind: 'crown',
      labelAr: 'بطل التعلم',
      labelEn: 'Learning Champion',
      unlocked: kpis.quizAverage >= 80 || achievements.unlocked.some((a) => a.code === 'quiz_master'),
    },
    {
      kind: 'book',
      labelAr: 'قارئ مميز',
      labelEn: 'Steady Reviewer',
      unlocked: overview.studyConsistency.revisionSessionsCount >= 1 || achievements.unlocked.some((a) => a.code === 'streak_3'),
    },
    {
      kind: 'star',
      labelAr: 'مستكشف المعرفة',
      labelEn: 'Knowledge Explorer',
      unlocked: achievements.completedStagesCount >= 1 || achievements.unlocked.length >= 2,
    },
  ];

  const cardBase =
    'rounded-2xl bg-[#161542]/85 backdrop-blur-md border border-indigo-400/25 shadow-[0_8px_32px_rgba(12,10,45,0.55)]';

  return (
    <div className="space-y-4">
      {/* ROW 1: MY OVERVIEW (5 GLOWING KPI CARDS) */}
      <section className={`${cardBase} p-4`}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm sm:text-base font-extrabold text-white tracking-tight">
            {isAr ? 'نظرة عامة على أدائك' : 'My Overview'}
          </h2>
          <span className="text-[11px] text-indigo-200/75">
            {overview.periodBounds[isAr ? 'labelAr' : 'labelEn']}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {/* Card 1: Overall Progress with Circular Ring */}
          <div className="rounded-xl bg-gradient-to-br from-[#231E5C] to-[#171546] border border-purple-400/30 p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-indigo-200/90">
                {isAr ? 'تقدمك العام' : 'Overall Progress'}
              </div>
              <div className="text-2xl font-black text-white mt-1 tabular-nums">{kpis.overallProgress}%</div>
              <div className="text-[11px] text-indigo-300/75 mt-1">
                {kpis.plannedTasks > 0
                  ? isAr
                    ? `إنجاز المهام ${kpis.taskCompletionRate}%`
                    : `${kpis.taskCompletionRate}% task rate`
                  : isAr
                    ? 'حساب فوري من تقدمك'
                    : 'Live progress'}
              </div>
            </div>
            <OverallProgressGauge percent={kpis.overallProgress} size={70} />
          </div>

          {/* Card 2: Subjects */}
          <div className="rounded-xl bg-gradient-to-br from-[#211E58] to-[#151441] border border-indigo-400/25 p-3.5 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-2">
              <div className="w-9 h-9 rounded-xl bg-indigo-500/25 border border-indigo-400/35 flex items-center justify-center text-indigo-200">
                <BookOpen className="w-4.5 h-4.5" />
              </div>
              <div className="text-end flex-1">
                <div className="text-xs font-semibold text-indigo-200/90">
                  {isAr ? 'المواد الدراسية' : 'Subjects'}
                </div>
                <div className="text-2xl font-black text-white mt-0.5 tabular-nums">{kpis.subjectsCount}</div>
              </div>
            </div>
            <MiniSparkline color="#818CF8" variant={0} />
          </div>

          {/* Card 3: Completed Tasks */}
          <div className="rounded-xl bg-gradient-to-br from-[#211E58] to-[#151441] border border-emerald-400/25 p-3.5 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-2">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
                <CheckCircle2 className="w-4.5 h-4.5" />
              </div>
              <div className="text-end flex-1">
                <div className="text-xs font-semibold text-indigo-200/90">
                  {isAr ? 'المهام المكتملة' : 'Completed Tasks'}
                </div>
                <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
                  <span className="text-2xl font-black text-white tabular-nums">{kpis.completedTasks}</span>
                  {kpis.hasComparison && kpis.deltas.tasksDelta !== null ? (
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        kpis.deltas.tasksDelta >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {kpis.deltas.tasksDelta >= 0 ? `↑+${kpis.deltas.tasksDelta}` : `↓${kpis.deltas.tasksDelta}`}
                    </span>
                  ) : (
                    <span className="text-[10px] text-indigo-300/75 tabular-nums">/ {kpis.plannedTasks}</span>
                  )}
                </div>
              </div>
            </div>
            <MiniSparkline color="#34D399" variant={1} />
          </div>

          {/* Card 4: Study Time */}
          <div className="rounded-xl bg-gradient-to-br from-[#211E58] to-[#151441] border border-cyan-400/25 p-3.5 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-2">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-400/35 flex items-center justify-center text-cyan-300">
                <Clock className="w-4.5 h-4.5" />
              </div>
              <div className="text-end flex-1">
                <div className="text-xs font-semibold text-indigo-200/90">
                  {isAr ? 'وقت المذاكرة' : 'Study Time'}
                </div>
                <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
                  <span className="text-xl font-black text-white tabular-nums">
                    {formatMinutesCompact(kpis.studyMinutes, lang)}
                  </span>
                  {kpis.hasComparison && kpis.deltas.studyTimeDeltaPercent !== null && (
                    <span
                      className={`text-[11px] font-bold tabular-nums ${
                        kpis.deltas.studyTimeDeltaPercent >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {kpis.deltas.studyTimeDeltaPercent >= 0
                        ? `↑+${kpis.deltas.studyTimeDeltaPercent}%`
                        : `↓${kpis.deltas.studyTimeDeltaPercent}%`}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <MiniSparkline color="#38BDF8" variant={2} />
          </div>

          {/* Card 5: Quiz Average */}
          <div className="rounded-xl bg-gradient-to-br from-[#211E58] to-[#151441] border border-amber-400/25 p-3.5 flex flex-col justify-between">
            <div className="flex items-start justify-between gap-2">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/35 flex items-center justify-center text-amber-300">
                <Trophy className="w-4.5 h-4.5" />
              </div>
              <div className="text-end flex-1">
                <div className="text-xs font-semibold text-indigo-200/90">
                  {isAr ? 'متوسط الكويزات' : 'Quiz Average'}
                </div>
                <div className="flex items-baseline justify-end gap-1.5 mt-0.5">
                  <span className="text-2xl font-black text-white tabular-nums">
                    {kpis.quizzesCompletedCount > 0 ? `${kpis.quizAverage}%` : '—'}
                  </span>
                  {kpis.hasComparison && kpis.deltas.quizDelta !== null && (
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        kpis.deltas.quizDelta >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {kpis.deltas.quizDelta >= 0 ? `↑+${kpis.deltas.quizDelta}%` : `↓${kpis.deltas.quizDelta}%`}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <MiniSparkline color="#FBBF24" variant={3} />
          </div>
        </div>

        {/* Thanawiya Projected Total Score (/320) & Target College Meter */}
        {snapshot && snapshot.profile.system_code === 'thanawiya' && (
          <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-violet-600/30 to-cyan-500/25 border border-cyan-300/35 text-xs font-extrabold text-white tabular-nums">
                {isAr
                  ? `المجموع المتوقع للثانوية العامة: ${snapshot.stats.projectedScore320 ?? Math.round((kpis.overallProgress / 100) * 320)} / ${snapshot.stats.targetScoreTotal || 320}`
                  : `Projected Thanawiya Total: ${snapshot.stats.projectedScore320 ?? Math.round((kpis.overallProgress / 100) * 320)} / ${snapshot.stats.targetScoreTotal || 320}`}
              </div>
              <div className="text-xs font-semibold text-indigo-200 tabular-nums">
                {isAr
                  ? `الهدف المطلوب: ${snapshot.stats.targetScoreGoal || 304} درجة${snapshot.profile.target_college ? ` (${snapshot.profile.target_college})` : ''}`
                  : `Target Goal: ${snapshot.stats.targetScoreGoal || 304}${snapshot.profile.target_college ? ` (${snapshot.profile.target_college})` : ''}`}
              </div>
            </div>
            {snapshot.stats.nearestExamDaysLeft !== null && snapshot.stats.nearestExamDaysLeft !== undefined && (
              <span className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-300/40 text-xs font-extrabold text-amber-200 tabular-nums">
                {isAr ? `الامتحان القادم بعد ${snapshot.stats.nearestExamDaysLeft} يوم` : `Next exam in ${snapshot.stats.nearestExamDaysLeft}d`}
              </span>
            )}
          </div>
        )}
      </section>

      {/* ROW 2: WEEKEND PLAN + AI KEY INSIGHTS + SUBJECT PERFORMANCE */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Card A: Weekend Improvement Plan (Friday & Saturday) */}
        <section className={`${cardBase} p-4 lg:col-span-4 flex flex-col justify-between`}>
          <div>
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-purple-300" />
                  <span>{isAr ? 'خطة المراجعة المقترحة' : 'Suggested Revision Plan'}</span>
                </h3>
                <p className="text-[11px] text-indigo-200/80 mt-0.5">
                  {isAr
                    ? `عطلة نهاية الأسبوع (${weekendPlan.fridayDate} – ${weekendPlan.saturdayDate})`
                    : `Weekend (${weekendPlan.fridayDate} – ${weekendPlan.saturdayDate})`}
                </p>
              </div>
              <WeekendCalendarEmblem className="w-10 h-10 shrink-0" />
            </div>

            {planItems.length === 0 ? (
              <div className="rounded-xl bg-white/5 border border-indigo-400/20 p-3 text-xs text-indigo-200/80">
                {noRealData
                  ? isAr
                    ? 'خطة المراجعة هتظهر بعد ما تحل كام اختبار أو تخلّص كام مهمة.'
                    : 'Your revision plan will appear after you finish a few quizzes or tasks.'
                  : isAr
                  ? 'لا توجد نقاط ضعف نشطة أو مهام متأخرة تتطلب جلسات نهاية الأسبوع حاليًا.'
                  : 'No active improvement gaps or overdue tasks requiring weekend slots right now.'}
              </div>
            ) : (
              <div className="space-y-2.5">
                {fridayItems.length > 0 && (
                  <div className="rounded-xl bg-[#211C59]/80 border border-indigo-400/25 p-2.5">
                    <div className="text-xs font-bold text-amber-300 mb-1.5">
                      {isAr ? '📅 الجمعة' : '📅 Friday'}
                    </div>
                    <div className="space-y-1.5">
                      {fridayItems.map((it) => (
                        <div key={it.tempId} className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-indigo-100 truncate">✓ {it.title}</span>
                          <span className="px-2 py-0.5 rounded-full bg-indigo-950/70 border border-indigo-400/30 text-[10px] text-cyan-200 shrink-0 tabular-nums">
                            {it.durationMinutes} {isAr ? 'دقيقة' : 'min'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {saturdayItems.length > 0 && (
                  <div className="rounded-xl bg-[#211C59]/80 border border-indigo-400/25 p-2.5">
                    <div className="text-xs font-bold text-amber-300 mb-1.5">
                      {isAr ? '📅 السبت' : '📅 Saturday'}
                    </div>
                    <div className="space-y-1.5">
                      {saturdayItems.map((it) => (
                        <div key={it.tempId} className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-indigo-100 truncate">✓ {it.title}</span>
                          <span className="px-2 py-0.5 rounded-full bg-indigo-950/70 border border-indigo-400/30 text-[10px] text-cyan-200 shrink-0 tabular-nums">
                            {it.durationMinutes} {isAr ? 'دقيقة' : 'min'}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              disabled={acceptingWeekend || planItems.length === 0}
              onClick={onAcceptWeekendPlanQuick}
              className={`${planItems.length === 0 ? 'hidden ' : ''}flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:from-[#9333EA] hover:to-[#4F46E5] disabled:opacity-50 text-white text-xs font-bold shadow-[0_0_16px_rgba(139,92,246,0.5)] cursor-pointer transition-all flex items-center justify-center gap-1.5`}
            >
              {acceptingWeekend && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {weekendPlan.existingPlanStatus === 'accepted'
                  ? isAr
                    ? 'تم الاعتماد · تعديل'
                    : 'Accepted · Edit'
                  : isAr
                    ? 'اعتمد الخطة'
                    : 'Accept Plan'}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenWeekendBuilder}
              className="py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-indigo-300/25 text-indigo-100 text-xs font-semibold cursor-pointer"
            >
              {isAr ? 'تخصيص' : 'Customize'}
            </button>
          </div>
        </section>

        {/* Card B: AI Key Insights */}
        <section className={`${cardBase} p-4 lg:col-span-4 flex flex-col justify-between`}>
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-cyan-300" />
              <span>{isAr ? 'أهم الملاحظات من الذكاء الاصطناعي' : 'AI Key Insights'}</span>
            </h3>
          </div>

          <div className="flex items-center gap-3 my-auto">
            <ScholarBotTabletIllustration className="w-24 h-24 shrink-0" />
            <div className="flex-1 space-y-3">
              <p className="text-xs sm:text-[13px] leading-relaxed text-indigo-100 font-medium">
                {isAr ? aiKeyInsight.textAr : aiKeyInsight.textEn}
              </p>
              <button
                type="button"
                onClick={onOpenInsightsDetails}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-white text-xs font-bold shadow-[0_0_14px_rgba(139,92,246,0.45)] cursor-pointer"
              >
                <span>{isAr ? 'عرض التفاصيل' : 'View Details'}</span>
                {isAr ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </section>

        {/* Card C: Subject Performance Bar Chart (Clickable per Subject) */}
        <section className={`${cardBase} p-4 lg:col-span-4 flex flex-col justify-between`}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-purple-300" />
              <span>{isAr ? 'أداؤك في المواد' : 'Subject Performance'}</span>
            </h3>
            <span className="text-[10px] text-indigo-200/70">
              {isAr ? 'اضغط على أي مادة للتشخيص' : 'Click bar for diagnosis'}
            </span>
          </div>

          {subjectPerformance.length === 0 ? (
            <div className="text-xs text-indigo-200/75 py-8 text-center">
              {isAr ? 'لا توجد مواد دراسية مطابقة حالياً.' : 'No matching subjects found.'}
            </div>
          ) : (
            <div className="flex items-end justify-around gap-2 pt-3 pb-1 min-h-[168px]">
              {subjectPerformance.slice(0, 10).map((subj, idx) => {
                const h = Math.max(14, Math.min(100, subj.scorePercent || 0));
                const grad = BAR_GRADIENTS[idx % BAR_GRADIENTS.length];
                return (
                  <button
                    key={subj.subjectId}
                    type="button"
                    onClick={() => onSelectSubject(subj.subjectId)}
                    className="group flex-1 flex flex-col items-center gap-1.5 cursor-pointer"
                    title={isAr ? `تحليل ${subj.nameAr}` : `Analyze ${subj.name}`}
                  >
                    <span className="text-[11px] font-bold text-indigo-100 tabular-nums">{subj.scorePercent}%</span>
                    <div className="w-full max-w-[38px] h-24 rounded-xl bg-white/5 flex items-end overflow-hidden p-0.5 border border-white/10 group-hover:border-purple-300/60 transition-colors">
                      <div
                        className={`w-full rounded-lg bg-gradient-to-t ${grad} transition-all duration-500 shadow-[0_0_12px_rgba(139,92,246,0.35)]`}
                        style={{ height: `${h}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-semibold text-indigo-200/90 group-hover:text-white truncate max-w-[66px]">
                      {isAr ? subj.nameAr : subj.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* ROW 3: ACHIEVEMENTS + MY IMPROVEMENT AREAS + PROGRESS OVER TIME */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Card D: Achievements */}
        <section className={`${cardBase} p-4 lg:col-span-4 flex flex-col justify-between`}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
              <Trophy className="w-4 h-4 text-amber-300" />
              <span>{isAr ? 'إنجازاتك' : 'Your Achievements'}</span>
            </h3>
            {achievements.questProfile && (
              <span className="px-2 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/35 text-[11px] font-bold text-amber-200 tabular-nums">
                Lv.{achievements.questProfile.level} · {achievements.unlocked.length}{' '}
                {isAr ? 'شارة' : 'badges'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-4 gap-2 my-2">
            {defaultBadges.map((b, i) => (
              <div key={i} className="flex flex-col items-center text-center gap-1.5">
                <AchievementMedallion kind={b.kind} unlocked={b.unlocked} />
                <span className="text-[10.5px] font-semibold text-indigo-100/90 leading-tight">
                  {isAr ? b.labelAr : b.labelEn}
                </span>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenAchievementsTab}
            className="mt-3 w-full py-2 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:brightness-110 text-white text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5"
          >
            <span>{isAr ? 'عرض جميع الإنجازات' : 'View All Achievements'}</span>
            {isAr ? <ChevronLeft className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </section>

        {/* Card E: My Improvement Areas */}
        <section className={`${cardBase} p-4 lg:col-span-4 flex flex-col justify-between`}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 text-amber-300" />
              <span>{isAr ? 'مناطق تحتاج إلى تحسين' : 'My Improvement Areas'}</span>
            </h3>
            <span className="text-[11px] text-indigo-200/75 tabular-nums">
              {improvementAreas.filter((a) => a.status !== 'improved').length}{' '}
              {isAr ? 'نقطة' : 'items'}
            </span>
          </div>

          {improvementAreas.length === 0 ? (
            <div className="rounded-xl bg-white/5 border border-indigo-400/20 p-4 text-xs text-indigo-200/80 text-center my-auto">
              {isAr
                ? 'مفيش نقاط ضعف مسجلة لسه — كل ما تحل كويز أو تذاكر درس، أي مفهوم محتاج تقوية هيظهر هنا بدليله.'
                : 'No improvement gaps flagged yet. As you study and take quizzes, weak concepts appear here with evidence.'}
            </div>
          ) : (
            <div className="space-y-2 my-auto">
              {improvementAreas.slice(0, 4).map((area) => {
                const st = getStatusBadgeMeta(area.status, isAr);
                return (
                  <button
                    key={area.id}
                    type="button"
                    onClick={() => onSelectImprovement(area)}
                    className="w-full rounded-xl bg-[#201B54]/80 hover:bg-[#29226B] border border-indigo-400/20 px-3 py-2 flex items-center justify-between gap-2 text-start cursor-pointer transition-colors"
                  >
                    <span className={`px-2.5 py-0.5 rounded-full border text-[10.5px] font-bold shrink-0 ${st.cls}`}>
                      {st.label}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-white truncate">{area.concept_label}</div>
                      {(area.subject_name_ar || area.subject_name) && (
                        <div className="text-[10px] text-indigo-300/75 truncate">
                          {isAr ? area.subject_name_ar || area.subject_name : area.subject_name}
                        </div>
                      )}
                    </div>
                    {isAr ? (
                      <ChevronLeft className="w-4 h-4 text-indigo-300 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-indigo-300 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Card F: Progress Over Time */}
        <section className={`${cardBase} p-4 lg:col-span-4 flex flex-col justify-between`}>
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-cyan-300" />
              <span>{isAr ? 'تطورك بمرور الوقت' : 'Progress Over Time'}</span>
            </h3>
            <div className="flex items-center gap-1 bg-indigo-950/70 p-0.5 rounded-full border border-indigo-400/25">
              {(
                [
                  { id: 'month', ar: 'شهر', en: '1M' },
                  { id: '3m', ar: '3 أشهر', en: '3M' },
                  { id: '6m', ar: '6 أشهر', en: '6M' },
                  { id: 'all', ar: 'الكل', en: 'All' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeTrendPeriod(opt.id)}
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition-all ${
                    trendPeriod === opt.id
                      ? 'bg-[#8B5CF6] text-white shadow-sm'
                      : 'text-indigo-200/75 hover:text-white'
                  }`}
                >
                  {isAr ? opt.ar : opt.en}
                </button>
              ))}
            </div>
          </div>

          <div className="relative mt-1">
            {latestPoint && (
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-cyan-400/20 border border-cyan-300/50 text-cyan-200 text-xs font-extrabold tabular-nums mb-1">
                {latestPoint.value}%
              </div>
            )}
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-28 overflow-visible">
              <defs>
                <linearGradient id="progressAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#A855F7" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#6366F1" stopOpacity="0.03" />
                </linearGradient>
                <linearGradient id="progressLineGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#A855F7" />
                  <stop offset="100%" stopColor="#38BDF8" />
                </linearGradient>
              </defs>

              {[25, 50, 75, 100].map((v) => {
                const y = chartH - padY - (v / 100) * (chartH - padY * 2);
                return (
                  <g key={v}>
                    <line
                      x1={padX}
                      y1={y}
                      x2={chartW - padX}
                      y2={y}
                      stroke="rgba(165, 180, 252, 0.14)"
                      strokeDasharray="3 3"
                    />
                  </g>
                );
              })}

              {areaPath && <path d={areaPath} fill="url(#progressAreaGrad)" />}
              {linePath && (
                <path
                  d={linePath}
                  fill="none"
                  stroke="url(#progressLineGrad)"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {pts.map((p, idx) => (
                <circle
                  key={idx}
                  cx={p.x}
                  cy={p.y}
                  r={idx === pts.length - 1 ? 4.5 : 3}
                  fill={idx === pts.length - 1 ? '#38BDF8' : '#E9D5FF'}
                  stroke="#1E1B4B"
                  strokeWidth="1.5"
                >
                  <title>{`${p.date || 'Today'}: ${p.value}%`}</title>
                </circle>
              ))}
            </svg>
            {progressSeries.length <= 1 && (
              <p className="text-[10.5px] text-indigo-300/75 text-center mt-1">
                {isAr
                  ? 'كل ما تكمل أيام مذاكرة وكويزات أكتر، المنحنى هيتوسع تلقائيًا.'
                  : 'Complete more study days and quizzes to build your historical trend curve.'}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
};

// =========================================================================
// DAILY LEARNING REPORT PANEL (SEPARATE SAME-DAY SESSIONS + ACCURATE LABELS)
// =========================================================================
interface DailyReportPanelProps {
  lang: Language;
  daily: DailyReportPayload | null;
  loading: boolean;
  selectedDate: string;
  onChangeDate: (date: string) => void;
  onOpenMaterial: (matId: number, page?: number) => void;
  onOpenQuizAttempt: (attemptId: number) => void;
}

export const DailyLearningReportPanel: React.FC<DailyReportPanelProps> = ({
  lang,
  daily,
  loading,
  selectedDate,
  onChangeDate,
  onOpenMaterial,
  onOpenQuizAttempt,
}) => {
  const isAr = lang === 'ar';
  const cardBase =
    'rounded-2xl bg-[#161542]/85 backdrop-blur-md border border-indigo-400/25 shadow-[0_8px_32px_rgba(12,10,45,0.55)]';

  const activityBadge = (label: string) => {
    const map: Record<string, { ar: string; en: string; cls: string }> = {
      studied: { ar: 'تمت المذاكرة', en: 'Studied', cls: 'bg-purple-500/25 text-purple-200 border-purple-400/40' },
      revised: { ar: 'تمت المراجعة', en: 'Revised', cls: 'bg-cyan-500/25 text-cyan-200 border-cyan-400/40' },
      practiced: { ar: 'تم التدريب', en: 'Practiced', cls: 'bg-indigo-500/25 text-indigo-200 border-indigo-400/40' },
      assessed: { ar: 'تم التقييم', en: 'Assessed', cls: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40' },
      completed: { ar: 'مكتمل', en: 'Completed', cls: 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40' },
      not_started: { ar: 'لم يبدأ بعد', en: 'Not Started', cls: 'bg-slate-500/25 text-slate-200 border-slate-400/40' },
      needs_review: { ar: 'غير مكتمل / يحتاج مراجعة', en: 'Needs Further Review', cls: 'bg-amber-500/25 text-amber-200 border-amber-400/40' },
    };
    return map[label] || map.not_started;
  };

  return (
    <div className="space-y-4">
      <div className={`${cardBase} p-4 flex flex-wrap items-center justify-between gap-3`}>
        <div>
          <h2 className="text-base font-extrabold text-white flex items-center gap-2">
            <Calendar className="w-4.5 h-4.5 text-purple-300" />
            <span>{isAr ? 'التقرير اليومي المفصل' : 'Daily Learning Summary'}</span>
          </h2>
          <p className="text-xs text-indigo-200/80 mt-0.5">
            {isAr
              ? 'كل جلسة في نفس اليوم محفوظة بشكل منفصل — وفتح الملفات للعرض لوحده مش بيتحسب مذاكرة.'
              : 'Every same-day session is preserved separately; passive file opens never count as completed study.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => onChangeDate(e.target.value)}
            className="px-3 py-1.5 rounded-xl bg-indigo-950/80 border border-indigo-400/35 text-xs font-bold text-white cursor-pointer"
          />
          {daily && daily.availableDates.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto max-w-md">
              {daily.availableDates.slice(0, 5).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onChangeDate(d)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer whitespace-nowrap ${
                    d === selectedDate
                      ? 'bg-[#8B5CF6] border-purple-300 text-white'
                      : 'bg-white/5 border-white/15 text-indigo-200 hover:bg-white/10'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {loading || !daily ? (
        <div className={`${cardBase} p-10 flex items-center justify-center text-indigo-200 gap-2`}>
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-sm font-semibold">{isAr ? 'جاري تحميل التقرير اليومي...' : 'Loading daily report...'}</span>
        </div>
      ) : (
        <>
          {/* Daily Metrics Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {[
              {
                label: isAr ? 'وقت المذاكرة الفعلي' : 'Actual Study Time',
                value: formatMinutesCompact(daily.summary.totalStudyMinutes, lang),
                accent: 'text-cyan-300',
              },
              {
                label: isAr ? 'مهام مكتملة' : 'Completed Tasks',
                value: `${daily.summary.completedTasksCount} / ${daily.summary.plannedTasksCount}`,
                accent: 'text-emerald-300',
              },
              {
                label: isAr ? 'مهام غير منتهية' : 'Unfinished Tasks',
                value: String(daily.summary.unfinishedTasksCount),
                accent: 'text-amber-300',
              },
              {
                label: isAr ? 'جلسات AI المكتملة' : 'AI Completed',
                value: `${daily.summary.aiCompletedCount} / ${daily.summary.aiSessionsCount}`,
                accent: 'text-purple-300',
              },
              {
                label: isAr ? 'مراجعة Focus Mode' : 'Focus Revisions',
                value: `${daily.summary.focusCompletedCount} / ${daily.summary.focusSessionsCount}`,
                accent: 'text-sky-300',
              },
              {
                label: isAr ? 'كويزات اليوم' : 'Quizzes Taken',
                value:
                  daily.summary.quizzesCompletedCount > 0
                    ? `${daily.summary.quizzesCompletedCount} (${daily.summary.quizAverageToday ?? 0}%)`
                    : '0',
                accent: 'text-amber-300',
              },
              {
                label: isAr ? 'فتح ملفات فقط (لا يُحسب مذاكرة)' : 'File Opens Only',
                value: String(daily.summary.passiveFileOpensCount),
                accent: 'text-indigo-300',
              },
            ].map((m, idx) => (
              <div key={idx} className={`${cardBase} p-3`}>
                <div className="text-[11px] text-indigo-200/80 font-medium">{m.label}</div>
                <div className={`text-lg font-black mt-1 tabular-nums ${m.accent}`}>{m.value}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Individual Non-Merged Session List */}
            <div className={`${cardBase} p-4 lg:col-span-8`}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-extrabold text-white">
                  {isAr ? `سجل الجلسات المنفصلة ليوم ${daily.date}` : `Recorded Sessions for ${daily.date}`}
                </h3>
                <span className="text-xs text-indigo-200/75 tabular-nums">
                  {daily.sessions.length} {isAr ? 'سجل' : 'entries'}
                </span>
              </div>

              {daily.sessions.length === 0 ? (
                <div className="rounded-xl bg-white/5 border border-indigo-400/20 p-6 text-center text-xs text-indigo-200/80">
                  {isAr
                    ? 'لم تُسجل جلسات مذاكرة أو كويزات في هذا التاريخ.'
                    : 'No study sessions, tasks, or quizzes were recorded on this date.'}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {daily.sessions.map((sess) => {
                    const badge = activityBadge(sess.activityLabel);
                    return (
                      <div
                        key={sess.uid}
                        className="rounded-xl bg-[#201B54]/80 border border-indigo-400/20 p-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          <span
                            className="w-2.5 h-10 rounded-full shrink-0 mt-0.5"
                            style={{ backgroundColor: sess.subjectColor }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs sm:text-sm font-bold text-white">{sess.title}</span>
                              <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge.cls}`}>
                                {isAr ? badge.ar : badge.en}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-indigo-200/80 mt-1">
                              <span>{isAr ? sess.subjectNameAr : sess.subjectName}</span>
                              {(sess.startTime || sess.endTime) && (
                                <span className="tabular-nums">
                                  🕒 {sess.startTime || '--:--'} → {sess.endTime || '--:--'}
                                </span>
                              )}
                              <span className="tabular-nums">⏱ {sess.durationMinutes}m</span>
                              {sess.scorePct !== null && (
                                <span className="font-bold text-amber-300 tabular-nums">🎯 {sess.scorePct}%</span>
                              )}
                            </div>
                            {sess.details && <p className="text-[11px] text-indigo-300/75 mt-1">{sess.details}</p>}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {sess.materialId && (
                            <button
                              type="button"
                              onClick={() => onOpenMaterial(sess.materialId!)}
                              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-indigo-100 cursor-pointer flex items-center gap-1"
                            >
                              <FileText className="w-3 h-3" />
                              <span>{sess.materialTitle || (isAr ? 'المادة' : 'Material')}</span>
                            </button>
                          )}
                          {sess.recordType === 'quiz_attempt' && (
                            <button
                              type="button"
                              onClick={() => onOpenQuizAttempt(sess.sourceId)}
                              className="px-2.5 py-1 rounded-lg bg-purple-500/25 hover:bg-purple-500/35 border border-purple-400/40 text-[11px] font-bold text-purple-100 cursor-pointer"
                            >
                              {isAr ? 'مراجعة الإجابات' : 'Review Quiz'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Daily Subject Activity + Passive Opens */}
            <div className="lg:col-span-4 space-y-4">
              <div className={`${cardBase} p-4`}>
                <h3 className="text-sm font-extrabold text-white mb-3">
                  {isAr ? 'نشاط المواد في هذا اليوم' : 'Daily Subject Activity'}
                </h3>
                {daily.subjectDaily.length === 0 ? (
                  <p className="text-xs text-indigo-200/75">
                    {isAr ? 'لا يوجد نشاط مسجل على المواد في هذا اليوم.' : 'No subject activity recorded on this date.'}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {daily.subjectDaily.map((sd) => {
                      const b = activityBadge(sd.statusBadge);
                      return (
                        <div key={sd.subjectId} className="rounded-xl bg-white/5 border border-white/10 p-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: sd.color }} />
                              {isAr ? sd.nameAr : sd.name}
                            </span>
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${b.cls}`}>
                              {isAr ? b.ar : b.en}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-2 text-[10.5px] text-indigo-200/80 mt-2">
                            <span>
                              {sd.sessionsCount} {isAr ? 'جلسة' : 'sessions'}
                            </span>
                            <span>• {sd.totalMinutes}m</span>
                            {sd.revisedCount > 0 && (
                              <span className="text-cyan-300">• {sd.revisedCount} {isAr ? 'مراجعة' : 'rev'}</span>
                            )}
                            {sd.unfinishedCount > 0 && (
                              <span className="text-amber-300">
                                • {sd.unfinishedCount} {isAr ? 'غير مكتمل' : 'unfinished'}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {daily.passiveMaterialOpens.length > 0 && (
                <div className={`${cardBase} p-4`}>
                  <h4 className="text-xs font-extrabold text-indigo-100 flex items-center gap-1.5 mb-2">
                    <Eye className="w-3.5 h-3.5 text-indigo-300" />
                    <span>{isAr ? 'ملفات فُتحت للاطلاع فقط' : 'Passive File Opens (Not Counted as Study)'}</span>
                  </h4>
                  <div className="space-y-1.5">
                    {daily.passiveMaterialOpens.slice(0, 5).map((m) => (
                      <div key={m.id} className="text-[11px] text-indigo-200/80 flex items-center justify-between gap-2">
                        <span className="truncate">📄 {m.title}</span>
                        <span className="text-[10px] text-indigo-300/70">{m.createdAt.slice(11, 16)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

// =========================================================================
// STUDY PERFORMANCE & QUIZ ANALYTICS TAB
// =========================================================================
interface StudyAndQuizTabProps {
  lang: Language;
  overview: ReportsOverviewPayload;
  practicingMistakes: boolean;
  onPracticeMistakes: (attemptId?: number) => void;
  onReviewAttempt: (attemptId: number) => void;
}

export const StudyAndQuizAnalyticsPanel: React.FC<StudyAndQuizTabProps> = ({
  lang,
  overview,
  practicingMistakes,
  onPracticeMistakes,
  onReviewAttempt,
}) => {
  const isAr = lang === 'ar';
  const { studyConsistency, quizAnalytics } = overview;
  const maxDayMins = Math.max(30, ...studyConsistency.byWeekday.map((w) => w.minutes));
  const cardBase =
    'rounded-2xl bg-[#161542]/85 backdrop-blur-md border border-indigo-400/25 shadow-[0_8px_32px_rgba(12,10,45,0.55)]';

  return (
    <div className="space-y-4">
      {/* Study Performance Analytics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`${cardBase} p-4 lg:col-span-7`}>
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-extrabold text-white">
                {isAr ? 'انتظام المذاكرة وتوزيع الأيام' : 'Study Consistency & Weekday Distribution'}
              </h3>
              <p className="text-[11px] text-indigo-200/75 mt-0.5">
                {isAr
                  ? `أيام نشطة: ${studyConsistency.activeDays} من ${studyConsistency.totalDaysInPeriod} يوم · جلسات مراجعة: ${studyConsistency.revisionSessionsCount}`
                  : `Active days: ${studyConsistency.activeDays}/${studyConsistency.totalDaysInPeriod} · Revisions: ${studyConsistency.revisionSessionsCount}`}
              </p>
            </div>
            <Flame className="w-5 h-5 text-amber-300" />
          </div>

          <div className="grid grid-cols-7 gap-2 items-end h-36 pt-4">
            {studyConsistency.byWeekday.map((day) => {
              const h = day.minutes > 0 ? Math.max(12, Math.round((day.minutes / maxDayMins) * 100)) : 6;
              return (
                <div key={day.key} className="flex flex-col items-center gap-1.5">
                  <span className="text-[10px] text-cyan-200 font-bold tabular-nums">
                    {day.minutes > 0 ? `${day.minutes}m` : '0'}
                  </span>
                  <div className="w-full max-w-[34px] h-20 rounded-xl bg-white/5 border border-white/10 flex items-end p-0.5">
                    <div
                      className={`w-full rounded-lg transition-all ${
                        day.minutes > 0
                          ? 'bg-gradient-to-t from-[#6366F1] to-[#38BDF8]'
                          : 'bg-indigo-900/40'
                      }`}
                      style={{ height: `${h}%` }}
                    />
                  </div>
                  <span className="text-[10.5px] font-semibold text-indigo-200">{isAr ? day.ar : day.en}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Planned vs Actual + Revision Behavior */}
        <div className={`${cardBase} p-4 lg:col-span-5 space-y-3`}>
          <h3 className="text-sm font-extrabold text-white">
            {isAr ? 'مقارنة المخطط بالفعلي وسلوك المراجعة' : 'Planned vs Actual & Revision Behavior'}
          </h3>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-400/30 p-3">
              <div className="text-[11px] text-emerald-200">{isAr ? 'مهام مكتملة' : 'Completed'}</div>
              <div className="text-xl font-black text-white mt-0.5 tabular-nums">{studyConsistency.completedCount}</div>
            </div>
            <div className="rounded-xl bg-indigo-500/15 border border-indigo-400/30 p-3">
              <div className="text-[11px] text-indigo-200">{isAr ? 'إجمالي المخطط' : 'Planned'}</div>
              <div className="text-xl font-black text-white mt-0.5 tabular-nums">{studyConsistency.plannedCount}</div>
            </div>
            <div className="rounded-xl bg-amber-500/15 border border-amber-400/30 p-3">
              <div className="text-[11px] text-amber-200">{isAr ? 'غير مكتمل / قيد التنفيذ' : 'Unfinished'}</div>
              <div className="text-xl font-black text-white mt-0.5 tabular-nums">{studyConsistency.unfinishedCount}</div>
            </div>
            <div className="rounded-xl bg-rose-500/15 border border-rose-400/30 p-3">
              <div className="text-[11px] text-rose-200">{isAr ? 'مؤجل / فائت' : 'Postponed / Missed'}</div>
              <div className="text-xl font-black text-white mt-0.5 tabular-nums">
                {studyConsistency.postponedOrMissedCount}
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white/5 border border-indigo-400/20 p-2.5 text-[11px] text-indigo-200 flex items-center justify-between">
            <span>{isAr ? 'مرات فتح الملفات بدون دراسة مكتملة' : 'Passive material opens (excluded)'}</span>
            <span className="font-bold text-white tabular-nums">{studyConsistency.passiveFileOpensCount}</span>
          </div>
        </div>
      </div>

      {/* Quiz Analytics & Full Review + Practice Mistakes CTA */}
      <div className={`${cardBase} p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
              <Award className="w-4.5 h-4.5 text-amber-300" />
              <span>{isAr ? 'تحليلات الكويزات ومراجعة الأخطاء' : 'Quiz Performance & Mistake Review'}</span>
            </h3>
            <p className="text-xs text-indigo-200/80 mt-0.5">
              {isAr
                ? `إجمالي المحاولات: ${quizAnalytics.totalAttempts} · متوسط الدرجات: ${quizAnalytics.averageScore}% · موضوعات تحسنت بعد المراجعة: ${quizAnalytics.improvedTopicsCount}`
                : `Attempts: ${quizAnalytics.totalAttempts} · Average: ${quizAnalytics.averageScore}% · Improved post-revision: ${quizAnalytics.improvedTopicsCount}`}
            </p>
          </div>

          <button
            type="button"
            disabled={practicingMistakes || quizAnalytics.incorrectAnswersCount === 0}
            onClick={() => onPracticeMistakes()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-[#A855F7] to-[#6366F1] hover:brightness-110 disabled:opacity-45 text-white text-xs font-extrabold shadow-[0_0_16px_rgba(168,85,247,0.45)] cursor-pointer"
          >
            {practicingMistakes ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw className="w-4 h-4" />}
            <span>{isAr ? 'تدريب على أخطائي الآن' : 'Practice My Mistakes'}</span>
          </button>
        </div>

        {/* Breakdown Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-4">
          <div className="rounded-xl bg-[#201B54]/75 border border-indigo-400/20 p-3">
            <div className="text-xs font-bold text-indigo-100 mb-2">
              {isAr ? 'توزيع الإجابات' : 'Answer Breakdown'}
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between text-emerald-300">
                <span className="flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> {isAr ? 'صحيحة' : 'Correct'}</span>
                <span className="font-bold tabular-nums">{quizAnalytics.correctAnswersCount}</span>
              </div>
              <div className="flex justify-between text-rose-300">
                <span className="flex items-center gap-1"><XCircle className="w-3.5 h-3.5" /> {isAr ? 'خاطئة' : 'Incorrect'}</span>
                <span className="font-bold tabular-nums">{quizAnalytics.incorrectAnswersCount}</span>
              </div>
              <div className="flex justify-between text-indigo-300">
                <span className="flex items-center gap-1"><HelpCircle className="w-3.5 h-3.5" /> {isAr ? 'بدون إجابة' : 'Unanswered'}</span>
                <span className="font-bold tabular-nums">{quizAnalytics.unansweredAnswersCount}</span>
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-[#201B54]/75 border border-indigo-400/20 p-3">
            <div className="text-xs font-bold text-indigo-100 mb-2">
              {isAr ? 'الدقة حسب نوع السؤال' : 'Accuracy by Question Type'}
            </div>
            {quizAnalytics.byQuestionType.length === 0 ? (
              <p className="text-xs text-indigo-300/75">{isAr ? 'لا توجد إجابات بعد.' : 'No graded answers yet.'}</p>
            ) : (
              <div className="space-y-2">
                {quizAnalytics.byQuestionType.map((qt) => (
                  <div key={qt.type} className="space-y-1">
                    <div className="flex justify-between text-[11px] text-indigo-100">
                      <span className="uppercase font-semibold">{qt.type}</span>
                      <span className="tabular-nums font-bold">{qt.accuracy}% ({qt.correct}/{qt.total})</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full bg-cyan-400 rounded-full" style={{ width: `${qt.accuracy}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-[#201B54]/75 border border-indigo-400/20 p-3">
            <div className="text-xs font-bold text-indigo-100 mb-2">
              {isAr ? 'الدقة حسب مستوى الصعوبة' : 'Accuracy by Difficulty'}
            </div>
            {quizAnalytics.byDifficulty.length === 0 ? (
              <p className="text-xs text-indigo-300/75">{isAr ? 'لا توجد إجابات بعد.' : 'No difficulty data yet.'}</p>
            ) : (
              <div className="space-y-2">
                {quizAnalytics.byDifficulty.map((qd) => (
                  <div key={qd.difficulty} className="space-y-1">
                    <div className="flex justify-between text-[11px] text-indigo-100">
                      <span className="capitalize font-semibold">{qd.difficulty}</span>
                      <span className="tabular-nums font-bold">{qd.accuracy}% ({qd.correct}/{qd.total})</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                      <div className="h-full bg-purple-400 rounded-full" style={{ width: `${qd.accuracy}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Attempts Table with Full Review Drawer */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-indigo-200">{isAr ? 'الكويزات السابقة (اضغط لمراجعة كل سؤال)' : 'Previous Quizzes (Click to review answers & sources)'}</div>
          {quizAnalytics.recentAttempts.length === 0 ? (
            <div className="rounded-xl bg-white/5 border border-white/10 p-4 text-center text-xs text-indigo-200/75">
              {isAr ? 'لم تكمل أي كويز في هذه الفترة بعد.' : 'No completed quizzes in this period yet.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {quizAnalytics.recentAttempts.map((att) => (
                <div
                  key={att.id}
                  className="rounded-xl bg-[#211C59]/80 border border-indigo-400/20 p-3 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">{att.quiz_title}</div>
                    <div className="text-[11px] text-indigo-300/80 mt-0.5 flex flex-wrap gap-2">
                      <span>{isAr ? att.subject_name_ar || att.subject_name || 'عام' : att.subject_name || 'General'}</span>
                      <span>• {att.score}/{att.total_questions}</span>
                      <span className="font-bold text-amber-300">• {att.percentage}%</span>
                      <span>• {att.completed_at.slice(0, 10)}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onReviewAttempt(att.id)}
                      className="px-2.5 py-1.5 rounded-lg bg-purple-500/25 hover:bg-purple-500/35 border border-purple-400/40 text-[11px] font-bold text-white cursor-pointer flex items-center gap-1"
                    >
                      <FileCheck2 className="w-3.5 h-3.5" />
                      <span>{isAr ? 'مراجعة' : 'Review'}</span>
                    </button>
                    {att.percentage < 100 && (
                      <button
                        type="button"
                        disabled={practicingMistakes}
                        onClick={() => onPracticeMistakes(att.id)}
                        className="px-2 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-cyan-200 cursor-pointer"
                        title={isAr ? 'تدريب على أخطاء هذا الكويز' : 'Practice errors from this quiz'}
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
