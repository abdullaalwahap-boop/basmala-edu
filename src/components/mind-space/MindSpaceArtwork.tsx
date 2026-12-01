import React from 'react';

export const MindLotusEmblem: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="lotusOuter" x1="10" y1="12" x2="54" y2="54" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#F0ABFC" />
        <stop offset="50%" stopColor="#A855F7" />
        <stop offset="100%" stopColor="#38BDF8" />
      </linearGradient>
      <linearGradient id="lotusCenter" x1="32" y1="8" x2="32" y2="48" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#E0F2FE" />
        <stop offset="100%" stopColor="#C084FC" />
      </linearGradient>
    </defs>
    <circle cx="32" cy="34" r="22" fill="rgba(168,85,247,0.22)" />
    <path
      d="M32 10C26 21 25 32 32 46C39 32 38 21 32 10Z"
      fill="url(#lotusCenter)"
      stroke="#E9D5FF"
      strokeWidth="1.2"
    />
    <path
      d="M32 46C22 41 16 30 16 20C23 23 28 31 32 46Z"
      fill="url(#lotusOuter)"
      opacity="0.92"
    />
    <path
      d="M32 46C42 41 48 30 48 20C41 23 36 31 32 46Z"
      fill="url(#lotusOuter)"
      opacity="0.92"
    />
    <path
      d="M32 47C19 46 10 38 8 29C16 29 24 35 32 47Z"
      fill="#8B5CF6"
      opacity="0.78"
    />
    <path
      d="M32 47C45 46 54 38 56 29C48 29 40 35 32 47Z"
      fill="#6366F1"
      opacity="0.78"
    />
    <path d="M18 50C25 48 39 48 46 50" stroke="#7DD3FC" strokeWidth="2.4" strokeLinecap="round" />
  </svg>
);

/**
 * Cozy cosmic room illustration matching reference screenshot:
 * Relaxed student with purple hoodie & glowing headphones sitting on a comfy beanbag
 * next to Scholar Bot beside a starry night window.
 */
