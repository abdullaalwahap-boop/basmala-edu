import React, { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Sparkles,
  BookOpen,
  CalendarDays,
  Bot,
  ClipboardList,
  Gem,
  Lock,
  ShieldCheck,
  Award,
  Loader2,
  ExternalLink,
  RefreshCw,
  HelpCircle,
  Play,
  SlidersHorizontal,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import {
  DashboardSnapshot,
  Language,
  NavSection,
  QuestBoardMissionItem,
  QuestOverviewPayload,
} from '../../types';
import { QuestCharacterAvatar } from './QuestArtwork';

interface SubViewsCommonProps {
  overview: QuestOverviewPayload;
  lang: Language;
  onUpdatedOverview: (overview: QuestOverviewPayload, snapshot?: DashboardSnapshot, toast?: string) => void;
}

/* ============================================================================
   1. MISSIONS TAB (Daily / Weekly / Special + Verified Knowledge Challenge)
============================================================================ */
interface MissionsTabProps extends SubViewsCommonProps {
  onStartChallenge: (mission: QuestBoardMissionItem) => void;
  onNavigateSection: (section: NavSection) => void;
  onOpenMaterial: (matId: number, page?: number) => void;
  onOpenQuiz: (quizId: number) => void;
}

export const MissionsTab: React.FC<MissionsTabProps> = ({
  overview,
  lang,
  onUpdatedOverview,
  onStartChallenge,
  onNavigateSection,
  onOpenMaterial,
  onOpenQuiz,
}) => {
  const [catFilter, setCatFilter] = useState<'all' | 'daily' | 'weekly' | 'special'>('all');
  const [selectedMissionId, setSelectedMissionId] = useState<number | null>(
    overview.missions[0]?.id || null
  );
  const [sourceKind, setSourceKind] = useState<'material' | 'ai_summary' | 'quiz_weakness'>('material');
  const [sourceId, setSourceId] = useState<number | ''>(
    overview.eligibleSources.materials[0]?.id || ''
  );
  const [generating, setGenerating] = useState(false);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [completingLegacyId, setCompletingLegacyId] = useState<number | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const filteredMissions = overview.missions.filter((m) =>
    catFilter === 'all' ? true : m.category === catFilter
  );
  const selectedMission =
    filteredMissions.find((m) => m.id === selectedMissionId) || filteredMissions[0] || null;

  const handleOpenOrigin = (m: QuestBoardMissionItem) => {
    if (m.source_type === 'study_plan') {
      onNavigateSection('study-plan');
    } else if (m.source_type === 'materials') {
      if (m.source_id) onOpenMaterial(m.source_id, m.source_page || undefined);
      else onNavigateSection('materials');
    } else if (m.source_type === 'ai_assistant') {
      onNavigateSection('ai-assistant');
    } else if (m.source_type === 'quizzes') {
      if (m.source_id) onOpenQuiz(m.source_id);
      else onNavigateSection('quizzes');
    }
  };

  const handleVerifyTask = async (m: QuestBoardMissionItem) => {
    setFeedbackError(null);
    setVerifyingId(m.id);
    try {
      const res = await apiRequest<{
        verified: boolean;
        messageAr?: string;
        overview: QuestOverviewPayload;
        snapshot?: DashboardSnapshot;
      }>(`/api/quest/board/${m.id}/verify-task`, { method: 'POST' });
      onUpdatedOverview(res.overview, res.snapshot, res.messageAr);
    } catch (err) {
      setFeedbackError(getLocalizedError(err, lang));
    } finally {
      setVerifyingId(null);
    }
  };

  const handleGenerateChallenge = async () => {
    setFeedbackError(null);
    setGenerating(true);
    try {
      const res = await apiRequest<{ missionId: number; overview: QuestOverviewPayload }>(
        '/api/quest/board/generate-challenge',
        {
          method: 'POST',
          body: JSON.stringify({
            sourceKind,
            sourceId: sourceId ? Number(sourceId) : null,
            language: lang,
          }),
        }
      );
      onUpdatedOverview(
        res.overview,
        undefined,
        lang === 'ar' ? 'تم تجهيز تحدي معرفي موثق جديد! 🎯' : 'New verified Knowledge Challenge ready!'
      );
      setSelectedMissionId(res.missionId);
      const created = res.overview.missions.find((m) => m.id === res.missionId);
      if (created) onStartChallenge(created);
    } catch (err) {
      setFeedbackError(getLocalizedError(err, lang));
    } finally {
      setGenerating(false);
    }
  };

  const handleCompleteLegacy = async (missionId: number) => {
    setFeedbackError(null);
    setCompletingLegacyId(missionId);
    try {
      const res = await apiRequest<{
        snapshot: DashboardSnapshot;
        buddyMessageAr?: string;
        buddyMessageEn?: string;
      }>(`/api/quests/missions/${missionId}/complete`, { method: 'POST' });
      const freshOverview = await apiRequest<QuestOverviewPayload>('/api/quest/overview');
      onUpdatedOverview(
        freshOverview,
        res.snapshot,
        lang === 'ar' ? res.buddyMessageAr : res.buddyMessageEn
      );
    } catch (err) {
      setFeedbackError(getLocalizedError(err, lang));
    } finally {
      setCompletingLegacyId(null);
    }
  };

  const hasEligibleMaterials = overview.eligibleSources.materials.length > 0;
  const hasEligibleSummaries = overview.eligibleSources.summaries.length > 0;
  const hasQuizMistakes = overview.eligibleSources.hasQuizMistakes;

  return (
    <div className="space-y-6">
      {feedbackError && (
        <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-300/40 text-xs font-semibold text-amber-100">
          {feedbackError}
        </div>
      )}

      {/* Verified Knowledge Challenge Generator */}
      <div className="rounded-3xl bg-[#17134A]/90 border border-purple-300/25 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-extrabold text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>
                {lang === 'ar'
                  ? 'أنشئ تحدي معرفي موثق من محتواك الحقيقي'
                  : 'Create Verified Knowledge Challenge'}
              </span>
            </h2>
            <p className="text-xs text-indigo-200 mt-0.5">
              {lang === 'ar'
                ? 'أسئلة قصيرة ومباشرة مبنية فقط على ملفاتك الجاهزة أو ملخصاتك أو أخطائك في الاختبارات.'
                : 'Grounded strictly in your ready My Materials files, AI Assistant summaries, or real quiz mistakes.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-4 space-y-1.5">
            <label className="text-[11px] font-bold text-indigo-200">
              {lang === 'ar' ? 'مصدر التحدي الموثق' : 'Verified Source'}
            </label>
            <select
              value={sourceKind}
              onChange={(e) => {
                const next = e.target.value as 'material' | 'ai_summary' | 'quiz_weakness';
                setSourceKind(next);
                if (next === 'material') setSourceId(overview.eligibleSources.materials[0]?.id || '');
                else if (next === 'ai_summary') setSourceId(overview.eligibleSources.summaries[0]?.id || '');
                else setSourceId('');
              }}
              className="w-full rounded-xl bg-[#0F0C34] border border-purple-300/30 px-3 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-amber-300"
            >
              <option value="material">
                {lang === 'ar' ? 'من ملفاتي (My Materials)' : 'From My Materials'}
              </option>
              <option value="ai_summary">
                {lang === 'ar' ? 'من ملخصات AI Assistant' : 'From AI Assistant Summary'}
              </option>
              <option value="quiz_weakness">
                {lang === 'ar' ? 'تدريب على أخطاء الاختبارات' : 'Practice Quiz Mistakes'}
              </option>
            </select>
          </div>

          <div className="md:col-span-5 space-y-1.5">
            <label className="text-[11px] font-bold text-indigo-200">
              {lang === 'ar' ? 'اختر الملف أو الدرس' : 'Select Item'}
            </label>
            {sourceKind === 'material' ? (
              <select
                value={sourceId}
                onChange={(e) => setSourceId(Number(e.target.value))}
                disabled={!hasEligibleMaterials}
                className="w-full rounded-xl bg-[#0F0C34] border border-purple-300/30 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {hasEligibleMaterials ? (
                  overview.eligibleSources.materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))
                ) : (
                  <option value="">
                    {lang === 'ar' ? 'لا توجد ملفات جاهزة بمحتوى مقروء بعد' : 'No ready materials yet'}
                  </option>
                )}
              </select>
            ) : sourceKind === 'ai_summary' ? (
              <select
                value={sourceId}
                onChange={(e) => setSourceId(Number(e.target.value))}
                disabled={!hasEligibleSummaries}
                className="w-full rounded-xl bg-[#0F0C34] border border-purple-300/30 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {hasEligibleSummaries ? (
                  overview.eligibleSources.summaries.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.lesson_title}
                    </option>
                  ))
                ) : (
                  <option value="">
                    {lang === 'ar' ? 'لا توجد ملخصات محفوظة بعد' : 'No saved summaries yet'}
                  </option>
                )}
              </select>
            ) : (
              <div className="rounded-xl bg-[#0F0C34] border border-purple-300/30 px-3 py-2.5 text-xs text-indigo-200">
                {hasQuizMistakes
                  ? lang === 'ar'
                    ? 'تدريب تلقائي على أحدث مفاهيم أخطأت فيها'
                    : 'Auto-targeted from recent quiz mistakes'
                  : lang === 'ar'
                    ? 'لا توجد أخطاء مسجلة في الاختبارات بعد'
                    : 'No missed quiz answers recorded yet'}
              </div>
            )}
          </div>

          <div className="md:col-span-3">
            <button
              type="button"
              disabled={generating}
              onClick={handleGenerateChallenge}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 disabled:opacity-50 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
              <span>{lang === 'ar' ? 'توليد وبدء التحدي' : 'Generate Challenge'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filter Tabs + Split Mission Board */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', labelAr: 'الكل', labelEn: 'All' },
                  { id: 'daily', labelAr: 'يومية', labelEn: 'Daily' },
                  { id: 'weekly', labelAr: 'أسبوعية', labelEn: 'Weekly' },
                  { id: 'special', labelAr: 'مهام خاصة', labelEn: 'Special' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCatFilter(tab.id)}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                    catFilter === tab.id
                      ? 'bg-[#7C3AED] text-white'
                      : 'bg-white/10 text-indigo-200 hover:bg-white/15'
                  }`}
                >
                  {lang === 'ar' ? tab.labelAr : tab.labelEn}
                </button>
              ))}
            </div>
            <span className="text-xs font-semibold text-indigo-200 tabular-nums">
              {filteredMissions.length} {lang === 'ar' ? 'مهمة' : 'missions'}
            </span>
          </div>

          <div className="space-y-2.5">
            {filteredMissions.length === 0 ? (
              <div className="rounded-2xl bg-[#17134A]/80 border border-white/15 p-6 text-center text-xs text-indigo-200">
                {lang === 'ar'
                  ? 'مفيش مهام في التصنيف ده حالياً. جرب تولد تحدي معرفي أو أضف مهام في خطتك.'
                  : 'No missions in this category yet.'}
              </div>
            ) : (
              filteredMissions.map((m) => {
                const isSelected = selectedMission?.id === m.id;
                const isDone = m.status === 'completed';
                const SourceIcon =
                  m.source_type === 'study_plan'
                    ? CalendarDays
                    : m.source_type === 'ai_assistant'
                      ? Bot
                      : m.source_type === 'quizzes'
                        ? ClipboardList
                        : BookOpen;

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMissionId(m.id)}
                    className={`w-full text-start rounded-2xl p-4 border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-[#231C68] border-amber-300/60 shadow-[0_8px_24px_rgba(124,58,237,0.35)]'
                        : 'bg-[#17134A]/85 border-white/15 hover:border-purple-300/40'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isDone ? 'bg-emerald-500/20 text-emerald-300' : 'bg-purple-500/25 text-amber-300'
                          }`}
                        >
                          {isDone ? <CheckCircle2 className="w-5 h-5" /> : <SourceIcon className="w-5 h-5" />}
                        </div>
                        <div className="min-w-0">
                          <div className="font-display text-sm font-extrabold text-white truncate">
                            {m.title}
                          </div>
                          <div className="text-[11px] text-indigo-200 mt-0.5">
                            {m.source_label} ·{' '}
                            {m.mission_kind === 'knowledge_challenge'
                              ? lang === 'ar'
                                ? 'تحدي معرفي'
                                : 'Knowledge Challenge'
                              : lang === 'ar'
                                ? 'مهمة مرتبطة'
                                : 'Task Mission'}
                          </div>
                        </div>
                      </div>

                      <div className="text-end shrink-0 text-xs font-extrabold tabular-nums">
                        <div className="text-amber-300">+{m.xp_reward} XP</div>
                        <div className="text-[11px] text-fuchsia-300">+{m.gems_reward} Gems</div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Mission Details Panel */}
        <div className="lg:col-span-5">
          {selectedMission ? (
            <div className="rounded-3xl bg-[#17134A]/95 border border-purple-300/30 p-5 space-y-4 sticky top-4">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-cyan-300">
                <span>
                  {selectedMission.mission_kind === 'knowledge_challenge'
                    ? lang === 'ar'
                      ? 'تحدي معرفي'
                      : 'Knowledge Challenge'
                    : lang === 'ar'
                      ? 'مهمة عملية'
                      : 'Task Mission'}
                </span>
                <span className="inline-flex items-center gap-1 text-indigo-200 tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  {selectedMission.estimated_minutes} {lang === 'ar' ? 'د' : 'm'}
                </span>
              </div>

              <h3 className="font-display text-lg font-extrabold text-white">{selectedMission.title}</h3>
              <p className="text-xs text-indigo-100 leading-relaxed">{selectedMission.description}</p>

              <div className="rounded-2xl bg-[#0F0C34]/85 border border-white/10 p-3.5 space-y-2 text-xs">
                <div>
                  <span className="font-bold text-amber-300">
                    {lang === 'ar' ? 'الهدف: ' : 'Objective: '}
                  </span>
                  <span className="text-indigo-100">{selectedMission.objective}</span>
                </div>
                <div className="flex items-start gap-1.5 text-indigo-200">
                  <HelpCircle className="w-3.5 h-3.5 text-cyan-300 shrink-0 mt-0.5" />
                  <span>{selectedMission.why_suggested}</span>
                </div>
                <div className="text-[11px] text-indigo-300">
                  {lang === 'ar' ? 'المصدر: ' : 'Source: '}
                  <span className="font-bold text-white">{selectedMission.source_label}</span>
                  {selectedMission.source_page
                    ? ` · ${lang === 'ar' ? `ص ${selectedMission.source_page}` : `p.${selectedMission.source_page}`}`
                    : ''}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs font-extrabold tabular-nums pt-1">
                <span className="text-amber-300">+{selectedMission.xp_reward} XP</span>
                <span className="text-fuchsia-300">+{selectedMission.gems_reward} Gems</span>
                <span className={selectedMission.status === 'completed' ? 'text-emerald-300' : 'text-cyan-300'}>
                  {selectedMission.status === 'completed'
                    ? lang === 'ar'
                      ? 'مكتملة 🎉'
                      : 'Completed'
                    : lang === 'ar'
                      ? 'متاحة الآن'
                      : 'Available'}
                </span>
              </div>

              {selectedMission.mission_kind === 'knowledge_challenge' ? (
                <button
                  type="button"
                  onClick={() => onStartChallenge(selectedMission)}
                  className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-lg cursor-pointer"
                >
                  <Play className="w-4 h-4" />
                  <span>
                    {selectedMission.status === 'completed'
                      ? lang === 'ar'
                        ? 'إعادة التدريب بدون تغيير النقاط'
                        : 'Practice Again'
                      : lang === 'ar'
                        ? 'ابدأ التحدي المعرفي'
                        : 'Start Knowledge Challenge'}
                  </span>
                </button>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => handleOpenOrigin(selectedMission)}
                    className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>
                      {lang === 'ar' ? 'افتح القسم الأصلي لتنفيذ المهمة' : 'Open Source Section'}
                    </span>
                  </button>

                  {selectedMission.status !== 'completed' && (
                    <button
                      type="button"
                      disabled={verifyingId === selectedMission.id}
                      onClick={() => handleVerifyTask(selectedMission)}
                      className="w-full py-2.5 px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {verifyingId === selectedMission.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <RefreshCw className="w-4 h-4" />
                      )}
                      <span>{lang === 'ar' ? 'تحقق من إتمام المهمة' : 'Verify Real Completion'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* Linked Weekly Goal Journeys (Preserved Compatibility with Materials & Goals) */}
      {overview.legacyQuests.length > 0 && (
        <div className="rounded-3xl bg-[#17134A]/80 border border-white/15 p-5 space-y-3">
          <h3 className="font-display text-sm font-extrabold text-white">
            {lang === 'ar' ? 'رحلات الأهداف الأسبوعية والملفات' : 'Weekly Goal & Material Quests'}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {overview.legacyQuests.slice(0, 4).map((lq) => {
              const activeM = lq.missions.find((ms) => ms.status === 'active');
              const doneCount = lq.missions.filter((ms) => ms.status === 'completed').length;
              return (
                <div key={lq.id} className="rounded-2xl bg-[#0F0C34]/85 border border-white/10 p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-xs text-white truncate">{lq.title}</div>
                    <span className="text-[11px] font-bold text-amber-300 tabular-nums">
                      {doneCount}/{lq.missions.length}
                    </span>
                  </div>
                  {activeM ? (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-indigo-200">
                      <span className="truncate">{activeM.title}</span>
                      <button
                        type="button"
                        disabled={completingLegacyId === activeM.id}
                        onClick={() => handleCompleteLegacy(activeM.id)}
                        className="px-3 py-1 rounded-lg bg-[#6D28D9] hover:bg-[#7C3AED] text-white font-bold shrink-0 cursor-pointer"
                      >
                        {completingLegacyId === activeM.id
                          ? '...'
                          : lang === 'ar'
                            ? 'إتمام المرحلة'
                            : 'Complete'}
                      </button>
                    </div>
                  ) : (
                    <div className="text-[11px] font-bold text-emerald-300">
                      {lang === 'ar' ? 'رحلة مكتملة 🎉' : 'Journey Completed'}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
   2. MY CHARACTER TAB (6 Visual Characters + Cosmetics Only)
============================================================================ */
export const CharacterTab: React.FC<SubViewsCommonProps> = ({ overview, lang, onUpdatedOverview }) => {
  const [savingChar, setSavingChar] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSelectChar = async (charId: string) => {
    setSavingChar(charId);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ overview: QuestOverviewPayload }>('/api/quest/character', {
        method: 'PATCH',
        body: JSON.stringify({ characterId: charId }),
      });
      onUpdatedOverview(
        res.overview,
        undefined,
        lang === 'ar' ? 'تم تغيير شخصيتك بنجاح!' : 'Character updated!'
      );
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    } finally {
      setSavingChar(null);
    }
  };

  const handleEquip = async (category: string, itemKey: string) => {
    try {
      const res = await apiRequest<{ overview: QuestOverviewPayload }>('/api/quest/shop/equip', {
        method: 'PATCH',
        body: JSON.stringify({ category, itemKey }),
      });
      onUpdatedOverview(res.overview);
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    }
  };

  const ownedItems = overview.shopItems.filter((i) => i.owned);

  return (
    <div className="space-y-6">
      <div className="rounded-2xl bg-indigo-500/15 border border-indigo-300/30 px-4 py-3 text-xs font-semibold text-indigo-100 flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-cyan-300 shrink-0" />
        <span>
          {lang === 'ar'
            ? 'اختيار شخصيتك وملحقاتها جمالي ومجاني بالكامل، ولا يؤثر بأي شكل على صعوبة الأسئلة أو مقدار XP.'
            : 'Characters and cosmetics are purely visual with zero gameplay or XP advantages.'}
        </span>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/35 text-xs text-rose-200">{errorMsg}</div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {overview.characters.map((ch) => {
          const isSelected = overview.profile.selectedCharacter === ch.id;
          return (
            <div
              key={ch.id}
              className={`rounded-3xl p-5 border flex flex-col items-center text-center transition-all ${
                isSelected
                  ? 'bg-[#231C68] border-amber-300/70 shadow-[0_12px_32px_rgba(124,58,237,0.45)]'
                  : 'bg-[#17134A]/85 border-white/15 hover:border-purple-300/40'
              }`}
            >
              <QuestCharacterAvatar
                characterId={ch.id}
                equippedOutfit={isSelected ? overview.profile.equippedOutfit : 'default'}
                equippedAccessory={isSelected ? overview.profile.equippedAccessory : 'none'}
                equippedEffect={isSelected ? overview.profile.equippedEffect : 'none'}
                size="lg"
              />
              <h3 className="font-display text-base font-extrabold text-white mt-2">
                {lang === 'ar' ? ch.nameAr : ch.nameEn}
              </h3>
              <p className="text-xs text-indigo-200 mt-1">
                {lang === 'ar' ? ch.roleAr : ch.roleEn}
              </p>
              <button
                type="button"
                disabled={isSelected || savingChar === ch.id}
                onClick={() => handleSelectChar(ch.id)}
                className={`mt-4 w-full py-2.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200 cursor-default'
                    : 'bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:brightness-110 text-white'
                }`}
              >
                {isSelected
                  ? lang === 'ar'
                    ? 'الشخصية النشطة ✓'
                    : 'Active Character'
                  : savingChar === ch.id
                    ? '...'
                    : lang === 'ar'
                      ? 'اختر الشخصية'
                      : 'Select Character'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Quick Cosmetic Equip Shelf */}
      <div className="rounded-3xl bg-[#17134A]/85 border border-purple-300/25 p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-extrabold text-white">
          <SlidersHorizontal className="w-4 h-4 text-amber-300" />
          <span>{lang === 'ar' ? 'الإضافات التجميلية المفتوحة' : 'Unlocked Cosmetics'}</span>
        </div>
        {ownedItems.length === 0 ? (
          <p className="text-xs text-indigo-200">
            {lang === 'ar'
              ? 'لسه مشتريتش إضافات تجميلية. اجمع جواهر من المهام وافتح إطلالات جديدة من متجر المكافآت!'
              : 'No cosmetic items unlocked yet. Earn Gems from missions and visit the Rewards Shop!'}
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {ownedItems.map((item) => (
              <div
                key={item.key}
                className="rounded-2xl bg-[#0F0C34]/85 border border-white/15 p-3.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-white truncate">
                    {lang === 'ar' ? item.nameAr : item.nameEn}
                  </div>
                  <div className="text-[11px] text-indigo-200 truncate">
                    {lang === 'ar' ? item.descriptionAr : item.descriptionEn}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    handleEquip(
                      item.category,
                      item.equipped ? (item.category === 'outfit' ? 'default' : 'none') : item.key
                    )
                  }
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-bold shrink-0 cursor-pointer ${
                    item.equipped
                      ? 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                      : 'bg-[#6D28D9] text-white'
                  }`}
                >
                  {item.equipped
                    ? lang === 'ar'
                      ? 'مُجهّز'
                      : 'Equipped'
                    : lang === 'ar'
                      ? 'تجهيز'
                      : 'Equip'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
   3. SKILL TREE TAB (7 Shared Evidence-Backed Learning Skills)
============================================================================ */
export const SkillTreeTab: React.FC<{ overview: QuestOverviewPayload; lang: Language }> = ({
  overview,
  lang,
}) => {
  return (
    <div className="space-y-5">
      <div className="rounded-2xl bg-[#17134A]/85 border border-purple-300/25 p-4 text-xs text-indigo-100">
        {lang === 'ar'
          ? 'شجرة المهارات دي موحدة عبر كل العوالم الـ 4 — وبتتطور فقط لما تحقق أدلة مذاكرة حقيقية (إتمام مهام أو اجتياز تحديات معرفية بنسبة 60%+).'
          : 'One unified 7-skill learning tree across all 4 worlds — grows strictly from verified completions and challenges.'}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {overview.skills.map((sk) => (
          <div
            key={sk.key}
            className="rounded-3xl bg-[#17134A]/90 border border-purple-300/25 p-5 flex flex-col justify-between gap-3"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: sk.color }}
                />
                <span className="font-display text-sm font-extrabold text-white flex-1">
                  {lang === 'ar' ? sk.nameAr : sk.nameEn}
                </span>
                <span className="font-mono text-xs font-extrabold text-amber-300 tabular-nums">
                  Lv.{sk.level}
                </span>
              </div>
              <p className="text-xs text-indigo-200 mt-2 leading-relaxed">
                {lang === 'ar' ? sk.descriptionAr : sk.descriptionEn}
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-bold text-indigo-200 tabular-nums">
                <span>
                  {sk.xpIntoLevel} / 100 XP
                </span>
                <span>
                  {sk.evidenceCount} {lang === 'ar' ? 'أدلة موثقة' : 'verified'}
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${Math.min(100, sk.xpIntoLevel)}%`, backgroundColor: sk.color }}
                />
              </div>
              {sk.lastEvidenceNote && (
                <div className="text-[11px] text-cyan-200 truncate">
                  {lang === 'ar' ? 'آخر دليل: ' : 'Latest: '}
                  {sk.lastEvidenceNote}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

/* ============================================================================
   4. REWARDS SHOP TAB (Gems-Driven Cosmetic Purchases)
============================================================================ */
export const RewardsShopTab: React.FC<SubViewsCommonProps> = ({ overview, lang, onUpdatedOverview }) => {
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [shopError, setShopError] = useState<string | null>(null);

  const handleBuy = async (itemKey: string) => {
    setShopError(null);
    setBusyKey(itemKey);
    try {
      const res = await apiRequest<{ messageAr: string; overview: QuestOverviewPayload }>('/api/quest/shop/buy', {
        method: 'POST',
        body: JSON.stringify({ itemKey }),
      });
      onUpdatedOverview(res.overview, undefined, res.messageAr);
    } catch (err) {
      setShopError(getLocalizedError(err, lang));
    } finally {
      setBusyKey(null);
    }
  };

  const handleEquip = async (category: string, itemKey: string) => {
    setShopError(null);
    setBusyKey(itemKey);
    try {
      const res = await apiRequest<{ overview: QuestOverviewPayload }>('/api/quest/shop/equip', {
        method: 'PATCH',
        body: JSON.stringify({ category, itemKey }),
      });
      onUpdatedOverview(res.overview);
    } catch (err) {
      setShopError(getLocalizedError(err, lang));
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-[#17134A]/90 border border-purple-300/25 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-extrabold text-white">
            {lang === 'ar' ? 'متجر المكافآت والإطلالات' : 'Cosmetic Rewards Shop'}
          </h2>
          <p className="text-xs text-indigo-200 mt-0.5">
            {lang === 'ar'
              ? 'اصرف الجواهر اللي جمعتها من مذاكرتك على ملابس وإكسسوارات وزينة الخريطة.'
              : 'Spend your earned Gems on outfits, accessories, visual effects, and map decorations.'}
          </p>
        </div>
        <div className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-[#0F0C34] border border-fuchsia-300/40 text-sm font-extrabold text-fuchsia-200 tabular-nums">
          <Gem className="w-4 h-4 text-fuchsia-300" />
          <span>{overview.profile.gems} Gems</span>
        </div>
      </div>

      {shopError && (
        <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-300/40 text-xs font-semibold text-amber-100">
          {shopError}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {overview.shopItems.map((item) => {
          const canAfford = overview.profile.gems >= item.costGems;
          return (
            <div
              key={item.key}
              className="rounded-3xl bg-[#17134A]/90 border border-purple-300/25 p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center mb-3 border border-white/25"
                  style={{ backgroundColor: `${item.previewColor}33` }}
                >
                  <Sparkles className="w-6 h-6" style={{ color: item.previewColor }} />
                </div>
                <div className="text-[11px] font-bold text-cyan-300 uppercase">
                  {item.category}
                </div>
                <h3 className="font-display text-sm font-extrabold text-white mt-0.5">
                  {lang === 'ar' ? item.nameAr : item.nameEn}
                </h3>
                <p className="text-xs text-indigo-200 mt-1">
                  {lang === 'ar' ? item.descriptionAr : item.descriptionEn}
                </p>
              </div>

              {item.owned ? (
                <button
                  type="button"
                  disabled={busyKey === item.key}
                  onClick={() =>
                    handleEquip(
                      item.category,
                      item.equipped ? (item.category === 'outfit' ? 'default' : 'none') : item.key
                    )
                  }
                  className={`w-full py-2.5 rounded-xl text-xs font-extrabold cursor-pointer ${
                    item.equipped
                      ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200'
                      : 'bg-[#6D28D9] hover:bg-[#7C3AED] text-white'
                  }`}
                >
                  {item.equipped
                    ? lang === 'ar'
                      ? 'مُجهّز الآن (اضغط للإزالة)'
                      : 'Equipped'
                    : lang === 'ar'
                      ? 'تجهيز'
                      : 'Equip'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyKey === item.key}
                  onClick={() => handleBuy(item.key)}
                  className={`w-full py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    canAfford
                      ? 'bg-gradient-to-r from-[#A855F7] to-[#6366F1] hover:brightness-110 text-white'
                      : 'bg-white/10 text-indigo-200 hover:bg-white/15'
                  }`}
                >
                  <Gem className="w-3.5 h-3.5 text-fuchsia-300" />
                  <span className="tabular-nums">
                    {lang === 'ar' ? `فتح مقابل ${item.costGems}` : `Unlock · ${item.costGems}`}
                  </span>
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ============================================================================
   5. ACHIEVEMENTS TAB (Real Milestone Badges)
============================================================================ */
export const AchievementsTab: React.FC<{ overview: QuestOverviewPayload; lang: Language }> = ({
  overview,
  lang,
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
    {overview.badges.map((b) => (
      <div
        key={b.code}
        className={`rounded-3xl p-5 border flex flex-col justify-between gap-3 ${
          b.earned
            ? 'bg-[#211A62] border-amber-300/50 shadow-[0_10px_28px_rgba(124,58,237,0.3)]'
            : 'bg-[#17134A]/75 border-white/10 opacity-85'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
              b.earned ? 'bg-amber-300 text-[#1E1B4B]' : 'bg-white/10 text-indigo-200'
            }`}
          >
            {b.earned ? <Award className="w-6 h-6" /> : <Lock className="w-5 h-5" />}
          </div>
          <div>
            <h3 className="font-display text-sm font-extrabold text-white">
              {lang === 'ar' ? b.titleAr : b.titleEn}
            </h3>
            <p className="text-xs text-indigo-200 mt-1">
              {lang === 'ar' ? b.descriptionAr : b.descriptionEn}
            </p>
          </div>
        </div>
        <div className="pt-2 border-t border-white/10 flex items-center justify-between text-[11px] font-bold">
          <span className={b.earned ? 'text-emerald-300' : 'text-indigo-300'}>
            {b.earned
              ? lang === 'ar'
                ? 'تم الفتح ✓'
                : 'Earned'
              : lang === 'ar'
                ? b.criteriaAr
                : b.criteriaEn}
          </span>
          <span className="text-amber-300 tabular-nums">+{b.pointsReward} XP</span>
        </div>
      </div>
    ))}
  </div>
);

/* ============================================================================
   6. MY PROGRESS TAB (Summary + Verified Activity Log)
============================================================================ */
export const ProgressTab: React.FC<{ overview: QuestOverviewPayload; lang: Language }> = ({
  overview,
  lang,
}) => (
  <div className="space-y-6">
    <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
      {[
        {
          label: lang === 'ar' ? 'المستوى الحالي' : 'Current Level',
          val: `Level ${overview.profile.level}`,
        },
        {
          label: lang === 'ar' ? 'إجمالي XP' : 'Total XP',
          val: overview.profile.totalXp.toLocaleString(),
        },
        {
          label: lang === 'ar' ? 'العوالم المفتوحة' : 'Worlds Unlocked',
          val: `${overview.summary.worldsUnlocked} / ${overview.summary.totalWorlds}`,
        },
        {
          label: lang === 'ar' ? 'المراحل المكتملة' : 'Stages Completed',
          val: `${overview.summary.completedStages} / ${overview.summary.totalStages}`,
        },
        {
          label: lang === 'ar' ? 'المهام المكتملة' : 'Missions Completed',
          val: String(overview.summary.completedMissions),
        },
      ].map((kpi) => (
        <div key={kpi.label} className="rounded-2xl bg-[#17134A]/90 border border-purple-300/25 p-4">
          <div className="text-[11px] font-semibold text-indigo-200">{kpi.label}</div>
          <div className="font-display text-xl font-extrabold text-white mt-1 tabular-nums">{kpi.val}</div>
        </div>
      ))}
    </div>

    <div className="rounded-3xl bg-[#17134A]/90 border border-purple-300/25 p-5 space-y-3">
      <h3 className="font-display text-base font-extrabold text-white">
        {lang === 'ar' ? 'سجل الإنجازات الموثق' : 'Verified Quest Activity Log'}
      </h3>
      {overview.activityLog.length === 0 ? (
        <p className="text-xs text-indigo-200">
          {lang === 'ar'
            ? 'ابدأ أول مهمة أو تحدي معرفي وهيتسجل تقدمك هنا فوراً.'
            : 'Complete a mission or Knowledge Challenge to build your verified activity log.'}
        </p>
      ) : (
        <div className="divide-y divide-white/10">
          {overview.activityLog.map((act) => (
            <div key={act.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-xs">
              <div className="min-w-0">
                <div className="font-bold text-white truncate">
                  {lang === 'ar' ? act.title_ar : act.title_en}
                </div>
                <div className="text-[11px] text-indigo-200">{act.source_reference}</div>
              </div>
              <div className="flex items-center gap-3 shrink-0 font-bold tabular-nums">
                {act.xp_delta > 0 && <span className="text-amber-300">+{act.xp_delta} XP</span>}
                {act.gems_delta !== 0 && (
                  <span className={act.gems_delta > 0 ? 'text-fuchsia-300' : 'text-rose-300'}>
                    {act.gems_delta > 0 ? `+${act.gems_delta}` : act.gems_delta} Gems
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
);
