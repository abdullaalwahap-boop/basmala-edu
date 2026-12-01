import React from 'react';

interface CharacterAvatarProps {
  characterId: string;
  equippedOutfit?: string;
  equippedAccessory?: string;
  equippedEffect?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const CHAR_PALETTES: Record<
  string,
  { hair: string; skin: string; cloak: string; tunic: string; trim: string; eyes: string; emblem: string }
> = {
  explorer: {
    hair: '#4B2C20',
    skin: '#FCD5B5',
    cloak: '#6D28D9',
    tunic: '#312E81',
    trim: '#FBBF24',
    eyes: '#38BDF8',
    emblem: 'compass',
  },
  scholar: {
    hair: '#1E1B4B',
    skin: '#F9CBA7',
    cloak: '#4338CA',
    tunic: '#1E293B',
    trim: '#38BDF8',
    eyes: '#818CF8',
    emblem: 'book',
  },
  inventor: {
    hair: '#9A3412',
    skin: '#FDE0C8',
    cloak: '#0F766E',
    tunic: '#1E293B',
    trim: '#2DD4BF',
    eyes: '#14B8A6',
    emblem: 'gear',
  },
  guardian: {
    hair: '#334155',
    skin: '#EFC09B',
    cloak: '#7C2D12',
    tunic: '#3F271E',
    trim: '#F59E0B',
    eyes: '#FBBF24',
    emblem: 'shield',
  },
  mage: {
    hair: '#581C87',
    skin: '#FBE2D0',
    cloak: '#7E22CE',
    tunic: '#3B0764',
    trim: '#E879F9',
    eyes: '#C084FC',
    emblem: 'star',
  },
  adventurer: {
    hair: '#713F12',
    skin: '#F6C6A1',
    cloak: '#15803D',
    tunic: '#1E3A2F',
    trim: '#FACC15',
    eyes: '#34D399',
    emblem: 'leaf',
  },
};

export const QuestCharacterAvatar: React.FC<CharacterAvatarProps> = ({
  characterId,
  equippedOutfit = 'default',
  equippedAccessory = 'none',
  equippedEffect = 'none',
  size = 'lg',
  className = '',
}) => {
  const base = CHAR_PALETTES[characterId] || CHAR_PALETTES.explorer;

  // Apply cosmetic outfit overrides strictly visually
  const cloakColor =
    equippedOutfit === 'outfit_royal_cloak'
      ? '#4C1D95'
      : equippedOutfit === 'outfit_astral_robe'
        ? '#0E7490'
        : equippedOutfit === 'outfit_scholar_cape'
          ? '#7C2D12'
          : base.cloak;

  const trimColor =
    equippedOutfit === 'outfit_royal_cloak'
      ? '#FDE047'
      : equippedOutfit === 'outfit_astral_robe'
        ? '#67E8F9'
        : equippedOutfit === 'outfit_scholar_cape'
          ? '#FDBA74'
          : base.trim;

  const hasAura = equippedEffect === 'fx_starlight_aura';
  const hasCrown = equippedAccessory === 'acc_wisdom_crown';
  const hasCompassPin = equippedAccessory === 'acc_compass_pin';

  const dim =
    size === 'sm' ? 'w-11 h-11' : size === 'md' ? 'w-16 h-16' : size === 'lg' ? 'w-28 h-32' : 'w-36 h-44';

  const isPortrait = size === 'sm' || size === 'md';

  return (
    <svg
      viewBox={isPortrait ? '0 0 120 120' : '0 0 160 210'}
      className={`${dim} select-none ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`aura-${characterId}-${size}`} cx="50%" cy="45%" r="50%">
          <stop offset="0%" stopColor="#A855F7" stopOpacity="0.55" />
          <stop offset="60%" stopColor="#38BDF8" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`cloak-${characterId}-${size}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={cloakColor} />
          <stop offset="100%" stopColor="#1E1B4B" />
        </linearGradient>
      </defs>

      {hasAura && !isPortrait && (
        <>
          <circle cx="80" cy="105" r="72" fill={`url(#aura-${characterId}-${size})`} />
          <circle cx="28" cy="52" r="2.5" fill="#FDE047" />
          <circle cx="134" cy="64" r="2" fill="#67E8F9" />
          <circle cx="128" cy="138" r="2.5" fill="#E879F9" />
          <circle cx="32" cy="148" r="2" fill="#FDE047" />
        </>
      )}

      {isPortrait ? (
        <g transform="translate(10, 6)">
          <circle cx="50" cy="54" r="46" fill={`url(#cloak-${characterId}-${size})`} stroke={trimColor} strokeWidth="2.5" />
          {/* Flowing cloak shoulders */}
          <path d="M16 90 C22 68, 78 68, 84 90" fill={cloakColor} />
          {/* Neck */}
          <rect x="43" y="60" width="14" height="14" rx="5" fill={base.skin} />
          {/* Hair back */}
          <ellipse cx="50" cy="40" rx="25" ry="23" fill={base.hair} />
          {/* Face */}
          <circle cx="50" cy="46" r="20" fill={base.skin} />
          {/* Eyes */}
          <circle cx="42" cy="47" r="3" fill="#0F172A" />
          <circle cx="58" cy="47" r="3" fill="#0F172A" />
          <circle cx="43" cy="46" r="1" fill="#FFFFFF" />
          <circle cx="59" cy="46" r="1" fill="#FFFFFF" />
          {/* Smile */}
          <path d="M44 55 Q50 60 56 55" stroke="#9A3412" strokeWidth="2.2" strokeLinecap="round" />
          {/* Hair bangs */}
          <path
            d="M28 42 C30 22, 72 20, 72 42 C64 31, 52 30, 42 36 C36 39, 31 38, 28 42 Z"
            fill={base.hair}
          />
          {hasCrown && (
            <path d="M35 27 L41 18 L50 24 L59 18 L65 27 Z" fill="#FDE047" stroke="#D97706" strokeWidth="1.5" />
          )}
          {hasCompassPin && <circle cx="50" cy="80" r="6" fill="#FBBF24" stroke="#FEF08A" strokeWidth="1.5" />}
        </g>
      ) : (
        <g>
          {/* Ground shadow */}
          <ellipse cx="80" cy="196" rx="38" ry="8" fill="#090723" opacity="0.55" />

          {/* Flowing Cape */}
          <path
            d="M46 92 L24 166 C48 176, 112 176, 136 166 L114 92 Z"
            fill={`url(#cloak-${characterId}-${size})`}
            stroke={trimColor}
            strokeWidth="2"
          />

          {/* Boots & Legs */}
          <rect x="60" y="148" width="14" height="36" rx="5" fill="#1E293B" />
          <rect x="86" y="148" width="14" height="36" rx="5" fill="#1E293B" />
          <path d="M56 178 C56 172, 76 172, 76 184 L56 184 Z" fill="#451A03" />
          <path d="M84 178 C84 172, 104 172, 104 184 L84 184 Z" fill="#451A03" />

          {/* Tunic */}
          <path d="M52 94 L108 94 L114 154 L46 154 Z" fill={base.tunic} stroke={trimColor} strokeWidth="2" />

          {/* Belt & Buckle */}
          <rect x="49" y="132" width="62" height="9" rx="3" fill="#451A03" />
          <rect x="72" y="130" width="16" height="13" rx="3" fill={trimColor} />

          {/* Cloak Collar */}
          <path d="M46 94 Q80 112 114 94 L104 84 L56 84 Z" fill={cloakColor} stroke={trimColor} strokeWidth="1.5" />

          {/* Arms */}
          <path d="M52 96 L38 128 L49 133 L58 106 Z" fill={base.tunic} />
          <circle cx="43" cy="132" r="6" fill={base.skin} />
          <path d="M108 96 L122 128 L111 133 L102 106 Z" fill={base.tunic} />
          <circle cx="117" cy="132" r="6" fill={base.skin} />

          {/* Head */}
          <rect x="72" y="76" width="16" height="14" rx="5" fill={base.skin} />
          <ellipse cx="80" cy="48" rx="30" ry="28" fill={base.hair} />
          <circle cx="80" cy="54" r="24" fill={base.skin} />

          {/* Expressive Eyes */}
          <ellipse cx="70" cy="55" rx="3.4" ry="4" fill="#0F172A" />
          <ellipse cx="90" cy="55" rx="3.4" ry="4" fill="#0F172A" />
          <circle cx="71.2" cy="53.5" r="1.2" fill="#FFFFFF" />
          <circle cx="91.2" cy="53.5" r="1.2" fill="#FFFFFF" />
          <ellipse cx="64" cy="61" rx="3.5" ry="1.8" fill="#FCA5A5" opacity="0.55" />
          <ellipse cx="96" cy="61" rx="3.5" ry="1.8" fill="#FCA5A5" opacity="0.55" />

          {/* Encouraging Smile */}
          <path d="M72 64 Q80 71 88 64" stroke="#9A3412" strokeWidth="2.4" strokeLinecap="round" />

          {/* Stylized Hair Front */}
          <path
            d="M52 50 C54 22, 108 20, 108 50 C99 36, 86 35, 76 42 C66 48, 57 44, 52 50 Z"
            fill={base.hair}
          />
          <path d="M62 27 L72 16 L76 28 L86 15 L92 29" fill={base.hair} />

          {/* Role Emblem or Equipped Cosmetics */}
          {hasCrown && (
            <path d="M60 32 L68 18 L80 28 L92 18 L100 32 Z" fill="#FDE047" stroke="#D97706" strokeWidth="1.8" />
          )}

          {hasCompassPin ? (
            <g transform="translate(80, 113)">
              <circle r="8.5" fill="#FBBF24" stroke="#FEF08A" strokeWidth="2" />
              <path d="M0 -5 L2.5 0 L0 5 L-2.5 0 Z" fill="#312E81" />
            </g>
          ) : (
            <circle cx="80" cy="113" r="5" fill={trimColor} opacity="0.9" />
          )}
        </g>
      )}
    </svg>
  );
};

export const ScholarBotCompanion: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg viewBox="0 0 110 120" className={`w-20 h-24 select-none ${className}`} fill="none" aria-hidden="true">
    <defs>
      <linearGradient id="botBodyGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#F8FAFC" />
        <stop offset="100%" stopColor="#CBD5E1" />
      </linearGradient>
    </defs>
    <ellipse cx="55" cy="112" rx="22" ry="5" fill="#090723" opacity="0.5" />
    {/* Antenna */}
    <line x1="55" y1="14" x2="55" y2="26" stroke="#A78BFA" strokeWidth="3" strokeLinecap="round" />
    <circle cx="55" cy="12" r="5" fill="#38BDF8" />
    {/* Head */}
    <rect x="24" y="25" width="62" height="44" rx="18" fill="url(#botBodyGrad)" stroke="#A78BFA" strokeWidth="2.5" />
    <rect x="31" y="33" width="48" height="28" rx="11" fill="#0F172A" />
    {/* Glowing Eyes & Smile */}
    <circle cx="44" cy="45" r="4" fill="#38BDF8" />
    <circle cx="66" cy="45" r="4" fill="#38BDF8" />
    <path d="M49 53 Q55 58 61 53" stroke="#67E8F9" strokeWidth="2.2" strokeLinecap="round" />
    {/* Headphones */}
    <rect x="17" y="38" width="9" height="18" rx="4" fill="#7C3AED" />
    <rect x="84" y="38" width="9" height="18" rx="4" fill="#7C3AED" />
    {/* Body */}
    <rect x="33" y="72" width="44" height="30" rx="13" fill="url(#botBodyGrad)" stroke="#8B5CF6" strokeWidth="2" />
    <circle cx="55" cy="87" r="7" fill="#6366F1" />
    <circle cx="55" cy="87" r="3.5" fill="#67E8F9" />
    {/* Waving Arms */}
    <path d="M33 80 C20 75, 16 64, 22 58" stroke="#CBD5E1" strokeWidth="6" strokeLinecap="round" />
    <path d="M77 80 C92 75, 96 64, 88 57" stroke="#CBD5E1" strokeWidth="6" strokeLinecap="round" />
  </svg>
);

export const WorldIslandSvg: React.FC<{ worldId: number; locked?: boolean; className?: string }> = ({
  worldId,
  locked = false,
  className = '',
}) => {
  return (
    <svg
      viewBox="0 0 220 170"
      className={`w-full h-36 sm:h-40 select-none transition-all duration-300 ${locked ? 'grayscale-[45%] opacity-80' : ''} ${className}`}
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`rock-${worldId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#4C3F7A" />
          <stop offset="100%" stopColor="#1E1747" />
        </linearGradient>
      </defs>

      {worldId === 1 && (
        <g>
          {/* Floating Rock Base */}
          <path d="M24 102 L196 102 L162 146 L112 162 L58 144 Z" fill={`url(#rock-${worldId})`} />
          <ellipse cx="110" cy="100" rx="88" ry="18" fill="#15803D" />
          <ellipse cx="110" cy="96" rx="82" ry="14" fill="#22C55E" />
          {/* Glowing Learning Tree */}
          <path d="M98 96 L104 54 L118 54 L124 96 Z" fill="#78350F" />
          <circle cx="110" cy="40" r="32" fill="#16A34A" />
          <circle cx="84" cy="48" r="22" fill="#22C55E" />
          <circle cx="136" cy="48" r="22" fill="#22C55E" />
          <circle cx="110" cy="24" r="20" fill="#4ADE80" opacity="0.85" />
          {/* Golden Canopy Lanterns */}
          <circle cx="90" cy="48" r="3.5" fill="#FDE047" />
          <circle cx="112" cy="30" r="4" fill="#FDE047" />
          <circle cx="130" cy="52" r="3.5" fill="#FDE047" />
          {/* Bridge & Cottage */}
          <rect x="136" y="76" width="22" height="16" rx="3" fill="#B45309" />
          <path d="M132 77 L147 64 L162 77 Z" fill="#F59E0B" />
          <rect x="144" y="83" width="6" height="9" fill="#FEF08A" />
        </g>
      )}

      {worldId === 2 && (
        <g>
          {/* Rock Base & Glowing Waterfall */}
          <path d="M22 104 L198 104 L164 148 L110 165 L56 146 Z" fill={`url(#rock-${worldId})`} />
          <path d="M98 104 L122 104 L120 166 L100 166 Z" fill="#38BDF8" opacity="0.85" />
          <ellipse cx="110" cy="102" rx="88" ry="16" fill="#4338CA" />
          {/* Crystal Peaks */}
          <polygon points="44,102 74,40 104,102" fill="#6366F1" />
          <polygon points="116,102 150,36 184,102" fill="#4F46E5" />
          <polygon points="74,102 110,20 148,102" fill="#818CF8" />
          <polygon points="96,48 110,20 124,48 110,40" fill="#E0E7FF" />
          {/* Glowing Knowledge Portal Arch */}
          <path d="M94 102 L94 74 C94 60, 126 60, 126 74 L126 102 Z" fill="#0F172A" stroke="#67E8F9" strokeWidth="2.5" />
          <ellipse cx="110" cy="84" rx="10" ry="13" fill="#38BDF8" opacity="0.8" />
          {/* Floating Amethyst Shards */}
          <polygon points="48,48 54,34 60,48 54,58" fill="#C084FC" />
          <polygon points="164,44 170,30 176,44 170,54" fill="#38BDF8" />
        </g>
      )}

      {worldId === 3 && (
        <g>
          {/* Ocean Basin */}
          <path d="M24 104 L196 104 L164 150 L110 164 L54 148 Z" fill={`url(#rock-${worldId})`} />
          <ellipse cx="110" cy="102" rx="86" ry="18" fill="#0369A1" />
          <ellipse cx="110" cy="98" rx="76" ry="14" fill="#0EA5E9" />
          {/* Coral Reefs */}
          <path d="M54 96 C50 78, 60 72, 64 88 C68 74, 78 78, 72 96 Z" fill="#EC4899" />
          <path d="M150 96 C146 76, 158 72, 162 88 C166 76, 174 82, 166 96 Z" fill="#A855F7" />
          {/* Marine Observatory Dome */}
          <path d="M78 96 C78 52, 142 52, 142 96 Z" fill="#38BDF8" fillOpacity="0.35" stroke="#BAE6FD" strokeWidth="2.5" />
          <rect x="88" y="82" width="44" height="16" rx="4" fill="#1E3A8A" />
          <circle cx="110" cy="64" r="7" fill="#67E8F9" opacity="0.85" />
          {/* Floating Bubbles */}
          <circle cx="64" cy="48" r="4" stroke="#BAE6FD" strokeWidth="1.5" />
          <circle cx="152" cy="42" r="5" stroke="#BAE6FD" strokeWidth="1.5" />
          <circle cx="110" cy="30" r="3" fill="#BAE6FD" />
        </g>
      )}

      {worldId === 4 && (
        <g>
          {/* Floating Citadel Base */}
          <path d="M22 104 L198 104 L166 150 L110 166 L54 148 Z" fill={`url(#rock-${worldId})`} />
          <ellipse cx="110" cy="102" rx="88" ry="16" fill="#4C1D95" />
          {/* Castle Towers & Spires */}
          <rect x="64" y="64" width="22" height="38" rx="3" fill="#6D28D9" />
          <polygon points="60,66 75,38 90,66" fill="#F59E0B" />
          <rect x="134" y="64" width="22" height="38" rx="3" fill="#6D28D9" />
          <polygon points="130,66 145,38 160,66" fill="#F59E0B" />
          <rect x="86" y="48" width="48" height="54" rx="4" fill="#7C3AED" stroke="#C4B5FD" strokeWidth="1.5" />
          <polygon points="82,50 110,16 138,50" fill="#FBBF24" />
          {/* Glowing Golden Gate */}
          <path d="M98 102 L98 78 C98 68, 122 68, 122 78 L122 102 Z" fill="#FDE047" />
          <circle cx="110" cy="36" r="4" fill="#FEF08A" />
          {/* Banners */}
          <line x1="110" y1="16" x2="110" y2="6" stroke="#FDE047" strokeWidth="2" />
          <polygon points="110,6 122,10 110,14" fill="#F59E0B" />
        </g>
      )}
    </svg>
  );
};

