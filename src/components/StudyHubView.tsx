import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Calendar,
  Compass,
  Flag,
  FolderKanban,
  Globe,
  Headphones,
  Heart,
  Home,
  LayoutGrid,
  Loader2,
  Menu,
  MessageSquare,
  Plus,
  Search,
  Share2,
  Sparkles,
  Star,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { playSfx } from '../utils/soundEngine';
import { SoundControlsPill } from './SoundControlsPill';
import {
  DashboardSnapshot,
  Language,
  NavSection,
  StudyHubOverviewPayload,
  StudyHubTab,
  SubjectItem,
} from '../types';
import {
  CalendarEventSvg,
  HubAvatar,
  ResourceThumbArtwork,
  STUDY_HUB_MEDIA,
  TrophyArtworkSvg,
} from './study-hub/StudyHubArtwork';
import {
  CommunityFeedTab,
  FeaturedStudentsTab,
  StudentProfileModal,
} from './study-hub/CommunityAndFeaturedTab';
import { StudyRoomsTab, StudySquadsTab } from './study-hub/RoomsAndSquadsTab';
import {
  ChallengeArenaTab,
  EventsMeetupsTab,
  KnowledgeLibraryTab,
  ProjectCollaborationTab,
} from './study-hub/ArenaLibraryProjectsEventsTab';

interface StudyHubViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  subjects: SubjectItem[];
  initialTab?: StudyHubTab | null;
  onClearInitialTab?: () => void;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onOpenMaterial?: (materialId: number) => void;
  onAskAiQuick: (prompt: string) => void;
}

