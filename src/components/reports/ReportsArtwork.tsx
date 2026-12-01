import React from 'react';

export const ReportsHeroIllustration: React.FC<{ className?: string }> = ({ className = 'w-44 h-28' }) => (
  <svg viewBox="0 0 220 130" className={className} fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="repHeroGlow" cx="55%" cy="55%" r="50%">
        <stop offset="0%" stopColor="#A855F7" stopOpacity="0.65" />
        <stop offset="65%" stopColor="#3B82F6" stopOpacity="0.22" />
        <stop offset="100%" stopColor="#0F172A" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="repHoodie" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#8B5CF6" />
        <stop offset="100%" stopColor="#5B21B6" />
      </linearGradient>
      <linearGradient id="repLaptop" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#6366F1" />
        <stop offset="100%" stopColor="#312E81" />
      </linearGradient>
      <linearGradient id="repChartCard" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#3B2B78" />
        <stop offset="100%" stopColor="#1E1B4B" />
      </linearGradient>
    </defs>

    <ellipse cx="120" cy="70" rx="92" ry="52" fill="url(#repHeroGlow)" />

    {/* Floating Cosmic Chart Card */}
    <g transform="translate(18, 18) rotate(-8)">
      <rect x="0" y="0" width="66" height="46" rx="10" fill="url(#repChartCard)" stroke="#A78BFA" strokeOpacity="0.55" strokeWidth="1.4" />
      <rect x="10" y="22" width="9" height="16" rx="3" fill="#38BDF8" />
      <rect x="23" y="15" width="9" height="23" rx="3" fill="#A855F7" />
      <rect x="36" y="18" width="9" height="20" rx="3" fill="#FBBF24" />
      <rect x="49" y="10" width="9" height="28" rx="3" fill="#34D399" />
      <path d="M10 14 L24 9 L38 12 L54 5" stroke="#FDE047" strokeWidth="1.8" strokeLinecap="round" />
    </g>

    {/* Sparkle Stars */}
    <path d="M174 26 L176 31 L181 33 L176 35 L174 40 L172 35 L167 33 L172 31 Z" fill="#FDE047" />
    <circle cx="94" cy="20" r="2.2" fill="#E9D5FF" opacity="0.9" />
    <circle cx="192" cy="54" r="2" fill="#38BDF8" opacity="0.85" />
    <circle cx="88" cy="48" r="1.5" fill="#FDE047" opacity="0.7" />

    {/* Student Character */}
    {/* Hair back + Head */}
    <ellipse cx="136" cy="46" rx="21" ry="20" fill="#3B1D14" />
    <circle cx="136" cy="50" r="17" fill="#FDBA74" />
    {/* Hair top */}
    <path d="M118 46 C119 30, 142 24, 154 36 C158 41, 155 48, 152 49 C148 39, 136 37, 125 43 Z" fill="#451A03" />
    {/* Eyes & Smile */}
    <circle cx="129" cy="51" r="2.3" fill="#1E1B4B" />
    <circle cx="141" cy="51" r="2.3" fill="#1E1B4B" />
    <circle cx="128.2" cy="50.2" r="0.8" fill="#FFFFFF" />
    <circle cx="140.2" cy="50.2" r="0.8" fill="#FFFFFF" />
    <path d="M130 58 Q135 63 141 58" stroke="#9A3412" strokeWidth="2" strokeLinecap="round" fill="none" />

    {/* Hoodie Torso */}
    <path d="M110 98 C110 77, 121 70, 136 70 C151 70, 162 77, 162 98 L164 114 L108 114 Z" fill="url(#repHoodie)" />
    <path d="M126 70 Q136 78 146 70" stroke="#C4B5FD" strokeWidth="2.2" fill="none" />

    {/* Thumbs Up Arm */}
    <path d="M158 84 L173 72 L177 77 L161 95 Z" fill="#7C3AED" />
    <circle cx="176" cy="72" r="5.5" fill="#FDBA74" />
    <rect x="174" y="61" width="4.5" height="9" rx="2.2" fill="#FDBA74" />

    {/* Laptop */}
    <path d="M64 78 L112 78 L119 112 L58 112 Z" fill="url(#repLaptop)" stroke="#A78BFA" strokeOpacity="0.6" strokeWidth="1.5" />
    <circle cx="88" cy="95" r="5" fill="#C4B5FD" opacity="0.9" />
    <rect x="52" y="110" width="84" height="7" rx="3.5" fill="#4338CA" />
  </svg>
);