export const CozyCosmicLoungeSvg: React.FC<{ className?: string }> = ({ className = 'w-full h-full' }) => (
  <svg viewBox="0 0 540 285" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="windowNight" x1="0" y1="0" x2="540" y2="260" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#1B1349" />
        <stop offset="55%" stopColor="#2B1F6B" />
        <stop offset="100%" stopColor="#16103D" />
      </linearGradient>
      <radialGradient id="beanbagGrad" cx="50%" cy="40%" r="60%">
        <stop offset="0%" stopColor="#8B5CF6" />
        <stop offset="65%" stopColor="#5B21B6" />
        <stop offset="100%" stopColor="#3B0764" />
      </radialGradient>
      <linearGradient id="hoodieGrad" x1="210" y1="100" x2="290" y2="210" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#9333EA" />
        <stop offset="100%" stopColor="#581C87" />
      </linearGradient>
      <radialGradient id="nebulaGlow" cx="50%" cy="45%" r="50%">
        <stop offset="0%" stopColor="rgba(56,189,248,0.32)" />
        <stop offset="55%" stopColor="rgba(168,85,247,0.22)" />
        <stop offset="100%" stopColor="rgba(17,13,58,0)" />
      </radialGradient>
    </defs>

    {/* Cosmic window backdrop */}
    <rect x="65" y="10" width="445" height="225" rx="22" fill="url(#windowNight)" stroke="rgba(196,181,253,0.28)" strokeWidth="2" />
    <ellipse cx="325" cy="95" rx="185" ry="95" fill="url(#nebulaGlow)" />

    {/* Starfield & moon */}
    <circle cx="135" cy="48" r="2.2" fill="#E0F2FE" opacity="0.9" />
    <circle cx="192" cy="74" r="1.5" fill="#FDE68A" opacity="0.85" />
    <circle cx="240" cy="36" r="2" fill="#FFFFFF" opacity="0.85" />
    <circle cx="315" cy="52" r="2.4" fill="#7DD3FC" opacity="0.9" />
    <circle cx="378" cy="32" r="1.8" fill="#FDE68A" opacity="0.9" />
    <circle cx="430" cy="64" r="2.5" fill="#C4B5FD" opacity="0.9" />
    <circle cx="468" cy="42" r="1.6" fill="#FFFFFF" opacity="0.8" />
    <circle cx="164" cy="112" r="1.4" fill="#A5F3FC" opacity="0.7" />
    <circle cx="404" cy="108" r="1.6" fill="#FDE68A" opacity="0.75" />
    {/* Sparkle stars */}
    <path d="M350 26L352.5 33L359.5 35.5L352.5 38L350 45L347.5 38L340.5 35.5L347.5 33Z" fill="#BAE6FD" />
    <path d="M110 78L111.8 83L116.8 84.8L111.8 86.6L110 91.6L108.2 86.6L103.2 84.8L108.2 83Z" fill="#DDD6FE" />

    {/* Distant glowing windowsill plants & bookshelf silhouette */}
    <rect x="462" y="45" width="44" height="175" rx="6" fill="#1F1756" opacity="0.85" />
    <rect x="468" y="65" width="32" height="6" rx="2" fill="#4C1D95" />
    <rect x="468" y="110" width="32" height="6" rx="2" fill="#4C1D95" />
    <rect x="470" y="150" width="28" height="22" rx="4" fill="#312E81" />
    <circle cx="484" cy="144" r="10" fill="#2DD4BF" opacity="0.55" />
    <rect x="78" y="146" width="26" height="22" rx="5" fill="#4338CA" />
    <path d="M91 146C84 134 78 130 74 132C78 139 84 143 91 146Z" fill="#34D399" />
    <path d="M91 146C97 132 104 128 109 131C104 139 97 143 91 146Z" fill="#10B981" />

    {/* Floor warm reflection */}
    <ellipse cx="290" cy="242" rx="195" ry="26" fill="rgba(139,92,246,0.22)" />

    {/* Beanbag chair */}
    <path
      d="M118 190C118 132 168 104 238 104C312 104 374 132 374 190C374 232 320 248 242 248C164 248 118 232 118 190Z"
      fill="url(#beanbagGrad)"
      stroke="rgba(221,214,254,0.3)"
      strokeWidth="2"
    />

    {/* Relaxed Student */}
    {/* Legs & sneakers */}
    <path d="M235 186L288 188L318 228L298 236L272 206L230 206Z" fill="#1E293B" />
    <path d="M250 186L302 184L332 222L312 232L286 202L244 204Z" fill="#334155" />
    <ellipse cx="315" cy="233" rx="15" ry="7" fill="#E2E8F0" />
    <ellipse cx="329" cy="227" rx="14" ry="7" fill="#CBD5E1" />

    {/* Hoodie torso & relaxed arms behind head */}
    <path d="M190 120C202 104 244 104 256 122L264 192L186 192Z" fill="url(#hoodieGrad)" />
    <path d="M194 126C174 114 176 92 200 84" stroke="#7E22CE" strokeWidth="14" strokeLinecap="round" />
    <path d="M254 124C276 112 274 90 250 84" stroke="#7E22CE" strokeWidth="14" strokeLinecap="round" />

    {/* Student head & peaceful smile */}
    <circle cx="225" cy="84" r="24" fill="#F6C5A5" />
    {/* Cozy hair */}
    <path d="M201 82C201 62 222 54 242 62C252 67 251 82 246 84C239 74 214 72 201 82Z" fill="#3B2314" />
    {/* Closed peaceful eyes */}
    <path d="M214 85C216 88 220 88 222 85" stroke="#451A03" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M230 85C232 88 236 88 238 85" stroke="#451A03" strokeWidth="2.2" strokeLinecap="round" />
    <path d="M222 94C225 97 230 97 233 94" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" />

    {/* Headphones with cyan-violet glow */}
    <path d="M200 83C200 62 250 62 250 83" stroke="#6366F1" strokeWidth="4.5" strokeLinecap="round" />
    <rect x="195" y="75" width="9" height="17" rx="4.5" fill="#4F46E5" stroke="#38BDF8" strokeWidth="1.4" />
    <rect x="246" y="75" width="9" height="17" rx="4.5" fill="#4F46E5" stroke="#38BDF8" strokeWidth="1.4" />

    {/* Friendly Scholar Bot sitting happily beside the student */}
    <g transform="translate(362, 118)">
      <ellipse cx="42" cy="108" rx="34" ry="8" fill="rgba(15,23,42,0.4)" />
      {/* Robot body */}
      <rect x="16" y="48" width="52" height="44" rx="18" fill="#EDE9FE" stroke="#C4B5FD" strokeWidth="2" />
      <circle cx="42" cy="70" r="9" fill="#6366F1" />
      <circle cx="42" cy="70" r="4.5" fill="#38BDF8" />
      {/* Robot arms */}
      <path d="M16 62C4 58 2 46 10 42" stroke="#DDD6FE" strokeWidth="9" strokeLinecap="round" />
      <path d="M68 62C80 58 82 46 74 42" stroke="#DDD6FE" strokeWidth="9" strokeLinecap="round" />
      {/* Robot head */}
      <rect x="10" y="6" width="64" height="44" rx="20" fill="#F5F3FF" stroke="#C4B5FD" strokeWidth="2" />
      <rect x="18" y="14" width="48" height="28" rx="12" fill="#0F172A" />
      {/* Happy cyan robot eyes */}
      <path d="M27 28C29 24 33 24 35 28" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
      <path d="M48 28C50 24 54 24 56 28" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" />
      <path d="M38 35C41 37 44 37 46 35" stroke="#A5F3FC" strokeWidth="2" strokeLinecap="round" />
      {/* Robot earpads */}
      <rect x="4" y="20" width="7" height="16" rx="3.5" fill="#6366F1" />
      <rect x="73" y="20" width="7" height="16" rx="3.5" fill="#6366F1" />
    </g>
  </svg>
);

