import React from 'react';
import heroStudentImg from '../../assets/images/studyhub_hero_student_1794755819709.jpg';
import silentRoomImg from '../../assets/images/studyhub_silent_room_1794755819585.jpg';
import discussionRoomImg from '../../assets/images/studyhub_discussion_room_1794755819465.jpg';
import avatarGirlHijabImg from '../../assets/images/studyhub_avatar_girl_hijab_1794755818838.jpg';
import avatarBoyGlassesImg from '../../assets/images/studyhub_avatar_boy_glasses_1794755820783.jpg';
import avatarRobotScholarImg from '../../assets/images/ai_robot_scholar_1794604338351.jpg';
import avatarGirlHeadphonesImg from '../../assets/images/hero_smart_edu_1794602922753.jpg';
import avatarQuestExplorerImg from '../../assets/images/quest_treasure_map_1794604337738.jpg';

export const STUDY_HUB_MEDIA = {
  heroStudent: heroStudentImg,
  silentRoom: silentRoomImg,
  discussionRoom: discussionRoomImg,
};

export const AVATAR_CATALOG: Array<{
  id: string;
  labelAr: string;
  labelEn: string;
  img: string;
  ring: string;
}> = [
  {
    id: 'girl_hijab',
    labelAr: 'طالبة متميزة',
    labelEn: 'Lavender Scholar',
    img: avatarGirlHijabImg,
    ring: 'from-fuchsia-400 to-violet-500',
  },
  {
    id: 'boy_glasses',
    labelAr: 'مفكر بالنظارة',
    labelEn: 'Curious Thinker',
    img: avatarBoyGlassesImg,
    ring: 'from-cyan-400 to-indigo-500',
  },
  {
    id: 'girl_headphones',
    labelAr: 'مستكشفة التركيز',
    labelEn: 'Focus Explorer',
    img: heroStudentImg,
    ring: 'from-violet-400 to-cyan-400',
  },
  {
    id: 'boy_hoodie',
    labelAr: 'رائد المذاكرة',
    labelEn: 'Study Voyager',
    img: avatarGirlHeadphonesImg,
    ring: 'from-amber-400 to-purple-500',
  },
  {
    id: 'robot_scholar',
    labelAr: 'رفيق الذكاء',
    labelEn: 'Cosmic Bot',
    img: avatarRobotScholarImg,
    ring: 'from-cyan-300 to-violet-500',
  },
  {
    id: 'star_explorer',
    labelAr: 'بطل المغامرة',
    labelEn: 'Quest Star',
    img: avatarQuestExplorerImg,
    ring: 'from-amber-300 to-pink-500',
  },
];