export const ScholarBotTabletIllustration: React.FC<{ className?: string }> = ({ className = 'w-28 h-28' }) => (
  <svg viewBox="0 0 130 130" className={className} fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="botAura" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#A855F7" stopOpacity="0.55" />
        <stop offset="100%" stopColor="#1E1B4B" stopOpacity="0" />
      </radialGradient>
      <linearGradient id="botShell" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#F8FAFC" />
        <stop offset="100%" stopColor="#CBD5E1" />
      </linearGradient>
      <linearGradient id="botVisor" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#0F172A" />
        <stop offset="100%" stopColor="#1E1B4B" />
      </linearGradient>
      <linearGradient id="tabletGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#8B5CF6" />
        <stop offset="100%" stopColor="#4F46E5" />
      </linearGradient>
    </defs>

    <circle cx="65" cy="68" r="56" fill="url(#botAura)" />

    {/* Antenna */}
    <line x1="65" y1="16" x2="65" y2="27" stroke="#A78BFA" strokeWidth="3" strokeLinecap="round" />
    <circle cx="65" cy="14" r="4.5" fill="#38BDF8" />

    {/* Headphones */}
    <rect x="26" y="40" width="9" height="22" rx="4.5" fill="#7C3AED" />
    <rect x="95" y="40" width="9" height="22" rx="4.5" fill="#7C3AED" />

    {/* Head */}
    <rect x="33" y="26" width="64" height="46" rx="22" fill="url(#botShell)" />
    <rect x="40" y="34" width="50" height="30" rx="14" fill="url(#botVisor)" />

    {/* Glowing Happy Eyes */}
    <path d="M49 48 Q53 43 57 48" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" fill="none" />
    <path d="M73 48 Q77 43 81 48" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round" fill="none" />
    <path d="M59 56 Q65 60 71 56" stroke="#A78BFA" strokeWidth="2.4" strokeLinecap="round" fill="none" />

    {/* Body + Tablet */}
    <rect x="41" y="75" width="48" height="34" rx="16" fill="url(#botShell)" />
    <rect x="45" y="83" width="40" height="32" rx="6" fill="url(#tabletGrad)" stroke="#C4B5FD" strokeWidth="1.5" />
    <line x1="53" y1="93" x2="77" y2="93" stroke="#E0E7FF" strokeWidth="2" strokeLinecap="round" />
    <line x1="53" y1="100" x2="71" y2="100" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" />
    <line x1="53" y1="107" x2="67" y2="107" stroke="#FDE047" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export const OverallProgressGauge: React.FC<{ percent: number; size?: number }> = ({ percent, size = 76 }) => {
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  const stroke = 8;
  const r = (size - stroke * 2) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg className="w-full h-full -rotate-90" viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id="repGaugeGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="55%" stopColor="#A855F7" />
            <stop offset="100%" stopColor="#F472B6" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="rgba(139, 92, 246, 0.22)"
          strokeWidth={stroke}
          fill="none"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke="url(#repGaugeGrad)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          fill="none"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <svg viewBox="0 0 24 24" className="w-6 h-6 text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.85)]" fill="currentColor">
          <path d="M12 2.5l2.8 5.7 6.3.9-4.5 4.4 1.1 6.2L12 16.8l-5.7 2.9 1.1-6.2-4.5-4.4 6.3-.9L12 2.5z" />
        </svg>
      </div>
    </div>
  );
};