export const ZenStonesIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <path d="M12 20C20 14 28 14 36 20" stroke="#7DD3FC" strokeWidth="2.8" strokeLinecap="round" />
    <path d="M16 27C23 22 31 22 39 27" stroke="#BAE6FD" strokeWidth="2.4" strokeLinecap="round" />
    <ellipse cx="34" cy="52" rx="18" ry="6" fill="#1E293B" stroke="#475569" strokeWidth="1.2" />
    <ellipse cx="34" cy="43" rx="14" ry="5.2" fill="#334155" stroke="#64748B" strokeWidth="1.2" />
    <ellipse cx="34" cy="35" rx="10" ry="4.4" fill="#475569" stroke="#94A3B8" strokeWidth="1.2" />
    <ellipse cx="34" cy="28" rx="6.5" ry="3.4" fill="#64748B" stroke="#CBD5E1" strokeWidth="1.2" />
  </svg>
);

export const RelaxTeacupIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <path d="M24 18C22 14 26 11 24 7" stroke="#E9D5FF" strokeWidth="2" strokeLinecap="round" />
    <path d="M32 16C30 12 34 9 32 5" stroke="#F0ABFC" strokeWidth="2" strokeLinecap="round" />
    <path d="M40 18C38 14 42 11 40 7" stroke="#E9D5FF" strokeWidth="2" strokeLinecap="round" />
    <path
      d="M16 24H44V37C44 45 38 50 30 50C22 50 16 45 16 37V24Z"
      fill="#A855F7"
      stroke="#E9D5FF"
      strokeWidth="1.5"
    />
    <path d="M44 27H48C51 27 53 29 53 32C53 35 51 37 48 37H44" stroke="#E9D5FF" strokeWidth="2.2" />
    <ellipse cx="30" cy="52" rx="19" ry="4" fill="#4C1D95" stroke="#C4B5FD" strokeWidth="1.2" />
  </svg>
);

