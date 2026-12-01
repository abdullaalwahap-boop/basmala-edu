import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { apiRequest } from '../api';
import { DashboardSnapshot, Language } from '../types';
import { playSfx } from '../utils/soundEngine';
import { SpeakAiButton } from './SpeakAiButton';

interface NotificationsBellProps {
  lang: Language;
  snapshot: DashboardSnapshot;
  onRefreshSnapshot: (next: DashboardSnapshot) => void;
  variant?: 'pill' | 'rounded' | 'square';
}

export const NotificationsBell: React.FC<NotificationsBellProps> = ({
  lang,
  snapshot,
  onRefreshSnapshot,
  variant = 'pill',
}) => {
  const isAr = lang === 'ar';
  const [open, setOpen] = useState(false);
  const [marking, setMarking] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleMarkAllRead = async () => {
    if (marking) return;
    setMarking(true);
    try {
      const res = await apiRequest<{ snapshot?: DashboardSnapshot }>('/api/notifications/read-all', {
        method: 'PATCH',
      });
      playSfx('success');
      if (res?.snapshot) {
        onRefreshSnapshot(res.snapshot);
      } else {
        onRefreshSnapshot({
          ...snapshot,
          unreadNotifications: 0,
          notifications: snapshot.notifications.map((n) => ({ ...n, is_read: 1 })),
        });
      }
    } catch {
      // ignore transient error
    } finally {
      setMarking(false);
    }
  };

  const btnShape =
    variant === 'pill'
      ? 'w-9 h-9 rounded-full'
      : variant === 'rounded'
        ? 'p-2 rounded-xl'
        : 'p-2 rounded-lg';

  const notifSummaryText = snapshot.notifications
    .slice(0, 4)
    .map((n) => `${isAr ? n.title_ar : n.title_en}: ${isAr ? n.message_ar : n.message_en}`)
    .join('. ');

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) {
            playSfx(snapshot.unreadNotifications > 0 ? 'notification' : 'tap');
          }
        }}
        className={`relative ${btnShape} bg-white/10 hover:bg-white/20 border border-white/20 text-indigo-100 hover:text-white flex items-center justify-center transition-colors cursor-pointer`}
        aria-label={isAr ? 'الإشعارات' : 'Notifications'}
        title={isAr ? 'الإشعارات' : 'Notifications'}
      >
        <Bell className="w-4 h-4" />
        {snapshot.unreadNotifications > 0 && (
          <span className="absolute -top-1 -end-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center tabular-nums shadow">
            {snapshot.unreadNotifications}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute end-0 mt-2 w-[calc(100vw-1.75rem)] max-w-sm sm:w-96 rounded-2xl bg-[#181343] border border-violet-300/30 shadow-[0_20px_50px_rgba(7,5,24,0.75)] p-3.5 z-50 text-start">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10 flex-wrap">
            <span className="font-display text-xs font-extrabold text-white">
              {isAr ? 'الإشعارات' : 'Notifications'}
            </span>
            <div className="flex items-center gap-2">
              {snapshot.notifications.length > 0 && (
                <SpeakAiButton
                  id="notifications-bell-read"
                  text={notifSummaryText}
                  lang={lang}
                  compact
                  labelAr="قراءة صوتية"
                  labelEn="Read Aloud"
                />
              )}
              {snapshot.unreadNotifications > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  disabled={marking}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300 hover:text-cyan-200 cursor-pointer disabled:opacity-60"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{isAr ? 'تحديد الكل كمقروء' : 'Mark all read'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-white/10 mt-1">
            {snapshot.notifications.length === 0 ? (
              <p className="py-5 text-xs text-indigo-200/70 text-center">
                {isAr ? 'لا توجد إشعارات حالياً.' : 'All caught up!'}
              </p>
            ) : (
              snapshot.notifications.slice(0, 8).map((n) => (
                <div
                  key={n.id}
                  className={`py-2.5 px-1.5 rounded-lg text-xs ${
                    n.is_read ? 'opacity-70' : 'bg-violet-500/10'
                  }`}
                >
                  <div className="font-bold text-white">{isAr ? n.title_ar : n.title_en}</div>
                  <div className="text-indigo-200/85 mt-0.5 leading-snug">
                    {isAr ? n.message_ar : n.message_en}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
