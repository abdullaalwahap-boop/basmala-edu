import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CalendarDays, CheckCircle2, Globe, Menu } from 'lucide-react';
import { apiRequest, getLocalizedError } from '../api';
import { getTranslations } from '../i18n/translations';
import { DashboardSnapshot, Language, NavSection, StudyPlanOverview } from '../types';
import { InitialPlanScreen } from './study-plan/InitialPlanScreen';
import { ActivePlanDashboard } from './study-plan/ActivePlanDashboard';
import { SoundControlsPill } from './SoundControlsPill';

interface StudyPlanViewProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onToggleLang: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (nav: NavSection) => void;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  onBuddyEvent: (msgEn: string, msgAr: string) => void;
  onOpenQuiz: (quizId: number) => void;
  onOpenMaterial?: (materialId: number) => void;
}

export const StudyPlanView: React.FC<StudyPlanViewProps> = ({
  lang,
  snapshot,
  onToggleLang,
  onOpenMobileMenu,
  onNavigate,
  onRefreshSnapshot,
  onBuddyEvent,
  onOpenQuiz,
  onOpenMaterial,
}) => {
  const t = getTranslations(lang);
  const isAr = lang === 'ar';

  const [overview, setOverview] = useState<StudyPlanOverview | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [showNotifDropdown, setShowNotifDropdown] = useState(false);

  const loadOverview = useCallback(async (offset: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<StudyPlanOverview>(`/api/study-plan/overview?weekOffset=${offset}`);
      setOverview(data);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    loadOverview(weekOffset);
  }, [loadOverview, weekOffset]);

  const showToast = (msg?: string) => {
    if (!msg) return;
    setToastMsg(msg);
    setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const handleMarkNotificationsRead = async () => {
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      const snap = await apiRequest<DashboardSnapshot>('/api/dashboard');
      onRefreshSnapshot(snap);
      await loadOverview(weekOffset);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    }
  };

  const planNotifs = overview?.notifications || snapshot.notifications || [];
  const unreadCount = planNotifs.filter((n) => n.is_read === 0).length || snapshot.unreadNotifications;

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#0D0A2B] via-[#171243] to-[#100C33] text-white px-4 sm:px-7 py-5">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* COSMIC HEADER */}
        <header className="flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              className="sm:hidden p-2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-[#181343] border border-violet-300/30 text-white cursor-pointer shrink-0"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-gradient-to-br from-[#8B5CF6] to-[#22D3EE] text-white flex items-center justify-center shadow-[0_0_22px_rgba(139,92,246,0.45)] shrink-0">
              <CalendarDays className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>

            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-2xl font-extrabold text-white leading-tight truncate">
                {t.studyPlanPage.title}
              </h1>
              <p className="hidden sm:block text-xs sm:text-sm text-indigo-200/85 truncate">
                {t.studyPlanPage.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 relative">
            <button
              type="button"
              onClick={onToggleLang}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 min-h-[40px] sm:min-h-0 sm:py-1.5 rounded-full bg-white/10 border border-violet-300/30 text-xs font-bold text-indigo-100 hover:bg-white/15 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-cyan-300" />
              <span className="hidden sm:inline">{t.sidebar.switchLang}</span>
              <span className="sm:hidden">{lang === 'ar' ? 'EN' : 'AR'}</span>
            </button>

            <SoundControlsPill lang={lang} />

            <div className="relative">
              <button
                type="button"
                onClick={() => setShowNotifDropdown((p) => !p)}
                className="relative w-10 h-10 rounded-full bg-white/10 border border-violet-300/30 text-white flex items-center justify-center hover:bg-white/15 cursor-pointer"
                aria-label={t.sidebar.notifications}
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -end-1 min-w-5 h-5 px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow">
                    {unreadCount}
                  </span>
                )}
              </button>

              {showNotifDropdown && (
                <div className="absolute end-0 mt-2 w-80 max-w-[90vw] bg-[#181343] rounded-2xl border border-violet-300/30 shadow-2xl z-40 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <span className="text-xs font-extrabold text-white">
                      {isAr ? 'تنبيهات خطتك' : 'Study Plan Notifications'}
                    </span>
                    <button
                      type="button"
                      onClick={handleMarkNotificationsRead}
                      className="text-[11px] font-bold text-cyan-300 hover:underline cursor-pointer"
                    >
                      {isAr ? 'تحديد الكل كمقروء' : 'Mark read'}
                    </button>
                  </div>
                  {planNotifs.length === 0 ? (
                    <div className="py-4 text-center text-xs text-indigo-300">
                      {isAr ? 'مفيش تنبيهات جديدة دلوقتي.' : 'No notifications yet.'}
                    </div>
                  ) : (
                    <div className="max-h-60 overflow-y-auto space-y-2">
                      {planNotifs.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className={`p-2.5 rounded-xl border text-xs ${
                            n.is_read === 0
                              ? 'bg-violet-500/20 border-violet-400/35'
                              : 'bg-white/5 border-white/10'
                          }`}
                        >
                          <div className="font-bold text-white">{isAr ? n.title_ar : n.title_en}</div>
                          <div className="text-indigo-200/85 mt-0.5">{isAr ? n.message_ar : n.message_en}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="w-10 h-10 rounded-full bg-gradient-to-br from-[#8B5CF6] to-[#6366F1] text-white text-sm font-extrabold flex items-center justify-center shadow-md ring-2 ring-violet-300/50 cursor-pointer"
              title={snapshot.user.full_name}
            >
              {snapshot.user.full_name.slice(0, 1).toUpperCase()}
            </button>
          </div>
        </header>

        {/* Subtle Encouraging Toast */}
        {toastMsg && (
          <div className="p-3.5 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-xs sm:text-sm font-bold text-emerald-100 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>{toastMsg}</span>
            </span>
            <button type="button" onClick={() => setToastMsg(null)} className="text-emerald-200 font-extrabold cursor-pointer">×</button>
          </div>
        )}

        {error && (
          <div className="p-4 rounded-2xl bg-rose-500/20 border border-rose-400/40 text-sm text-rose-100">
            {error}
          </div>
        )}

        {/* EXCLUSIVE STATE RENDERING: Screen 1 OR Screen 2 (Never Simultaneously) */}
        {loading && !overview ? (
          <div className="py-20 text-center text-sm font-semibold text-indigo-200">
            {isAr ? 'بنحمل خطتك الدراسية...' : 'Loading your study plan...'}
          </div>
        ) : overview && !overview.hasActivePlan ? (
          <InitialPlanScreen
            lang={lang}
            isAppliedTech={snapshot.profile.system_code === 'applied_tech'}
            overview={overview}
            onPlanActivated={(nextOv, nextSnap) => {
              setOverview(nextOv);
              onRefreshSnapshot(nextSnap);
              showToast(isAr ? 'جدولك الأسبوعي جاهز! يلا نبدأ.' : 'Your weekly plan is ready!');
            }}
            onBuddyEvent={onBuddyEvent}
          />
        ) : overview && overview.hasActivePlan ? (
          <ActivePlanDashboard
            lang={lang}
            overview={overview}
            onWeekOffsetChange={(nextOffset) => setWeekOffset(nextOffset)}
            onOverviewAndSnapshotUpdated={(nextOv, nextSnap, toast) => {
              setOverview(nextOv);
              if (nextSnap) onRefreshSnapshot(nextSnap);
              if (toast) showToast(toast);
            }}
            onBuddyEvent={onBuddyEvent}
            onNavigate={onNavigate}
            onOpenQuiz={onOpenQuiz}
            onOpenMaterial={onOpenMaterial}
          />
        ) : null}
      </div>
    </div>
  );
};
