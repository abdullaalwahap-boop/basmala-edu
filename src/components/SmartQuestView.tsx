import React, { useEffect, useState } from 'react';
import {
  Map,
  Target,
  User,
  GitBranch,
  ShoppingBag,
  Award,
  BarChart3,
  Star,
  Gem,
  Globe,
  Settings,
  Menu,
  X,
  Loader2,
  Sparkles,
  ListChecks,
  CheckCircle2,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { NotificationsBell } from './NotificationsBell';
import { SoundControlsPill } from './SoundControlsPill';
import {
  DashboardSnapshot,
  Language,
  NavSection,
  QuestBoardMissionItem,
  QuestOverviewPayload,
  SubjectItem,
} from '../types';
import { CompassRibbonHeader, QuestCharacterAvatar } from './quest/QuestArtwork';
import { QuestWorldMap } from './quest/QuestWorldMap';
import {
  AchievementsTab,
  CharacterTab,
  MissionsTab,
  ProgressTab,
  RewardsShopTab,
  SkillTreeTab,
} from './quest/QuestSubViews';
import { QuestChallengeModal } from './quest/QuestChallengeModal';

type QuestTabId = 'world' | 'missions' | 'character' | 'skills' | 'rewards' | 'achievements' | 'progress';

interface SmartQuestViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  subjects: SubjectItem[];
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenMaterial: (materialId: number, page?: number) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (msgEn: string, msgAr: string) => void;
  onOpenQuiz: (quizId: number) => void;
}

