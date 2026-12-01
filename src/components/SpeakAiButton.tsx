import React, { useEffect, useState } from 'react';
import { Loader2, Square, Volume2 } from 'lucide-react';
import type { Language } from '../types';
import {
  playAiVoice,
  subscribeVoicePlayback,
  VoicePlaybackState,
} from '../utils/soundEngine';

interface SpeakAiButtonProps {
  id: string;
  text: string;
  lang: Language;
  labelAr?: string;
  labelEn?: string;
  compact?: boolean;
  className?: string;
}

export const SpeakAiButton: React.FC<SpeakAiButtonProps> = ({
  id,
  text,
  lang,
  labelAr = 'اسمع بصوت AI',
  labelEn = 'Listen (AI)',
  compact = false,
  className = '',
}) => {
  const isAr = lang === 'ar';
  const [voiceState, setVoiceState] = useState<VoicePlaybackState>({ activeId: null, loading: false, speaking: false });

  useEffect(() => subscribeVoicePlayback(setVoiceState), []);

  const isThis = voiceState.activeId === id;
  const isLoading = isThis && voiceState.loading;
  const isPlaying = isThis && voiceState.speaking;

  if (!text || text.trim().length < 2) return null;

  return (
    <button
      type="button"
      data-no-tap-sfx="true"
      onClick={() => playAiVoice(text, lang, { id, toggleIfSame: true, force: true })}
      className={`inline-flex items-center gap-1.5 rounded-xl border font-bold transition-all cursor-pointer ${
        compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
      } ${
        isPlaying
          ? 'bg-cyan-500/25 border-cyan-300/60 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.28)]'
          : 'bg-violet-500/20 hover:bg-violet-500/35 border-violet-300/35 text-violet-100'
      } ${className}`}
      title={isPlaying ? (isAr ? 'إيقاف الصوت' : 'Stop voice') : isAr ? labelAr : labelEn}
      aria-label={isPlaying ? (isAr ? 'إيقاف الصوت' : 'Stop voice') : isAr ? labelAr : labelEn}
    >
      {isLoading ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-200 shrink-0" />
      ) : isPlaying ? (
        <Square className="w-3 h-3 fill-cyan-200 text-cyan-200 shrink-0" />
      ) : (
        <Volume2 className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
      )}
      <span>
        {isLoading
          ? isAr
            ? 'جاري التحضير...'
            : 'Preparing...'
          : isPlaying
          ? isAr
            ? 'إيقاف الصوت'
            : 'Stop Voice'
          : isAr
          ? labelAr
          : labelEn}
      </span>
    </button>
  );
};
