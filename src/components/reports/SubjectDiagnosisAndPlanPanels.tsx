import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bot,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Trophy,
  X,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  AiWeakTopicBridge,
  ImprovementAreaItem,
  ImprovementEventItem,
  Language,
  ProgressTimelineItem,
  QuizAttemptReviewDetail,
  ReportsOverviewPayload,
  SubjectAnalysisPayload,
  SubjectItem,
  WeekendPlanDraftItem,
  WeekendPlanPayload,
} from '../../types';
import { AchievementMedallion, ScholarBotTabletIllustration } from './ReportsArtwork';
import { formatMinutesCompact, getStatusBadgeMeta } from './ReportsChartsAndCards';

const cardBase =
  'rounded-2xl bg-[#161542]/85 backdrop-blur-md border border-indigo-400/25 shadow-[0_8px_32px_rgba(12,10,45,0.55)]';

// =========================================================================
// 1. INDIVIDUAL SUBJECT ANALYSIS & 6-SITUATION AI LEARNING DIAGNOSIS
// =========================================================================
interface SubjectAnalysisPanelProps {
  lang: Language;
  subjects: SubjectItem[];
  selectedSubjectId: number | null;
  analysis: SubjectAnalysisPayload | null;
  loading: boolean;
  onSelectSubject: (subjectId: number) => void;
  onOpenMaterial: (matId: number, page?: number) => void;
  onOpenQuizAttempt: (attemptId: number) => void;
  onQuickAiPrompt: (prompt: string, matId?: number | null) => void;
  onPracticeConcept: (subjectId: number | null, conceptLabel: string, materialId?: number | null) => void;
}