export const MiniSparkline: React.FC<{ color?: string; variant?: number }> = ({ color = '#38BDF8', variant = 0 }) => {
  const paths = [
    'M2 16 C18 16, 26 8, 42 12 C56 16, 68 4, 88 10 C102 14, 114 14, 130 16',
    'M2 15 C20 15, 32 10, 48 13 C64 15, 78 6, 94 11 C108 15, 118 14, 130 15',
    'M2 16 C22 14, 34 6, 54 11 C72 15, 86 9, 102 6 C114 4, 122 13, 130 15',
    'M2 15 C18 12, 30 14, 46 8 C64 3, 78 13, 96 10 C110 8, 120 14, 130 15',
  ];
  const d = paths[variant % paths.length];

  return (
    <svg viewBox="0 0 132 20" className="w-full h-4 opacity-70" fill="none" aria-hidden="true">
      <path d={d} stroke={color} strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
};

export const WeekendCalendarEmblem: React.FC<{ className?: string }> = ({ className = 'w-11 h-11' }) => (
  <svg viewBox="0 0 56 56" className={className} fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="wkCalBody" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#C4B5FD" />
        <stop offset="100%" stopColor="#7C3AED" />
      </linearGradient>
    </defs>
    <rect x="6" y="12" width="36" height="34" rx="8" fill="url(#wkCalBody)" />
    <rect x="6" y="12" width="36" height="10" rx="4" fill="#4C1D95" />
    <rect x="13" y="8" width="4" height="8" rx="2" fill="#E9D5FF" />
    <rect x="31" y="8" width="4" height="8" rx="2" fill="#E9D5FF" />
    <circle cx="16" cy="30" r="2.2" fill="#FFFFFF" />
    <circle cx="24" cy="30" r="2.2" fill="#FFFFFF" />
    <circle cx="32" cy="30" r="2.2" fill="#FFFFFF" />
    <circle cx="16" cy="38" r="2.2" fill="#FFFFFF" />
    <circle cx="24" cy="38" r="2.2" fill="#FFFFFF" />
    <circle cx="40" cy="38" r="11" fill="#1E1B4B" stroke="#38BDF8" strokeWidth="2.5" />
    <path d="M40 33 V38 L44 40" stroke="#FDE047" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

export const AchievementMedallion: React.FC<{ kind: 'rocket' | 'crown' | 'book' | 'star'; unlocked?: boolean }> = ({
  kind,
  unlocked = true,
}) => {
  const palette: Record<typeof kind, { ring: string; bg: string; iconColor: string }> = {
    rocket: { ring: '#38BDF8', bg: 'from-cyan-500/35 to-indigo-800/70', iconColor: '#38BDF8' },
    crown: { ring: '#FBBF24', bg: 'from-amber-400/35 to-purple-900/70', iconColor: '#FDE047' },
    book: { ring: '#60A5FA', bg: 'from-blue-500/35 to-indigo-900/70', iconColor: '#93C5FD' },
    star: { ring: '#A855F7', bg: 'from-purple-500/35 to-indigo-900/70', iconColor: '#FBBF24' },
  };
  const p = palette[kind];

  return (
    <div
      className={`w-12 h-12 rounded-full bg-gradient-to-br ${p.bg} flex items-center justify-center border-2 transition-transform ${
        unlocked ? 'shadow-[0_0_16px_rgba(168,85,247,0.45)]' : 'opacity-45 grayscale'
      }`}
      style={{ borderColor: p.ring }}
    >
      {kind === 'crown' && (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill={p.iconColor}>
          <path d="M3 18h18v2H3v-2Zm0-9 5 4 4-6 4 6 5-4-2 7H5L3 9Z" />
        </svg>
      )}
      {kind === 'star' && (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill={p.iconColor}>
          <path d="M12 2.5l2.8 5.7 6.3.9-4.5 4.4 1.1 6.2L12 16.8l-5.7 2.9 1.1-6.2-4.5-4.4 6.3-.9L12 2.5z" />
        </svg>
      )}
      {kind === 'book' && (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill={p.iconColor}>
          <path d="M4 5a2 2 0 0 1 2-2h5v16H6a2 2 0 0 0-2 2V5Zm16 0a2 2 0 0 0-2-2h-5v16h5a2 2 0 0 1 2 2V5Z" />
        </svg>
      )}
      {kind === 'rocket' && (
        <svg viewBox="0 0 24 24" className="w-6 h-6" fill={p.iconColor}>
          <path d="M14.5 2.5c3.5 0 6 2.5 6 6 0 4.5-3.8 8.3-7.5 10l-3.5-3.5c1.7-3.7 5.5-7.5 5-12.5ZM8 14l-3.5 1L6 11.5 8 14Zm2.5 2.5L13 18l-3.5 1.5L10.5 16.5Z" />
        </svg>
      )}
    </div>
  );
};