export const SmartQuestView: React.FC<SmartQuestViewProps> = ({
  lang,
  snapshot,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onOpenMaterial,
  onRefreshSnapshot,
  onBuddyEvent,
  onOpenQuiz,
}) => {
  const [activeTab, setActiveTab] = useState<QuestTabId>('world');
  const [overview, setOverview] = useState<QuestOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [activeChallenge, setActiveChallenge] = useState<QuestBoardMissionItem | null>(null);
  const [checklistMode, setChecklistMode] = useState(false);
  const [showQuickGuide, setShowQuickGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem('smartedu_quest_guide_dismissed') !== '1';
    } catch {
      return true;
    }
  });

  const dismissQuickGuide = () => {
    setShowQuickGuide(false);
    try {
      localStorage.setItem('smartedu_quest_guide_dismissed', '1');
    } catch {
      // ignore
    }
  };

  const loadOverview = async () => {
    try {
      setErrorMsg(null);
      const data = await apiRequest<QuestOverviewPayload>('/api/quest/overview');
      setOverview(data);
    } catch (err) {
      setErrorMsg(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, []);

  const handleUpdatedOverview = (
    nextOverview: QuestOverviewPayload,
    nextSnapshot?: DashboardSnapshot,
    toast?: string
  ) => {
    setOverview(nextOverview);
    if (nextSnapshot) {
      onRefreshSnapshot(nextSnapshot);
    }
    if (toast) {
      setToastMsg(toast);
      onBuddyEvent(toast, toast);
    }
  };

  const handleStartMissionFromMap = (mission: QuestBoardMissionItem) => {
    if (mission.mission_kind === 'knowledge_challenge') {
      setActiveChallenge(mission);
    } else {
      setActiveTab('missions');
    }
  };

  const navTabs: Array<{
    id: QuestTabId;
    labelAr: string;
    labelEn: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'world', labelAr: 'خريطة العالم', labelEn: 'Quest World', icon: Map },
    { id: 'missions', labelAr: 'المهام', labelEn: 'Missions', icon: Target },
    { id: 'character', labelAr: 'شخصيتي', labelEn: 'My Character', icon: User },
    { id: 'skills', labelAr: 'شجرة المهارات', labelEn: 'Skill Tree', icon: GitBranch },
    { id: 'rewards', labelAr: 'المكافآت', labelEn: 'Rewards', icon: ShoppingBag },
    { id: 'achievements', labelAr: 'الشارات', labelEn: 'Achievements', icon: Award },
    { id: 'progress', labelAr: 'تقدمي', labelEn: 'My Progress', icon: BarChart3 },
  ];

  const profile = overview?.profile;
  const xpPercent = profile
    ? Math.min(100, Math.round((profile.xpIntoLevel / Math.max(1, profile.xpNeededForNext)) * 100))
    : 0;

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-gradient-to-b from-[#0D0A2E] via-[#17124B] to-[#0E0B33] text-white">
      {/* Subtle Cosmic Starlight Nebula Atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 opacity-85"
        style={{
          backgroundImage:
            'radial-gradient(1.5px 1.5px at 14% 12%, rgba(255,255,255,0.75), transparent), radial-gradient(1.2px 1.2px at 42% 8%, rgba(196,181,253,0.7), transparent), radial-gradient(1.5px 1.5px at 74% 15%, rgba(253,224,71,0.75), transparent), radial-gradient(1px 1px at 88% 36%, rgba(103,232,249,0.75), transparent), radial-gradient(520px 320px at 50% 18%, rgba(124,58,237,0.22), transparent), radial-gradient(460px 280px at 82% 72%, rgba(56,189,248,0.14), transparent)',
        }}
      />

      <div className="relative z-10 max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-5">
        {/* TOP QUEST HEADER BAR (Matching reference image_1c3e6246.png) */}
        <header className="flex flex-wrap items-center justify-between gap-4">
          {/* Start: Character Portrait + Level + XP Bar + Gems */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 rounded-xl bg-white/10 border border-white/20 text-white cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('character')}
              className="relative shrink-0 cursor-pointer group"
              title={lang === 'ar' ? 'تغيير الشخصية' : 'Change Character'}
            >
              <QuestCharacterAvatar
                characterId={profile?.selectedCharacter || 'explorer'}
                equippedOutfit={profile?.equippedOutfit || 'default'}
                equippedAccessory={profile?.equippedAccessory || 'none'}
                size="sm"
                className="group-hover:scale-105 transition-transform"
              />
              <span className="absolute -bottom-1 -end-1 w-5 h-5 rounded-full bg-amber-400 text-[#1E1B4B] flex items-center justify-center shadow">
                <Star className="w-3 h-3 fill-current" />
              </span>
            </button>

            <div className="space-y-1">
              <div className="flex items-center gap-3 text-xs font-extrabold tabular-nums">
                <span className="text-white">{lang === 'ar' ? 'المستوى' : 'Level'} {profile?.level || 1}</span>
                <span className="inline-flex items-center gap-1 text-fuchsia-300">
                  <Gem className="w-3.5 h-3.5" />
                  {profile?.gems ?? 0}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="w-28 sm:w-36 h-2.5 rounded-full bg-white/15 border border-white/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] via-[#A855F7] to-[#38BDF8] transition-all duration-300"
                    style={{ width: `${xpPercent}%` }}
                  />
                </div>
                <span className="text-[11px] font-bold text-indigo-200 tabular-nums">
                  {profile ? `${profile.xpIntoLevel}/${profile.xpNeededForNext} XP` : '0/150 XP'}
                </span>
              </div>
            </div>
          </div>

          {/* Center: Compass Emblem + Ribbon Banner */}
          <div className="order-3 lg:order-2 w-full lg:w-auto flex justify-center">
            <CompassRibbonHeader
              title={lang === 'ar' ? 'المغامرة الذكية' : 'Smart Quest'}
              subtitle={lang === 'ar' ? 'مغامرتك في عالم المعرفة!' : 'Your Adventure in the World of Knowledge!'}
            />
          </div>

          {/* End: Language, Notifications, Profile/Settings */}
          <div className="order-2 lg:order-3 flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-cyan-300" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>

            <NotificationsBell
              lang={lang}
              snapshot={snapshot}
              onRefreshSnapshot={onRefreshSnapshot}
              variant="pill"
            />

            <SoundControlsPill lang={lang} />

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 flex items-center justify-center text-white cursor-pointer"
              aria-label={lang === 'ar' ? 'الإعدادات' : 'Settings'}
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {showQuickGuide && (
          <div className="rounded-2xl bg-violet-500/15 border border-violet-300/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-indigo-100">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="w-4 h-4 text-cyan-300 shrink-0" />
              <span>
                {lang === 'ar'
                  ? 'ابدأ من هنا: نفّذ المهام اليومية أو افتح خريطة العالم لإكمال التحديات، اكسب XP وجواهر، وافتح العوالم والشارات الجديدة!'
                  : 'Quick Guide: Complete Missions or World Map stages to earn XP & Gems, upgrade skills, and unlock new worlds.'}
              </span>
            </div>
            <button
              type="button"
              onClick={dismissQuickGuide}
              className="text-indigo-200 hover:text-white shrink-0 cursor-pointer"
              aria-label="Dismiss guide"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Smart Quest Internal Section Tabs (Clean, single-line, zero clutter in main sidebar) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <nav className="flex items-center gap-1.5 overflow-x-auto lg:flex-wrap lg:overflow-visible pb-1">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id && !checklistMode;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setChecklistMode(false);
                    setActiveTab(tab.id);
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow-[0_6px_20px_rgba(124,58,237,0.45)] border border-white/30'
                      : 'bg-white/8 hover:bg-white/14 text-indigo-100 border border-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{lang === 'ar' ? tab.labelAr : tab.labelEn}</span>
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setChecklistMode((v) => !v)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border transition-all cursor-pointer ${
              checklistMode
                ? 'bg-cyan-500/30 border-cyan-300 text-cyan-100 shadow-sm'
                : 'bg-white/8 hover:bg-white/14 text-cyan-200 border-cyan-400/30'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'ar' ? 'قائمة إنجاز الفصول السريعة' : 'Fast Checklist Mode'}</span>
          </button>
        </div>

        {/* Toast / Error Banners */}
        {toastMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-xs font-bold text-emerald-100 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
              {toastMsg}
            </span>
            <button type="button" onClick={() => setToastMsg(null)} className="text-emerald-200 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs font-bold text-rose-100 flex items-center justify-between gap-2">
            <span>{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="text-rose-200 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Active View Content */}
        {loading || !overview ? (
          <div className="rounded-3xl bg-[#17134A]/80 border border-white/15 py-24 flex flex-col items-center justify-center gap-3 text-sm text-indigo-200">
            <Loader2 className="w-7 h-7 animate-spin text-amber-300" />
            <span>{lang === 'ar' ? 'جاري تحميل عالم المغامرة الذكية...' : 'Loading Smart Quest World...'}</span>
          </div>
        ) : checklistMode ? (
          <div className="rounded-3xl bg-[#17134A]/90 border border-cyan-300/25 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-extrabold text-white flex items-center gap-2">
                  <ListChecks className="w-5 h-5 text-cyan-300" />
                  <span>{lang === 'ar' ? 'قائمة الإنجاز السريعة للفصول والمهام' : 'Fast Chapter & Mission Checklist'}</span>
                </h2>
                <p className="text-xs text-indigo-200/80 mt-0.5">
                  {lang === 'ar'
                    ? 'انجز مهامك مباشرة أو افتح التحدي الفوري لأي وحدة بدون تنقل طويل.'
                    : 'Track and jump straight into any quest mission without navigating the full map.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChecklistMode(false)}
                className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
              >
                {lang === 'ar' ? 'الرجوع للخريطة' : 'Back to Map'}
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {overview.missions.map((m) => {
                const isDone = m.status === 'completed';
                return (
                  <div
                    key={m.id}
                    className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${
                      isDone ? 'bg-emerald-500/15 border-emerald-400/35' : 'bg-[#100C2E]/90 border-white/15'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <CheckCircle2
                        className={`w-4 h-4 shrink-0 mt-0.5 ${isDone ? 'text-emerald-300' : 'text-indigo-400/50'}`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-extrabold text-white truncate">
                          {m.title}
                        </div>
                        <div className="text-[11px] text-indigo-200/80 mt-0.5">
                          +{m.xp_reward} XP · +{m.gems_reward} 💎
                        </div>
                      </div>
                    </div>
                    {!isDone && (
                      <button
                        type="button"
                        onClick={() => handleStartMissionFromMap(m)}
                        className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] text-xs font-extrabold text-white shrink-0 cursor-pointer"
                      >
                        {lang === 'ar' ? 'ابدأ' : 'Start'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'world' && (
              <QuestWorldMap
                overview={overview}
                lang={lang}
                onStartMission={handleStartMissionFromMap}
                onOpenTab={(t) => setActiveTab(t)}
              />
            )}

            {activeTab === 'missions' && (
              <MissionsTab
                overview={overview}
                lang={lang}
                onUpdatedOverview={handleUpdatedOverview}
                onStartChallenge={(m) => setActiveChallenge(m)}
                onNavigateSection={onNavigate}
                onOpenMaterial={onOpenMaterial}
                onOpenQuiz={onOpenQuiz}
              />
            )}

            {activeTab === 'character' && (
              <CharacterTab overview={overview} lang={lang} onUpdatedOverview={handleUpdatedOverview} />
            )}

            {activeTab === 'skills' && <SkillTreeTab overview={overview} lang={lang} />}

            {activeTab === 'rewards' && (
              <RewardsShopTab overview={overview} lang={lang} onUpdatedOverview={handleUpdatedOverview} />
            )}

            {activeTab === 'achievements' && <AchievementsTab overview={overview} lang={lang} />}

            {activeTab === 'progress' && <ProgressTab overview={overview} lang={lang} />}
          </>
        )}
      </div>

      {/* Focused Knowledge Challenge Runner Modal */}
      {activeChallenge && (
        <QuestChallengeModal
          mission={activeChallenge}
          lang={lang}
          onClose={() => setActiveChallenge(null)}
          onCompleted={(nextOv, nextSnap, msg) => {
            handleUpdatedOverview(nextOv, nextSnap, msg);
          }}
          onOpenMaterial={onOpenMaterial}
        />
      )}
    </div>
  );
};
