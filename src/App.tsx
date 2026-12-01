import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Home,
  Bot,
  Target,
  BookOpen,
  CalendarDays,
  MapPin,
  Brain,
  ClipboardList,
  BarChart3,
  LayoutGrid,
  Settings,
  LogOut,
  Globe,
  Menu,
  X,
  Layers,
  ShieldCheck,
  MessageSquarePlus,
  FlaskConical,
  Search,
  Trophy,
  Sparkles,
  Play,
  Cpu,
} from 'lucide-react';
import { apiRequest, setAuthToken } from './api';
import { LegalLinks } from './components/LegalPage';
import { getTranslations } from './i18n/translations';
import { AiWeakTopicBridge, DashboardSnapshot, Language, NavSection, StudyHubTab } from './types';
import { NotificationsBell } from './components/NotificationsBell';
import { SoundControlsPill } from './components/SoundControlsPill';
import { attachGlobalSoundEffects, playSfx } from './utils/soundEngine';
import { SmartEduLogo } from './components/Logo';
import { LandingPage } from './components/LandingPage';
import { AuthViews } from './components/AuthViews';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoadingSpinner } from './components/ui/StateFeedback';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { CommandPalette } from './components/CommandPalette';

const StoryDemoWalkthrough = lazy(() =>
  import('./components/StoryDemoWalkthrough').then((m) => ({ default: m.StoryDemoWalkthrough }))
);