export const SubjectAnalysisPanel: React.FC<SubjectAnalysisPanelProps> = ({
  lang,
  subjects,
  selectedSubjectId,
  analysis,
  loading,
  onSelectSubject,
  onOpenMaterial,
  onOpenQuizAttempt,
  onQuickAiPrompt,
  onPracticeConcept,
}) => {
  const isAr = lang === 'ar';

  const diagnosisColorMap: Record<string, string> = {
    not_studied: 'border-slate-400/40 bg-slate-500/15 text-slate-100',
    studied_not_revised: 'border-amber-400/45 bg-amber-500/15 text-amber-100',
    repeated_errors_after_revision: 'border-rose-400/50 bg-rose-500/20 text-rose-100',
    struggles_to_apply: 'border-cyan-400/45 bg-cyan-500/15 text-cyan-100',
    improved_after_revision: 'border-emerald-400/45 bg-emerald-500/15 text-emerald-100',
    insufficient_evidence: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-100',
  };

  return (
    <div className="space-y-4">
      {/* Subject Selector Pills */}
      <div className={`${cardBase} p-3 flex flex-wrap items-center gap-2`}>
        <span className="text-xs font-bold text-indigo-200 px-2">
          {isAr ? 'اختر المادة للتحليل العميق:' : 'Select Subject to Analyze:'}
        </span>
        {subjects.map((s) => {
          const active = selectedSubjectId === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectSubject(s.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer flex items-center gap-1.5 ${
                active
                  ? 'bg-gradient-to-r from-[#A855F7] to-[#6366F1] border-white/50 text-white shadow-[0_0_16px_rgba(168,85,247,0.5)]'
                  : 'bg-white/5 border-indigo-400/25 text-indigo-100 hover:bg-white/10'
              }`}
            >
              <span className="w-2 h-2 rounded-full" style={{ backgroundColor: s.color }} />
              <span>{isAr ? s.name_ar || s.name : s.name}</span>
            </button>
          );
        })}
      </div>

      {loading || !analysis ? (
        <div className={`${cardBase} p-10 flex items-center justify-center gap-2 text-indigo-200`}>
          <Loader2 className="w-5 h-5 animate-spin" />
          <span className="text-sm font-semibold">{isAr ? 'جاري تحليل المادة...' : 'Analyzing subject...'}</span>
        </div>
      ) : (
        <>
          {/* AI Learning Diagnosis Hero Card */}
          <div className={`${cardBase} p-5 border ${diagnosisColorMap[analysis.diagnosis.situation] || ''}`}>
            <div className="flex flex-col md:flex-row items-start md:items-center gap-4">
              <ScholarBotTabletIllustration className="w-24 h-24 shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full bg-purple-500/30 border border-purple-300/40 text-[11px] font-bold text-white">
                    {isAr ? 'التشخيص الذكي للأداء' : 'AI Learning Diagnosis'}
                  </span>
                  <h3 className="text-base font-black text-white">
                    {isAr ? analysis.diagnosis.titleAr : analysis.diagnosis.titleEn}
                  </h3>
                </div>
                <p className="text-xs sm:text-sm text-indigo-100 leading-relaxed">
                  {isAr ? analysis.diagnosis.bodyAr : analysis.diagnosis.bodyEn}
                </p>
                <p className="text-xs text-cyan-200 font-semibold">
                  💡 {isAr ? analysis.diagnosis.adviceAr : analysis.diagnosis.adviceEn}
                </p>
                {analysis.diagnosis.evidenceCited.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {analysis.diagnosis.evidenceCited.map((ev, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-0.5 rounded-full bg-black/25 border border-white/15 text-[10.5px] font-semibold text-indigo-100"
                      >
                        📊 {ev}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 shrink-0 w-full md:w-auto">
                <button
                  type="button"
                  onClick={() =>
                    onQuickAiPrompt(
                      isAr
                        ? `اشرحلي أهم النقاط الصعبة في مادة ${analysis.subject.nameAr} خطوة بخطوة بأمثلة محلولة`
                        : `Explain key challenging concepts in ${analysis.subject.name} step-by-step with solved examples`,
                      analysis.materials[0]?.id || null
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-white text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>{isAr ? 'اشرح مع المعلم الذكي' : 'Explain in AI Tutor'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onPracticeConcept(
                      analysis.subject.id,
                      analysis.improvementAreas[0]?.concept_label || analysis.subject.nameAr,
                      analysis.materials[0]?.id || null
                    )
                  }
                  className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-indigo-300/30 text-indigo-100 text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>{isAr ? 'كويز تشخيصي للمادة' : 'Diagnostic Quiz'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Subject Stats Row */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: isAr ? 'وقت المذاكرة' : 'Study Time', val: formatMinutesCompact(analysis.stats.studyMinutesTotal, lang) },
              { label: isAr ? 'المهام المكتملة' : 'Tasks Done', val: `${analysis.stats.tasksCompleted}/${analysis.stats.tasksTotal}` },
              { label: isAr ? 'دروس AI مكتملة' : 'AI Lessons', val: `${analysis.stats.aiCompletedCount}/${analysis.stats.aiTotalCount}` },
              { label: isAr ? 'مرات المراجعة' : 'Revisions', val: String(analysis.stats.revisionsCount) },
              { label: isAr ? 'متوسط الكويزات' : 'Quiz Average', val: analysis.stats.avgQuizScore !== null ? `${analysis.stats.avgQuizScore}%` : '—' },
              { label: isAr ? 'دقة الشرح الفوري' : 'Quick Checks', val: analysis.stats.aiQuickCheckAccuracy !== null ? `${analysis.stats.aiQuickCheckAccuracy}%` : '—' },
            ].map((st, idx) => (
              <div key={idx} className={`${cardBase} p-3`}>
                <div className="text-[11px] text-indigo-200/80">{st.label}</div>
                <div className="text-lg font-black text-white mt-0.5 tabular-nums">{st.val}</div>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Lesson / Unit Breakdown */}
            <div className={`${cardBase} p-4 lg:col-span-7`}>
              <h3 className="text-sm font-extrabold text-white mb-3 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-purple-300" />
                <span>{isAr ? 'تفصيل الدروس والوحدات' : 'Units & Lessons Breakdown'}</span>
              </h3>
              {analysis.lessonBreakdown.length === 0 ? (
                <p className="text-xs text-indigo-200/75 py-6 text-center">
                  {isAr ? 'لا توجد دروس مسجلة في هذه المادة بعد.' : 'No recorded lessons in this subject yet.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {analysis.lessonBreakdown.map((l, idx) => {
                    const st = getStatusBadgeMeta(l.status, isAr);
                    return (
                      <div key={idx} className="rounded-xl bg-[#201B54]/80 border border-indigo-400/20 p-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-white flex items-center gap-2">
                            <span className="truncate">{l.lessonTitle}</span>
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                          </div>
                          <div className="flex flex-wrap gap-3 text-[11px] text-indigo-200/80 mt-1">
                            <span>{l.completedStudy ? (isAr ? '✓ تمت الدراسة' : '✓ Studied') : (isAr ? '○ لم يكتمل الشرح' : '○ Incomplete')}</span>
                            <span>{l.revised ? (isAr ? `✓ مراجعة (${l.revisionCount}x)` : `✓ Revised (${l.revisionCount}x)`) : (isAr ? '• بلا مراجعة' : '• No revision')}</span>
                            {l.latestQuizScore !== null && <span className="text-amber-300 font-bold">🎯 {l.latestQuizScore}%</span>}
                            {l.improvedAfterRevision && <span className="text-emerald-300 font-bold">↑ {isAr ? 'تحسن بعد المراجعة' : 'Improved'}</span>}
                          </div>
                        </div>
                        {l.materialId && (
                          <button
                            type="button"
                            onClick={() => onOpenMaterial(l.materialId!)}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-indigo-100 cursor-pointer"
                          >
                            {isAr ? 'فتح المصدر' : 'Material'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Subject Learning History Timeline */}
            <div className={`${cardBase} p-4 lg:col-span-5`}>
              <h3 className="text-sm font-extrabold text-white mb-3 flex items-center gap-2">
                <History className="w-4 h-4 text-cyan-300" />
                <span>{isAr ? 'سجل التعلم الزمني للمادة' : 'Subject Learning History'}</span>
              </h3>
              {analysis.timeline.length === 0 ? (
                <p className="text-xs text-indigo-200/75 py-6 text-center">
                  {isAr ? 'لا يوجد سجل زمني لهذه المادة بعد.' : 'No chronological activity for this subject yet.'}
                </p>
              ) : (
                <div className="space-y-2 max-h-[340px] overflow-y-auto pe-1">
                  {analysis.timeline.map((ev) => (
                    <div key={ev.uid} className="rounded-xl bg-white/5 border border-white/10 p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-white truncate">{ev.title}</div>
                        <div className="text-[10.5px] text-indigo-300/80 mt-0.5">
                          {ev.meta} · {ev.at.slice(0, 10)}
                        </div>
                      </div>
                      {ev.type === 'quiz' ? (
                        <button
                          type="button"
                          onClick={() => onOpenQuizAttempt(ev.id)}
                          className="px-2 py-1 rounded-lg bg-purple-500/25 text-[10.5px] font-bold text-purple-100 cursor-pointer shrink-0"
                        >
                          {isAr ? 'عرض' : 'View'}
                        </button>
                      ) : ev.materialId ? (
                        <button
                          type="button"
                          onClick={() => onOpenMaterial(ev.materialId!)}
                          className="px-2 py-1 rounded-lg bg-white/10 text-[10.5px] font-semibold text-indigo-100 cursor-pointer shrink-0"
                        >
                          {isAr ? 'المصدر' : 'Source'}
                        </button>
                      ) : null}
                    </div>
                  ))}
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
// 2. MY IMPROVEMENT AREAS (FEEDBACK LOOP) + WEEKEND PLAN BUILDER
// =========================================================================
interface ImprovementAndWeekendProps {
  lang: Language;
  overview: ReportsOverviewPayload;
  focusedImprovementId: number | null;
  onRefreshOverview: () => Promise<void>;
  onOpenMaterial: (matId: number, page?: number) => void;
  onStudyWeakTopics: (bridge: AiWeakTopicBridge) => void;
  onPracticeConcept: (subjectId: number | null, conceptLabel: string, materialId?: number | null) => void;
  onWeekendPlanAccepted: (message: string) => void;
}

export const ImprovementAndWeekendPanel: React.FC<ImprovementAndWeekendProps> = ({
  lang,
  overview,
  focusedImprovementId,
  onRefreshOverview,
  onOpenMaterial,
  onStudyWeakTopics,
  onPracticeConcept,
  onWeekendPlanAccepted,
}) => {
  const isAr = lang === 'ar';
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedItem, setSelectedItem] = useState<ImprovementAreaItem | null>(
    () =>
      overview.improvementAreas.find((a) => a.id === focusedImprovementId) ||
      overview.improvementAreas[0] ||
      null
  );
  const [events, setEvents] = useState<ImprovementEventItem[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [addingTaskId, setAddingTaskId] = useState<number | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Weekend Plan editable state
  const [weekendDraft, setWeekendDraft] = useState<WeekendPlanPayload>(overview.weekendPlan);
  const [editableItems, setEditableItems] = useState<WeekendPlanDraftItem[]>(overview.weekendPlan.items);
  const [variantCounter, setVariantCounter] = useState(0);
  const [regenerating, setRegenerating] = useState(false);
  const [acceptingPlan, setAcceptingPlan] = useState(false);
  const [weekendFeedback, setWeekendFeedback] = useState<string | null>(null);
  const [weekendError, setWeekendError] = useState<string | null>(null);

  useEffect(() => {
    setWeekendDraft(overview.weekendPlan);
    setEditableItems(overview.weekendPlan.items);
  }, [overview.weekendPlan]);

  useEffect(() => {
    if (focusedImprovementId) {
      const found = overview.improvementAreas.find((a) => a.id === focusedImprovementId);
      if (found) setSelectedItem(found);
    } else if (selectedItem) {
      const refreshed = overview.improvementAreas.find((a) => a.id === selectedItem.id);
      if (refreshed) setSelectedItem(refreshed);
    } else if (overview.improvementAreas[0]) {
      setSelectedItem(overview.improvementAreas[0]);
    }
  }, [focusedImprovementId, overview.improvementAreas]);

  useEffect(() => {
    if (!selectedItem) {
      setEvents([]);
      return;
    }
    let cancelled = false;
    setLoadingEvents(true);
    apiRequest<{ item: ImprovementAreaItem; events: ImprovementEventItem[] }>(
      `/api/reports/improvement-areas/${selectedItem.id}`
    )
      .then((res) => {
        if (!cancelled) setEvents(res.events || []);
      })
      .catch(() => {
        if (!cancelled) setEvents([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingEvents(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedItem?.id]);

  const handleMarkReviewed = async (item: ImprovementAreaItem) => {
    setReviewingId(item.id);
    setFeedbackMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; item: ImprovementAreaItem; messageAr: string; messageEn: string }>(
        `/api/reports/improvement-areas/${item.id}/review`,
        { method: 'POST' }
      );
      setFeedbackMsg(isAr ? res.messageAr : res.messageEn);
      await onRefreshOverview();
      if (res.item) setSelectedItem(res.item);
    } catch (err) {
      setFeedbackMsg(getLocalizedError(err, lang));
    } finally {
      setReviewingId(null);
    }
  };

  const handleAddAreaToStudyPlan = async (item: ImprovementAreaItem) => {
    setAddingTaskId(item.id);
    setFeedbackMsg(null);
    try {
      const today = new Date().toISOString().slice(0, 10);
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: `مراجعة: ${item.concept_label}`,
          description: isAr ? item.recommended_action_ar : item.recommended_action_en,
          subjectId: item.subject_id,
          materialId: item.material_id,
          scheduledDate: today,
          durationMinutes: 30,
          taskType: 'review',
          priority: 'high',
        }),
      });
      setFeedbackMsg(
        isAr
          ? `تمت إضافة مهمة مراجعة "${item.concept_label}" لجدولك الذكي!`
          : `Added revision task for "${item.concept_label}" to your Study Plan.`
      );
    } catch (err) {
      setFeedbackMsg(getLocalizedError(err, lang));
    } finally {
      setAddingTaskId(null);
    }
  };

  const handleRegenerateWeekend = async () => {
    setRegenerating(true);
    setWeekendError(null);
    try {
      const nextVar = variantCounter + 1;
      const res = await apiRequest<WeekendPlanPayload>(
        `/api/reports/weekend-plan/generate?regenerate=1&variant=${nextVar}`
      );
      setVariantCounter(nextVar);
      setWeekendDraft(res);
      setEditableItems(res.items);
    } catch (err) {
      setWeekendError(getLocalizedError(err, lang));
    } finally {
      setRegenerating(false);
    }
  };

  const handleUpdateItem = (tempId: string, patch: Partial<WeekendPlanDraftItem>) => {
    setEditableItems((prev) =>
      prev.map((it) => {
        if (it.tempId !== tempId) return it;
        const next = { ...it, ...patch };
        if (patch.dayKey === 'friday') next.scheduledDate = weekendDraft.fridayDate;
        if (patch.dayKey === 'saturday') next.scheduledDate = weekendDraft.saturdayDate;
        if (patch.startTime || patch.durationMinutes) {
          const [hh, mm] = (next.startTime || '16:00').split(':').map(Number);
          const endMins = hh * 60 + mm + Math.max(10, Number(next.durationMinutes || 30));
          const eh = Math.min(23, Math.floor(endMins / 60));
          const em = endMins % 60;
          next.endTime = `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
        }
        return next;
      })
    );
  };

  const handleReplaceActivity = (tempId: string) => {
    const candidates = overview.improvementAreas.filter((a) => a.status !== 'improved');
    if (candidates.length === 0) return;
    const current = editableItems.find((i) => i.tempId === tempId);
    const other =
      candidates.find((c) => !current?.title.includes(c.concept_label)) || candidates[0];
    handleUpdateItem(tempId, {
      title: `مراجعة: ${other.concept_label}`,
      subjectId: other.subject_id,
      subjectName: other.subject_name || 'General',
      subjectNameAr: other.subject_name_ar || other.subject_name || 'عام',
      materialId: other.material_id,
      reasonAr: other.reason_ar,
      reasonEn: other.reason_en,
      taskType: 'review',
    });
  };

  const handleAcceptWeekend = async () => {
    setAcceptingPlan(true);
    setWeekendError(null);
    setWeekendFeedback(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        createdCount: number;
        messageAr: string;
        messageEn: string;
      }>('/api/reports/weekend-plan/accept', {
        method: 'POST',
        body: JSON.stringify({ items: editableItems }),
      });
      const msg = isAr ? res.messageAr : res.messageEn;
      setWeekendFeedback(msg);
      onWeekendPlanAccepted(msg);
      await onRefreshOverview();
    } catch (err) {
      setWeekendError(getLocalizedError(err, lang));
    } finally {
      setAcceptingPlan(false);
    }
  };

  const filteredAreas = overview.improvementAreas.filter((a) =>
    statusFilter === 'all' ? true : a.status === statusFilter
  );

  return (
    <div className="space-y-4">
      {feedbackMsg && (
        <div className="rounded-xl bg-purple-500/20 border border-purple-300/40 px-4 py-2.5 text-xs font-bold text-white flex items-center justify-between">
          <span>{feedbackMsg}</span>
          <button type="button" onClick={() => setFeedbackMsg(null)} className="text-indigo-200 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* MY IMPROVEMENT AREAS + FEEDBACK LOOP */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className={`${cardBase} p-4 lg:col-span-6 space-y-3`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white flex items-center gap-2">
                <AlertTriangle className="w-4.5 h-4.5 text-amber-300" />
                <span>{isAr ? 'مناطق تحتاج إلى تحسين ومتابعتها' : 'My Improvement Areas & Feedback Loop'}</span>
              </h3>
              <p className="text-[11px] text-indigo-200/75 mt-0.5">
                {isAr
                  ? 'التعليم على "تمت المراجعة" بيسجّل مراجعتك بس؛ حالة "اتحسّن" مش بتتفتح غير بدليل حقيقي من كويز أحدث.'
                  : 'Marking reviewed records revision only; "Improved" unlocks strictly upon genuine newer quiz evidence.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', ar: 'الكل', en: 'All' },
              { id: 'repeated_mistakes', ar: 'أخطاء متكررة', en: 'Repeated' },
              { id: 'needs_review', ar: 'مراجعة مطلوبة', en: 'Review Needed' },
              { id: 'needs_practice', ar: 'تدريب إضافي', en: 'Practice' },
              { id: 'in_progress', ar: 'قيد التحسن', en: 'In Progress' },
              { id: 'improved', ar: 'اتحسّن ✓', en: 'Improved ✓' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                  statusFilter === f.id
                    ? 'bg-[#8B5CF6] border-purple-300 text-white'
                    : 'bg-white/5 border-white/15 text-indigo-200 hover:bg-white/10'
                }`}
              >
                {isAr ? f.ar : f.en}
              </button>
            ))}
          </div>

          {filteredAreas.length === 0 ? (
            <div className="rounded-xl bg-white/5 border border-white/10 p-6 text-center text-xs text-indigo-200/80">
              {isAr ? 'لا توجد عناصر مطابقة لهذا التصنيف حاليًا.' : 'No improvement areas in this category right now.'}
            </div>
          ) : (
            <div className="space-y-2 max-h-[420px] overflow-y-auto pe-1">
              {filteredAreas.map((area) => {
                const st = getStatusBadgeMeta(area.status, isAr);
                const selected = selectedItem?.id === area.id;
                return (
                  <button
                    key={area.id}
                    type="button"
                    onClick={() => setSelectedItem(area)}
                    className={`w-full text-start rounded-xl p-3 border transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#29226B] border-purple-400/70 shadow-[0_0_16px_rgba(168,85,247,0.35)]'
                        : 'bg-[#201B54]/70 border-indigo-400/20 hover:bg-[#262064]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-bold text-white truncate">{area.concept_label}</div>
                        <div className="text-[11px] text-indigo-300/80 mt-0.5 flex flex-wrap gap-2">
                          <span>{isAr ? area.subject_name_ar || area.subject_name || 'عام' : area.subject_name || 'General'}</span>
                          {area.initial_score !== null && (
                            <span className="tabular-nums">
                              • {area.initial_score}% → {area.latest_score ?? area.initial_score}%
                            </span>
                          )}
                          <span>• {area.revision_attempts} {isAr ? 'مراجعة' : 'rev'}</span>
                        </div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold shrink-0 ${st.cls}`}>
                        {st.label}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Improvement Area Action & Evidence Inspector */}
        <div className={`${cardBase} p-4 lg:col-span-6 space-y-3`}>
          {!selectedItem ? (
            <div className="p-8 text-center text-xs text-indigo-200/75">
              {isAr ? 'اختر أي نقطة تحسين لعرض الأدلة وإجراءات العلاج.' : 'Select an improvement area to inspect evidence & actions.'}
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h4 className="text-base font-black text-white">{selectedItem.concept_label}</h4>
                  <p className="text-xs text-indigo-200/80 mt-0.5">
                    {isAr ? selectedItem.reason_ar : selectedItem.reason_en}
                  </p>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-bold shrink-0 ${getStatusBadgeMeta(selectedItem.status, isAr).cls}`}>
                  {getStatusBadgeMeta(selectedItem.status, isAr).label}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                  <div className="text-[10px] text-indigo-300">{isAr ? 'أول رصد' : 'First Detected'}</div>
                  <div className="text-xs font-bold text-white mt-0.5">{selectedItem.first_detected_at.slice(0, 10)}</div>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                  <div className="text-[10px] text-indigo-300">{isAr ? 'تطور الدرجة' : 'Score Progression'}</div>
                  <div className="text-xs font-bold text-amber-300 mt-0.5 tabular-nums">
                    {selectedItem.initial_score !== null
                      ? `${selectedItem.initial_score}% → ${selectedItem.latest_score ?? selectedItem.initial_score}%`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                  <div className="text-[10px] text-indigo-300">{isAr ? 'محاولات المراجعة' : 'Revision Attempts'}</div>
                  <div className="text-xs font-bold text-cyan-300 mt-0.5 tabular-nums">{selectedItem.revision_attempts}</div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onStudyWeakTopics({
                      subjectId: selectedItem.subject_id,
                      materialId: selectedItem.material_id,
                      lessonTitle: selectedItem.lesson_title || selectedItem.concept_label,
                      weakTopics: [selectedItem.concept_label],
                    })
                  }
                  className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>{isAr ? 'اشرح الموضوع تاني' : 'Explain Again'}</span>
                </button>

                {selectedItem.material_id && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenMaterial(
                        selectedItem.material_id!,
                        selectedItem.evidence.find((e) => e.page)?.page || undefined
                      )
                    }
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>{isAr ? 'افتح المادة المرتبطة' : 'Open Material'}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    onPracticeConcept(selectedItem.subject_id, selectedItem.concept_label, selectedItem.material_id)
                  }
                  className="px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-100 text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تدرّب على المفهوم ده' : 'Practice Concept'}</span>
                </button>

                <button
                  type="button"
                  disabled={addingTaskId === selectedItem.id}
                  onClick={() => handleAddAreaToStudyPlan(selectedItem)}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 text-xs font-semibold cursor-pointer flex items-center gap-1.5"
                >
                  {addingTaskId === selectedItem.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CalendarPlus className="w-3.5 h-3.5" />
                  )}
                  <span>{isAr ? 'أضف لخطة المذاكرة' : 'Add to Study Plan'}</span>
                </button>

                <button
                  type="button"
                  disabled={reviewingId === selectedItem.id}
                  onClick={() => handleMarkReviewed(selectedItem)}
                  className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 text-xs font-bold cursor-pointer flex items-center gap-1.5"
                >
                  {reviewingId === selectedItem.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isAr ? 'تمت المراجعة' : 'Mark as Reviewed'}</span>
                </button>
              </div>

              {/* Evidence + Improvement Events History */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="text-xs font-bold text-indigo-200">
                  {isAr ? 'الأدلة المسجلة وسجل التطور' : 'Recorded Evidence & Progress History'}
                </div>
                {loadingEvents ? (
                  <div className="text-xs text-indigo-300 flex items-center gap-1.5 py-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{isAr ? 'جاري تحميل السجل...' : 'Loading history...'}</span>
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pe-1">
                    {selectedItem.evidence.map((ev, i) => (
                      <div key={`ev-${i}`} className="rounded-lg bg-white/5 px-2.5 py-1.5 text-[11px] text-indigo-100">
                        <span className="font-bold text-purple-300">[{ev.type}]</span> {ev.label} — {ev.detail}
                        {ev.page ? ` (${isAr ? `ص ${ev.page}` : `p.${ev.page}`})` : ''}
                      </div>
                    ))}
                    {events.map((e) => (
                      <div key={e.id} className="rounded-lg bg-indigo-950/60 border border-indigo-400/20 px-2.5 py-1.5 text-[11px] text-indigo-200">
                        <span className="text-cyan-300 font-semibold">{e.created_at.slice(0, 10)}:</span>{' '}
                        {isAr ? e.note_ar : e.note_en}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* INTERACTIVE WEEKEND IMPROVEMENT PLAN BUILDER (FRIDAY & SATURDAY) */}
      <div className={`${cardBase} p-5 space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-purple-300" />
              <span>
                {isAr
                  ? `منشئ خطة تحسين عطلة نهاية الأسبوع (${weekendDraft.fridayDate} – ${weekendDraft.saturdayDate})`
                  : `Weekend Improvement Plan Builder (${weekendDraft.fridayDate} – ${weekendDraft.saturdayDate})`}
              </span>
            </h3>
            <p className="text-xs text-indigo-200/80 mt-0.5">
              {isAr
                ? 'تقدر تعدّل الوقت والمدة واليوم أو تبدّل أي نشاط قبل الاعتماد — ولما تعتمدها بتتضاف لجدولك بدون أي تعارض مع التزاماتك الثابتة.'
                : 'Edit timing, day, duration, or replace/remove items before accepting. Fixed weekly commitments are strictly respected.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={regenerating}
              onClick={handleRegenerateWeekend}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-indigo-300/25 text-xs font-bold text-indigo-100 cursor-pointer flex items-center gap-1.5"
            >
              {regenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>{isAr ? 'إعادة اقتراح' : 'Regenerate'}</span>
            </button>

            <button
              type="button"
              disabled={acceptingPlan || editableItems.length === 0}
              onClick={handleAcceptWeekend}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 disabled:opacity-50 text-white text-xs font-extrabold shadow-[0_0_16px_rgba(139,92,246,0.5)] cursor-pointer flex items-center gap-1.5"
            >
              {acceptingPlan ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>{isAr ? 'اعتمد الخطة وأضفها لجدولي' : 'Accept Weekend Plan'}</span>
            </button>
          </div>
        </div>

        {(weekendDraft.hasFixedConflictsFri || weekendDraft.hasFixedConflictsSat) && (
          <div className="rounded-xl bg-amber-500/15 border border-amber-400/35 px-3.5 py-2 text-xs text-amber-100 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0" />
            <span>
              {isAr
                ? `تمت مراعاة التزاماتك الثابتة تلقائيًا (${[
                    ...weekendDraft.commitmentsFri.map((c) => `الجمعة ${c.start_time}-${c.end_time}: ${c.title}`),
                    ...weekendDraft.commitmentsSat.map((c) => `السبت ${c.start_time}-${c.end_time}: ${c.title}`),
                  ].join(' | ')}).`
                : 'Fixed weekend commitments detected and respected automatically in suggested times.'}
            </span>
          </div>
        )}

        {weekendFeedback && (
          <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/40 px-4 py-2.5 text-xs font-bold text-emerald-100">
            ✓ {weekendFeedback}
          </div>
        )}
        {weekendError && (
          <div className="rounded-xl bg-rose-500/20 border border-rose-400/40 px-4 py-2.5 text-xs font-bold text-rose-100">
            ⚠ {weekendError}
          </div>
        )}

        {editableItems.length === 0 ? (
          <div className="rounded-xl bg-white/5 border border-white/10 p-6 text-center text-xs text-indigo-200/75">
            {isAr
              ? 'لا توجد أنشطة مقترحة حاليًا أو تم حذفها جميعًا — اضغط "إعادة اقتراح" لتوليد جدول جديد.'
              : 'No activities currently drafted — click Regenerate to build a fresh weekend revision list.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {editableItems.map((item) => (
              <div key={item.tempId} className="rounded-xl bg-[#201B54]/85 border border-indigo-400/25 p-3.5 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => handleUpdateItem(item.tempId, { title: e.target.value })}
                    className="flex-1 bg-indigo-950/60 border border-indigo-400/30 rounded-lg px-2.5 py-1 text-xs font-bold text-white"
                  />
                  <div className="flex items-center gap-1 shrink-0">
                    {item.taskType !== 'break' && (
                      <button
                        type="button"
                        onClick={() => handleReplaceActivity(item.tempId)}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-indigo-200 cursor-pointer"
                        title={isAr ? 'تبديل النشاط' : 'Replace Activity'}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditableItems((prev) => prev.filter((x) => x.tempId !== item.tempId))}
                      className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 cursor-pointer"
                      title={isAr ? 'حذف' : 'Remove'}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <p className="text-[11px] text-indigo-200/80">{isAr ? item.reasonAr : item.reasonEn}</p>

                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={item.dayKey}
                    onChange={(e) =>
                      handleUpdateItem(item.tempId, { dayKey: e.target.value as WeekendPlanDraftItem['dayKey'] })
                    }
                    className="bg-indigo-950/70 border border-indigo-400/30 rounded-lg px-2 py-1 text-[11px] font-semibold text-white"
                  >
                    <option value="friday">{isAr ? 'الجمعة' : 'Friday'}</option>
                    <option value="saturday">{isAr ? 'السبت' : 'Saturday'}</option>
                    {item.dayKey === 'alternative' && (
                      <option value="alternative">{isAr ? `بديل (${item.scheduledDate})` : `Alt (${item.scheduledDate})`}</option>
                    )}
                  </select>

                  <input
                    type="time"
                    value={item.startTime}
                    onChange={(e) => handleUpdateItem(item.tempId, { startTime: e.target.value })}
                    className="bg-indigo-950/70 border border-indigo-400/30 rounded-lg px-2 py-1 text-[11px] font-semibold text-white tabular-nums"
                  />

                  <select
                    value={item.durationMinutes}
                    onChange={(e) => handleUpdateItem(item.tempId, { durationMinutes: Number(e.target.value) })}
                    className="bg-indigo-950/70 border border-indigo-400/30 rounded-lg px-2 py-1 text-[11px] font-semibold text-white"
                  >
                    {[15, 20, 25, 30, 40, 45, 60].map((m) => (
                      <option key={m} value={m}>
                        {m} {isAr ? 'دقيقة' : 'min'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 3. FILTERABLE TIMELINE & SMART QUEST ACHIEVEMENTS PANEL
// =========================================================================
interface TimelineAndAchievementsProps {
  lang: Language;
  overview: ReportsOverviewPayload;
  subjects: SubjectItem[];
  onOpenMaterial: (matId: number, page?: number) => void;
  onOpenQuizAttempt: (attemptId: number) => void;
}

export const TimelineAndAchievementsPanel: React.FC<TimelineAndAchievementsProps> = ({
  lang,
  overview,
  subjects,
  onOpenMaterial,
  onOpenQuizAttempt,
}) => {
  const isAr = lang === 'ar';
  const [events, setEvents] = useState<ProgressTimelineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [subjFilter, setSubjFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams();
    if (subjFilter) qs.set('subjectId', subjFilter);
    if (typeFilter !== 'all') qs.set('type', typeFilter);
    if (search.trim()) qs.set('search', search.trim());
    apiRequest<{ events: ProgressTimelineItem[] }>(`/api/reports/timeline?${qs.toString()}`)
      .then((res) => {
        if (!cancelled) setEvents(res.events || []);
      })
      .catch(() => {
        if (!cancelled) setEvents([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subjFilter, typeFilter, search]);

  const { achievements } = overview;

  return (
    <div className="space-y-4">
      {/* Smart Quest Skills & Badges Section */}
      <div className={`${cardBase} p-5 space-y-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-white flex items-center gap-2">
              <Trophy className="w-5 h-5 text-amber-300" />
              <span>{isAr ? 'إنجازاتك ومهارات Smart Quest' : 'Achievements & Smart Quest Skills'}</span>
            </h3>
            <p className="text-xs text-indigo-200/80 mt-0.5">
              {achievements.questProfile
                ? isAr
                  ? `المستوى ${achievements.questProfile.level} · ${achievements.questProfile.total_xp} XP · ${achievements.questProfile.gems} جوهرة · ${achievements.completedStagesCount}/${achievements.totalStagesCount} مرحلة مكتملة`
                  : `Level ${achievements.questProfile.level} · ${achievements.questProfile.total_xp} XP · ${achievements.questProfile.gems} Gems · ${achievements.completedStagesCount}/${achievements.totalStagesCount} stages`
                : isAr
                  ? 'مرتبطة تلقائيًا بتقدمك في Smart Quest وباقي المنصة.'
                  : 'Connected automatically to your Smart Quest and platform milestones.'}
            </p>
          </div>
        </div>

        {/* Unlocked Achievements */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {achievements.unlocked.length === 0 ? (
            <div className="col-span-full rounded-xl bg-white/5 border border-white/10 p-4 text-xs text-indigo-200/80 text-center">
              {isAr ? 'أنجز أول مهمة أو كويز لفتح أول شارة إنجاز حقيقية!' : 'Complete your first task or quiz to unlock your first real achievement badge!'}
            </div>
          ) : (
            achievements.unlocked.map((ach, idx) => (
              <div key={ach.id} className="rounded-xl bg-[#211C59]/80 border border-purple-400/30 p-3 flex items-center gap-3">
                <AchievementMedallion
                  kind={(['crown', 'star', 'book', 'rocket'] as const)[idx % 4]}
                  unlocked={true}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-extrabold text-white truncate">
                    {isAr ? ach.title_ar : ach.title_en}
                  </div>
                  <div className="text-[10.5px] text-indigo-200/80 line-clamp-2 mt-0.5">
                    {isAr ? ach.description_ar : ach.description_en}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* 7 Evidence-Based Skills */}
        {achievements.skills.length > 0 && (
          <div className="pt-2 border-t border-white/10">
            <div className="text-xs font-bold text-indigo-200 mb-2">
              {isAr ? 'تطور المهارات العلمية (بالأدلة)' : 'Evidence-Based Learning Skills'}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {achievements.skills.map((sk) => (
                <div key={sk.skill_key} className="rounded-xl bg-white/5 border border-white/10 p-2.5">
                  <div className="flex items-center justify-between text-xs font-bold text-white">
                    <span className="truncate">{sk.skill_key.replace(/_/g, ' ')}</span>
                    <span className="text-amber-300 tabular-nums">Lv.{sk.level}</span>
                  </div>
                  <div className="text-[10px] text-indigo-300/80 mt-1">
                    {sk.xp} XP · {sk.evidence_count} {isAr ? 'دليل' : 'evidence'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Filterable Chronological Timeline */}
      <div className={`${cardBase} p-5 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-base font-extrabold text-white flex items-center gap-2">
            <History className="w-5 h-5 text-cyan-300" />
            <span>{isAr ? 'السجل الزمني الكامل للتعلم' : 'Filterable Progress Timeline'}</span>
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={subjFilter}
              onChange={(e) => setSubjFilter(e.target.value)}
              className="bg-indigo-950/70 border border-indigo-400/30 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-white"
            >
              <option value="">{isAr ? 'كل المواد' : 'All Subjects'}</option>
              {subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {isAr ? s.name_ar || s.name : s.name}
                </option>
              ))}
            </select>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="bg-indigo-950/70 border border-indigo-400/30 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-white"
            >
              <option value="all">{isAr ? 'كل الأنشطة' : 'All Types'}</option>
              <option value="task">{isAr ? 'المهام' : 'Tasks'}</option>
              <option value="revision">{isAr ? 'المراجعات' : 'Revisions'}</option>
              <option value="quiz">{isAr ? 'الكويزات' : 'Quizzes'}</option>
              <option value="ai_session">{isAr ? 'المعلم الذكي' : 'AI Sessions'}</option>
              <option value="focus">{isAr ? 'Focus Mode' : 'Focus Mode'}</option>
              <option value="improvement">{isAr ? 'نقاط التحسن' : 'Improvements'}</option>
              <option value="quest">{isAr ? 'المغامرة الذكية' : 'Smart Quest'}</option>
            </select>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isAr ? 'بحث في السجل...' : 'Filter timeline...'}
              className="bg-indigo-950/70 border border-indigo-400/30 rounded-xl px-3 py-1.5 text-xs text-white placeholder:text-indigo-300/60"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center gap-2 text-indigo-200">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-xs font-semibold">{isAr ? 'جاري تحميل السجل...' : 'Loading timeline...'}</span>
          </div>
        ) : events.length === 0 ? (
          <div className="rounded-xl bg-white/5 border border-white/10 p-6 text-center text-xs text-indigo-200/75">
            {isAr ? 'لا توجد أنشطة مطابقة للفلاتر المختارة.' : 'No matching records for the selected filters.'}
          </div>
        ) : (
          <div className="space-y-2 max-h-[420px] overflow-y-auto pe-1">
            {events.map((ev) => (
              <div key={ev.uid} className="rounded-xl bg-[#201B54]/80 border border-indigo-400/20 p-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="w-2.5 h-8 rounded-full shrink-0" style={{ backgroundColor: ev.subjectColor }} />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white truncate">{ev.title}</div>
                    <div className="text-[11px] text-indigo-300/80 mt-0.5 flex flex-wrap gap-2">
                      <span>{isAr ? ev.subjectNameAr : ev.subjectName}</span>
                      <span>• {ev.detail}</span>
                      <span>• {ev.at.slice(0, 10)}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {ev.quizAttemptId && (
                    <button
                      type="button"
                      onClick={() => onOpenQuizAttempt(ev.quizAttemptId!)}
                      className="px-2.5 py-1 rounded-lg bg-purple-500/25 hover:bg-purple-500/35 text-[11px] font-bold text-white cursor-pointer"
                    >
                      {isAr ? 'مراجعة الإجابات' : 'Review Quiz'}
                    </button>
                  )}
                  {ev.materialId && (
                    <button
                      type="button"
                      onClick={() => onOpenMaterial(ev.materialId!)}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-indigo-100 cursor-pointer flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{isAr ? 'المادة' : 'Source'}</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

// =========================================================================
// 4. FULL QUIZ ATTEMPT REVIEW MODAL
// =========================================================================
interface QuizReviewModalProps {
  lang: Language;
  attemptId: number | null;
  onClose: () => void;
  onOpenMaterial: (matId: number, page?: number) => void;
  onPracticeMistakes: (attemptId: number) => void;
}

export const QuizAttemptReviewModal: React.FC<QuizReviewModalProps> = ({
  lang,
  attemptId,
  onClose,
  onOpenMaterial,
  onPracticeMistakes,
}) => {
  const isAr = lang === 'ar';
  const [data, setData] = useState<QuizAttemptReviewDetail | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!attemptId) {
      setData(null);
      return;
    }
    setLoading(true);
    apiRequest<QuizAttemptReviewDetail>(`/api/reports/quizzes/attempt/${attemptId}`)
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [attemptId]);

  if (!attemptId) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl max-h-[88vh] rounded-3xl bg-gradient-to-b from-[#1E1956] to-[#121036] border border-purple-400/35 shadow-[0_0_48px_rgba(139,92,246,0.45)] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-white/15 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-white">
              {data ? data.attempt.quiz_title : isAr ? 'مراجعة تفاصيل الكويز' : 'Quiz Attempt Review'}
            </h3>
            {data && (
              <p className="text-xs text-indigo-200/80 mt-0.5">
                {data.attempt.score}/{data.attempt.total_questions} ({data.attempt.percentage}%) ·{' '}
                {data.attempt.completed_at.slice(0, 10)}
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            {data && data.attempt.percentage < 100 && (
              <button
                type="button"
                onClick={() => onPracticeMistakes(data.attempt.id)}
                className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#A855F7] to-[#6366F1] text-white text-xs font-bold cursor-pointer"
              >
                {isAr ? 'تدريب على أخطاء الكويز' : 'Practice These Mistakes'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-3">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-indigo-200">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span className="text-sm">{isAr ? 'جاري تحميل الإجابات...' : 'Loading answers...'}</span>
            </div>
          ) : !data ? (
            <p className="text-xs text-rose-200 text-center py-8">
              {isAr ? 'تعذر تحميل تفاصيل الكويز.' : 'Could not load quiz details.'}
            </p>
          ) : (
            data.questions.map((q, idx) => (
              <div
                key={q.question_id}
                className={`rounded-2xl p-4 border ${
                  q.is_correct
                    ? 'bg-emerald-500/10 border-emerald-400/30'
                    : 'bg-rose-500/10 border-rose-400/35'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs sm:text-sm font-bold text-white">
                    {idx + 1}. {q.prompt}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      q.is_correct ? 'bg-emerald-500/30 text-emerald-100' : 'bg-rose-500/30 text-rose-100'
                    }`}
                  >
                    {q.is_correct ? (isAr ? 'صحيح ✓' : 'Correct ✓') : isAr ? 'خطأ ✕' : 'Incorrect ✕'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2.5 text-xs">
                  <div className="rounded-lg bg-black/20 p-2">
                    <span className="text-indigo-300">{isAr ? 'إجابتك: ' : 'Your Answer: '}</span>
                    <span className="font-bold text-white">{q.user_answer || (isAr ? 'لم تُجب' : 'Unanswered')}</span>
                  </div>
                  <div className="rounded-lg bg-black/20 p-2">
                    <span className="text-emerald-300">{isAr ? 'الإجابة الصحيحة: ' : 'Correct Answer: '}</span>
                    <span className="font-bold text-emerald-200">{q.correct_answer}</span>
                  </div>
                </div>

                {q.explanation && (
                  <p className="text-xs text-indigo-100/90 mt-2 leading-relaxed">💡 {q.explanation}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 mt-2 text-[11px] text-indigo-300/80">
                  <span>
                    {q.topic_tag && `#${q.topic_tag}`}
                    {q.materialName ? ` · 📄 ${q.materialName}` : ''}
                    {q.source_page ? ` (${isAr ? `صفحة ${q.source_page}` : `Page ${q.source_page}`})` : ''}
                  </span>
                  {q.source_material_id && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMaterial(q.source_material_id!, q.source_page || undefined);
                      }}
                      className="text-cyan-300 hover:text-cyan-200 font-bold cursor-pointer underline"
                    >
                      {isAr ? 'الانتقال للصفحة في المادة' : 'Open Material Page'}
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
