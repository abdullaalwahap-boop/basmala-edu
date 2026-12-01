import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Droplets,
  Flame,
  Loader2,
  Lock,
  Shield,
  ShieldCheck,
  Sparkles,
  Sprout,
} from 'lucide-react';
import { apiRequest, getLocalizedError } from '../../api';
import { playSfx } from '../../utils/soundEngine';
import { DashboardSnapshot, GardenItem, GardenPayload, Language } from '../../types';

interface LivingGardenPanelProps {
  lang: Language;
  onRefreshSnapshot?: (next: DashboardSnapshot) => void;
}

const PlantSvg: React.FC<{ itemKey: string; stage: number; unlocked: boolean }> = ({
  itemKey,
  stage,
  unlocked,
}) => {
  if (!unlocked) {
    return (
      <svg viewBox="0 0 120 120" className="w-24 h-24 opacity-45">
        <ellipse cx="60" cy="96" rx="28" ry="8" fill="#1E1B4B" stroke="#6366F1" strokeWidth="1.5" strokeDasharray="3 3" />
        <circle cx="60" cy="68" r="14" fill="#312E81" stroke="#818CF8" strokeWidth="1.5" />
      </svg>
    );
  }

  const scale = stage >= 4 ? 1.12 : stage === 3 ? 1.0 : stage === 2 ? 0.88 : 0.74;
  const palette: Record<string, { primary: string; glow: string; stem: string }> = {
    cosmic_lotus: { primary: '#EC4899', glow: '#F9A8D4', stem: '#34D399' },
    golden_focus_tree: { primary: '#F59E0B', glow: '#FDE68A', stem: '#A78BFA' },
    moonlit_orchid: { primary: '#38BDF8', glow: '#BAE6FD', stem: '#2DD4BF' },
    nebula_crystal: { primary: '#A855F7', glow: '#E9D5FF', stem: '#60A5FA' },
    steadfast_cactus: { primary: '#10B981', glow: '#6EE7B7', stem: '#059669' },
  };
  const col = palette[itemKey] || palette.cosmic_lotus;

  return (
    <svg viewBox="0 0 120 120" className="w-24 h-24 drop-shadow-[0_0_16px_rgba(139,92,246,0.4)]">
      {/* Pot / Soil Terrarium Base */}
      <ellipse cx="60" cy="98" rx="30" ry="8" fill="#1E1B4B" stroke={col.primary} strokeWidth="1.5" opacity="0.9" />
      <path d="M36 96 L42 110 Q60 115 78 110 L84 96 Z" fill="#312E81" stroke="#6366F1" strokeWidth="1.2" />

      <g transform={`translate(60 96) scale(${scale}) translate(-60 -96)`}>
        {/* Stem */}
        <path d="M60 96 Q58 76 60 56" stroke={col.stem} strokeWidth="4" strokeLinecap="round" fill="none" />
        {/* Side leaves */}
        <path d="M60 80 Q44 74 42 64 Q52 66 60 76" fill={col.stem} opacity="0.9" />
        <path d="M60 76 Q76 70 78 60 Q68 62 60 72" fill={col.stem} opacity="0.9" />

        {stage >= 2 && itemKey === 'golden_focus_tree' && (
          <>
            <circle cx="60" cy="46" r="18" fill={col.primary} opacity="0.85" />
            <circle cx="46" cy="52" r="12" fill={col.glow} opacity="0.7" />
            <circle cx="74" cy="52" r="12" fill={col.glow} opacity="0.7" />
          </>
        )}

        {stage >= 2 && itemKey === 'steadfast_cactus' && (
          <>
            <rect x="52" y="42" width="16" height="44" rx="8" fill={col.primary} />
            <path d="M52 62 H42 V50" stroke={col.primary} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <path d="M68 58 H78 V46" stroke={col.primary} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            {stage >= 3 && <circle cx="60" cy="39" r="5" fill="#FDE047" />}
          </>
        )}

        {stage >= 2 && itemKey !== 'golden_focus_tree' && itemKey !== 'steadfast_cactus' && (
          <>
            <ellipse cx="60" cy="48" rx="10" ry="18" fill={col.primary} />
            <ellipse cx="47" cy="54" rx="8" ry="14" transform="rotate(-28 47 54)" fill={col.glow} opacity="0.9" />
            <ellipse cx="73" cy="54" rx="8" ry="14" transform="rotate(28 73 54)" fill={col.glow} opacity="0.9" />
          </>
        )}

        {stage >= 4 && (
          <>
            <circle cx="34" cy="38" r="2.5" fill="#FDE047" />
            <circle cx="86" cy="34" r="2" fill="#7DD3FC" />
            <circle cx="60" cy="24" r="3" fill="#FDE047" />
          </>
        )}
      </g>
    </svg>
  );
};