export const HeartJournalIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <rect x="14" y="11" width="32" height="42" rx="6" fill="#E0F2FE" stroke="#7DD3FC" strokeWidth="1.8" />
    <rect x="14" y="11" width="7" height="42" rx="3" fill="#0284C7" />
    <path
      d="M33.5 28.5C31.8 25.5 27.5 25.5 26 28.5C24.5 31.5 27 35 33.5 39C40 35 42.5 31.5 41 28.5C39.5 25.5 35.2 25.5 33.5 28.5Z"
      fill="#EC4899"
    />
    <path d="M42 44L52 22L56 24L46 46L41 48L42 44Z" fill="#6366F1" stroke="#E0E7FF" strokeWidth="1.2" />
  </svg>
);

export const GlowingTrophyIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <defs>
      <linearGradient id="goldCup" x1="20" y1="12" x2="44" y2="48" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FDE047" />
        <stop offset="65%" stopColor="#F59E0B" />
        <stop offset="100%" stopColor="#D97706" />
      </linearGradient>
    </defs>
    <path d="M18 14H46V24C46 33 40 39 32 39C24 39 18 33 18 24V14Z" fill="url(#goldCup)" stroke="#FEF08A" strokeWidth="1.5" />
    <path d="M18 18H12C10 18 10 27 15 28L18 28" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M46 18H52C54 18 54 27 49 28L46 28" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" />
    <rect x="29" y="39" width="6" height="9" fill="#F59E0B" />
    <rect x="22" y="47" width="20" height="6" rx="2" fill="#B45309" stroke="#FDE68A" strokeWidth="1" />
    <circle cx="50" cy="12" r="2" fill="#FEF08A" />
    <circle cx="13" cy="36" r="1.8" fill="#FDE047" />
  </svg>
);

export const CosmosHeadphonesIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
    <path
      d="M15 36V30C15 20.6 22.6 13 32 13C41.4 13 49 20.6 49 30V36"
      stroke="#60A5FA"
      strokeWidth="4.5"
      strokeLinecap="round"
    />
    <rect x="11" y="32" width="10" height="17" rx="5" fill="#2563EB" stroke="#93C5FD" strokeWidth="1.5" />
    <rect x="43" y="32" width="10" height="17" rx="5" fill="#2563EB" stroke="#93C5FD" strokeWidth="1.5" />
    <circle cx="24" cy="48" r="2" fill="#38BDF8" />
    <path d="M36 47L41 43V50" stroke="#7DD3FC" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const TerrariumTreeSvg: React.FC<{ className?: string }> = ({ className = 'w-28 h-28' }) => (
  <svg viewBox="0 0 120 120" fill="none" className={className} aria-hidden="true">
    <rect x="16" y="96" width="88" height="14" rx="4" fill="#312E81" stroke="#6366F1" strokeWidth="1.2" />
    <rect x="20" y="90" width="80" height="8" rx="3" fill="#4338CA" />
    <path
      d="M28 88C28 45 40 24 60 24C80 24 92 45 92 88Z"
      fill="rgba(167,139,250,0.14)"
      stroke="rgba(186,230,253,0.45)"
      strokeWidth="1.8"
    />
    <circle cx="60" cy="20" r="4" fill="#7DD3FC" opacity="0.85" />
    {/* Glowing tree inside dome */}
    <path d="M60 86V58M60 66L50 56M60 62L70 53" stroke="#78350F" strokeWidth="3.5" strokeLinecap="round" />
    <circle cx="60" cy="48" r="15" fill="#7C3AED" opacity="0.85" />
    <circle cx="49" cy="54" r="9" fill="#06B6D4" opacity="0.7" />
    <circle cx="71" cy="53" r="9" fill="#A855F7" opacity="0.8" />
    <circle cx="60" cy="43" r="6" fill="#E9D5FF" opacity="0.65" />
  </svg>
);