export const CompassRibbonHeader: React.FC<{ title: string; subtitle: string }> = ({ title, subtitle }) => (
  <div className="relative inline-flex items-center gap-3 px-6 sm:px-9 py-2.5 rounded-full bg-gradient-to-r from-[#5B21B6]/95 via-[#7C3AED]/95 to-[#4F46E5]/95 border border-amber-300/60 shadow-[0_8px_32px_rgba(124,58,237,0.55)]">
    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-300 via-amber-400 to-amber-600 p-0.5 shadow-[0_0_16px_rgba(251,191,36,0.75)] shrink-0">
      <div className="w-full h-full rounded-full bg-[#1E1B4B] flex items-center justify-center">
        <svg viewBox="0 0 24 24" className="w-6 h-6 text-amber-300" fill="currentColor" aria-hidden="true">
          <path d="M12 2 L14.5 9.5 L22 12 L14.5 14.5 L12 22 L9.5 14.5 L2 12 L9.5 9.5 Z" />
          <circle cx="12" cy="12" r="2.2" fill="#FFFFFF" />
        </svg>
      </div>
    </div>
    <div className="text-start">
      <div className="font-display text-lg sm:text-xl font-extrabold text-white tracking-tight leading-none">
        {title}
      </div>
      <div className="text-[11px] sm:text-xs font-semibold text-amber-200 mt-1">{subtitle}</div>
    </div>
  </div>
);
