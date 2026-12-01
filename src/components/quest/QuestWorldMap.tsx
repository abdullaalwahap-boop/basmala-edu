import React, { useState } from 'react';
import {
  Check,
  Lock,
  Star,
  Gem,
  Trophy,
  BarChart3,
  Target,
  BookOpen,
  Gift,
  HelpCircle,
  X,
  ArrowRight,
  ArrowLeft,
  Sparkles,
} from 'lucide-react';
import { Language, QuestBoardMissionItem, QuestOverviewPayload, QuestWorldItem } from '../../types';
import { QuestCharacterAvatar, ScholarBotCompanion, WorldIslandSvg } from './QuestArtwork';

interface QuestWorldMapProps {
  overview: QuestOverviewPayload;
  lang: Language;
  onStartMission: (mission: QuestBoardMissionItem) => void;
  onOpenTab: (tab: 'missions' | 'character' | 'skills' | 'rewards' | 'achievements' | 'progress') => void;
}

export const QuestWorldMap: React.FC<QuestWorldMapProps> = ({
  overview,
  lang,
  onStartMission,
  onOpenTab,
}) => {
  const isRtl = lang === 'ar';
  const DirArrow = isRtl ? ArrowLeft : ArrowRight;
  const [selectedWorld, setSelectedWorld] = useState<QuestWorldItem | null>(null);
  const [showWhy, setShowWhy] = useState(false);

  const { profile, worlds, nextMission, nextRewardPreview, summary } = overview;
  const currentChar = overview.characters.find((c) => c.id === profile.selectedCharacter) || overview.characters[0];

  const hasLanterns = profile.equippedDecoration === 'dec_lanterns';
  const hasGoldenCompassDeco = profile.equippedDecoration === 'dec_golden_compass';

  // Vertical staggered offsets matching reference image_1c3e6246.png
  const staggerClasses = [
    'lg:translate-y-0',
    'lg:translate-y-5',
    'lg:translate-y-2',
    'lg:-translate-y-3',
  ];

  return (
    <div className="space-y-5">
      {/* Main Interactive 4-World Sky Canvas */}
      <div className="relative rounded-3xl border border-purple-300/20 bg-gradient-to-b from-[#17144D]/75 via-[#221A63]/65 to-[#140F3D]/85 backdrop-blur-md p-4 sm:p-6 overflow-hidden shadow-[0_20px_60px_rgba(8,6,31,0.6)]">
        {/* Optional Map Decorations unlocked from Rewards Shop */}
        {hasLanterns && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-8 top-3 flex justify-between opacity-75">
            <span className="w-3 h-4 rounded-sm bg-amber-300/90 shadow-[0_0_14px_rgba(253,224,71,0.9)]" />
            <span className="w-2.5 h-3.5 rounded-sm bg-amber-200/80 shadow-[0_0_12px_rgba(253,224,71,0.8)] mt-4" />
            <span className="w-3 h-4 rounded-sm bg-amber-300/90 shadow-[0_0_14px_rgba(253,224,71,0.9)] mt-1" />
          </div>
        )}
        {hasGoldenCompassDeco && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-4 end-6 w-12 h-12 rounded-full border border-amber-300/35 flex items-center justify-center text-amber-300/60"
          >
            <Sparkles className="w-5 h-5" />
          </div>
        )}

        {/* Golden Dotted Connection Arc behind Islands (Desktop) */}
        <svg
          viewBox="0 0 1000 180"
          className="pointer-events-none hidden lg:block absolute inset-x-[16%] top-[34%] w-[68%] h-40 z-0 opacity-75"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M 40 70 Q 220 125 360 95 T 660 85 T 960 55"
            stroke="#FDE047"
            strokeWidth="3"
            strokeDasharray="6 8"
            strokeLinecap="round"
          />
        </svg>

        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
          {/* Left Foreground: Selected Character + Scholar Bot Companion */}
          <div className="lg:col-span-3 flex flex-col items-center lg:items-start justify-end order-2 lg:order-1 pt-2">
            <div className="relative flex items-end justify-center gap-1">
              <button
                type="button"
                onClick={() => onOpenTab('character')}
                className="group relative cursor-pointer focus:outline-none"
                title={lang === 'ar' ? 'تخصيص الشخصية' : 'Customize Character'}
              >
                <QuestCharacterAvatar
                  characterId={profile.selectedCharacter}
                  equippedOutfit={profile.equippedOutfit}
                  equippedAccessory={profile.equippedAccessory}
                  equippedEffect={profile.equippedEffect}
                  size="xl"
                  className="drop-shadow-[0_14px_24px_rgba(10,6,34,0.7)] group-hover:scale-[1.03] transition-transform"
                />
              </button>
              <ScholarBotCompanion className="-ms-5 mb-2 drop-shadow-[0_10px_18px_rgba(14,165,233,0.4)]" />
            </div>

            <div className="mt-2 w-full max-w-[230px] rounded-2xl bg-[#110D38]/85 border border-indigo-300/25 px-3.5 py-2.5 text-center lg:text-start">
              <div className="text-xs font-extrabold text-amber-300">
                {lang === 'ar' ? currentChar.nameAr : currentChar.nameEn}
              </div>
              <div className="text-[11px] text-indigo-100/90 mt-0.5 leading-snug">
                {lang === 'ar'
                  ? `جاهز تكمل رحلتك في ${worlds.find((w) => w.id === profile.currentWorldId)?.titleAr || 'عالم التعلّم'}؟`
                  : `Ready to advance in ${worlds.find((w) => w.id === profile.currentWorldId)?.titleEn || 'Quest World'}?`}
              </div>
            </div>
          </div>

          {/* Right/Center: 4 Progressive Floating World Islands */}
          <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center order-1 lg:order-2 pb-2">
            {worlds.map((world, idx) => {
              const isCompleted = world.status === 'completed';
              const isLocked = world.status === 'locked';
              const isCurrent = world.id === profile.currentWorldId;

              return (
                <button
                  key={world.id}
                  type="button"
                  onClick={() => setSelectedWorld(world)}
                  className={`group relative flex flex-col items-center text-center transition-all duration-300 cursor-pointer focus:outline-none ${staggerClasses[idx] || ''}`}
                >
                  {/* Floating Island Artwork */}
                  <div
                    className={`relative w-full rounded-2xl p-1 transition-transform duration-300 group-hover:-translate-y-1.5 ${
                      isCurrent ? 'drop-shadow-[0_0_24px_rgba(139,92,246,0.45)]' : ''
                    }`}
                  >
                    <WorldIslandSvg worldId={world.id} locked={isLocked} />

                    {/* Status Medallion centered at island base */}
                    <div className="absolute left-1/2 -translate-x-1/2 bottom-2">
                      {isCompleted ? (
                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 border-2 border-white/80 text-white flex items-center justify-center shadow-lg">
                          <Check className="w-4 h-4 stroke-[3]" />
                        </div>
                      ) : isLocked ? (
                        <div className="w-9 h-9 rounded-full bg-[#1E1B4B]/95 border border-indigo-300/40 text-indigo-200 flex items-center justify-center shadow-lg">
                          <Lock className="w-4 h-4" />
                        </div>
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-amber-300 to-amber-500 border-2 border-white/85 text-[#1E1B4B] flex items-center justify-center shadow-[0_0_18px_rgba(251,191,36,0.75)]">
                          <Star className="w-4 h-4 fill-current" />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* World Plaque */}
                  <div
                    className={`mt-1 w-full rounded-2xl px-3 py-2.5 border backdrop-blur-md transition-colors ${
                      isLocked
                        ? 'bg-[#120F34]/85 border-white/15 group-hover:border-indigo-300/40'
                        : isCurrent
                          ? 'bg-[#211A62]/95 border-amber-300/50 shadow-[0_8px_24px_rgba(124,58,237,0.35)]'
                          : 'bg-[#17134A]/90 border-purple-300/30 group-hover:border-purple-200/60'
                    }`}
                  >
                    <div className="font-display text-sm font-extrabold text-white leading-tight">
                      {lang === 'ar' ? world.titleAr : world.titleEn}
                    </div>
                    <div className="text-[11px] font-semibold text-indigo-200 mt-0.5">
                      {lang === 'ar' ? world.subtitleAr : world.subtitleEn}
                    </div>

                    <div className="mt-2 pt-1.5 border-t border-white/10 flex items-center justify-center gap-1.5 text-xs font-extrabold tabular-nums">
                      {isLocked ? (
                        <span className="text-[11px] text-indigo-200/90 leading-snug">
                          {lang === 'ar' ? world.unlockRequirementAr : world.unlockRequirementEn}
                        </span>
                      ) : (
                        <>
                          <Star className="w-3.5 h-3.5 text-amber-300 fill-amber-300 shrink-0" />
                          <span className="text-amber-200">
                            {world.completedStages} / {world.totalStages}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom 3 Floating Glass Cards (Matching Reference image_1c3e6246.png) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1: Current Mission */}
        <div className="rounded-3xl bg-gradient-to-br from-[#231B66]/90 to-[#151142]/95 border border-purple-300/25 p-5 shadow-[0_14px_34px_rgba(8,6,31,0.5)] flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                <Target className="w-4 h-4 text-cyan-300 shrink-0" />
                <span>{lang === 'ar' ? 'المهمة الحالية' : 'Current Mission'}</span>
              </div>
              {nextMission && (
                <button
                  type="button"
                  onClick={() => setShowWhy((v) => !v)}
                  className="text-[11px] font-bold text-indigo-200 hover:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>{lang === 'ar' ? 'ليه المهمة دي؟' : 'Why this?'}</span>
                </button>
              )}
            </div>

            {nextMission ? (
              <div className="mt-3 flex items-start gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-amber-400/25 to-purple-500/30 border border-amber-300/40 flex items-center justify-center shrink-0">
                  <BookOpen className="w-6 h-6 text-amber-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="font-display text-sm font-extrabold text-white leading-snug line-clamp-2">
                    {nextMission.title}
                  </div>
                  <p className="text-xs text-indigo-200 mt-1 line-clamp-2">
                    {showWhy ? nextMission.why_suggested : nextMission.description}
                  </p>
                  <div className="mt-1.5 text-[11px] font-bold text-amber-200 tabular-nums">
                    +{nextMission.xp_reward} XP · +{nextMission.gems_reward} {lang === 'ar' ? 'جواهر' : 'Gems'} · {nextMission.source_label}
                  </div>
                </div>
              </div>
            ) : (
              <div className="mt-3 text-xs text-indigo-200">
                {lang === 'ar'
                  ? 'أتممت المهام المتاحة! أنشئ تحدي معرفي موثق من ملفاتك في قسم المهام.'
                  : 'All active missions complete! Generate a verified Knowledge Challenge from Missions.'}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => (nextMission ? onStartMission(nextMission) : onOpenTab('missions'))}
            className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] hover:brightness-110 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-[0_6px_20px_rgba(124,58,237,0.45)] cursor-pointer"
          >
            <span>{nextMission ? (lang === 'ar' ? 'ابدأ المهمة' : 'Start Mission') : lang === 'ar' ? 'استكشف المهام' : 'Explore Missions'}</span>
            <DirArrow className="w-4 h-4" />
          </button>
        </div>

        {/* Card 2: Next Rewards */}
        <div className="rounded-3xl bg-gradient-to-br from-[#231B66]/90 to-[#151142]/95 border border-purple-300/25 p-5 shadow-[0_14px_34px_rgba(8,6,31,0.5)] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-extrabold text-white">
              <Trophy className="w-4 h-4 text-amber-300 shrink-0" />
              <span>{lang === 'ar' ? 'مكافآتك القادمة' : 'Next Rewards'}</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab('rewards')}
              className="text-[11px] font-bold text-cyan-300 hover:underline cursor-pointer"
            >
              {lang === 'ar' ? 'متجر الجواهر' : 'Rewards Shop'}
            </button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 font-display text-2xl font-extrabold text-white tabular-nums">
                <Gem className="w-6 h-6 text-fuchsia-300" />
                <span>+{nextRewardPreview.gemsReward}</span>
                <span className="text-sm font-bold text-amber-300">· +{nextRewardPreview.xpReward} XP</span>
              </div>
              <p className="text-xs text-indigo-200 mt-1">
                {lang === 'ar'
                  ? `عند إتمام مرحلة "${nextRewardPreview.stageTitleAr}"`
                  : `Upon clearing "${nextRewardPreview.stageTitleEn}"`}
              </p>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-fuchsia-500/25 to-indigo-500/35 border border-fuchsia-300/35 flex items-center justify-center shrink-0">
              <Gift className="w-6 h-6 text-amber-300" />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-200 tabular-nums">
              <span>{lang === 'ar' ? 'تقدم المرحلة' : 'Stage Progress'}</span>
              <span>{nextRewardPreview.progressPercent}%</span>
            </div>
            <div className="h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#E879F9] transition-all duration-300"
                style={{ width: `${nextRewardPreview.progressPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* Card 3: Progress Summary */}
        <div className="rounded-3xl bg-gradient-to-br from-[#231B66]/90 to-[#151142]/95 border border-purple-300/25 p-5 shadow-[0_14px_34px_rgba(8,6,31,0.5)] flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-extrabold text-white">
              <BarChart3 className="w-4 h-4 text-indigo-300 shrink-0" />
              <span>{lang === 'ar' ? 'ملخص تقدمك' : 'Your Progress'}</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenTab('progress')}
              className="text-[11px] font-bold text-indigo-200 hover:text-white cursor-pointer"
            >
              {lang === 'ar' ? 'التفاصيل' : 'Details'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1 text-center">
            <button
              type="button"
              onClick={() => onOpenTab('progress')}
              className="rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 p-3 transition-colors cursor-pointer"
            >
              <Trophy className="w-5 h-5 text-amber-300 mx-auto mb-1" />
              <div className="font-display text-sm font-extrabold text-white tabular-nums">
                {lang === 'ar' ? 'المستوى' : 'Level'} {profile.level}
              </div>
              <div className="text-[11px] text-indigo-200">{lang === 'ar' ? 'مستواك' : 'Level'}</div>
            </button>

            <button
              type="button"
              onClick={() => onOpenTab('achievements')}
              className="rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 p-3 transition-colors cursor-pointer"
            >
              <Sparkles className="w-5 h-5 text-fuchsia-300 mx-auto mb-1" />
              <div className="font-display text-sm font-extrabold text-white tabular-nums">
                {summary.earnedBadges}
              </div>
              <div className="text-[11px] text-indigo-200">{lang === 'ar' ? 'شارات' : 'Badges'}</div>
            </button>

            <button
              type="button"
              onClick={() => onOpenTab('skills')}
              className="rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 p-3 transition-colors cursor-pointer"
            >
              <Star className="w-5 h-5 text-amber-300 fill-amber-300 mx-auto mb-1" />
              <div className="font-display text-sm font-extrabold text-white tabular-nums">
                {summary.completedStages}/{summary.totalStages}
              </div>
              <div className="text-[11px] text-indigo-200">{lang === 'ar' ? 'مراحل مكتملة' : 'Stages'}</div>
            </button>
          </div>
        </div>
      </div>

      {/* Selected World Stage Trail Modal */}
      {selectedWorld && (
        <div className="fixed inset-0 z-50 bg-[#08061F]/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-3xl bg-[#161243] border border-purple-300/30 text-white shadow-2xl overflow-hidden">
            <div className="px-6 py-4 bg-gradient-to-r from-[#312E81] to-[#4C1D95] border-b border-white/15 flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-extrabold">
                  {lang === 'ar' ? selectedWorld.titleAr : selectedWorld.titleEn}
                </h3>
                <p className="text-xs text-indigo-200 mt-0.5">
                  {lang === 'ar' ? selectedWorld.descriptionAr : selectedWorld.descriptionEn}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWorld(null)}
                className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer shrink-0"
                aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-3 max-h-[75vh] overflow-y-auto">
              {selectedWorld.status === 'locked' && (
                <div className="p-3.5 rounded-2xl bg-amber-500/15 border border-amber-400/35 text-xs font-semibold text-amber-200 flex items-center gap-2.5">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>
                    {lang === 'ar' ? selectedWorld.unlockRequirementAr : selectedWorld.unlockRequirementEn}
                  </span>
                </div>
              )}

              {selectedWorld.stages.map((st) => {
                const isDone = st.status === 'completed';
                const isAvail = st.status === 'available';
                return (
                  <div
                    key={st.stageId}
                    className={`rounded-2xl p-4 border transition-colors ${
                      isDone
                        ? 'bg-emerald-500/10 border-emerald-400/35'
                        : isAvail
                          ? 'bg-[#231D63] border-amber-300/50'
                          : 'bg-white/5 border-white/10 opacity-80'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-xs font-extrabold tabular-nums ${
                            isDone
                              ? 'bg-emerald-500 text-white'
                              : isAvail
                                ? 'bg-amber-300 text-[#1E1B4B]'
                                : 'bg-white/10 text-indigo-200'
                          }`}
                        >
                          {isDone ? <Check className="w-4 h-4" /> : isAvail ? st.order : <Lock className="w-3.5 h-3.5" />}
                        </div>
                        <div>
                          <div className="font-display text-sm font-extrabold text-white">
                            {lang === 'ar' ? st.titleAr : st.titleEn}
                          </div>
                          <p className="text-xs text-indigo-200 mt-0.5">
                            {lang === 'ar' ? st.descriptionAr : st.descriptionEn}
                          </p>
                          <div className="mt-2 text-[11px] font-semibold text-amber-200 tabular-nums">
                            +{st.rewardXp} XP · +{st.rewardGems} {lang === 'ar' ? 'جواهر' : 'Gems'} ·{' '}
                            {lang === 'ar' ? st.unlockHintAr : st.unlockHintEn}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedWorld(null);
                    onOpenTab('missions');
                  }}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#4F46E5] text-xs font-extrabold cursor-pointer"
                >
                  {lang === 'ar' ? 'اذهب للمهام لإكمال المراحل' : 'Go to Missions'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
