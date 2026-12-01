import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Feather,
  Gem,
  Gift,
  Globe,
  Loader2,
  Mail,
  Menu,
  Plus,
  Settings,
  Smile,
  Sparkles,
  Sprout,
  Star,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { NotificationsBell } from './NotificationsBell';
import { SoundControlsPill } from './SoundControlsPill';
import { playSfx } from '../utils/soundEngine';
import {
  DashboardSnapshot,
  Language,
  MindActivityCompletionItem,
  MindFeatureView,
  MindMoodDefItem,
  MindMoodEntryItem,
  MindMoodKey,
  MindSpaceOverviewPayload,
  MindSpacePreferencesItem,
  NavSection,
  SubjectItem,
  TaskItem,
} from '../types';
import {
  CosmosHeadphonesIcon,
  CozyCosmicLoungeSvg,
  GlowingTrophyIcon,
  HeartJournalIcon,
  MindLotusEmblem,
  RelaxTeacupIcon,
  TerrariumTreeSvg,
  ZenStonesIcon,
} from './mind-space/MindSpaceArtwork';
import { FocusModeRunner } from './mind-space/FocusModeRunner';
import { RelaxBreatheFeature } from './mind-space/RelaxBreatheFeature';
import { BrainBreakGames } from './mind-space/BrainBreakGames';
import {
  CalmCornerFeature,
  DailyMotivationFeature,
  MoodCheckInFeature,
  MyJournalFeature,
} from './mind-space/MindSpaceSubFeatures';
import { LivingGardenPanel } from './creative/LivingGardenPanel';
import { FutureLettersPanel } from './creative/FutureLettersPanel';
import { WorryShredderPanel } from './creative/WorryShredderPanel';

interface MindSpaceViewProps {
  lang: Language;
  snapshot?: DashboardSnapshot;
  currentMindState: string;
  todayTasks: TaskItem[];
  subjects?: SubjectItem[];
  initialFocusSessionId?: number | null;
  onClearInitialFocus?: () => void;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onOpenMaterial?: (materialId: number) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (msgEn: string, msgAr: string) => void;
}