const OnboardingView = lazy(() =>
  import('./components/OnboardingView').then((m) => ({ default: m.OnboardingView }))
);
const AiAssistantView = lazy(() =>
  import('./components/AiAssistantView').then((m) => ({ default: m.AiAssistantView }))
);
const MaterialsView = lazy(() =>
  import('./components/MaterialsView').then((m) => ({ default: m.MaterialsView }))
);
const StudyPlanView = lazy(() =>
  import('./components/StudyPlanView').then((m) => ({ default: m.StudyPlanView }))
);
const SmartQuestView = lazy(() =>
  import('./components/SmartQuestView').then((m) => ({ default: m.SmartQuestView }))
);
const MindSpaceView = lazy(() =>
  import('./components/MindSpaceView').then((m) => ({ default: m.MindSpaceView }))
);
const FocusModeRunner = lazy(() =>
  import('./components/mind-space/FocusModeRunner').then((m) => ({ default: m.FocusModeRunner }))
);
const QuizzesView = lazy(() =>
  import('./components/QuizzesView').then((m) => ({ default: m.QuizzesView }))
);
const FlashcardsView = lazy(() =>
  import('./components/FlashcardsView').then((m) => ({ default: m.FlashcardsView }))
);
const ReportsView = lazy(() =>
  import('./components/ReportsView').then((m) => ({ default: m.ReportsView }))
);
const StudyHubView = lazy(() =>
  import('./components/StudyHubView').then((m) => ({ default: m.StudyHubView }))
);
const StudentVoiceView = lazy(() =>
  import('./components/StudentVoiceView').then((m) => ({ default: m.StudentVoiceView }))
);
const OwnerDashboardView = lazy(() =>
  import('./components/OwnerDashboardView').then((m) => ({ default: m.OwnerDashboardView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const SmartLabView = lazy(() =>
  import('./components/SmartLabView').then((m) => ({ default: m.SmartLabView }))
);
const AppliedTechWorkspaceView = lazy(() =>
  import('./components/applied-tech/AppliedTechWorkspaceView').then((m) => ({
    default: m.AppliedTechWorkspaceView,
  }))
);

export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [booting, setBooting] = useState(true);
  const [screen, setScreen] = useState<'landing' | 'auth' | 'onboarding' | 'app'>('landing');
  const [authMode, setAuthMode] = useState<'signup' | 'login' | 'forgot'>('login');

  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [activeNav, setActiveNav] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Cross-module navigation bridges
  const [aiInitialPrompt, setAiInitialPrompt] = useState<string | null>(null);
  const [aiInitialMaterialId, setAiInitialMaterialId] = useState<number | null>(null);
  const [aiWeakBridge, setAiWeakBridge] = useState<AiWeakTopicBridge | null>(null);
  const [materialInitialId, setMaterialInitialId] = useState<number | null>(null);
  const [materialInitialPage, setMaterialInitialPage] = useState<number | null>(null);
  const [quizInitialId, setQuizInitialId] = useState<number | null>(null);
  const [attemptInitialId, setAttemptInitialId] = useState<number | null>(null);
  const [focusSessionId, setFocusSessionId] = useState<number | null>(null);
  const [studyHubInitialTab, setStudyHubInitialTab] = useState<StudyHubTab | null>(null);
  const [buddyMessage, setBuddyMessage] = useState<{ en: string; ar: string } | null>(null);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [moreToolsOpen, setMoreToolsOpen] = useState(false);
  const [storyDemoOpen, setStoryDemoOpen] = useState(false);

  const t = getTranslations(lang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    const detach = attachGlobalSoundEffects();
    return detach;
  }, []);

  const prevUnreadRef = React.useRef<number | null>(null);
  useEffect(() => {
    const unread = snapshot?.unreadNotifications ?? null;
    if (unread !== null && prevUnreadRef.current !== null && unread > prevUnreadRef.current) {
      playSfx('notification');
    }
    prevUnreadRef.current = unread;
  }, [snapshot?.unreadNotifications]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const fetchSnapshotAndRoute = async (preferredLang?: Language) => {
    const snap = await apiRequest<DashboardSnapshot>('/api/dashboard');
    setSnapshot(snap);
    const resolvedLang = preferredLang || snap.profile.preferred_language || 'en';
    setLang(resolvedLang);
    if (snap.profile.onboarding_completed === 0 && snap.user.role !== 'admin') {
      setScreen('onboarding');
    } else {
      setScreen('app');
    }
  };

  useEffect(() => {
    const init = async () => {
      try {
        await fetchSnapshotAndRoute();
      } catch {
        setAuthToken(null);
        setScreen('landing');
      } finally {
        setBooting(false);
      }
    };
    init();
  }, []);

  const handleToggleLanguage = async () => {
    const nextLang: Language = lang === 'en' ? 'ar' : 'en';
    setLang(nextLang);
    if (screen === 'app' || screen === 'onboarding') {
      try {
        await apiRequest('/api/profile/language', {
          method: 'PATCH',
          body: JSON.stringify({ language: nextLang }),
        });
      } catch {
        // ignore if unauthenticated
      }
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setSnapshot(null);
    setFocusSessionId(null);
    setScreen('landing');
    setActiveNav('dashboard');
  };

  const handleBuddyEvent = (en: string, ar: string) => {
    setBuddyMessage({ en, ar });
    playSfx('xp');
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-[#0D0A2B] flex items-center justify-center">
        <SmartEduLogo variant="cosmic" label="Smart Edu" />
      </div>
    );
  }

  if (screen === 'landing') {
    return (
      <LandingPage
        lang={lang}
        onToggleLang={handleToggleLanguage}
        onNavigateAuth={(m) => {
          setAuthMode(m);
          setScreen('auth');
        }}
      />
    );
  }

  if (screen === 'auth') {
    return (
      <AuthViews
        mode={authMode}
        lang={lang}
        onToggleLang={handleToggleLanguage}
        onSwitchMode={setAuthMode}
        onBackLanding={() => setScreen('landing')}
        onAuthSuccess={async (_user, _onboardingDone, prefLang) => {
          if (prefLang) setLang(prefLang);
          await fetchSnapshotAndRoute(prefLang);
        }}
      />
    );
  }

  if (screen === 'onboarding') {
    return (
      <ErrorBoundary lang={lang} resetKey="onboarding">
        <Suspense fallback={<LoadingSpinner lang={lang} fullHeight />}>
          <OnboardingView
            lang={lang}
            onToggleLang={handleToggleLanguage}
            onLogout={handleLogout}
            onCompleted={(snap) => {
              setSnapshot(snap);
              setScreen('app');
              setActiveNav('dashboard');
            }}
          />
        </Suspense>
        <OfflineIndicator lang={lang} />
      </ErrorBoundary>
    );
  }

  if (!snapshot) return null;

  const isAppliedTech = snapshot.profile.system_code === 'applied_tech';

  const primaryNavItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: t.sidebar.dashboard, icon: Home },
    { id: 'ai-assistant', label: t.sidebar['ai-assistant'], icon: Bot },
    { id: 'materials', label: t.sidebar.materials, icon: BookOpen },
    { id: 'study-plan', label: t.sidebar['study-plan'], icon: CalendarDays },
    ...(isAppliedTech
      ? [
          { id: 'applied-tech' as NavSection, label: lang === 'ar' ? 'مساحة التخصص' : 'Specialty Workspace', icon: Cpu },
          { id: 'smart-lab' as NavSection, label: t.sidebar['smart-lab'], icon: FlaskConical },
        ]
      : []),
    { id: 'quests', label: t.sidebar.quests, icon: MapPin },
    { id: 'mind-space', label: t.sidebar['mind-space'], icon: Brain },
    { id: 'quizzes', label: t.sidebar.quizzes, icon: ClipboardList },
    { id: 'reports', label: t.sidebar.reports, icon: BarChart3 },
    { id: 'study-hub', label: t.sidebar['study-hub'], icon: LayoutGrid },
    ...(snapshot.user.role === 'admin'
      ? [{ id: 'owner-admin' as NavSection, label: t.sidebar['owner-admin'], icon: ShieldCheck }]
      : []),
  ];

  const extraNavItems: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'focus-mode', label: t.sidebar['focus-mode'], icon: Target },
    { id: 'flashcards', label: t.sidebar.flashcards, icon: Layers },
    ...(!isAppliedTech
      ? [{ id: 'smart-lab' as NavSection, label: t.sidebar['smart-lab'], icon: FlaskConical }]
      : []),
    { id: 'student-voice', label: t.sidebar['student-voice'], icon: MessageSquarePlus },
  ];

  const navItems = [...primaryNavItems, ...extraNavItems];

  const activeBuddyText = buddyMessage ? (lang === 'ar' ? buddyMessage.ar : buddyMessage.en) : null;
  const hideShellHeader =
    activeNav === 'dashboard' ||
    activeNav === 'applied-tech' ||
    activeNav === 'study-plan' ||
    activeNav === 'materials' ||
    activeNav === 'ai-assistant' ||
    activeNav === 'focus-mode' ||
    activeNav === 'mind-space' ||
    activeNav === 'quizzes' ||
    activeNav === 'flashcards' ||
    activeNav === 'smart-lab' ||
    activeNav === 'quests' ||
    activeNav === 'reports' ||
    activeNav === 'study-hub' ||
    activeNav === 'student-voice' ||
    activeNav === 'owner-admin';

  return (
    <div className="min-h-screen bg-[#0D0A2B] text-white flex flex-col sm:flex-row overflow-x-clip">
      {/* Cosmic Starlight Sidebar */}
      <aside
        className={`print:hidden fixed inset-y-0 start-0 z-40 w-[250px] sm:w-[216px] md:w-[228px] bg-gradient-to-b from-[#17124B] via-[#130E3D] to-[#0C0929] text-indigo-100 flex flex-col transition-transform duration-200 sm:sticky sm:top-0 sm:h-screen sm:translate-x-0 shrink-0 border-e border-violet-300/15 ${
          mobileMenuOpen ? 'translate-x-0' : lang === 'ar' ? 'translate-x-full sm:translate-x-0' : '-translate-x-full sm:translate-x-0'
        }`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-70"
          style={{
            backgroundImage:
              'radial-gradient(1.5px 1.5px at 20% 10%, rgba(255,255,255,0.7), transparent), radial-gradient(1.5px 1.5px at 78% 18%, rgba(196,181,253,0.75), transparent), radial-gradient(1px 1px at 32% 48%, rgba(56,189,248,0.65), transparent), radial-gradient(1.5px 1.5px at 84% 72%, rgba(253,224,71,0.6), transparent)',
          }}
        />
        <div className="relative z-10 flex flex-col h-full overflow-hidden">
          <div className="px-4 pt-5 pb-3 flex items-center justify-between gap-2">
            <SmartEduLogo variant="cosmic" label="SmartEdu" />
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 text-indigo-100 hover:text-white cursor-pointer shrink-0"
              aria-label={lang === 'ar' ? 'إغلاق القائمة' : 'Close menu'}
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="flex-1 px-3 py-1 space-y-1 overflow-y-auto no-scrollbar">
            {primaryNavItems.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'mind-space') {
                      setFocusSessionId(null);
                    }
                    if (item.id !== activeNav) {
                      playSfx('navigate');
                    }
                    setActiveNav(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3.5 py-2.5 rounded-full text-[13px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow-[0_6px_18px_rgba(124,58,237,0.5)]'
                      : 'text-indigo-200/85 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-indigo-300/80'}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}

            {/* Subtle collapsible drawer for extra power tools */}
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setMoreToolsOpen((o) => !o)}
                className="w-full flex items-center justify-between px-3.5 py-1.5 rounded-full text-[11.5px] font-semibold text-indigo-300/75 hover:text-white hover:bg-white/5 cursor-pointer transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                  <span>{lang === 'ar' ? 'أدوات إضافية' : 'More Tools'}</span>
                </span>
                <span className="text-[10px]">{moreToolsOpen ? '▲' : '▼'}</span>
              </button>

              {(moreToolsOpen || extraNavItems.some((e) => e.id === activeNav)) && (
                <div className="mt-1 space-y-0.5 ps-2 border-s border-violet-300/15 ms-3">
                  {extraNavItems.map((item) => {
                    const Icon = item.icon;
                    const active = activeNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.id !== activeNav) playSfx('navigate');
                          setActiveNav(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-full text-[12px] font-semibold transition-all whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                            : 'text-indigo-200/80 hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setCommandPaletteOpen(true);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-full text-[12px] font-semibold text-indigo-200/80 hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Search className="w-3.5 h-3.5 shrink-0 text-cyan-300" />
                      <span>{lang === 'ar' ? 'بحث سريع' : 'Search'}</span>
                    </span>
                    <span className="text-[10px] font-mono opacity-65">Ctrl+K</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      playSfx('tap');
                      setStoryDemoOpen(true);
                      setMobileMenuOpen(false);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl text-[12px] font-semibold text-amber-200 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Play className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                      <span>{lang === 'ar' ? 'عرض المسابقة ٩٠ث' : '90s Story Demo'}</span>
                    </span>
                    <span className="text-[10px] font-mono opacity-75">AR/EN</span>
                  </button>
                </div>
              )}
            </div>
          </nav>

          {/* Keep Going Cosmic Cloud Trophy Card */}
          <div className="px-3 pt-2 pb-2">
            <div className="rounded-2xl bg-gradient-to-br from-[#271F66]/90 to-[#1B154A]/95 border border-violet-300/25 p-3 text-center space-y-1 shadow-lg relative overflow-hidden">
              <div className="w-8 h-8 mx-auto rounded-full bg-amber-400/20 border border-amber-300/40 flex items-center justify-center text-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.35)]">
                <Trophy className="w-4 h-4" />
              </div>
              <div className="text-xs font-extrabold text-white flex items-center justify-center gap-1">
                <span>{t.sidebar.keepGoingTitle}</span>
                <Sparkles className="w-3 h-3 text-amber-300" />
              </div>
              <div className="text-[11px] text-indigo-200/80">{t.sidebar.keepGoingSub}</div>
            </div>
          </div>

          <div className="px-3 py-2 border-t border-white/10 space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setActiveNav('settings');
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3.5 py-2 rounded-full text-[12.5px] font-semibold transition-colors cursor-pointer ${
                activeNav === 'settings'
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                  : 'text-indigo-200/80 hover:bg-white/10 hover:text-white'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span className="truncate">{t.sidebar.settings}</span>
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-full text-[12.5px] font-semibold text-indigo-200/80 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t.sidebar.logout}</span>
            </button>
            <LegalLinks lang={lang === 'ar' ? 'ar' : 'en'} className="pt-1 text-indigo-300/70" />
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#07051A]/70 backdrop-blur-xs sm:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#0D0A2B] text-white pb-16 sm:pb-0">
        {/* Standard Utility Header for Secondary Pages */}
        {!hideShellHeader && (
          <header className="bg-[#16113D]/95 border-b border-violet-300/20 px-4 sm:px-6 py-3 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 text-indigo-100 hover:text-white cursor-pointer shrink-0"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <span className="text-sm font-bold text-white truncate">
                {activeNav === 'settings'
                  ? t.sidebar.settings
                  : navItems.find((n) => n.id === activeNav)?.label}
              </span>
            </div>

            <div className="flex items-center gap-2 sm:gap-3 shrink-0">
              <PWAInstallButton lang={lang} />

              <button
                type="button"
                onClick={handleToggleLanguage}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-indigo-100 bg-white/10 hover:bg-white/15 border border-white/15 rounded-lg whitespace-nowrap cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.sidebar.switchLang}</span>
                <span className="sm:hidden">{lang === 'ar' ? 'EN' : 'AR'}</span>
              </button>

              <SoundControlsPill lang={lang} variant="dark-square" />

              <NotificationsBell
                lang={lang}
                snapshot={snapshot}
                onRefreshSnapshot={setSnapshot}
                variant="square"
              />

              <button
                type="button"
                onClick={() => setActiveNav('settings')}
                className="w-8 h-8 rounded-lg bg-gradient-to-br from-violet-500 to-indigo-600 text-white text-xs font-bold flex items-center justify-center cursor-pointer ring-1 ring-white/30"
                title={snapshot.user.full_name}
              >
                {snapshot.user.full_name.slice(0, 1).toUpperCase()}
              </button>
            </div>
          </header>
        )}

        {/* Active Page Viewport wrapped in ErrorBoundary + Lazy Suspense */}
        <main className={hideShellHeader ? 'flex-1 min-w-0' : 'flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto'}>
          <ErrorBoundary lang={lang} resetKey={activeNav}>
            <Suspense fallback={<LoadingSpinner lang={lang} fullHeight />}>
          {(activeNav === 'dashboard' || activeNav === 'applied-tech') &&
            (isAppliedTech && activeNav === 'applied-tech' ? (
              <AppliedTechWorkspaceView
                lang={lang}
                snapshot={snapshot}
                onToggleLang={handleToggleLanguage}
                onOpenMobileMenu={() => setMobileMenuOpen(true)}
                onNavigate={setActiveNav}
                onRefreshSnapshot={setSnapshot}
                onBuddyEvent={handleBuddyEvent}
                onQuickAiPrompt={(prompt) => {
                  setAiWeakBridge(null);
                  setAiInitialMaterialId(null);
                  setAiInitialPrompt(prompt);
                  setActiveNav('ai-assistant');
                }}
              />
            ) : (
              <DashboardView
                snapshot={snapshot}
                lang={lang}
                buddyMessage={activeBuddyText}
                onToggleLang={handleToggleLanguage}
                onOpenMobileMenu={() => setMobileMenuOpen(true)}
                onNavigate={setActiveNav}
                onQuickAiPrompt={(prompt) => {
                  setAiWeakBridge(null);
                  setAiInitialMaterialId(null);
                  setAiInitialPrompt(prompt);
                  setActiveNav('ai-assistant');
                }}
                onRefreshSnapshot={setSnapshot}
                onBuddyEvent={handleBuddyEvent}
                onOpenQuizResult={(attemptId) => {
                  setAttemptInitialId(attemptId);
                  setActiveNav('quizzes');
                }}
                onOpenLeaderboard={() => {
                  setStudyHubInitialTab('featured');
                  setActiveNav('study-hub');
                }}
              />
            ))}

          {activeNav === 'ai-assistant' && (
            <AiAssistantView
              lang={lang}
              snapshot={snapshot}
              initialPrompt={aiInitialPrompt}
              initialMaterialId={aiInitialMaterialId}
              initialWeakTopicBridge={aiWeakBridge}
              onClearWeakBridge={() => setAiWeakBridge(null)}
              onClearInitialPrompt={() => {
                setAiInitialPrompt(null);
                setAiInitialMaterialId(null);
              }}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onRefreshSnapshot={setSnapshot}
              onOpenFocusMode={(focusSession) => {
                setFocusSessionId(focusSession.id);
                setActiveNav('focus-mode');
              }}
              onOpenQuiz={(qId) => {
                setQuizInitialId(qId);
                setActiveNav('quizzes');
              }}
              onOpenMaterial={(matId) => {
                setMaterialInitialPage(null);
                setMaterialInitialId(matId);
                setActiveNav('materials');
              }}
            />
          )}

          {activeNav === 'focus-mode' && (
            <FocusModeRunner
              lang={lang}
              currentMindState={snapshot.profile.mind_state}
              todayTasks={snapshot.todayTasks}
              subjects={snapshot.subjects}
              initialFocusSessionId={focusSessionId}
              onClearInitialFocus={() => setFocusSessionId(null)}
              onBackToMindSpace={() => setActiveNav('dashboard')}
              backLabel={{ en: 'Back to Home', ar: 'العودة للرئيسية' }}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onOpenMaterial={(matId) => {
                setMaterialInitialPage(null);
                setMaterialInitialId(matId);
                setActiveNav('materials');
              }}
              onRefreshSnapshot={setSnapshot}
              onBuddyEvent={handleBuddyEvent}
            />
          )}

          {activeNav === 'materials' && (
            <MaterialsView
              lang={lang}
              snapshot={snapshot}
              initialMaterialId={materialInitialId}
              initialMaterialPage={materialInitialPage}
              onClearInitialMaterial={() => {
                setMaterialInitialId(null);
                setMaterialInitialPage(null);
              }}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onRefreshSnapshot={setSnapshot}
              onBuddyEvent={handleBuddyEvent}
              onAskAiAboutMaterial={(matId, prompt) => {
                setAiWeakBridge(null);
                setAiInitialMaterialId(matId);
                setAiInitialPrompt(prompt);
                setActiveNav('ai-assistant');
              }}
              onQuizGenerated={(qId) => {
                setQuizInitialId(qId);
                setActiveNav('quizzes');
              }}
            />
          )}

          {activeNav === 'study-plan' && (
            <StudyPlanView
              lang={lang}
              snapshot={snapshot}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onRefreshSnapshot={setSnapshot}
              onBuddyEvent={handleBuddyEvent}
              onOpenQuiz={(qId) => {
                setQuizInitialId(qId);
                setActiveNav('quizzes');
              }}
              onOpenMaterial={(matId) => {
                setMaterialInitialPage(null);
                setMaterialInitialId(matId);
                setActiveNav('materials');
              }}
            />
          )}

          {activeNav === 'quests' && (
            <SmartQuestView
              lang={lang}
              snapshot={snapshot}
              subjects={snapshot.subjects}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onOpenMaterial={(matId, page) => {
                setMaterialInitialId(matId);
                setMaterialInitialPage(page || null);
                setActiveNav('materials');
              }}
              onRefreshSnapshot={setSnapshot}
              onBuddyEvent={handleBuddyEvent}
              onOpenQuiz={(qId) => {
                setQuizInitialId(qId);
                setActiveNav('quizzes');
              }}
            />
          )}

          {activeNav === 'mind-space' && (
            <MindSpaceView
              lang={lang}
              snapshot={snapshot}
              currentMindState={snapshot.profile.mind_state}
              todayTasks={snapshot.todayTasks}
              subjects={snapshot.subjects}
              initialFocusSessionId={focusSessionId}
              onClearInitialFocus={() => setFocusSessionId(null)}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onOpenMaterial={(matId) => {
                setMaterialInitialPage(null);
                setMaterialInitialId(matId);
                setActiveNav('materials');
              }}
              onRefreshSnapshot={setSnapshot}
              onBuddyEvent={handleBuddyEvent}
            />
          )}

          {activeNav === 'quizzes' && (
            <QuizzesView
              lang={lang}
              snapshot={snapshot}
              initialQuizId={quizInitialId}
              initialAttemptId={attemptInitialId}
              onClearInitial={() => {
                setQuizInitialId(null);
                setAttemptInitialId(null);
              }}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onRefreshSnapshot={setSnapshot}
              onBuddyEvent={handleBuddyEvent}
              onOpenMaterial={(matId, page) => {
                setMaterialInitialId(matId);
                setMaterialInitialPage(page || null);
                setActiveNav('materials');
              }}
              onStudyWeakTopics={(bridge) => {
                setAiWeakBridge(bridge);
                setActiveNav('ai-assistant');
              }}
            />
          )}

          {activeNav === 'flashcards' && (
            <FlashcardsView
              lang={lang}
              snapshot={snapshot}
              onRefreshSnapshot={setSnapshot}
              onNavigate={setActiveNav}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onBuddyEvent={handleBuddyEvent}
            />
          )}

          {activeNav === 'smart-lab' && (
            <SmartLabView
              lang={lang}
              snapshot={snapshot}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onRefreshSnapshot={setSnapshot}
            />
          )}

          {activeNav === 'reports' && (
            <ReportsView
              lang={lang}
              snapshot={snapshot}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onRefreshSnapshot={setSnapshot}
              onBuddyEvent={handleBuddyEvent}
              onOpenMaterial={(matId, page) => {
                setMaterialInitialId(matId);
                setMaterialInitialPage(page || null);
                setActiveNav('materials');
              }}
              onOpenQuiz={(qId) => {
                setQuizInitialId(qId);
                setActiveNav('quizzes');
              }}
              onOpenQuizAttempt={(attemptId) => {
                setAttemptInitialId(attemptId);
                setActiveNav('quizzes');
              }}
              onStudyWeakTopics={(bridge) => {
                setAiWeakBridge(bridge);
                setActiveNav('ai-assistant');
              }}
              onQuickAiPrompt={(prompt, matId) => {
                setAiWeakBridge(null);
                setAiInitialMaterialId(matId || null);
                setAiInitialPrompt(prompt);
                setActiveNav('ai-assistant');
              }}
            />
          )}

          {activeNav === 'study-hub' && (
            <StudyHubView
              lang={lang}
              snapshot={snapshot}
              subjects={snapshot.subjects}
              initialTab={studyHubInitialTab}
              onClearInitialTab={() => setStudyHubInitialTab(null)}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onNavigate={setActiveNav}
              onRefreshSnapshot={setSnapshot}
              onOpenMaterial={(matId) => {
                setMaterialInitialPage(null);
                setMaterialInitialId(matId);
                setActiveNav('materials');
              }}
              onAskAiQuick={(prompt) => {
                setAiInitialMaterialId(null);
                setAiInitialPrompt(prompt);
                setActiveNav('ai-assistant');
              }}
            />
          )}

          {activeNav === 'student-voice' && (
            <StudentVoiceView
              lang={lang}
              snapshot={snapshot}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onRefreshSnapshot={setSnapshot}
            />
          )}

          {activeNav === 'owner-admin' && snapshot.user.role === 'admin' && (
            <OwnerDashboardView
              lang={lang}
              snapshot={snapshot}
              onToggleLang={handleToggleLanguage}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onRefreshSnapshot={setSnapshot}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsView
              lang={lang}
              snapshot={snapshot}
              onRefreshSnapshot={setSnapshot}
              onResetOnboarding={() => setScreen('onboarding')}
            />
          )}
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>

      {/* Ergonomic Mobile Bottom Tab Bar (< 640px, 56px height <= 15% cap) */}
      <nav
        aria-label={lang === 'ar' ? 'التنقل السريع' : 'Quick navigation'}
        className="print:hidden sm:hidden fixed bottom-0 inset-x-0 z-30 bg-[#120E36]/95 backdrop-blur-md border-t border-violet-300/20 pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-14 px-1">
          {[
            { id: 'dashboard' as NavSection, label: lang === 'ar' ? 'الرئيسية' : 'Home', icon: Home },
            { id: 'ai-assistant' as NavSection, label: lang === 'ar' ? 'المساعد' : 'Tutor', icon: Bot },
            { id: 'study-plan' as NavSection, label: lang === 'ar' ? 'الجدول' : 'Plan', icon: CalendarDays },
            { id: 'materials' as NavSection, label: lang === 'ar' ? 'المواد' : 'Library', icon: BookOpen },
          ].map((tabItem) => {
            const TabIcon = tabItem.icon;
            const isTabActive = activeNav === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => {
                  setActiveNav(tabItem.id);
                  setMobileMenuOpen(false);
                }}
                className={`flex flex-col items-center justify-center min-h-[44px] py-1 rounded-xl transition-colors cursor-pointer ${
                  isTabActive ? 'text-cyan-300 font-bold' : 'text-indigo-200/75 hover:text-white'
                }`}
              >
                <TabIcon className="w-5 h-5" />
                <span className="text-[10px] leading-tight mt-0.5 truncate max-w-[64px]">{tabItem.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`flex flex-col items-center justify-center min-h-[44px] py-1 rounded-xl transition-colors cursor-pointer ${
              mobileMenuOpen ||
              !['dashboard', 'ai-assistant', 'study-plan', 'materials'].includes(activeNav)
                ? 'text-cyan-300 font-bold'
                : 'text-indigo-200/75 hover:text-white'
            }`}
          >
            <Menu className="w-5 h-5" />
            <span className="text-[10px] leading-tight mt-0.5">{lang === 'ar' ? 'المزيد' : 'More'}</span>
          </button>
        </div>
      </nav>

      <CommandPalette
        open={commandPaletteOpen}
        lang={lang}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigate={setActiveNav}
        onToggleLang={handleToggleLanguage}
        onOpenMaterial={(matId) => {
          setMaterialInitialPage(null);
          setMaterialInitialId(matId);
          setActiveNav('materials');
        }}
        onOpenQuiz={(qId) => {
          setQuizInitialId(qId);
          setActiveNav('quizzes');
        }}
      />

      {storyDemoOpen && (
        <div className="fixed inset-0 z-50 bg-[#07051A]/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white border border-violet-200 rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl my-auto text-[#1E1B4B]">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="font-display text-lg sm:text-xl font-extrabold text-[#1A164A]">
                  {lang === 'ar'
                    ? 'عرض المسابقة التفاعلي · ٩٠ ثانية (عربي وإنجليزي)'
                    : 'Competition Pitch Walkthrough · 90 Seconds (AR & EN)'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {lang === 'ar'
                    ? 'اقرأ نص العرض أو اضغط على أي مرحلة لفتح الشاشة الحقيقية أمام اللجنة.'
                    : 'Follow the presenter cues or jump straight into any live screen during your demo.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStoryDemoOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <Suspense fallback={<LoadingSpinner lang={lang} />}>
              <StoryDemoWalkthrough
                initialLang={lang}
                onTrySection={(nav) => {
                  setStoryDemoOpen(false);
                  setActiveNav(nav);
                }}
              />
            </Suspense>
          </div>
        </div>
      )}

      <OfflineIndicator lang={lang} />
    </div>
  );
}
