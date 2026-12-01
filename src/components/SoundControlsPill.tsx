import React, { useEffect, useRef, useState } from 'react';
import { BellRing, Loader2, Mic, Sparkles, Square, Volume2, VolumeX } from 'lucide-react';
import type { Language } from '../types';
import {
  AiVoiceName,
  getSoundPreferences,
  playAiVoice,
  playSfx,
  SoundPreferences,
  stopAiVoice,
  subscribeSoundPreferences,
  subscribeVoicePlayback,
  updateSoundPreferences,
  VoicePlaybackState,
} from '../utils/soundEngine';

interface SoundControlsPillProps {
  lang: Language;
  variant?: 'glass-light' | 'dark-square';
}

export const SoundControlsPill: React.FC<SoundControlsPillProps> = ({ lang, variant = 'dark-square' }) => {
  const isAr = lang === 'ar';
  const [prefs, setPrefs] = useState<SoundPreferences>(() => getSoundPreferences());
  const [voiceState, setVoiceState] = useState<VoicePlaybackState>({ activeId: null, loading: false, speaking: false });
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => subscribeSoundPreferences(setPrefs), []);
  useEffect(() => subscribeVoicePlayback(setVoiceState), []);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const anyAudioActive = prefs.sfxEnabled || prefs.aiVoiceEnabled;

  const btnCls =
    variant === 'glass-light'
      ? 'relative w-9 h-9 rounded-full bg-white/75 hover:bg-white border border-white/80 text-[#1E1B4B] shadow-sm flex items-center justify-center transition-all cursor-pointer backdrop-blur-md'
      : 'relative p-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-indigo-100 flex items-center justify-center transition-colors cursor-pointer';

  const voices: Array<{ id: AiVoiceName; labelAr: string; labelEn: string }> = [
    { id: 'Kore', labelAr: 'كوري (واضح وناعم)', labelEn: 'Kore (Clear)' },
    { id: 'Zephyr', labelAr: 'زفير (دافئ وهادئ)', labelEn: 'Zephyr (Warm)' },
    { id: 'Puck', labelAr: 'باك (حيوي ومشجع)', labelEn: 'Puck (Lively)' },
  ];

  const handleTestAiVoice = () => {
    const sample = isAr
      ? 'أهلاً بكِ! أنا معلمك الذكي في سمارت إيديو، جاهز نشرح أي درس ونحل مع بعض خطوة بخطوة!'
      : 'Hello! I am your SmartEdu AI tutor, ready to explain lessons and guide you step by step!';
    playAiVoice(sample, lang, { id: 'sound-pill-demo', toggleIfSame: true, force: true });
  };

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          playSfx('navigate');
        }}
        className={btnCls}
        aria-label={isAr ? 'إعدادات الصوت وصوت الذكاء الاصطناعي' : 'Interactive Sound & AI Voice'}
        title={isAr ? 'الأصوات التفاعلية وصوت AI' : 'Interactive Sounds & AI Voice'}
      >
        {voiceState.speaking ? (
          <span className="flex items-end gap-0.5 h-3.5">
            <span className="w-0.5 h-2 bg-cyan-400 rounded-full animate-pulse" />
            <span className="w-0.5 h-3.5 bg-violet-400 rounded-full animate-bounce" />
            <span className="w-0.5 h-2.5 bg-cyan-400 rounded-full animate-pulse" />
          </span>
        ) : anyAudioActive ? (
          <Volume2 className={`w-4 h-4 ${variant === 'glass-light' ? 'text-violet-700' : 'text-cyan-300'}`} />
        ) : (
          <VolumeX className="w-4 h-4 opacity-70" />
        )}
        {prefs.autoSpeakAi && prefs.aiVoiceEnabled && (
          <span className="sr-only">{isAr ? 'صوت AI مفعل' : 'AI voice active'}</span>
        )}
      </button>

      {open && (
        <div className="absolute end-0 mt-2 w-[calc(100vw-1.75rem)] max-w-xs sm:w-80 rounded-2xl bg-[#181343] border border-violet-300/30 shadow-2xl p-4 z-50 text-start text-white space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-cyan-300" />
              <span className="font-display text-xs font-extrabold">
                {isAr ? 'الأصوات التفاعلية وصوت AI' : 'Interactive Sounds & AI Voice'}
              </span>
            </div>
            {voiceState.speaking && (
              <button
                type="button"
                onClick={stopAiVoice}
                className="px-2 py-1 rounded-lg bg-rose-500/20 border border-rose-400/40 text-[11px] font-bold text-rose-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Square className="w-3 h-3 fill-rose-200" />
                <span>{isAr ? 'إيقاف' : 'Stop'}</span>
              </button>
            )}
          </div>

          {/* Toggle Interactive SFX */}
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-white">
                {isAr ? 'أصوات التفاعل والإشعارات' : 'Interactive UI & Notification Sounds'}
              </div>
              <div className="text-[11px] text-indigo-200/75">
                {isAr ? 'نقرات الأزرار، الإشعارات، الصح والغلط، والنقاط' : 'Clicks, alerts, quiz chime & XP sparkles'}
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.sfxEnabled}
              onChange={(e) => {
                const next = updateSoundPreferences({ sfxEnabled: e.target.checked });
                if (next.sfxEnabled) playSfx('success', true);
              }}
              className="w-4 h-4 accent-cyan-400 cursor-pointer shrink-0"
            />
          </label>

          {/* Toggle AI Voice + Auto Speak */}
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-xs font-bold text-white">
                {isAr ? 'نطق ردود الذكاء الاصطناعي تلقائياً' : 'Auto-Speak AI Replies'}
              </div>
              <div className="text-[11px] text-indigo-200/75">
                {isAr ? 'المعلم الذكي يقرأ الشرح والردود بصوته فوراً' : 'AI reads replies aloud automatically'}
              </div>
            </div>
            <input
              type="checkbox"
              checked={prefs.aiVoiceEnabled && prefs.autoSpeakAi}
              onChange={(e) => {
                const checked = e.target.checked;
                updateSoundPreferences({ aiVoiceEnabled: checked || prefs.aiVoiceEnabled, autoSpeakAi: checked });
                playSfx(checked ? 'aiReady' : 'tap');
              }}
              className="w-4 h-4 accent-violet-400 cursor-pointer shrink-0"
            />
          </label>

          {/* AI Voice Character Selector */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-indigo-200 flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5 text-violet-300" />
              <span>{isAr ? 'نبرة صوت AI:' : 'AI Voice Persona:'}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {voices.map((v) => {
                const active = prefs.aiVoiceName === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      updateSoundPreferences({ aiVoiceName: v.id });
                      playSfx('tap');
                    }}
                    className={`px-2 py-1.5 rounded-xl text-[10.5px] font-bold border transition-colors cursor-pointer text-center ${
                      active
                        ? 'bg-violet-600 border-violet-300 text-white'
                        : 'bg-white/5 border-white/10 text-indigo-200 hover:bg-white/10'
                    }`}
                  >
                    {isAr ? v.labelAr.split(' ')[0] : v.id}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Master Volume Slider */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-bold text-indigo-200">
              <span>{isAr ? 'مستوى الصوت' : 'Master Volume'}</span>
              <span className="tabular-nums">{Math.round(prefs.volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(prefs.volume * 100)}
              onChange={(e) => updateSoundPreferences({ volume: Number(e.target.value) / 100 })}
              className="w-full accent-cyan-400 cursor-pointer"
            />
          </div>

          {/* Quick Preview Buttons */}
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={() => playSfx('xp', true)}
              className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <BellRing className="w-3.5 h-3.5 text-amber-300" />
              <span>{isAr ? 'تجربة النغمات' : 'Test Chime'}</span>
            </button>
            <button
              type="button"
              onClick={handleTestAiVoice}
              className="px-3 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:brightness-110 text-[11px] font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {voiceState.activeId === 'sound-pill-demo' && voiceState.loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
              <span>{isAr ? 'جرب صوت AI' : 'Hear AI Voice'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