export const MindSpaceView: React.FC<MindSpaceViewProps> = ({
  lang,
  snapshot,
  currentMindState,
  todayTasks,
  subjects,
  initialFocusSessionId,
  onClearInitialFocus,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onOpenMaterial,
  onRefreshSnapshot,
  onBuddyEvent,
}) => {
  const isAr = lang === 'ar';
  const DirArrow = isAr ? ArrowLeft : ArrowRight;
  const BackArrow = isAr ? ArrowRight : ArrowLeft;

  const [showFocusMode, setShowFocusMode] = useState<boolean>(Boolean(initialFocusSessionId));
  const [activeFeature, setActiveFeature] = useState<MindFeatureView>('home');
  const [overview, setOverview] = useState<MindSpaceOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savingMoodKey, setSavingMoodKey] = useState<MindMoodKey | null>(null);
  const [showAllActivities, setShowAllActivities] = useState(false);

  useEffect(() => {
    if (initialFocusSessionId) {
      setShowFocusMode(true);
    } else {
      setShowFocusMode(false);
    }
  }, [initialFocusSessionId]);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiRequest<MindSpaceOverviewPayload>('/api/mind-space-hub/overview');
      setOverview(data);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    if (!showFocusMode) {
      void loadOverview();
    }
  }, [showFocusMode, loadOverview]);

  const handleQuickMoodSelect = async (moodKey: MindMoodKey) => {
    setSavingMoodKey(moodKey);
    setError(null);
    try {
      const res = await apiRequest<{
        entry: MindMoodEntryItem;
        suggestion: MindMoodDefItem;
        history: MindMoodEntryItem[];
        recentActivities: MindActivityCompletionItem[];
        completedThisWeek: number;
      }>('/api/mind-space-hub/mood', {
        method: 'POST',
        body: JSON.stringify({ moodKey }),
      });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              mood: {
                latest: res.entry,
                suggestion: res.suggestion,
                history: res.history,
              },
              recentActivities: res.recentActivities,
              weeklyGoal: {
                ...prev.weeklyGoal,
                completedThisWeek: res.completedThisWeek,
              },
            }
          : prev
      );
      playSfx('success');
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setSavingMoodKey(null);
    }
  };

  const handleCompleteActivity = async (payload: {
    featureType: 'breathe' | 'brain_break' | 'motivation' | 'calm' | 'mood';
    activityKey: string;
    titleAr: string;
    titleEn: string;
    durationSeconds: number;
  }) => {
    const res = await apiRequest<{
      recentActivities: MindActivityCompletionItem[];
      completedThisWeek: number;
    }>('/api/mind-space-hub/activities/complete', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setOverview((prev) =>
      prev
        ? {
            ...prev,
            recentActivities: res.recentActivities,
            weeklyGoal: {
              ...prev.weeklyGoal,
              completedThisWeek: res.completedThisWeek,
            },
          }
        : prev
    );
  };

  // Preserve Focus Mode separately when launched from AI Assistant
  if (showFocusMode) {
    return (
      <FocusModeRunner
        lang={lang}
        currentMindState={currentMindState}
        todayTasks={todayTasks}
        subjects={subjects}
        initialFocusSessionId={initialFocusSessionId}
        onClearInitialFocus={onClearInitialFocus}
        onBackToMindSpace={() => {
          onClearInitialFocus?.();
          setShowFocusMode(false);
        }}
        onToggleLang={onToggleLang}
        onOpenMobileMenu={onOpenMobileMenu}
        onNavigate={onNavigate}
        onOpenMaterial={onOpenMaterial}
        onRefreshSnapshot={onRefreshSnapshot}
        onBuddyEvent={onBuddyEvent}
      />
    );
  }

  const profileBar = overview?.profileBar;
  const xpPct = profileBar
    ? Math.min(100, Math.round((profileBar.xpIntoLevel / Math.max(1, profileBar.xpNeededForNext)) * 100))
    : 45;
  const weeklyDone = overview?.weeklyGoal?.completedThisWeek || 0;
  const weeklyTarget = overview?.weeklyGoal?.target || 3;
  const weeklyPct = Math.min(100, Math.round((weeklyDone / Math.max(1, weeklyTarget)) * 100));

  const featureTitles: Record<MindFeatureView, { ar: string; en: string }> = {
    home: { ar: 'مساحة التركيز', en: 'Mind Space' },
    mood: { ar: 'حاسس بإيه النهارده؟', en: 'Mood Check-in' },
    breathe: { ar: 'اهدى وخد نفس', en: 'Relax & Breathe' },
    brain_break: { ar: 'استراحة للعقل', en: 'Brain Break' },
    journal: { ar: 'يومياتي', en: 'My Journal' },
    motivation: { ar: 'تحفيز اليوم', en: 'Daily Motivation' },
    calm: { ar: 'ركن الهدوء', en: 'Calm Corner' },
    garden: { ar: 'حديقة التركيز الحيّة + درع السلسلة', en: 'Living Study Garden & Streak Shield' },
    letters: { ar: 'رسائل من مستقبلك لنفسك', en: 'Time-Capsule Letters' },
    destress: { ar: 'مفرمة القلق وتفتيت الضغط', en: 'Cosmic Worry Dissolver & 3-Step Breaker' },
  };

  const latestMoodDef = overview?.mood?.suggestion || null;
  const recentToShow = showAllActivities
    ? overview?.recentActivities || []
    : (overview?.recentActivities || []).slice(0, 3);

  return (
    <div
      className="min-h-screen w-full text-white relative overflow-x-hidden flex flex-col justify-between"
      style={{
        background:
          'radial-gradient(960px 440px at 78% 12%, rgba(139, 92, 246, 0.28), transparent), radial-gradient(620px 360px at 14% 86%, rgba(56, 189, 248, 0.14), transparent), linear-gradient(155deg, #0D0A2B 0%, #1C134C 50%, #100B34 100%)',
      }}
    >
      {/* Subtle Cosmic Starlight Field */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-75"
        style={{
          backgroundImage:
            'radial-gradient(1.5px 1.5px at 12% 14%, rgba(255,255,255,0.6), transparent), radial-gradient(1.5px 1.5px at 42% 8%, rgba(196,181,253,0.7), transparent), radial-gradient(2px 2px at 84% 22%, rgba(125,211,252,0.75), transparent), radial-gradient(1.5px 1.5px at 66% 62%, rgba(253,224,71,0.5), transparent), radial-gradient(1.5px 1.5px at 26% 78%, rgba(255,255,255,0.5), transparent)',
        }}
      />

      <div className="relative z-10 max-w-[1400px] w-full mx-auto px-3.5 sm:px-6 pt-3.5 pb-6 space-y-4">
        {/* TOP COSMIC BAR MATCHING REFERENCE */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-2">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 rounded-xl bg-white/10 text-white cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('quests')}
              className="flex items-center gap-3 text-start group cursor-pointer"
            >
              <div className="relative">
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#4338CA] ring-2 ring-violet-300/70 flex items-center justify-center font-display text-base font-extrabold text-white shadow-[0_0_16px_rgba(139,92,246,0.55)]">
                  {(profileBar?.fullName || 'S').slice(0, 1).toUpperCase()}
                </div>
                <span className="absolute -bottom-1 -end-1 w-5 h-5 rounded-full bg-amber-400 text-[#1E1B4B] flex items-center justify-center shadow">
                  <Star className="w-3 h-3 fill-current" />
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-extrabold text-white group-hover:text-violet-200 transition-colors">
                    {profileBar?.fullName || '...'}
                  </span>
                  <span className="text-xs font-semibold text-indigo-200/85 tabular-nums">
                    {isAr ? `المستوى ${profileBar?.level || 1}` : `Level ${profileBar?.level || 1}`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-28 sm:w-36 h-2 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#C084FC] via-[#8B5CF6] to-[#38BDF8]"
                      style={{ width: `${xpPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-mono font-bold text-indigo-200/90 tabular-nums">
                    {profileBar?.xpIntoLevel ?? 0} / {profileBar?.xpNeededForNext ?? 150} XP
                  </span>
                </div>
              </div>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('quests')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1C1652] border border-violet-300/35 text-xs font-extrabold text-white shadow cursor-pointer"
            >
              <Gem className="w-3.5 h-3.5 text-fuchsia-300" />
              <span className="tabular-nums">{profileBar?.gems ?? 0}</span>
              <Plus className="w-3 h-3 text-indigo-200" />
            </button>

            <button
              type="button"
              onClick={onToggleLang}
              className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-semibold text-indigo-100 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isAr ? 'English' : 'العربية'}</span>
            </button>

            {snapshot && (
              <NotificationsBell
                lang={lang}
                snapshot={snapshot}
                onRefreshSnapshot={onRefreshSnapshot}
                variant="rounded"
              />
            )}

            <SoundControlsPill lang={lang} />

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 cursor-pointer"
              aria-label="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </header>

        {error && (
          <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading || !overview ? (
          <div className="py-24 flex flex-col items-center justify-center gap-3 text-indigo-200">
            <Loader2 className="w-7 h-7 animate-spin text-violet-300" />
            <span className="text-xs font-semibold">
              {isAr ? 'بنجهزلك مساحتك الهادية...' : 'Preparing your Mind Space...'}
            </span>
          </div>
        ) : activeFeature !== 'home' ? (
          /* DEDICATED SUB-FEATURE VIEW WITH CLEAR BACK BUTTON */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-white/10">
              <button
                type="button"
                onClick={() => setActiveFeature('home')}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs sm:text-sm font-extrabold text-white inline-flex items-center gap-2 cursor-pointer"
              >
                <BackArrow className="w-4 h-4" />
                <span>{isAr ? 'العودة إلى مساحة التركيز' : 'Back to Mind Space'}</span>
              </button>

              <div className="flex items-center gap-2 text-xs font-bold text-indigo-200/85">
                <MindLotusEmblem className="w-6 h-6" />
                <span>{isAr ? featureTitles[activeFeature].ar : featureTitles[activeFeature].en}</span>
              </div>
            </div>

            {activeFeature === 'mood' && (
              <MoodCheckInFeature
                lang={lang}
                moodsCatalog={overview.moodsCatalog}
                latestMood={overview.mood.latest}
                history={overview.mood.history}
                onMoodSaved={(entry, suggestion, history) =>
                  setOverview((prev) =>
                    prev ? { ...prev, mood: { latest: entry, suggestion, history } } : prev
                  )
                }
                onMoodDeleted={(history) =>
                  setOverview((prev) =>
                    prev
                      ? {
                          ...prev,
                          mood: {
                            latest: history[0] || null,
                            suggestion: history[0]
                              ? prev.moodsCatalog.find((m) => m.key === history[0].mood_key) || null
                              : null,
                            history,
                          },
                        }
                      : prev
                  )
                }
                onJumpToFeature={(f) => setActiveFeature(f)}
              />
            )}

            {activeFeature === 'breathe' && (
              <RelaxBreatheFeature lang={lang} onCompleteActivity={handleCompleteActivity} />
            )}

            {activeFeature === 'brain_break' && (
              <BrainBreakGames
                lang={lang}
                catalog={overview.brainBreakCatalog}
                onCompleteActivity={handleCompleteActivity}
              />
            )}

            {activeFeature === 'journal' && (
              <MyJournalFeature
                lang={lang}
                prompts={overview.journalPrompts}
                onJournalMutated={() => void loadOverview()}
              />
            )}

            {activeFeature === 'motivation' && (
              <DailyMotivationFeature
                lang={lang}
                initialMessage={overview.featuredMotivation}
                currentMoodKey={overview.mood.latest?.mood_key || null}
                aiConfigured={overview.aiConfigured}
                onCompleteActivity={handleCompleteActivity}
              />
            )}

            {activeFeature === 'calm' && (
              <CalmCornerFeature
                lang={lang}
                sounds={overview.ambientSounds}
                preferences={overview.preferences}
                onCompleteActivity={handleCompleteActivity}
                onPreferencesUpdated={(prefs: MindSpacePreferencesItem) =>
                  setOverview((prev) => (prev ? { ...prev, preferences: prefs } : prev))
                }
              />
            )}

            {activeFeature === 'garden' && (
              <LivingGardenPanel lang={lang} onRefreshSnapshot={onRefreshSnapshot} />
            )}

            {activeFeature === 'letters' && (
              <FutureLettersPanel lang={lang} onRefreshSnapshot={onRefreshSnapshot} />
            )}

            {activeFeature === 'destress' && (
              <WorryShredderPanel
                lang={lang}
                subjects={subjects || snapshot?.subjects || []}
                onRefreshSnapshot={onRefreshSnapshot}
              />
            )}
          </div>
        ) : (
          /* ============================================================= */
          /* MIND SPACE MAIN HOMEPAGE MATCHING VISUAL REFERENCE            */
          /* ============================================================= */
          <div className="space-y-4">
            {/* HERO BAND: Title + Cozy Lounge Illustration + Sticky Note */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              {/* Left/Start: Mind Lotus + Title + Dynamic Welcome + Mood Strip */}
              <div className="lg:col-span-6 space-y-4">
                <div className="flex items-start gap-3.5">
                  <MindLotusEmblem className="w-12 h-12 shrink-0 mt-1" />
                  <div>
                    <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
                      {isAr ? 'مساحة التركيز' : 'Mind Space'}
                    </h1>
                    <p className="text-sm sm:text-base font-bold text-cyan-200 mt-1">
                      {isAr ? overview.welcome.textAr : overview.welcome.textEn}
                    </p>
                    <p className="text-xs text-indigo-200/85 mt-0.5 max-w-md leading-relaxed">
                      {isAr ? overview.welcome.subAr : overview.welcome.subEn}
                    </p>
                  </div>
                </div>

                {/* Mood Check-in Strip Card (left half = 7 optional mood buttons) */}
                <div className="rounded-2xl bg-gradient-to-r from-[#261B66]/95 to-[#1B1552]/95 border border-violet-300/30 p-3.5 shadow-[0_12px_32px_rgba(15,12,48,0.5)]">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-full bg-amber-400/20 border border-amber-300/45 flex items-center justify-center">
                        <Smile className="w-4 h-4 text-amber-300" />
                      </div>
                      <div>
                        <div className="text-xs font-extrabold text-white">{isAr ? 'حاسس بإيه النهارده؟' : 'Mood Check-in'}</div>
                        <div className="text-[11px] text-indigo-200/80">
                          {isAr ? 'إنت حاسس بإيه النهارده؟ (اختياري)' : 'How are you feeling today? (optional)'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveFeature('mood')}
                      className="text-[11px] font-bold text-cyan-300 hover:underline cursor-pointer"
                    >
                      {isAr ? 'تفاصيل وسجل →' : 'History →'}
                    </button>
                  </div>

                  <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                    {overview.moodsCatalog.map((m) => {
                      const selected = overview.mood.latest?.mood_key === m.key;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          disabled={savingMoodKey === m.key}
                          onClick={() => handleQuickMoodSelect(m.key)}
                          className={`py-2 px-1 rounded-xl border text-center transition-all cursor-pointer ${
                            selected
                              ? 'bg-violet-600/55 border-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.3)] scale-[1.03]'
                              : 'bg-[#120E38]/85 border-white/10 hover:border-violet-300/45'
                          }`}
                        >
                          <div className="text-lg leading-none mb-1">{m.emoji}</div>
                          <div className="text-[10px] font-bold text-indigo-100 truncate">
                            {isAr ? m.labelAr : m.labelEn}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Right/End: Cozy Cosmic Illustration + Mood Feedback + Pinned Sticky Note */}
              <div className="lg:col-span-6 relative">
                <div className="relative rounded-3xl overflow-hidden border border-violet-300/20 bg-[#150F3E]/70 shadow-2xl">
                  <CozyCosmicLoungeSvg className="w-full h-[215px] sm:h-[235px] object-cover" />

                  {/* Pinned Parchment Sticky Note ('رسالتك النهاردة 💜') */}
                  <div className="sm:absolute sm:bottom-3 sm:end-3 sm:w-[225px] m-3 sm:m-0 p-3.5 rounded-2xl bg-gradient-to-br from-[#FDE68A] via-[#FCD34D] to-[#F59E0B] text-[#2E1065] shadow-[0_12px_28px_rgba(0,0,0,0.4)] border border-amber-200 rotate-1">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-extrabold">{isAr ? 'رسالتك النهاردة 💜' : "Today's Note 💜"}</span>
                      <button
                        type="button"
                        onClick={() => setActiveFeature('motivation')}
                        className="text-[10px] font-extrabold underline text-[#4C1D95] cursor-pointer"
                      >
                        {isAr ? 'تانية' : 'More'}
                      </button>
                    </div>
                    <p className="text-xs font-bold leading-snug text-[#1E1B4B]">
                      {isAr ? overview.featuredMotivation.textAr : overview.featuredMotivation.textEn}
                    </p>
                  </div>

                  {/* Mood-Responsive Suggestion Strip inside Hero Bottom-Left */}
                  {latestMoodDef && (
                    <div className="sm:absolute sm:bottom-3 sm:start-3 sm:max-w-[270px] mx-3 mb-3 sm:m-0 p-3 rounded-2xl bg-[#181249]/90 backdrop-blur border border-amber-300/35 flex items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-amber-200 flex items-center gap-1">
                          <span>{latestMoodDef.emoji}</span>
                          <span className="truncate">{isAr ? latestMoodDef.labelAr : latestMoodDef.labelEn}</span>
                        </div>
                        <p className="text-[11px] text-indigo-100/90 line-clamp-2 mt-0.5">
                          {isAr ? latestMoodDef.toneAr : latestMoodDef.toneEn}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveFeature(latestMoodDef.suggestedFeature)}
                        className="px-2.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-[11px] font-extrabold text-white shrink-0 cursor-pointer"
                      >
                        {isAr ? latestMoodDef.ctaAr : latestMoodDef.ctaEn}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* MAIN GRID: 6 FEATURE CARDS (3x2) + RIGHT ACTIVITY PANEL */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              {/* 6 Feature Cards (3x2 grid) */}
              <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {/* 1. Relax & Breathe */}
                <button
                  type="button"
                  onClick={() => setActiveFeature('breathe')}
                  className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#0E568E]/85 via-[#1C387A]/90 to-[#14205C]/95 border border-cyan-300/30 hover:border-cyan-200/70 shadow-xl transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <ZenStonesIcon className="w-16 h-16 shrink-0 group-hover:scale-105 transition-transform" />
                  <div className="flex-1 min-w-0">
                    <h2 className="font-display text-base font-extrabold text-white">{isAr ? 'اهدى وخد نفس' : 'Relax & Breathe'}</h2>
                    <p className="text-xs text-cyan-100/85 mt-0.5 leading-snug">
                      {isAr ? 'تمارين تنفس واسترخاء قصيرة' : 'Short guided breathing breaks'}
                    </p>
                    <span className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 group-hover:bg-cyan-400 group-hover:text-[#0F172A] text-xs font-extrabold text-white transition-colors">
                      <span>{isAr ? 'ابدأ الآن' : 'Start Now'}</span>
                      <DirArrow className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>

                {/* 2. Brain Break */}
                <button
                  type="button"
                  onClick={() => setActiveFeature('brain_break')}
                  className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#5B21B6]/85 via-[#432382]/90 to-[#241657]/95 border border-fuchsia-300/30 hover:border-fuchsia-200/70 shadow-xl transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <RelaxTeacupIcon className="w-16 h-16 shrink-0 group-hover:scale-105 transition-transform" />
                  <div className="flex-1 min-w-0">
                    <h2 className="font-display text-base font-extrabold text-white">{isAr ? 'استراحة للعقل' : 'Brain Break'}</h2>
                    <p className="text-xs text-fuchsia-100/85 mt-0.5 leading-snug">
                      {isAr ? 'استراحات خفيفة وألعاب ذهنية' : 'Light puzzles & fun mini-games'}
                    </p>
                    <span className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 group-hover:bg-fuchsia-400 group-hover:text-[#0F172A] text-xs font-extrabold text-white transition-colors">
                      <span>{isAr ? 'ابدأ الآن' : 'Play Now'}</span>
                      <DirArrow className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>

                {/* 3. My Journal */}
                <button
                  type="button"
                  onClick={() => setActiveFeature('journal')}
                  className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#0F766E]/80 via-[#154A7A]/90 to-[#14205C]/95 border border-teal-300/30 hover:border-teal-200/70 shadow-xl transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <HeartJournalIcon className="w-16 h-16 shrink-0 group-hover:scale-105 transition-transform" />
                  <div className="flex-1 min-w-0">
                    <h2 className="font-display text-base font-extrabold text-white">{isAr ? 'يومياتي' : 'My Journal'}</h2>
                    <p className="text-xs text-teal-100/85 mt-0.5 leading-snug">
                      {isAr ? 'مفكرة شخصية لكتابة أفكارك' : 'Your private thoughts & reflections'}
                    </p>
                    <span className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 group-hover:bg-teal-300 group-hover:text-[#0F172A] text-xs font-extrabold text-white transition-colors">
                      <span>{isAr ? 'ابدأ الآن' : 'Write Now'}</span>
                      <DirArrow className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>

                {/* 4. Daily Motivation */}
                <button
                  type="button"
                  onClick={() => setActiveFeature('motivation')}
                  className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#7E22CE]/80 via-[#4C1D95]/90 to-[#231459]/95 border border-purple-300/30 hover:border-amber-300/70 shadow-xl transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <GlowingTrophyIcon className="w-16 h-16 shrink-0 group-hover:scale-105 transition-transform" />
                  <div className="flex-1 min-w-0">
                    <h2 className="font-display text-base font-extrabold text-white">{isAr ? 'تحفيز اليوم' : 'Daily Motivation'}</h2>
                    <p className="text-xs text-purple-100/85 mt-0.5 leading-snug">
                      {isAr ? 'رسائل تشجيعية وطاقة إيجابية' : 'Warm encouragement & gentle sparks'}
                    </p>
                    <span className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 group-hover:bg-amber-300 group-hover:text-[#0F172A] text-xs font-extrabold text-white transition-colors">
                      <span>{isAr ? 'اكتشف المزيد' : 'Explore More'}</span>
                      <DirArrow className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>

                {/* 5. Calm Corner */}
                <button
                  type="button"
                  onClick={() => setActiveFeature('calm')}
                  className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#1D4ED8]/80 via-[#282B78]/90 to-[#161750]/95 border border-blue-300/30 hover:border-blue-200/70 shadow-xl transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <CosmosHeadphonesIcon className="w-16 h-16 shrink-0 group-hover:scale-105 transition-transform" />
                  <div className="flex-1 min-w-0">
                    <h2 className="font-display text-base font-extrabold text-white">{isAr ? 'ركن الهدوء' : 'Calm Corner'}</h2>
                    <p className="text-xs text-blue-100/85 mt-0.5 leading-snug">
                      {isAr ? 'أصوات طبيعية وأجواء هادئة' : 'Rain, ocean & soft ambient sounds'}
                    </p>
                    <span className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 group-hover:bg-blue-300 group-hover:text-[#0F172A] text-xs font-extrabold text-white transition-colors">
                      <span>{isAr ? 'ابدأ الآن' : 'Listen Now'}</span>
                      <DirArrow className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>

                {/* 6. Mood Check-in & Journal History */}
                <button
                  type="button"
                  onClick={() => setActiveFeature('mood')}
                  className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#4338CA]/80 via-[#312E81]/90 to-[#1B164F]/95 border border-indigo-300/30 hover:border-amber-200/70 shadow-xl transition-all cursor-pointer flex items-center justify-between gap-3"
                >
                  <div className="w-16 h-16 rounded-2xl bg-amber-400/20 border border-amber-300/35 flex items-center justify-center text-3xl shrink-0 group-hover:scale-105 transition-transform">
                    {latestMoodDef?.emoji || '😊'}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h2 className="font-display text-base font-extrabold text-white">{isAr ? 'حاسس بإيه النهارده؟' : 'Mood Check-in'}</h2>
                    <p className="text-xs text-indigo-100/85 mt-0.5 leading-snug">
                      {isAr ? 'سجل مزاجك واقتراح يناسب يومك' : 'Check in & see mood-matched ideas'}
                    </p>
                    <span className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/15 group-hover:bg-amber-300 group-hover:text-[#0F172A] text-xs font-extrabold text-white transition-colors">
                      <span>{isAr ? 'ابدأ الآن' : 'Open Check-in'}</span>
                      <DirArrow className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </button>
              </div>

              {/* Right Panel: Recent Activity + Daily Suggested Activity */}
              <div className="lg:col-span-3 flex flex-col gap-3.5">
                {/* Recent Mind Space Activity */}
                <div className="flex-1 rounded-3xl bg-[#181249]/90 border border-violet-300/25 p-4 shadow-xl flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
                      <h2 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                        <Clock className="w-4 h-4 text-indigo-200" />
                        <span>{isAr ? 'نشاطك الأخير' : 'Recent Activity'}</span>
                      </h2>
                      <span className="text-[11px] text-indigo-300/75 tabular-nums">
                        {overview.recentActivities.length}
                      </span>
                    </div>

                    <div className="space-y-2.5 mt-3">
                      {recentToShow.length === 0 ? (
                        <p className="text-xs text-indigo-200/75 py-2 leading-relaxed">
                          {isAr
                            ? 'لسه مفيش نشاط مسجل النهارده — جرب تمرين تنفس أو لعبة خفيفة!'
                            : 'No Mind Space breaks logged yet today — try a quick activity!'}
                        </p>
                      ) : (
                        recentToShow.map((act) => (
                          <div key={act.id} className="flex items-start gap-2.5 text-xs">
                            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                            <div className="min-w-0">
                              <div className="font-bold text-indigo-50 leading-snug">
                                {isAr ? act.title_ar : act.title_en}
                              </div>
                              <div className="text-[10.5px] text-indigo-300/65 tabular-nums">
                                {act.created_at.slice(0, 16)}
                              </div>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {overview.recentActivities.length > 3 && (
                    <button
                      type="button"
                      onClick={() => setShowAllActivities((s) => !s)}
                      className="text-xs font-bold text-cyan-300 hover:underline text-start cursor-pointer"
                    >
                      {showAllActivities
                        ? isAr
                          ? 'عرض أقل'
                          : 'Show less'
                        : isAr
                          ? 'عرض كل الأنشطة →'
                          : 'View all activity →'}
                    </button>
                  )}
                </div>

                {/* Dynamic Daily Suggested Activity */}
                <div className="rounded-3xl bg-gradient-to-br from-[#2C1F6D]/90 to-[#1B134C]/95 border border-cyan-300/30 p-4 shadow-xl space-y-2">
                  <div className="text-[11px] font-extrabold text-cyan-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isAr ? 'جرّب نشاط النهارده' : "Today's Suggested Activity"}</span>
                  </div>
                  <div className="text-xs font-extrabold text-white leading-snug">
                    {isAr ? overview.dailySuggestion.textAr : overview.dailySuggestion.textEn}
                  </div>
                  <p className="text-[11px] text-indigo-200/80 leading-snug">
                    {isAr ? overview.dailySuggestion.subAr : overview.dailySuggestion.subEn}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveFeature(overview.dailySuggestion.feature)}
                    className="w-full py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#38BDF8] hover:brightness-110 text-xs font-extrabold text-white cursor-pointer"
                  >
                    {isAr ? overview.dailySuggestion.ctaAr : overview.dailySuggestion.ctaEn}
                  </button>
                </div>
              </div>
            </section>

            {/* CREATIVE PSYCHOLOGICAL & STUDY SUPPORT STRIP (3 Cards) */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-1">
              <button
                type="button"
                onClick={() => setActiveFeature('garden')}
                className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#065F46]/80 via-[#0F4C5C]/90 to-[#161750]/95 border border-emerald-300/35 hover:border-emerald-200/75 shadow-xl transition-all cursor-pointer flex items-center gap-3.5"
              >
                <div className="w-14 h-14 rounded-2xl bg-emerald-400/20 border border-emerald-300/40 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Sprout className="w-7 h-7 text-emerald-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] font-extrabold text-emerald-200 uppercase tracking-wide">
                    {isAr ? 'مكافأة + درع حماية' : 'Garden & Streak Shield'}
                  </div>
                  <h2 className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                    {isAr ? 'حديقة التركيز الحيّة' : 'Living Study Garden'}
                  </h2>
                  <p className="text-xs text-emerald-100/80 line-clamp-1 mt-0.5">
                    {isAr ? 'اسقِ نباتاتك واحمي سلسلتك بدرع الأمان' : 'Nurture growing plants & protect your streak'}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveFeature('letters')}
                className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#701A75]/80 via-[#4C1D95]/90 to-[#19134D]/95 border border-fuchsia-300/35 hover:border-fuchsia-200/75 shadow-xl transition-all cursor-pointer flex items-center gap-3.5"
              >
                <div className="w-14 h-14 rounded-2xl bg-fuchsia-400/20 border border-fuchsia-300/40 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Mail className="w-7 h-7 text-fuchsia-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] font-extrabold text-fuchsia-200 uppercase tracking-wide">
                    {isAr ? 'كبسولة زمنية' : 'Time Capsule'}
                  </div>
                  <h2 className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                    {isAr ? 'رسائل من نفسك لنفسك' : 'Letters to Future Me'}
                  </h2>
                  <p className="text-xs text-fuchsia-100/80 line-clamp-1 mt-0.5">
                    {isAr ? 'اختم رسالة دعم لوقت الضغط أو ليلة الامتحان' : 'Open comforting encouragement when stressed'}
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setActiveFeature('destress')}
                className="group text-start rounded-3xl p-4 bg-gradient-to-br from-[#0E7490]/80 via-[#1E3A8A]/90 to-[#161348]/95 border border-cyan-300/35 hover:border-cyan-200/75 shadow-xl transition-all cursor-pointer flex items-center gap-3.5"
              >
                <div className="w-14 h-14 rounded-2xl bg-cyan-400/20 border border-cyan-300/40 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Feather className="w-7 h-7 text-cyan-300" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] font-extrabold text-cyan-200 uppercase tracking-wide">
                    {isAr ? 'تفريغ + خطوات صغيرة' : 'Release + Microsteps'}
                  </div>
                  <h2 className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                    {isAr ? 'مفرمة القلق وتفتيت الضغط' : 'Worry Dissolver & 3-Step Breaker'}
                  </h2>
                  <p className="text-xs text-cyan-100/80 line-clamp-1 mt-0.5">
                    {isAr ? 'أطلق التوتر للسماء وحوّل الدرس لـ 3 خطوات' : 'Dissolve stress & break big topics in 10m steps'}
                  </p>
                </div>
              </button>
            </section>

            {/* BOTTOM WEEKLY GOAL BAR + INTERACTIVE TERRARIUM */}
            <section className="flex flex-col sm:flex-row items-center gap-4 pt-1">
              <button
                type="button"
                onClick={() => setActiveFeature('garden')}
                title={isAr ? 'افتح حديقة التركيز الحيّة' : 'Open Living Study Garden'}
                className="hidden md:block shrink-0 -ms-2 hover:scale-105 transition-transform cursor-pointer"
              >
                <TerrariumTreeSvg className="w-24 h-24" />
              </button>

              <div className="flex-1 w-full rounded-3xl bg-gradient-to-r from-[#23195C]/95 via-[#2C1D6E]/90 to-[#1B134B]/95 border border-violet-300/30 px-5 py-3.5 shadow-2xl flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-amber-400/20 border border-amber-300/50 flex items-center justify-center shrink-0">
                    <Star className="w-5 h-5 text-amber-300 fill-amber-300" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-amber-200">
                      {isAr ? 'هدفك هذا الأسبوع:' : 'Your Goal This Week:'}
                    </div>
                    <div className="text-xs sm:text-sm font-bold text-white">
                      {isAr
                        ? `استخدم مساحة التركيز ${weeklyTarget} مرات`
                        : `Take ${weeklyTarget} relaxing Mind Space breaks`}
                    </div>
                  </div>
                </div>

                <div className="flex-1 min-w-[180px] max-w-md flex items-center gap-3">
                  <div className="flex-1 h-3 rounded-full bg-white/15 overflow-hidden p-0.5">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#A855F7] via-[#EC4899] to-[#38BDF8] transition-all duration-300"
                      style={{ width: `${weeklyPct}%` }}
                    />
                  </div>
                  <span className="font-mono text-xs sm:text-sm font-extrabold text-white tabular-nums shrink-0">
                    {weeklyDone} / {weeklyTarget}
                  </span>
                </div>

                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-fuchsia-500 to-violet-600 flex items-center justify-center shadow-lg shrink-0">
                  <Gift className="w-5 h-5 text-white" />
                </div>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
