import React, { useEffect, useState } from 'react';
import { CloudRain, Volume2, VolumeX, Waves, Wind, Sparkles } from 'lucide-react';
import { Language } from '../types';
import { SoundscapePreset, soundscapeEngine } from '../utils/speechAndAudio';

interface FocusSoundscapeWidgetProps {
  lang: Language;
  compact?: boolean;
}

const PRESETS: Array<{
  id: SoundscapePreset;
  labelEn: string;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'rain', labelEn: 'Soft Rain', labelAr: 'مطر هادئ', icon: CloudRain },
  { id: 'brown', labelEn: 'Brown Noise', labelAr: 'تركيز عميق', icon: Wind },
  { id: 'ocean', labelEn: 'Ocean Waves', labelAr: 'أمواج البحر', icon: Waves },
  { id: 'alpha', labelEn: 'Warm Drone', labelAr: 'نغمة تركيز', icon: Sparkles },
];

export const FocusSoundscapeWidget: React.FC<FocusSoundscapeWidgetProps> = ({ lang, compact = false }) => {
  const isAr = lang === 'ar';
  const [activePreset, setActivePreset] = useState<SoundscapePreset | null>(() => soundscapeEngine.getActivePreset());
  const [volume, setVolume] = useState<number>(() => Math.round(soundscapeEngine.getVolume() * 100));

  useEffect(() => {
    return () => {
      // Keep audio playing only while user keeps widget mounted inside study/focus view, or stop cleanly on leave
      soundscapeEngine.stop();
    };
  }, []);

  if (!soundscapeEngine.isSupported()) return null;

  const handleTogglePreset = async (preset: SoundscapePreset) => {
    if (activePreset === preset) {
      soundscapeEngine.stop();
      setActivePreset(null);
    } else {
      const ok = await soundscapeEngine.play(preset, volume / 100);
      if (ok) setActivePreset(preset);
    }
  };

  const handleVolumeChange = (nextPct: number) => {
    setVolume(nextPct);
    soundscapeEngine.setVolume(nextPct / 100);
  };

  return (
    <div className="rounded-2xl bg-[#130E36]/90 border border-violet-300/25 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {activePreset ? (
            <Volume2 className="w-4 h-4 text-cyan-300 shrink-0" />
          ) : (
            <VolumeX className="w-4 h-4 text-indigo-300/70 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-white truncate">
              {isAr ? 'صوتيات التركيز الأوفلاين' : 'Offline Focus Soundscapes'}
            </div>
            {!compact && (
              <div className="text-[11px] text-indigo-200/75 truncate">
                {isAr ? 'مُولَّدة محلياً بالمتصفح بدون إنترنت' : 'Synthesized locally · Zero data usage'}
              </div>
            )}
          </div>
        </div>

        {activePreset && (
          <button
            type="button"
            onClick={() => {
              soundscapeEngine.stop();
              setActivePreset(null);
            }}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/30 text-[11px] font-bold text-rose-100 cursor-pointer shrink-0"
          >
            {isAr ? 'إيقاف' : 'Stop'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {PRESETS.map((p) => {
          const Icon = p.icon;
          const isSelected = activePreset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => handleTogglePreset(p.id)}
              className={`flex items-center justify-center gap-1.5 px-2.5 py-2 min-h-[40px] rounded-xl text-xs font-bold border transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-gradient-to-r from-[#8B5CF6] to-[#06B6D4] border-white/40 text-white shadow-md'
                  : 'bg-white/5 hover:bg-white/10 border-white/15 text-indigo-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{isAr ? p.labelAr : p.labelEn}</span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-3 text-[11px] text-indigo-200">
        <span className="shrink-0 font-semibold">{isAr ? 'مستوى الصوت:' : 'Volume:'}</span>
        <input
          type="range"
          min={5}
          max={100}
          value={volume}
          onChange={(e) => handleVolumeChange(Number(e.target.value))}
          aria-label={isAr ? 'مستوى صوت التركيز' : 'Focus soundscape volume'}
          className="flex-1 accent-cyan-400 cursor-pointer"
        />
        <span className="w-9 text-end font-mono tabular-nums font-bold text-cyan-300">{volume}%</span>
      </div>
    </div>
  );
};