export const LivingGardenPanel: React.FC<LivingGardenPanelProps> = ({ lang, onRefreshSnapshot }) => {
  const isAr = lang === 'ar';
  const [garden, setGarden] = useState<GardenPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [wateringKey, setWateringKey] = useState<string | null>(null);
  const [shieldBusy, setShieldBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadGarden = useCallback(async () => {
    try {
      const data = await apiRequest<GardenPayload>('/api/creative/garden');
      setGarden(data);
    } catch (err) {
      setError(getLocalizedError(err, lang));
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void loadGarden();
  }, [loadGarden]);

  const handleWaterPlant = async (plant: GardenItem) => {
    if (!plant.unlocked || wateringKey) return;
    setWateringKey(plant.itemKey);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<
        GardenPayload & { xpAwarded: number; upgraded: boolean; snapshot?: DashboardSnapshot }
      >('/api/creative/garden/water', {
        method: 'POST',
        body: JSON.stringify({ itemKey: plant.itemKey }),
      });
      setGarden(res);
      playSfx(res.upgraded ? 'xp' : 'water');
      if (res.snapshot && onRefreshSnapshot) onRefreshSnapshot(res.snapshot);
      setFeedback(
        res.upgraded
          ? isAr
            ? `🌿 مبروك! نبتة "${plant.speciesNameAr}" كبرت لمرحلة جديدة (+${res.xpAwarded} XP)!`
            : `🌿 "${plant.speciesNameEn}" leveled up to stage ${res.items.find((i) => i.itemKey === plant.itemKey)?.stage}! (+${res.xpAwarded} XP)`
          : isAr
            ? `💧 رويت "${plant.speciesNameAr}" بنجاح (+${res.xpAwarded} XP)`
            : `💧 Watered "${plant.speciesNameEn}" (+${res.xpAwarded} XP)`
      );
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setWateringKey(null);
    }
  };

  const handleShieldAction = async (action: 'activate' | 'claim') => {
    if (shieldBusy) return;
    setShieldBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await apiRequest<
        GardenPayload & { messageEn: string; messageAr: string; snapshot?: DashboardSnapshot }
      >('/api/creative/garden/shield', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      setGarden(res);
      playSfx('xp');
      if (res.snapshot && onRefreshSnapshot) onRefreshSnapshot(res.snapshot);
      setFeedback(isAr ? res.messageAr : res.messageEn);
    } catch (err) {
      playSfx('error');
      setError(getLocalizedError(err, lang));
    } finally {
      setShieldBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3 text-indigo-200">
        <Loader2 className="w-7 h-7 animate-spin text-emerald-300" />
        <span className="text-xs font-bold">{isAr ? 'بنجهز حديقة التركيز الحيّة...' : 'Growing your Study Garden...'}</span>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Banner + Streak Shield Vault */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 rounded-3xl bg-gradient-to-br from-[#064E3B]/75 via-[#13325A]/90 to-[#181343]/95 border border-emerald-300/30 p-5 shadow-xl space-y-2.5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-300/40 text-xs font-extrabold text-emerald-200">
            <Sprout className="w-3.5 h-3.5" />
            <span>{isAr ? 'حديقة التركيز الحيّة (تفاعلية أوفلاين)' : 'Living Study Garden'}</span>
          </div>
          <h2 className="font-display text-xl sm:text-2xl font-extrabold text-white">
            {isAr ? 'كل ساعة تركيز بتزرع حياة جديدة في حديقتك' : 'Every Step You Study Grows Life in Your Garden'}
          </h2>
          <p className="text-xs sm:text-sm text-emerald-100/85 leading-relaxed">
            {isAr
              ? 'اسقِ نباتاتك يومياً لتكسب +10 XP وتشوفها تتفتح من بذرة لحد الإزهار الكامل. فتح النباتات الجديدة مرتبط بإنجازاتك الدراسية الحقيقية.'
              : 'Water your plants daily to nurture them across 4 blooming stages and earn +10 XP. New rare species unlock as your study milestones grow.'}
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs font-bold text-emerald-100">
            <span className="px-3 py-1 rounded-xl bg-white/10 tabular-nums">
              {isAr
                ? `النباتات المفتوحة: ${garden?.unlockedCount ?? 1} / ${garden?.totalSpecies ?? 5}`
                : `Unlocked: ${garden?.unlockedCount ?? 1} / ${garden?.totalSpecies ?? 5}`}
            </span>
            <span className="px-3 py-1 rounded-xl bg-white/10 tabular-nums">
              {isAr ? `رصيدك: ${garden?.totalPoints ?? 0} XP` : `Total XP: ${garden?.totalPoints ?? 0}`}
            </span>
          </div>
        </div>

        {/* Streak Freeze Shield Card */}
        <div className="lg:col-span-5 rounded-3xl bg-gradient-to-br from-[#1E1B4B]/95 via-[#282166]/90 to-[#15103B]/95 border border-cyan-300/35 p-5 shadow-xl flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-cyan-200">
                <ShieldCheck className="w-4 h-4 text-cyan-300" />
                <span>{isAr ? 'درع حماية السلسلة (Streak Shield)' : 'Streak Freeze Shield'}</span>
              </div>
              <p className="text-[11.5px] text-indigo-100/85 leading-snug">
                {isAr
                  ? 'لو تعبت يوم أو مرضت أو عندك ظرف، فعّل الدرع عشان يحمي سلسلتك من الصفر بدون أي ذنب أو ضغط.'
                  : 'Need a guilt-free rest day? Activate a shield to protect your study streak cleanly.'}
              </p>
            </div>
            <div className="shrink-0 w-14 h-14 rounded-2xl bg-cyan-500/20 border border-cyan-300/40 flex flex-col items-center justify-center">
              <Shield className="w-5 h-5 text-cyan-300" />
              <span className="font-mono text-sm font-extrabold text-white tabular-nums">
                {garden?.streakShields ?? 0}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-200 tabular-nums">
              <Flame className="w-4 h-4 text-amber-400" />
              <span>
                {isAr ? `سلسلتك الحالية: ${garden?.currentStreak ?? 0} يوم` : `Current Streak: ${garden?.currentStreak ?? 0}d`}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={shieldBusy || (garden?.streakShields ?? 0) <= 0}
                onClick={() => handleShieldAction('activate')}
                className="px-3.5 min-h-[40px] rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 hover:brightness-110 text-xs font-extrabold text-white cursor-pointer disabled:opacity-45"
              >
                {isAr ? 'فعّل حماية اليوم' : 'Protect Today'}
              </button>
              <button
                type="button"
                disabled={shieldBusy}
                onClick={() => handleShieldAction('claim')}
                className="px-3 min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-indigo-100 cursor-pointer disabled:opacity-45"
              >
                {isAr ? '+ درع' : '+ Shield'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-rose-500/15 border border-rose-400/35 text-xs text-rose-100 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {feedback && (
        <div className="p-3.5 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-bold text-emerald-100 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Botanical Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {(garden?.items || []).map((plant) => {
          const isWatering = wateringKey === plant.itemKey;
          const stageLabel = !plant.unlocked
            ? isAr
              ? 'مقفولة'
              : 'Locked'
            : plant.stage >= 4
              ? isAr
                ? 'مرحلة 4 · إزهار كوني كامل'
                : 'Stage 4 · Full Radiance'
              : isAr
                ? `مرحلة ${plant.stage} من 4`
                : `Stage ${plant.stage} of 4`;

          return (
            <div
              key={plant.itemKey}
              className={`rounded-3xl p-4 border transition-all flex flex-col justify-between gap-3 ${
                plant.unlocked
                  ? 'bg-[#171244]/95 border-emerald-300/30 shadow-xl'
                  : 'bg-[#110D33]/70 border-white/10 opacity-85'
              }`}
            >
              <div className="flex items-center gap-3.5">
                <div className="rounded-2xl bg-[#0D0A2A]/90 border border-white/10 p-2 shrink-0 flex items-center justify-center">
                  <PlantSvg itemKey={plant.itemKey} stage={plant.stage} unlocked={plant.unlocked} />
                </div>
                <div className="min-w-0 space-y-1">
                  <h3 className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                    {isAr ? plant.speciesNameAr : plant.speciesNameEn}
                  </h3>
                  <div className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300">
                    {plant.unlocked ? <Sparkles className="w-3 h-3" /> : <Lock className="w-3 h-3 text-indigo-300" />}
                    <span>{stageLabel}</span>
                  </div>
                  <p className="text-[11px] text-indigo-200/80 leading-snug">
                    {isAr ? plant.unlockHintAr : plant.unlockHintEn}
                  </p>
                </div>
              </div>

              {plant.unlocked ? (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <span className="text-[11px] font-mono text-indigo-200 tabular-nums">
                    {isAr ? `سُقيت ${plant.wateredCount} مرات` : `Watered ${plant.wateredCount}×`}
                  </span>
                  <button
                    type="button"
                    disabled={isWatering}
                    onClick={() => handleWaterPlant(plant)}
                    className="inline-flex items-center gap-1.5 px-4 min-h-[40px] rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-xs font-extrabold text-white shadow cursor-pointer disabled:opacity-55"
                  >
                    {isWatering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Droplets className="w-3.5 h-3.5" />}
                    <span>{isAr ? 'اسقِ النبتة (+10 XP)' : 'Water (+10 XP)'}</span>
                  </button>
                </div>
              ) : (
                <div className="pt-2 border-t border-white/10 text-[11px] text-indigo-300/75 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>{isAr ? 'كمّل مذاكرة ومهام لفتحها تلقائياً' : 'Keep studying to unlock automatically'}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