export const StudyHubView: React.FC<StudyHubViewProps> = ({
  lang,
  snapshot,
  subjects,
  initialTab,
  onClearInitialTab,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onRefreshSnapshot,
  onOpenMaterial,
  onAskAiQuick,
}) => {
  const isAr = lang === 'ar';
  const [activeTab, setActiveTab] = useState<StudyHubTab>(initialTab || 'dashboard');
  const [overview, setOverview] = useState<StudyHubOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [showQuickGuide, setShowQuickGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem('smartedu_hub_guide_dismissed') !== '1';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      onClearInitialTab?.();
    }
  }, [initialTab, onClearInitialTab]);

  // Sub-navigation deep-link triggers
  const [openComposePost, setOpenComposePost] = useState(false);
  const [openCreateRoom, setOpenCreateRoom] = useState(false);
  const [targetRoomId, setTargetRoomId] = useState<number | null>(null);
  const [targetSquadId, setTargetSquadId] = useState<number | null>(null);
  const [targetChallengeId, setTargetChallengeId] = useState<number | null>(null);
  const [openShareResource, setOpenShareResource] = useState(false);
  const [showAiRecsPanel, setShowAiRecsPanel] = useState(true);

  // Unified top search bar state
  const [searchQ, setSearchQ] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [searching, setSearching] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  // Notifications dropdown
  const [showNotifications, setShowNotifications] = useState(false);

  // Modals: Student Public Profile & Privacy, Report Safety Modal
  const [profileModalUserId, setProfileModalUserId] = useState<number | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    targetType: string;
    targetId: number;
    label: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState('off_topic');
  const [reportDetails, setReportDetails] = useState('');
  const [reportSending, setReportSending] = useState(false);
  const [reportDoneMsg, setReportDoneMsg] = useState<string | null>(null);

  const subjectsList = subjects.map((s) => (isAr && s.name_ar ? s.name_ar : s.name));

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiRequest<StudyHubOverviewPayload>('/api/study-hub/overview');
      if (data && typeof data === 'object' && data.profile) {
        setOverview(data);
      } else {
        setErr(isAr ? 'تعذر تحميل بيانات مركز المذاكرة حالياً.' : 'Could not load Study Hub overview.');
      }
    } catch (e) {
      setErr(getLocalizedError(e, lang));
    } finally {
      setLoading(false);
    }
  }, [lang, isAr]);

  const refreshAll = useCallback(async () => {
    await loadOverview();
    try {
      const freshSnap = await apiRequest<DashboardSnapshot>('/api/dashboard');
      onRefreshSnapshot(freshSnap);
    } catch {
      // ignore optional refresh error
    }
  }, [loadOverview, onRefreshSnapshot]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  // Unified search debounce
  useEffect(() => {
    const trimmed = searchQ.trim();
    if (trimmed.length < 2) {
      setSearchResults(null);
      return;
    }
    const t = window.setTimeout(async () => {
      try {
        setSearching(true);
        const res = await apiRequest<any>(`/api/study-hub/search?q=${encodeURIComponent(trimmed)}`);
        setSearchResults(res);
      } catch {
        setSearchResults(null);
      } finally {
        setSearching(false);
      }
    }, 260);
    return () => window.clearTimeout(t);
  }, [searchQ]);

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(ev.target as Node)) {
        setSearchResults(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleDismissRec = async (key: string) => {
    try {
      await apiRequest('/api/study-hub/recommendations/dismiss', {
        method: 'POST',
        body: JSON.stringify({ key }),
      });
      setOverview((prev) =>
        prev ? { ...prev, recommendations: prev.recommendations.filter((r) => r.key !== key) } : prev
      );
    } catch {
      // ignore
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget) return;
    setReportSending(true);
    try {
      await apiRequest('/api/study-hub/report', {
        method: 'POST',
        body: JSON.stringify({
          targetType: reportTarget.targetType,
          targetId: reportTarget.targetId,
          reason: reportReason,
          details: reportDetails,
        }),
      });
      setReportTarget(null);
      setReportDetails('');
      setReportDoneMsg(
        isAr
          ? 'شكراً لك، تم استلام البلاغ وسيتم فحصه لحماية بيئة الدراسة.'
          : 'Thank you. Your safety report was submitted for review.'
      );
    } catch (e2) {
      setErr(getLocalizedError(e2, lang));
    } finally {
      setReportSending(false);
    }
  };

  const handleDashboardReactPost = async (postId: number) => {
    try {
      await apiRequest(`/api/study-hub/posts/${postId}/react`, { method: 'POST' });
      playSfx('xp');
      await loadOverview();
    } catch {
      // ignore
    }
  };

  const handleDashboardRegisterEvent = async (eventId: number) => {
    try {
      await apiRequest(`/api/study-hub/events/${eventId}/register`, { method: 'POST' });
      playSfx('success');
      await refreshAll();
    } catch {
      // ignore
    }
  };

  const formatLocalEventTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(isAr ? 'ar-EG' : 'en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  const navTabs: Array<{ id: StudyHubTab; ar: string; en: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', ar: 'اللوحة الرئيسية', en: 'Hub Home', icon: Home },
    { id: 'community', ar: 'المجتمع', en: 'Community', icon: MessageSquare },
    { id: 'featured', ar: 'الطلاب المميزون', en: 'Featured', icon: Star },
    { id: 'rooms', ar: 'غرف المذاكرة', en: 'Study Rooms', icon: Headphones },
    { id: 'squads', ar: 'الفرق الدراسية', en: 'Squads', icon: Users },
    { id: 'challenges', ar: 'التحديات', en: 'Challenges', icon: Trophy },
    { id: 'library', ar: 'المكتبة المعرفية', en: 'Library', icon: BookOpen },
    { id: 'projects', ar: 'المشاريع', en: 'Projects', icon: FolderKanban },
    { id: 'events', ar: 'الفعاليات', en: 'Events', icon: Calendar },
  ];

  const currentUserId = snapshot?.user?.id || 0;
  const studentDisplayName = overview?.profile?.displayName || snapshot?.user?.full_name || 'Student';
  const studentAvatarId = overview?.profile?.avatarId || 'girl_headphones';
  const totalFallbackPts = snapshot?.stats?.totalPoints || 0;
  const progress = overview?.progress || {
    totalPoints: totalFallbackPts,
    level: Math.max(1, Math.floor(totalFallbackPts / 250) + 1),
    xpIntoLevel: totalFallbackPts % 250,
    xpForNext: 250,
    achievements: [],
  };
  const xpPct = Math.min(100, Math.round((progress.xpIntoLevel / Math.max(1, progress.xpForNext)) * 100));

  return (
    <div
      dir={isAr ? 'rtl' : 'ltr'}
      className="min-h-screen bg-[#0D0A2A] text-white relative overflow-hidden"
    >
      {/* Cosmic Midnight Navy & Violet Atmosphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(139,92,246,0.28),transparent_48%),radial-gradient(ellipse_at_bottom_left,rgba(56,189,248,0.16),transparent_45%)]"
      />

      <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5">
        {/* TOP COSMIC BAR */}
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#16113D]/90 border border-violet-300/20 px-4 py-2.5 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Menu"
              className="sm:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#8B5CF6] to-[#06B6D4] flex items-center justify-center shadow-[0_0_18px_rgba(139,92,246,0.5)]">
                <LayoutGrid className="w-4 h-4 text-white" />
              </div>
              <div className="hidden sm:block">
                <div className="font-display text-sm font-extrabold tracking-tight text-white">{isAr ? 'مركز المذاكرة' : 'Study Hub'}</div>
                <div className="text-[10px] text-cyan-300/85">
                  {isAr ? 'مجتمع التعلم التعاوني' : 'Student Community'}
                </div>
              </div>
            </div>
          </div>

          {/* Unified Search Bar */}
          <div ref={searchBoxRef} className="relative flex-1 min-w-[200px] max-w-lg order-last sm:order-none w-full sm:w-auto">
            <Search className="w-4 h-4 text-indigo-300 absolute top-1/2 -translate-y-1/2 start-3.5" />
            <input
              type="text"
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder={isAr ? 'ابحث في مركز المذاكرة...' : 'Search Study Hub...'}
              className="w-full ps-10 pe-8 py-2 rounded-full bg-[#100C31] border border-violet-300/25 focus:border-cyan-300/60 focus:outline-none text-xs text-white placeholder:text-indigo-300/60"
            />
            {searching && <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300 absolute top-1/2 -translate-y-1/2 end-3" />}

            {/* Live Search Dropdown */}
            {searchResults && (
              <div className="absolute top-full mt-2 start-0 end-0 z-40 rounded-2xl bg-[#16113D] border border-violet-300/30 p-3 shadow-2xl max-h-80 overflow-y-auto space-y-2.5">
                {searchResults.rooms?.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-cyan-300 px-2">{isAr ? 'غرف المذاكرة' : 'Study Rooms'}</div>
                    {searchResults.rooms.map((r: any) => (
                      <button
                        key={`sr-r-${r.id}`}
                        type="button"
                        onClick={() => {
                          setTargetRoomId(r.id);
                          setActiveTab('rooms');
                          setSearchResults(null);
                        }}
                        className="w-full text-start px-2.5 py-1.5 rounded-xl hover:bg-white/10 text-xs flex justify-between cursor-pointer"
                      >
                        <span className="truncate">{r.name}</span>
                        <span className="text-indigo-300 shrink-0">{r.subject_name}</span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.squads?.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-cyan-300 px-2">{isAr ? 'الفرق الدراسية' : 'Squads'}</div>
                    {searchResults.squads.map((sq: any) => (
                      <button
                        key={`sr-sq-${sq.id}`}
                        type="button"
                        onClick={() => {
                          setTargetSquadId(sq.id);
                          setActiveTab('squads');
                          setSearchResults(null);
                        }}
                        className="w-full text-start px-2.5 py-1.5 rounded-xl hover:bg-white/10 text-xs flex justify-between cursor-pointer"
                      >
                        <span className="truncate">{sq.name}</span>
                        <span className="text-indigo-300 shrink-0">{isAr ? 'فريق' : 'Squad'}</span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.posts?.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-cyan-300 px-2">{isAr ? 'المشاركات' : 'Community Posts'}</div>
                    {searchResults.posts.map((p: any) => (
                      <button
                        key={`sr-p-${p.id}`}
                        type="button"
                        onClick={() => {
                          setActiveTab('community');
                          setSearchResults(null);
                        }}
                        className="w-full text-start px-2.5 py-1.5 rounded-xl hover:bg-white/10 text-xs flex justify-between cursor-pointer"
                      >
                        <span className="truncate">{p.title}</span>
                        <span className="text-indigo-300 shrink-0">{p.subject_name}</span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.resources?.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-cyan-300 px-2">{isAr ? 'المكتبة المعرفية' : 'Knowledge Library'}</div>
                    {searchResults.resources.map((resItem: any) => (
                      <button
                        key={`sr-res-${resItem.id}`}
                        type="button"
                        onClick={() => {
                          setActiveTab('library');
                          setSearchResults(null);
                        }}
                        className="w-full text-start px-2.5 py-1.5 rounded-xl hover:bg-white/10 text-xs flex justify-between cursor-pointer"
                      >
                        <span className="truncate">{resItem.title}</span>
                        <span className="text-indigo-300 shrink-0">{resItem.subject_name}</span>
                      </button>
                    ))}
                  </div>
                )}
                {searchResults.students?.length > 0 && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold text-cyan-300 px-2">{isAr ? 'الطلاب' : 'Students'}</div>
                    {searchResults.students.map((st: any) => (
                      <button
                        key={`sr-st-${st.userId}`}
                        type="button"
                        onClick={() => {
                          setProfileModalUserId(st.userId);
                          setSearchResults(null);
                        }}
                        className="w-full text-start px-2.5 py-1.5 rounded-xl hover:bg-white/10 text-xs flex items-center gap-2 cursor-pointer"
                      >
                        <HubAvatar avatarId={st.avatarId} name={st.displayName} size="xs" />
                        <span>{st.displayName}</span>
                      </button>
                    ))}
                  </div>
                )}
                {!searchResults.rooms?.length &&
                  !searchResults.squads?.length &&
                  !searchResults.posts?.length &&
                  !searchResults.resources?.length &&
                  !searchResults.students?.length && (
                    <div className="text-xs text-indigo-200 text-center py-2">
                      {isAr ? 'لا توجد نتائج مطابقة لبحثك' : 'No matching results found'}
                    </div>
                  )}
              </div>
            )}
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-2.5">
            <SoundControlsPill lang={lang} />
            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifications((v) => !v)}
                className="relative p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-indigo-100 cursor-pointer"
                title={isAr ? 'الإشعارات' : 'Notifications'}
              >
                <Bell className="w-4 h-4" />
                {(overview?.unreadNotifications || 0) > 0 && (
                  <span className="absolute -top-1 -end-1 w-4 h-4 rounded-full bg-rose-500 text-[10px] font-extrabold flex items-center justify-center tabular-nums">
                    {overview?.unreadNotifications}
                  </span>
                )}
              </button>
              {showNotifications && (
                <div className="absolute end-0 top-full mt-2 w-72 z-40 rounded-2xl bg-[#16113D] border border-violet-300/30 p-3 shadow-2xl space-y-2">
                  <div className="flex items-center justify-between text-xs font-extrabold border-b border-white/10 pb-2">
                    <span>{isAr ? 'إشعارات المجتمع' : 'Community Alerts'}</span>
                    <button type="button" onClick={() => setShowNotifications(false)} className="cursor-pointer">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {(snapshot.notifications || []).slice(0, 5).map((n) => (
                    <div key={n.id} className="p-2 rounded-xl bg-white/5 text-[11px] space-y-0.5">
                      <div className="font-bold text-cyan-300">{isAr ? n.title_ar : n.title_en}</div>
                      <div className="text-indigo-100/80">{isAr ? n.message_ar : n.message_en}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Level / XP pill */}
            <button
              type="button"
              onClick={() => setActiveTab('challenges')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-300/35 text-xs font-extrabold text-amber-200 tabular-nums cursor-pointer"
            >
              <Trophy className="w-3.5 h-3.5 text-amber-300" />
              <span>Lv.{progress.level}</span>
            </button>

            {/* Student Avatar & Profile Button */}
            <button
              type="button"
              onClick={() => setProfileModalUserId(currentUserId)}
              className="flex items-center gap-2 ps-1.5 pe-3 py-1 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 cursor-pointer"
            >
              <HubAvatar avatarId={studentAvatarId} name={studentDisplayName} size="xs" />
              <span className="text-xs font-bold text-white max-w-[110px] truncate">{studentDisplayName}</span>
            </button>

            <button
              type="button"
              onClick={onToggleLang}
              className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] font-bold text-indigo-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{isAr ? 'EN' : 'عربي'}</span>
            </button>
          </div>
        </header>

        {/* SUB-NAVIGATION TABS */}
        <nav className="flex items-center gap-2 overflow-x-auto lg:flex-wrap lg:overflow-visible pb-1 no-scrollbar">
          {navTabs.map((tb) => {
            const Icon = tb.icon;
            const active = activeTab === tb.id;
            return (
              <button
                key={tb.id}
                type="button"
                onClick={() => setActiveTab(tb.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-all ${
                  active
                    ? 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white shadow-[0_0_16px_rgba(139,92,246,0.45)]'
                    : 'bg-[#171242]/80 text-indigo-200 border border-white/10 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{isAr ? tb.ar : tb.en}</span>
              </button>
            );
          })}
        </nav>

        {err && (
          <div className="p-3 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-100 flex items-center justify-between">
            <span>{err}</span>
            <button type="button" onClick={() => setErr(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {reportDoneMsg && (
          <div className="p-3 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-xs text-emerald-100 flex items-center justify-between">
            <span>{reportDoneMsg}</span>
            <button type="button" onClick={() => setReportDoneMsg(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* =============================================================== */}
        {/* MAIN DASHBOARD VIEW (MATCHING STUDY HUB VISUAL REFERENCE)       */}
        {/* =============================================================== */}
        {activeTab === 'dashboard' && (
          loading && !overview ? (
            <div className="py-20 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-violet-300" />
            </div>
          ) : (
            <div className="space-y-5">
              {showQuickGuide && (
                <div className="rounded-2xl bg-cyan-500/10 border border-cyan-300/30 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-cyan-100">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-4 h-4 text-cyan-300 shrink-0" />
                    <span>
                      {isAr
                        ? 'دليل سريع: ادخل غرفة مذاكرة لتركّز مع زملائك، انضم لفريق دراسي، أو شارك في التحديات والمنشورات لتكسب شارة الطالب المميز.'
                        : 'Quick Start: Join a Study Room to focus live with peers, collaborate inside a Squad, or contribute helpful notes & challenges.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowQuickGuide(false);
                      try {
                        localStorage.setItem('smartedu_hub_guide_dismissed', '1');
                      } catch {
                        // ignore
                      }
                    }}
                    className="text-cyan-200 hover:text-white shrink-0 cursor-pointer"
                    aria-label="Dismiss guide"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* ROW 1: HERO BANNER (8 cols) + QUICK ACCESS 2x3 GRID (4 cols) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Welcome Hero */}
                <div className="lg:col-span-8 relative overflow-hidden rounded-3xl border border-violet-300/30 min-h-[220px] flex items-center shadow-[0_0_32px_rgba(109,40,217,0.28)]">
                  <img
                    src={STUDY_HUB_MEDIA.heroStudent}
                    alt="Study Hub Community"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover object-left"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-l from-[#1A134B]/95 via-[#1F1759]/85 to-[#1A134B]/30"
                  />
                  <div className="relative z-10 p-6 sm:p-8 flex flex-col justify-between w-full gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setProfileModalUserId(currentUserId)}
                        className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-black/35 border border-white/15 text-xs font-bold text-indigo-100 cursor-pointer"
                      >
                        <HubAvatar avatarId={studentAvatarId} name={studentDisplayName} size="xs" />
                        <span>{studentDisplayName}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onAskAiQuick(
                            isAr
                              ? `أعطني فكرة نقاش أو تحدي مذاكرة لمادتي ${subjectsList[0] || 'Physics'}`
                              : `Suggest a study discussion topic for ${subjectsList[0] || 'Physics'}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-cyan-500/20 border border-cyan-300/35 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/30 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{isAr ? 'اسأل المساعد الذكي' : 'Ask AI'}</span>
                      </button>
                    </div>

                    <div className="max-w-xl ms-auto text-end space-y-2">
                      <h1 className="font-display text-2xl sm:text-3xl font-black text-white">
                        {isAr ? 'مرحباً بك في مركز المذاكرة!' : 'Welcome to Study Hub!'}
                      </h1>
                      <p className="text-xs sm:text-sm text-indigo-100/90 leading-relaxed">
                        {isAr
                          ? 'مجتمعك الطلابي ومكانك للتعلم التشاركي، غرف المذاكرة، والفرق الدراسية وتحقيق المزيد من الإنجازات.'
                          : 'Your collaborative student world for peer knowledge sharing, virtual study rooms, squads, and verified challenges.'}
                      </p>
                      <div className="pt-2 flex flex-wrap justify-end gap-2.5">
                        <button
                          type="button"
                          onClick={() => setShowAiRecsPanel((v) => !v)}
                          className="px-5 py-2.5 rounded-full bg-gradient-to-r from-[#A855F7] to-[#6366F1] hover:opacity-95 text-xs font-extrabold text-white shadow-[0_0_20px_rgba(168,85,247,0.5)] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <span>{isAr ? 'اكتشف المزيد' : 'Explore Recommendations'}</span>
                          {isAr ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quick Access 2x3 Grid */}
                <div className="lg:col-span-4 rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-extrabold text-white flex items-center gap-2">
                      <Zap className="w-4 h-4 text-amber-300" />
                      <span>{isAr ? 'أسرع وصول' : 'Quick Access'}</span>
                    </h2>
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {(
                      [
                        {
                          ar: 'ابحث عن فريق',
                          en: 'Find Squad',
                          icon: Compass,
                          color: 'text-cyan-300',
                          action: () => setActiveTab('squads'),
                        },
                        {
                          ar: 'انضم لغرفة',
                          en: 'Join Room',
                          icon: Headphones,
                          color: 'text-violet-300',
                          action: () => setActiveTab('rooms'),
                        },
                        {
                          ar: 'إنشاء غرفة',
                          en: 'Create Room',
                          icon: Plus,
                          color: 'text-emerald-300',
                          action: () => {
                            setOpenCreateRoom(true);
                            setActiveTab('rooms');
                          },
                        },
                        {
                          ar: 'مشاركة مصدر',
                          en: 'Share Resource',
                          icon: Share2,
                          color: 'text-sky-300',
                          action: () => {
                            setOpenShareResource(true);
                            setActiveTab('library');
                          },
                        },
                        {
                          ar: 'التحديات',
                          en: 'Challenges',
                          icon: Trophy,
                          color: 'text-amber-300',
                          action: () => setActiveTab('challenges'),
                        },
                        {
                          ar: 'إنشاء منشور',
                          en: 'Create Post',
                          icon: MessageSquare,
                          color: 'text-pink-300',
                          action: () => {
                            setOpenComposePost(true);
                            setActiveTab('community');
                          },
                        },
                      ] as const
                    ).map((q, idx) => {
                      const QIcon = q.icon;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={q.action}
                          className="p-3 rounded-2xl bg-[#241D5E]/80 hover:bg-[#31287B] border border-white/10 hover:border-cyan-300/40 flex flex-col items-center justify-center gap-2 text-center transition-all cursor-pointer"
                        >
                          <div className={`w-9 h-9 rounded-xl bg-white/10 flex items-center justify-center ${q.color}`}>
                            <QIcon className="w-4 h-4" />
                          </div>
                          <span className="text-[11px] font-bold text-indigo-50 leading-tight">
                            {isAr ? q.ar : q.en}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* OPTIONAL AI RECOMMENDATIONS BAR (DISMISSIBLE, SAFE NON-PRIVATE SIGNALS ONLY) */}
              {showAiRecsPanel && (overview?.recommendations?.length || 0) > 0 && (
                <div className="rounded-3xl bg-gradient-to-r from-[#1D1654] via-[#261B66] to-[#172158] border border-cyan-300/30 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-extrabold text-cyan-300 flex items-center gap-2">
                      <Sparkles className="w-4 h-4" />
                      <span>
                        {isAr ? 'ترشيحات ذكية مخصصة لموادك العامة واهتماماتك' : 'Smart Hub Recommendations'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAiRecsPanel(false)}
                      className="text-indigo-200 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                    {(overview?.recommendations || []).map((rec) => (
                      <div
                        key={rec.key}
                        className="p-3 rounded-2xl bg-[#110C33]/90 border border-white/10 flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-bold text-white line-clamp-1">
                            {isAr ? rec.titleAr : rec.titleEn}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDismissRec(rec.key)}
                            title={isAr ? 'إخفاء' : 'Dismiss'}
                            className="text-indigo-300/70 hover:text-white cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[11px] text-indigo-200/80">{isAr ? rec.reasonAr : rec.reasonEn}</p>
                        <button
                          type="button"
                          onClick={() => {
                            if (rec.kind === 'room') {
                              setTargetRoomId(rec.targetId);
                              setActiveTab('rooms');
                            } else if (rec.kind === 'squad') {
                              setTargetSquadId(rec.targetId);
                              setActiveTab('squads');
                            } else if (rec.kind === 'challenge') {
                              setTargetChallengeId(rec.targetId);
                              setActiveTab('challenges');
                            } else if (rec.kind === 'event') {
                              setActiveTab('events');
                            } else {
                              setActiveTab('community');
                            }
                          }}
                          className="text-[11px] font-extrabold text-cyan-300 hover:text-cyan-200 text-start cursor-pointer"
                        >
                          {isAr ? 'استكشف الآن ←' : 'Explore →'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* ROW 2: FEATURED STUDENTS (6 cols) + STUDY ROOMS (6 cols) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Featured Students */}
                <section className="lg:col-span-6 rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                      <Star className="w-4 h-4 text-amber-300 fill-amber-300" />
                      <span>{isAr ? 'طلابنا المميزين' : 'Featured Students'}</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('featured')}
                      className="text-xs font-bold text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'عرض الكل ←' : 'View All →'}
                    </button>
                  </div>

                  {(overview?.featuredStudents || []).length === 0 ? (
                    <div className="rounded-2xl bg-[#231C5E]/50 border border-dashed border-white/15 p-5 text-center space-y-1.5">
                      <p className="text-xs font-bold text-indigo-100">
                        {isAr ? 'لا يوجد طلاب مميزون بعد' : 'No featured contributors yet'}
                      </p>
                      <p className="text-[11px] text-indigo-200/75">
                        {isAr
                          ? 'يظهر هنا الطلاب الحقيقيون تلقائياً عند مشاركة منشورات أو ملخصات أو إتمام أهداف المذاكرة.'
                          : 'Real students appear here automatically after sharing helpful posts, resources, or completing room goals.'}
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {(overview?.featuredStudents || []).slice(0, 4).map((st) => (
                        <button
                          key={st.userId}
                          type="button"
                          onClick={() => setProfileModalUserId(st.userId)}
                          className="p-3 rounded-2xl bg-[#231C5E]/75 hover:bg-[#2E2575] border border-white/10 hover:border-cyan-300/40 flex flex-col items-center text-center gap-2 transition-all cursor-pointer"
                        >
                          <HubAvatar avatarId={st.avatarId} name={st.displayName} size="md" crown />
                          <div className="w-full">
                            <div className="text-xs font-extrabold text-white truncate">{st.displayName}</div>
                            <div className="text-[10px] text-amber-300 font-semibold truncate mt-0.5">
                              {isAr ? st.categoryLabelAr : st.categoryLabelEn}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </section>

                {/* Study Rooms Preview */}
                <section className="lg:col-span-6 rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-base font-extrabold text-white flex items-center gap-2">
                      <Headphones className="w-4 h-4 text-cyan-300" />
                      <span>{isAr ? 'غرف المذاكرة' : 'Study Rooms'}</span>
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('rooms')}
                      className="text-xs font-bold text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'عرض الكل ←' : 'View All →'}
                    </button>
                  </div>

                  {!overview?.rooms?.silentTop && !overview?.rooms?.discussionTop ? (
                    <div className="rounded-2xl bg-[#231C5E]/50 border border-dashed border-white/15 p-5 text-center space-y-2.5">
                      <p className="text-xs font-bold text-indigo-100">
                        {isAr ? 'لا توجد غرف مذاكرة نشطة حالياً' : 'No active study rooms yet'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenCreateRoom(true);
                          setActiveTab('rooms');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-extrabold text-white cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isAr ? 'إنشاء غرفة مذاكرة' : 'Create Study Room'}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {[overview?.rooms?.silentTop, overview?.rooms?.discussionTop]
                        .filter(Boolean)
                        .map((rm: any) => {
                          const isSilent = rm.room_type === 'silent';
                          return (
                            <div
                              key={rm.id}
                              className="rounded-2xl bg-[#231C5E]/80 border border-white/10 overflow-hidden flex flex-col justify-between"
                            >
                              <div className="relative h-24">
                                <img
                                  src={isSilent ? STUDY_HUB_MEDIA.silentRoom : STUDY_HUB_MEDIA.discussionRoom}
                                  alt={rm.name}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                                <div className="absolute inset-0 bg-gradient-to-t from-[#231C5E] via-transparent to-transparent" />
                              </div>
                              <div className="p-3.5 space-y-2">
                                <div>
                                  <div className="text-xs font-extrabold text-white truncate">{rm.name}</div>
                                  <div className="text-[11px] text-emerald-300 font-bold tabular-nums mt-0.5">
                                    {rm.participant_count} {isAr ? 'طالب الآن' : 'studying now'}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTargetRoomId(rm.id);
                                    setActiveTab('rooms');
                                  }}
                                  className="w-full py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-extrabold text-white cursor-pointer"
                                >
                                  {isAr ? 'انضم الآن' : 'Join Now'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </section>
              </div>

              {/* ROW 3: 4 EQUAL CARDS (RECENT POST, UPCOMING EVENT, MY SQUAD, CHALLENGE ARENA) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
                {/* Recent Post Preview */}
                <section className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                      <MessageSquare className="w-4 h-4 text-cyan-300" />
                      <span>{isAr ? 'أحدث المشاركات' : 'Recent Posts'}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('community')}
                      className="text-[11px] text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'عرض الكل' : 'All'}
                    </button>
                  </div>
                  {overview?.recentPosts?.[0] ? (
                    (() => {
                      const p = overview.recentPosts[0];
                      return (
                        <div className="space-y-3">
                          <button
                            type="button"
                            onClick={() => setProfileModalUserId(p.user_id)}
                            className="flex items-center gap-2.5 text-start cursor-pointer"
                          >
                            <HubAvatar avatarId={p.avatar_id} name={p.display_name} size="sm" />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-white truncate">{p.display_name}</div>
                              <div className="text-[10px] text-indigo-300">{p.subject_name}</div>
                            </div>
                          </button>
                          <p
                            onClick={() => setActiveTab('community')}
                            className="text-xs text-indigo-100 line-clamp-2 leading-relaxed cursor-pointer hover:text-cyan-200"
                          >
                            {p.title}
                          </p>
                          <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs text-indigo-200 tabular-nums">
                            <button
                              type="button"
                              onClick={() => handleDashboardReactPost(p.id)}
                              className={`inline-flex items-center gap-1 cursor-pointer ${
                                p.i_reacted ? 'text-rose-400 font-bold' : 'hover:text-rose-300'
                              }`}
                            >
                              <Heart className={`w-3.5 h-3.5 ${p.i_reacted ? 'fill-rose-400' : ''}`} />
                              <span>{p.helpful_count}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveTab('community')}
                              className="inline-flex items-center gap-1 hover:text-cyan-300 cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              <span>{p.comments_count}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <p className="text-xs text-indigo-200/75">{isAr ? 'لا توجد مشاركات بعد' : 'No posts yet'}</p>
                  )}
                </section>

                {/* Upcoming Events Preview */}
                <section className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-sky-300" />
                      <span>{isAr ? 'الفعاليات القادمة' : 'Upcoming Events'}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('events')}
                      className="text-[11px] text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'عرض الكل' : 'All'}
                    </button>
                  </div>
                  {overview?.upcomingEvents?.[0] ? (
                    (() => {
                      const ev = overview.upcomingEvents[0];
                      return (
                        <div className="space-y-3">
                          <div className="flex items-center gap-3">
                            <CalendarEventSvg className="w-14 h-14 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-white line-clamp-1">{ev.title}</div>
                              <div className="text-[11px] text-cyan-300 mt-0.5">{formatLocalEventTime(ev.starts_at)}</div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDashboardRegisterEvent(ev.id)}
                            className={`w-full py-2 rounded-xl text-xs font-extrabold cursor-pointer ${
                              ev.is_registered
                                ? 'bg-emerald-500/25 border border-emerald-400/35 text-emerald-200'
                                : 'bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-white'
                            }`}
                          >
                            {ev.is_registered
                              ? isAr
                                ? 'تم التسجيل ✓'
                                : 'Registered ✓'
                              : isAr
                              ? 'سجل الآن'
                              : 'Register Now'}
                          </button>
                        </div>
                      );
                    })()
                  ) : (
                    <p className="text-xs text-indigo-200/75">{isAr ? 'لا توجد فعاليات قادمة' : 'No upcoming events'}</p>
                  )}
                </section>

                {/* My Study Squad Preview */}
                <section className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                      <Users className="w-4 h-4 text-violet-300" />
                      <span>{isAr ? 'فريقي الدراسي' : 'My Study Squad'}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('squads')}
                      className="text-[11px] text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'عرض الكل' : 'All'}
                    </button>
                  </div>
                  {overview?.mySquads?.[0] ? (
                    (() => {
                      const sq = overview.mySquads[0];
                      return (
                        <div className="space-y-3">
                          <div>
                            <div className="text-xs font-extrabold text-white truncate">{sq.name}</div>
                            <div className="text-[11px] text-indigo-200 tabular-nums mt-0.5">
                              {sq.member_count} {isAr ? 'أعضاء' : 'members'}
                            </div>
                          </div>
                          <div className="flex -space-x-2 rtl:space-x-reverse">
                            {sq.members.slice(0, 5).map((m) => (
                              <HubAvatar key={m.user_id} avatarId={m.avatar_id} name={m.display_name} size="xs" />
                            ))}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setTargetSquadId(sq.id);
                              setActiveTab('squads');
                            }}
                            className="w-full py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-extrabold text-white cursor-pointer"
                          >
                            {isAr ? 'عرض الفريق' : 'Open Squad'}
                          </button>
                        </div>
                      );
                    })()
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab('squads')}
                      className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
                    >
                      {isAr ? 'اختر فريقك الدراسي' : 'Find Your Squad'}
                    </button>
                  )}
                </section>

                {/* Challenge Arena Preview */}
                <section className="rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                      <Trophy className="w-4 h-4 text-amber-300" />
                      <span>{isAr ? 'ساحة التحديات' : 'Challenge Arena'}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('challenges')}
                      className="text-[11px] text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'عرض الكل' : 'All'}
                    </button>
                  </div>
                  {overview?.challenges?.[0] ? (
                    (() => {
                      const ch = overview.challenges[0];
                      return (
                        <div className="space-y-3">
                          <div className="flex items-center gap-3">
                            <TrophyArtworkSvg className="w-14 h-14 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-white line-clamp-1">
                                {isAr ? ch.title_ar : ch.title_en}
                              </div>
                              <div className="text-[11px] text-amber-300 tabular-nums mt-0.5">
                                {ch.question_count || 3} {isAr ? 'أسئلة' : 'Qs'} · +{ch.xp_reward} XP
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setTargetChallengeId(ch.id);
                              setActiveTab('challenges');
                            }}
                            className="w-full py-2 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-xs font-extrabold text-white cursor-pointer"
                          >
                            {isAr ? 'ابدأ التحدي' : 'Start Challenge'}
                          </button>
                        </div>
                      );
                    })()
                  ) : null}
                </section>
              </div>

              {/* ROW 4: LEVEL/XP + ACHIEVEMENTS + MY PROJECTS + KNOWLEDGE LIBRARY 4 TILES */}
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-12 gap-5">
                {/* Level & XP (3 cols) */}
                <section className="xl:col-span-3 rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-white">
                      {isAr ? 'مستواك في مركز المذاكرة' : 'Your SmartEdu Level'}
                    </h3>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#4F46E5] border border-violet-200/40 flex flex-col items-center justify-center shadow-[0_0_18px_rgba(139,92,246,0.45)] shrink-0">
                      <span className="text-[9px] uppercase text-indigo-100">{isAr ? 'مستوى' : 'Level'}</span>
                      <span className="font-display text-xl font-black text-white tabular-nums">{progress.level}</span>
                    </div>
                    <div className="flex-1 space-y-1.5">
                      <div className="flex justify-between text-xs text-indigo-100 tabular-nums">
                        <span>{progress.totalPoints} XP</span>
                        <span className="text-cyan-300 font-bold">{xpPct}%</span>
                      </div>
                      <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4]"
                          style={{ width: `${xpPct}%` }}
                        />
                      </div>
                      <div className="text-[10px] text-indigo-300">
                        {isAr ? 'موحد مع نقاطك في المغامرة الذكية' : 'Unified with SmartEdu XP'}
                      </div>
                    </div>
                  </div>
                </section>

                {/* Community Achievements (3 cols) */}
                <section className="xl:col-span-3 rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-amber-300" />
                      <span>{isAr ? 'إنجازاتك' : 'Achievements'}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => onNavigate('quests')}
                      className="text-[11px] text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'المغامرة الذكية' : 'Quests'}
                    </button>
                  </div>
                  <div className="flex items-center gap-3">
                    <TrophyArtworkSvg className="w-12 h-12 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-amber-300 tabular-nums">
                        {progress.totalPoints} {isAr ? 'نقطة موثقة' : 'Verified XP'}
                      </div>
                      <div className="text-[11px] text-indigo-100/85 truncate mt-0.5">
                        {progress.achievements?.[0]
                          ? isAr
                            ? progress.achievements[0].title_ar
                            : progress.achievements[0].title_en
                          : isAr
                          ? 'مساهم نشط في المجتمع التعليمي'
                          : 'Active Community Learner'}
                      </div>
                    </div>
                  </div>
                </section>

                {/* My Projects (3 cols) */}
                <section className="xl:col-span-3 rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                      <FolderKanban className="w-4 h-4 text-emerald-300" />
                      <span>{isAr ? 'مشاريعي' : 'My Projects'}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('projects')}
                      className="text-[11px] text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'عرض الكل' : 'All'}
                    </button>
                  </div>
                  {overview?.myProjects?.[0] ? (
                    (() => {
                      const pr = overview.myProjects[0];
                      const pct = pr.progress_percent ?? pr.progressPercent ?? 0;
                      return (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-white truncate">{pr.title}</span>
                            <span className="font-extrabold text-cyan-300 tabular-nums">{pct}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#06B6D4] to-[#10B981]"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <div className="flex -space-x-2 rtl:space-x-reverse">
                              {(pr.members || []).slice(0, 3).map((m) => (
                                <HubAvatar key={m.user_id} avatarId={m.avatar_id} name={m.display_name} size="xs" />
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={() => setActiveTab('projects')}
                              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-[#8B5CF6] to-[#6366F1] text-[11px] font-extrabold text-white cursor-pointer"
                            >
                              {isAr ? 'متابعة' : 'Continue'}
                            </button>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <button
                      type="button"
                      onClick={() => setActiveTab('projects')}
                      className="py-2 rounded-xl bg-white/10 text-xs font-bold text-white cursor-pointer"
                    >
                      {isAr ? 'بدء مشروع جديد' : 'Start a Project'}
                    </button>
                  )}
                </section>

                {/* Knowledge Library 4 Visual Cards (3 cols) */}
                <section className="xl:col-span-3 rounded-3xl bg-[#191445]/95 border border-violet-300/25 p-5 flex flex-col justify-between space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-extrabold text-white flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4 text-cyan-300" />
                      <span>{isAr ? 'المكتبة المعرفية' : 'Knowledge Library'}</span>
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('library')}
                      className="text-[11px] text-indigo-200 hover:text-cyan-300 cursor-pointer"
                    >
                      {isAr ? 'عرض الكل' : 'All'}
                    </button>
                  </div>
                  {(overview?.resources || []).length === 0 ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenShareResource(true);
                        setActiveTab('library');
                      }}
                      className="py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-white cursor-pointer"
                    >
                      {isAr ? 'مشاركة أول مصدر تعليمي' : 'Share First Resource'}
                    </button>
                  ) : (
                    <div className="grid grid-cols-4 gap-2">
                      {(overview?.resources || []).slice(0, 4).map((resItem) => (
                        <button
                          key={resItem.id}
                          type="button"
                          onClick={() => setActiveTab('library')}
                          className="p-2 rounded-2xl bg-[#231C5E]/80 hover:bg-[#31287B] border border-white/10 flex flex-col items-center gap-1.5 text-center cursor-pointer"
                        >
                          <ResourceThumbArtwork type={resItem.resource_type} className="w-10 h-10" />
                          <span className="text-[10px] font-bold text-indigo-100 line-clamp-1 w-full">
                            {resItem.subject_name}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            </div>
          )
        )}

        {/* =============================================================== */}
        {/* SUB-SECTION TABS                                                */}
        {/* =============================================================== */}
        {activeTab === 'community' && (
          <CommunityFeedTab
            lang={lang}
            currentUserId={currentUserId}
            channels={overview?.channels || []}
            followedChannels={overview?.followedChannels || []}
            subjectsList={subjectsList}
            openComposeInitially={openComposePost}
            onClearCompose={() => setOpenComposePost(false)}
            onOpenProfile={(uid) => setProfileModalUserId(uid)}
            onOpenReport={(targetType, targetId, label) => setReportTarget({ targetType, targetId, label })}
            onOverviewChanged={refreshAll}
          />
        )}

        {activeTab === 'featured' && (
          <FeaturedStudentsTab
            lang={lang}
            onOpenProfile={(uid) => setProfileModalUserId(uid)}
            onOpenOwnPrivacy={() => setProfileModalUserId(currentUserId)}
          />
        )}

        {activeTab === 'rooms' && (
          <StudyRoomsTab
            lang={lang}
            currentUserId={currentUserId}
            subjectsList={subjectsList}
            initialRoomId={targetRoomId}
            initialOpenCreate={openCreateRoom}
            onClearInitial={() => {
              setTargetRoomId(null);
              setOpenCreateRoom(false);
            }}
            onOpenProfile={(uid) => setProfileModalUserId(uid)}
            onOpenReport={(targetType, targetId, label) => setReportTarget({ targetType, targetId, label })}
            onOverviewChanged={refreshAll}
          />
        )}

        {activeTab === 'squads' && (
          <StudySquadsTab
            lang={lang}
            currentUserId={currentUserId}
            subjectsList={subjectsList}
            initialSquadId={targetSquadId}
            onClearInitial={() => setTargetSquadId(null)}
            onOpenProfile={(uid) => setProfileModalUserId(uid)}
            onOpenReport={(targetType, targetId, label) => setReportTarget({ targetType, targetId, label })}
            onOverviewChanged={refreshAll}
          />
        )}

        {activeTab === 'challenges' && (
          <ChallengeArenaTab
            lang={lang}
            initialChallengeId={targetChallengeId}
            onClearInitial={() => setTargetChallengeId(null)}
            onOverviewChanged={refreshAll}
          />
        )}

        {activeTab === 'library' && (
          <KnowledgeLibraryTab
            lang={lang}
            currentUserId={currentUserId}
            subjectsList={subjectsList}
            initialOpenShare={openShareResource}
            onClearInitial={() => setOpenShareResource(false)}
            onOpenProfile={(uid) => setProfileModalUserId(uid)}
            onOpenReport={(targetType, targetId, label) => setReportTarget({ targetType, targetId, label })}
            onOpenMaterial={onOpenMaterial}
            onOverviewChanged={refreshAll}
          />
        )}

        {activeTab === 'projects' && (
          <ProjectCollaborationTab lang={lang} onOverviewChanged={refreshAll} />
        )}

        {activeTab === 'events' && (
          <EventsMeetupsTab lang={lang} subjectsList={subjectsList} onOverviewChanged={refreshAll} />
        )}
      </div>

      {/* PUBLIC PROFILE & PRIVACY SETTINGS MODAL */}
      {profileModalUserId !== null && (
        <StudentProfileModal
          lang={lang}
          userId={profileModalUserId}
          onClose={() => setProfileModalUserId(null)}
          onProfileSaved={refreshAll}
          onOpenReport={(targetType, targetId, label) => {
            setProfileModalUserId(null);
            setReportTarget({ targetType, targetId, label });
          }}
        />
      )}

      {/* SAFETY REPORT MODAL */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md rounded-3xl bg-[#171242] border border-amber-300/35 p-6 text-white space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2 font-display text-sm font-extrabold text-amber-200">
                <Flag className="w-4 h-4" />
                <span>{isAr ? 'الإبلاغ لحماية المجتمع' : 'Report Safety Concern'}</span>
              </div>
              <button type="button" onClick={() => setReportTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-indigo-200 truncate">{reportTarget.label}</div>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            >
              <option value="off_topic">{isAr ? 'محتوى غير تعليمي أو خارج السياق' : 'Off-topic or non-educational'}</option>
              <option value="pii_sharing">{isAr ? 'مشاركة بيانات شخصية أو تواصل' : 'Personal contact info sharing'}</option>
              <option value="inappropriate">{isAr ? 'أسلوب غير لائق أو مسيء' : 'Disrespectful or abusive behavior'}</option>
              <option value="misleading">{isAr ? 'معلومات دراسية غير دقيقة' : 'Inaccurate study information'}</option>
            </select>
            <textarea
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder={isAr ? 'أضف تفاصيل إضافية (اختياري)...' : 'Additional details (optional)...'}
              className="w-full px-3 py-2 rounded-xl bg-[#100C31] border border-white/15 text-xs text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 rounded-xl bg-white/10 text-xs text-white cursor-pointer"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={reportSending}
                className="px-5 py-2 rounded-xl bg-amber-500 text-[#1E1B4B] text-xs font-extrabold cursor-pointer"
              >
                {reportSending ? '...' : isAr ? 'إرسال البلاغ' : 'Submit Report'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