export const HubAvatar: React.FC<{
  avatarId?: string;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  crown?: boolean;
}> = ({ avatarId = 'girl_headphones', name, size = 'md', crown = false }) => {
  const entry = AVATAR_CATALOG.find((a) => a.id === avatarId) || AVATAR_CATALOG[2];
  const dim =
    size === 'xs'
      ? 'w-7 h-7'
      : size === 'sm'
      ? 'w-9 h-9'
      : size === 'md'
      ? 'w-12 h-12'
      : size === 'lg'
      ? 'w-16 h-16'
      : 'w-20 h-20';

  return (
    <div className={`relative inline-flex shrink-0 ${dim}`}>
      <div className={`w-full h-full rounded-full p-[2px] bg-gradient-to-br ${entry.ring} shadow-[0_0_16px_rgba(139,92,246,0.45)]`}>
        <div className="w-full h-full rounded-full overflow-hidden bg-[#1D164A] flex items-center justify-center">
          <img
            src={entry.img}
            alt={name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </div>
      {crown && (
        <span
          aria-hidden="true"
          className="absolute -top-1.5 -end-1 w-5 h-5 rounded-full bg-gradient-to-br from-amber-300 to-amber-500 text-[#1D1446] flex items-center justify-center shadow-md ring-2 ring-[#1B1445]"
        >
          <svg className="w-3 h-3" viewBox="0 0 24 24" fill="currentColor">
            <path d="M3 18h18v2H3v-2Zm0-2 2-9 4.5 3.5L12 5l2.5 5.5L19 7l2 9H3Z" />
          </svg>
        </span>
      )}
    </div>
  );
};

export const TrophyArtworkSvg: React.FC<{ className?: string }> = ({ className = 'w-16 h-16' }) => (
  <svg viewBox="0 0 96 96" className={className} fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="hubTrophyGold" x1="20" y1="12" x2="76" y2="82" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FDE047" />
        <stop offset="0.55" stopColor="#F59E0B" />
        <stop offset="1" stopColor="#B45309" />
      </linearGradient>
    </defs>
    <circle cx="48" cy="48" r="40" fill="rgba(245, 158, 11, 0.16)" />
    <path
      d="M30 22h36v14c0 12.5-8.1 22-18 22s-18-9.5-18-22V22Z"
      fill="url(#hubTrophyGold)"
      stroke="#FEF08A"
      strokeWidth="2"
    />
    <path d="M30 27H19c0 10 5 16 11 16M66 27h11c0 10-5 16-11 16" stroke="#FBBF24" strokeWidth="4" strokeLinecap="round" />
    <rect x="43" y="56" width="10" height="14" rx="2" fill="#D97706" />
    <rect x="31" y="70" width="34" height="9" rx="4" fill="#92400E" stroke="#FDE047" strokeWidth="1.5" />
    <path d="M48 31l2.8 5.6 6.2.9-4.5 4.3 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2-4.5-4.3 6.2-.9L48 31Z" fill="#FFFBEB" />
  </svg>
);

export const CalendarEventSvg: React.FC<{ className?: string }> = ({ className = 'w-16 h-16' }) => (
  <svg viewBox="0 0 96 96" className={className} fill="none" aria-hidden="true">
    <circle cx="48" cy="48" r="40" fill="rgba(56, 189, 248, 0.15)" />
    <rect x="18" y="24" width="60" height="54" rx="12" fill="#231D5E" stroke="#7DD3FC" strokeWidth="2" />
    <path d="M18 36c0-6.6 5.4-12 12-12h36c6.6 0 12 5.4 12 12v6H18v-6Z" fill="#7C3AED" />
    <rect x="30" y="16" width="6" height="14" rx="3" fill="#38BDF8" />
    <rect x="60" y="16" width="6" height="14" rx="3" fill="#38BDF8" />
    <rect x="28" y="48" width="10" height="8" rx="2" fill="#A78BFA" />
    <rect x="43" y="48" width="10" height="8" rx="2" fill="#38BDF8" />
    <rect x="58" y="48" width="10" height="8" rx="2" fill="#A78BFA" />
    <rect x="28" y="61" width="10" height="8" rx="2" fill="#A78BFA" />
    <circle cx="67" cy="65" r="11" fill="#1E1B4B" stroke="#38BDF8" strokeWidth="2" />
    <path d="M67 59v6l4 2" stroke="#7DD3FC" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const ResourceThumbArtwork: React.FC<{ type: string; className?: string }> = ({
  type,
  className = 'w-12 h-12',
}) => {
  if (type === 'mindmap') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="rgba(56,189,248,0.16)" />
        <path d="M32 32 17 18M32 32 47 18M32 32 17 46M32 32 47 46" stroke="#7DD3FC" strokeWidth="2.5" />
        <circle cx="32" cy="32" r="8" fill="#8B5CF6" stroke="#E9D5FF" strokeWidth="2" />
        <circle cx="17" cy="18" r="5" fill="#38BDF8" />
        <circle cx="47" cy="18" r="5" fill="#F472B6" />
        <circle cx="17" cy="46" r="5" fill="#34D399" />
        <circle cx="47" cy="46" r="5" fill="#FBBF24" />
      </svg>
    );
  }
  if (type === 'worksheet' || type === 'revision_sheet') {
    return (
      <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
        <rect width="64" height="64" rx="14" fill="rgba(168,85,247,0.18)" />
        <rect x="16" y="12" width="32" height="40" rx="5" fill="#2A2268" stroke="#C4B5FD" strokeWidth="2" />
        <path d="M23 23h18M23 31h14M23 39h18" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
        <circle cx="43" cy="43" r="8" fill="#10B981" />
        <path d="m39.5 43 2.3 2.4 4.7-4.7" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="rgba(139,92,246,0.18)" />
      <rect x="15" y="14" width="34" height="36" rx="6" fill="#4C1D95" stroke="#DDD6FE" strokeWidth="2" />
      <path d="M23 14v36" stroke="#A78BFA" strokeWidth="2" />
      <path d="M29 24h14M29 31h12M29 38h10" stroke="#FDE047" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
};
