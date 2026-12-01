import { apiRequest } from '../api';
import type { Language } from '../types';

export type SoundEffectType =
  | 'tap'
  | 'navigate'
  | 'success'
  | 'correct'
  | 'wrong'
  | 'xp'
  | 'notification'
  | 'aiSend'
  | 'aiReady'
  | 'flip'
  | 'error'
  | 'focusBell'
  | 'toggleOn'
  | 'toggleOff'
  | 'select'
  | 'upload'
  | 'delete'
  | 'message'
  | 'water'
  | 'shred'
  | 'tick';

export type AiVoiceName = 'Kore' | 'Zephyr' | 'Puck';

export interface SoundPreferences {
  sfxEnabled: boolean;
  aiVoiceEnabled: boolean;
  autoSpeakAi: boolean;
  volume: number; // 0..1
  aiVoiceName: AiVoiceName;
}

export interface VoicePlaybackState {
  activeId: string | null;
  loading: boolean;
  speaking: boolean;
}

const PREFS_KEY = 'smartedu_sound_prefs_v1';

const DEFAULT_PREFS: SoundPreferences = {
  sfxEnabled: true,
  aiVoiceEnabled: true,
  autoSpeakAi: true,
  volume: 0.65,
  aiVoiceName: 'Kore',
};

function loadPrefs(): SoundPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<SoundPreferences>;
    return {
      sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : DEFAULT_PREFS.sfxEnabled,
      aiVoiceEnabled: typeof parsed.aiVoiceEnabled === 'boolean' ? parsed.aiVoiceEnabled : DEFAULT_PREFS.aiVoiceEnabled,
      autoSpeakAi: typeof parsed.autoSpeakAi === 'boolean' ? parsed.autoSpeakAi : DEFAULT_PREFS.autoSpeakAi,
      volume: typeof parsed.volume === 'number' && parsed.volume >= 0 && parsed.volume <= 1 ? parsed.volume : DEFAULT_PREFS.volume,
      aiVoiceName:
        parsed.aiVoiceName === 'Kore' || parsed.aiVoiceName === 'Zephyr' || parsed.aiVoiceName === 'Puck'
          ? parsed.aiVoiceName
          : DEFAULT_PREFS.aiVoiceName,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

let currentPrefs: SoundPreferences = loadPrefs();
const prefListeners = new Set<(prefs: SoundPreferences) => void>();

export function getSoundPreferences(): SoundPreferences {
  return { ...currentPrefs };
}

export function updateSoundPreferences(patch: Partial<SoundPreferences>): SoundPreferences {
  currentPrefs = {
    ...currentPrefs,
    ...patch,
    volume:
      typeof patch.volume === 'number'
        ? Math.max(0, Math.min(1, Number(patch.volume)))
        : currentPrefs.volume,
  };
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(currentPrefs));
  } catch {
    // ignore storage quota errors
  }
  prefListeners.forEach((cb) => cb(getSoundPreferences()));
  return getSoundPreferences();
}

export function subscribeSoundPreferences(cb: (prefs: SoundPreferences) => void): () => void {
  prefListeners.add(cb);
  cb(getSoundPreferences());
  return () => {
    prefListeners.delete(cb);
  };
}

// =========================================================================
// Web Audio API Interactive UI & Notification Sound Synthesizer
// =========================================================================
let audioCtx: AudioContext | null = null;
let lastSpecificSfxAt = 0;
let lastTapSfxAt = 0;

function ensureAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtor();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  ctx: AudioContext,
  opts: {
    freq: number;
    endFreq?: number;
    delay?: number;
    duration?: number;
    type?: OscillatorType;
    gain?: number;
  }
): void {
  const now = ctx.currentTime + (opts.delay || 0);
  const dur = opts.duration ?? 0.14;
  const masterGain = Math.max(0.02, Math.min(1, currentPrefs.volume));
  const peak = Math.max(0.001, (opts.gain ?? 0.18) * masterGain);

  const osc = ctx.createOscillator();
  const gainNode = ctx.createGain();
  osc.type = opts.type || 'sine';
  osc.frequency.setValueAtTime(opts.freq, now);
  if (opts.endFreq && opts.endFreq !== opts.freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, opts.endFreq), now + dur);
  }

  gainNode.gain.setValueAtTime(0.0001, now);
  gainNode.gain.exponentialRampToValueAtTime(peak, now + Math.min(0.015, dur * 0.25));
  gainNode.gain.exponentialRampToValueAtTime(0.0001, now + dur);

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.02);
}

function inferButtonSound(el: Element): SoundEffectType {
  const explicit = el.getAttribute('data-sfx') as SoundEffectType | null;
  if (explicit) return explicit;
  if (el.getAttribute('role') === 'switch' || el.hasAttribute('aria-pressed')) {
    const isPressed = el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true';
    return isPressed ? 'toggleOff' : 'toggleOn';
  }
  const label = `${el.getAttribute('aria-label') || ''} ${el.textContent || ''}`.trim().toLowerCase();
  if (/delete|remove|trash|clear|حذف|مسح|إزالة/.test(label)) return 'delete';
  if (/water|sprinkle|سقي|اسق/.test(label)) return 'water';
  if (/shred|release|dissolve|تفتيت|تحرير|حرر/.test(label)) return 'shred';
  if (/upload|import|attach|رفع|تحميل|استيراد/.test(label)) return 'upload';
  if (/claim|reward|boost|level|xp|مكافأة|استلام|نقاط/.test(label)) return 'xp';
  if (/save|submit|send|create|finish|done|complete|حفظ|إرسال|إنشاء|إضافة|تم|إتمام/.test(label)) return 'success';
  if (/close|cancel|back|dismiss|إغلاق|إلغاء|رجوع/.test(label)) return 'toggleOff';
  if (el.closest('nav') || el.getAttribute('role') === 'tab') return 'navigate';
  return 'tap';
}

export function playSfx(type: SoundEffectType, forcePlay = false): void {
  if (!forcePlay && (!currentPrefs.sfxEnabled || currentPrefs.volume <= 0.01)) return;
  const nowMs = Date.now();
  if (type === 'tap' || type === 'tick') {
    if (nowMs - lastSpecificSfxAt < 150 || nowMs - lastTapSfxAt < 45) return;
    lastTapSfxAt = nowMs;
  } else {
    lastSpecificSfxAt = nowMs;
  }

  const ctx = ensureAudioContext();
  if (!ctx) return;

  switch (type) {
    case 'tap':
      playTone(ctx, { freq: 540, endFreq: 720, duration: 0.055, type: 'triangle', gain: 0.1 });
      break;
    case 'tick':
      playTone(ctx, { freq: 760, endFreq: 860, duration: 0.025, type: 'sine', gain: 0.06 });
      break;
    case 'toggleOn':
      playTone(ctx, { freq: 440, endFreq: 680, duration: 0.08, type: 'triangle', gain: 0.14 });
      playTone(ctx, { freq: 784, delay: 0.04, duration: 0.09, type: 'sine', gain: 0.12 });
      break;
    case 'toggleOff':
      playTone(ctx, { freq: 580, endFreq: 360, duration: 0.08, type: 'triangle', gain: 0.11 });
      break;
    case 'select':
      playTone(ctx, { freq: 620, endFreq: 780, duration: 0.065, type: 'sine', gain: 0.12 });
      break;
    case 'navigate':
      playTone(ctx, { freq: 420, endFreq: 640, duration: 0.09, type: 'sine', gain: 0.12 });
      playTone(ctx, { freq: 660, delay: 0.04, duration: 0.1, type: 'triangle', gain: 0.09 });
      break;
    case 'flip':
      playTone(ctx, { freq: 380, endFreq: 760, duration: 0.075, type: 'sine', gain: 0.12 });
      break;
    case 'message':
      playTone(ctx, { freq: 580, endFreq: 880, duration: 0.08, type: 'sine', gain: 0.13 });
      playTone(ctx, { freq: 987, delay: 0.045, duration: 0.09, type: 'triangle', gain: 0.1 });
      break;
    case 'upload':
      playTone(ctx, { freq: 392, duration: 0.09, type: 'sine', gain: 0.14 });
      playTone(ctx, { freq: 523.25, delay: 0.06, duration: 0.1, type: 'sine', gain: 0.15 });
      playTone(ctx, { freq: 783.99, delay: 0.12, duration: 0.18, type: 'triangle', gain: 0.16 });
      break;
    case 'delete':
      playTone(ctx, { freq: 420, endFreq: 210, duration: 0.11, type: 'triangle', gain: 0.12 });
      break;
    case 'water':
      playTone(ctx, { freq: 480, endFreq: 960, duration: 0.09, type: 'sine', gain: 0.16 });
      playTone(ctx, { freq: 640, endFreq: 1280, delay: 0.06, duration: 0.11, type: 'sine', gain: 0.15 });
      playTone(ctx, { freq: 960, endFreq: 1560, delay: 0.13, duration: 0.15, type: 'triangle', gain: 0.14 });
      break;
    case 'shred':
      playTone(ctx, { freq: 340, endFreq: 140, duration: 0.14, type: 'sawtooth', gain: 0.07 });
      playTone(ctx, { freq: 528, delay: 0.11, duration: 0.35, type: 'sine', gain: 0.18 });
      playTone(ctx, { freq: 792, delay: 0.18, duration: 0.32, type: 'sine', gain: 0.12 });
      break;
    case 'success':
      playTone(ctx, { freq: 523.25, duration: 0.12, type: 'triangle', gain: 0.18 });
      playTone(ctx, { freq: 659.25, delay: 0.07, duration: 0.14, type: 'triangle', gain: 0.18 });
      playTone(ctx, { freq: 783.99, delay: 0.14, duration: 0.22, type: 'sine', gain: 0.2 });
      break;
    case 'correct':
      playTone(ctx, { freq: 659.25, duration: 0.11, type: 'sine', gain: 0.2 });
      playTone(ctx, { freq: 987.77, delay: 0.08, duration: 0.24, type: 'triangle', gain: 0.22 });
      break;
    case 'wrong':
      playTone(ctx, { freq: 260, endFreq: 185, duration: 0.16, type: 'triangle', gain: 0.17 });
      playTone(ctx, { freq: 196, endFreq: 148, delay: 0.1, duration: 0.2, type: 'sine', gain: 0.15 });
      break;
    case 'xp':
      playTone(ctx, { freq: 523.25, duration: 0.1, type: 'sine', gain: 0.16 });
      playTone(ctx, { freq: 659.25, delay: 0.055, duration: 0.1, type: 'sine', gain: 0.17 });
      playTone(ctx, { freq: 783.99, delay: 0.11, duration: 0.12, type: 'triangle', gain: 0.18 });
      playTone(ctx, { freq: 1046.5, delay: 0.17, duration: 0.28, type: 'sine', gain: 0.22 });
      break;
    case 'notification':
      playTone(ctx, { freq: 880, duration: 0.13, type: 'sine', gain: 0.2 });
      playTone(ctx, { freq: 1318.5, delay: 0.09, duration: 0.26, type: 'sine', gain: 0.18 });
      break;
    case 'aiSend':
      playTone(ctx, { freq: 440, endFreq: 780, duration: 0.1, type: 'sine', gain: 0.14 });
      playTone(ctx, { freq: 880, delay: 0.05, duration: 0.11, type: 'triangle', gain: 0.1 });
      break;
    case 'aiReady':
      playTone(ctx, { freq: 587.33, duration: 0.14, type: 'sine', gain: 0.16 });
      playTone(ctx, { freq: 880, delay: 0.06, duration: 0.22, type: 'sine', gain: 0.17 });
      playTone(ctx, { freq: 1174.66, delay: 0.12, duration: 0.26, type: 'triangle', gain: 0.14 });
      break;
    case 'focusBell':
      playTone(ctx, { freq: 528, duration: 0.45, type: 'sine', gain: 0.22 });
      playTone(ctx, { freq: 1056, delay: 0.02, duration: 0.35, type: 'sine', gain: 0.1 });
      break;
    case 'error':
      playTone(ctx, { freq: 240, duration: 0.12, type: 'sawtooth', gain: 0.08 });
      playTone(ctx, { freq: 190, delay: 0.11, duration: 0.16, type: 'triangle', gain: 0.14 });
      break;
  }
}

let globalEffectsAttached = false;
export function attachGlobalSoundEffects(): () => void {
  if (typeof window === 'undefined' || globalEffectsAttached) return () => {};
  globalEffectsAttached = true;

  const unlockOnly = () => {
    ensureAudioContext();
  };

  const onClick = (e: MouseEvent) => {
    ensureAudioContext();
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const interactive = target.closest('button, [role="button"], [role="tab"], a[href], summary, [data-sfx]');
    if (!interactive) return;
    if ((interactive as HTMLButtonElement).disabled) return;
    if (interactive.closest('[data-no-tap-sfx="true"]')) return;

    const clickAt = Date.now();
    const inferred = inferButtonSound(interactive);
    window.setTimeout(() => {
      // If component handler already played a specific sound during this click, skip auto-sound
      if (lastSpecificSfxAt >= clickAt - 15) return;
      playSfx(inferred);
    }, 18);
  };

  const onChange = (e: Event) => {
    const target = e.target as HTMLInputElement | HTMLSelectElement | null;
    if (!target) return;
    if (target.closest('[data-no-tap-sfx="true"]')) return;
    if (target.tagName === 'SELECT') {
      playSfx('select');
    } else if (target instanceof HTMLInputElement) {
      if (target.type === 'checkbox') {
        playSfx(target.checked ? 'toggleOn' : 'toggleOff');
      } else if (target.type === 'radio') {
        playSfx('select');
      } else if (target.type === 'file' && target.files && target.files.length > 0) {
        playSfx('upload');
      }
    }
  };

  let lastRangeTick = 0;
  const onInput = (e: Event) => {
    const target = e.target as HTMLInputElement | null;
    if (target instanceof HTMLInputElement && target.type === 'range') {
      const now = Date.now();
      if (now - lastRangeTick > 85) {
        lastRangeTick = now;
        playSfx('tick');
      }
    }
  };

  const onSubmit = (e: Event) => {
    const form = e.target as HTMLFormElement | null;
    if (!form || form.closest('[data-no-tap-sfx="true"]')) return;
    const submitAt = Date.now();
    window.setTimeout(() => {
      if (lastSpecificSfxAt >= submitAt - 20) return;
      playSfx('message');
    }, 15);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    ensureAudioContext();
    if (e.key === 'Escape') {
      playSfx('toggleOff');
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      playSfx('navigate');
    }
  };

  window.addEventListener('pointerdown', unlockOnly, { passive: true });
  window.addEventListener('click', onClick, true);
  window.addEventListener('change', onChange, true);
  window.addEventListener('input', onInput, true);
  window.addEventListener('submit', onSubmit, true);
  window.addEventListener('keydown', onKeyDown, true);

  return () => {
    globalEffectsAttached = false;
    window.removeEventListener('pointerdown', unlockOnly);
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('change', onChange, true);
    window.removeEventListener('input', onInput, true);
    window.removeEventListener('submit', onSubmit, true);
    window.removeEventListener('keydown', onKeyDown, true);
  };
}

// =========================================================================
// AI Voice Playback (Gemini 3.8 Flash Lite TTS + Instant Browser Speech Fallback)
// =========================================================================
let activeAudioEl: HTMLAudioElement | null = null;
let playbackState: VoicePlaybackState = { activeId: null, loading: false, speaking: false };
const voiceListeners = new Set<(state: VoicePlaybackState) => void>();
const ttsCache = new Map<string, { audioBase64: string; mimeType: string }>();

function setVoiceState(next: VoicePlaybackState): void {
  playbackState = next;
  voiceListeners.forEach((cb) => cb({ ...playbackState }));
}

export function getVoicePlaybackState(): VoicePlaybackState {
  return { ...playbackState };
}

export function subscribeVoicePlayback(cb: (state: VoicePlaybackState) => void): () => void {
  voiceListeners.add(cb);
  cb(getVoicePlaybackState());
  return () => {
    voiceListeners.delete(cb);
  };
}

export function stopAiVoice(): void {
  if (activeAudioEl) {
    try {
      activeAudioEl.pause();
      activeAudioEl.src = '';
    } catch {
      // ignore
    }
    activeAudioEl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
  setVoiceState({ activeId: null, loading: false, speaking: false });
}

function stripMarkdownForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[#*_~>|[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function speakWithBrowserSynthesis(text: string, lang: Language, activeId: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  const clean = stripMarkdownForSpeech(text).slice(0, 1200);
  if (!clean) return false;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(clean);
    const hasArabic = /[\u0600-\u06FF]/.test(clean);
    const targetLang = hasArabic || lang === 'ar' ? 'ar-EG' : 'en-US';
    utter.lang = targetLang;
    utter.volume = Math.max(0.1, Math.min(1, currentPrefs.volume));
    utter.rate = hasArabic ? 1.0 : 1.02;

    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find((v) => v.lang.toLowerCase().startsWith(hasArabic ? 'ar-eg' : 'en-us')) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(hasArabic ? 'ar' : 'en'));
    if (preferred) utter.voice = preferred;

    utter.onstart = () => {
      if (playbackState.activeId === activeId) {
        setVoiceState({ activeId, loading: false, speaking: true });
      }
    };
    utter.onend = () => {
      if (playbackState.activeId === activeId) {
        setVoiceState({ activeId: null, loading: false, speaking: false });
      }
    };
    utter.onerror = () => {
      if (playbackState.activeId === activeId) {
        setVoiceState({ activeId: null, loading: false, speaking: false });
      }
    };

    setVoiceState({ activeId, loading: false, speaking: true });
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    setVoiceState({ activeId: null, loading: false, speaking: false });
    return false;
  }
}

let browserFallbackUntil = 0;
let podcastSessionCounter = 0;
let activePodcastSession = 0;

export async function playAiVoice(
  text: string,
  lang: Language,
  opts?: { id?: string; toggleIfSame?: boolean; force?: boolean; voiceName?: AiVoiceName; waitForEnd?: boolean }
): Promise<void> {
  const activeId = opts?.id || 'global-ai-voice';
  if (opts?.toggleIfSame && playbackState.activeId === activeId && (playbackState.speaking || playbackState.loading)) {
    stopAiVoice();
    return;
  }

  if (!opts?.force && (!currentPrefs.aiVoiceEnabled || currentPrefs.volume <= 0.01)) {
    return;
  }

  const clean = stripMarkdownForSpeech(text).slice(0, 900);
  if (!clean || clean.length < 2) return;

  stopAiVoice();
  setVoiceState({ activeId, loading: true, speaking: false });

  const chosenVoice = opts?.voiceName || currentPrefs.aiVoiceName;
  const cacheKey = `${chosenVoice}:${lang}:${clean}`;
  try {
    let cached = ttsCache.get(cacheKey);
    if (!cached && Date.now() >= browserFallbackUntil) {
      const res = await apiRequest<{
        audioBase64: string | null;
        mimeType: string | null;
        provider: 'gemini' | 'browser_fallback';
      }>('/api/ai/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: clean,
          language: lang,
          voiceName: chosenVoice,
        }),
      });

      if (playbackState.activeId !== activeId) return; // cancelled while fetching

      if (res.provider === 'browser_fallback' && !res.audioBase64) {
        browserFallbackUntil = Date.now() + 15_000;
      }

      if (res.audioBase64) {
        cached = { audioBase64: res.audioBase64, mimeType: res.mimeType || 'audio/wav' };
        if (ttsCache.size >= 15) {
          const oldestKey = ttsCache.keys().next().value;
          if (oldestKey) ttsCache.delete(oldestKey);
        }
        ttsCache.set(cacheKey, cached);
      }
    }

    if (cached && playbackState.activeId === activeId) {
      const audio = new Audio(`data:${cached.mimeType};base64,${cached.audioBase64}`);
      audio.volume = Math.max(0.05, Math.min(1, currentPrefs.volume));
      activeAudioEl = audio;
      const donePromise = opts?.waitForEnd
        ? new Promise<void>((resolve) => {
            const finish = () => {
              if (playbackState.activeId === activeId) {
                activeAudioEl = null;
                setVoiceState({ activeId: null, loading: false, speaking: false });
              }
              resolve();
            };
            audio.onended = finish;
            audio.onerror = () => {
              if (playbackState.activeId === activeId) {
                activeAudioEl = null;
                speakWithBrowserSynthesis(clean, lang, activeId);
              }
              resolve();
            };
          })
        : null;

      if (!opts?.waitForEnd) {
        audio.onended = () => {
          if (playbackState.activeId === activeId) {
            activeAudioEl = null;
            setVoiceState({ activeId: null, loading: false, speaking: false });
          }
        };
        audio.onerror = () => {
          if (playbackState.activeId === activeId) {
            activeAudioEl = null;
            speakWithBrowserSynthesis(clean, lang, activeId);
          }
        };
      }

      setVoiceState({ activeId, loading: false, speaking: true });
      await audio.play();
      if (donePromise) await donePromise;
      return;
    }
  } catch {
    // Seamless fallback to browser speech synthesis below
  }

  if (playbackState.activeId !== activeId) return;
  if (opts?.waitForEnd) {
    await new Promise<void>((resolve) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setVoiceState({ activeId: null, loading: false, speaking: false });
        resolve();
        return;
      }
      const cleanBrowser = stripMarkdownForSpeech(clean).slice(0, 1200);
      if (!cleanBrowser) {
        setVoiceState({ activeId: null, loading: false, speaking: false });
        resolve();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(cleanBrowser);
        const hasArabic = /[\u0600-\u06FF]/.test(cleanBrowser);
        utter.lang = hasArabic || lang === 'ar' ? 'ar-EG' : 'en-US';
        utter.volume = Math.max(0.1, Math.min(1, currentPrefs.volume));
        utter.rate = hasArabic ? 1.0 : 1.02;
        const voices = window.speechSynthesis.getVoices();
        const preferred =
          voices.find((v) => v.lang.toLowerCase().startsWith(hasArabic ? 'ar-eg' : 'en-us')) ||
          voices.find((v) => v.lang.toLowerCase().startsWith(hasArabic ? 'ar' : 'en'));
        if (preferred) utter.voice = preferred;
        const done = () => {
          if (playbackState.activeId === activeId) {
            setVoiceState({ activeId: null, loading: false, speaking: false });
          }
          resolve();
        };
        utter.onend = done;
        utter.onerror = done;
        setVoiceState({ activeId, loading: false, speaking: true });
        window.speechSynthesis.speak(utter);
      } catch {
        setVoiceState({ activeId: null, loading: false, speaking: false });
        resolve();
      }
    });
    return;
  }

  const startedBrowser = speakWithBrowserSynthesis(clean, lang, activeId);
  if (!startedBrowser) {
    setVoiceState({ activeId: null, loading: false, speaking: false });
  }
}

export function cancelPodcastDialogue(): void {
  activePodcastSession = ++podcastSessionCounter;
  stopAiVoice();
}

export async function playPodcastDialogue(
  turns: Array<{ speaker: string; text: string }>,
  lang: Language,
  opts?: { id?: string; onLineChange?: (index: number | null) => void }
): Promise<void> {
  const cleanTurns = (turns || [])
    .map((t) => ({
      speaker: String(t.speaker || '').trim(),
      text: stripMarkdownForSpeech(String(t.text || '')).slice(0, 500),
    }))
    .filter((t) => t.text.length >= 2)
    .slice(0, 16);

  if (cleanTurns.length === 0) return;

  const activeId = opts?.id || 'podcast-dialogue';
  const sessionToken = ++podcastSessionCounter;
  activePodcastSession = sessionToken;

  stopAiVoice();
  setVoiceState({ activeId, loading: true, speaking: false });

  try {
    if (cleanTurns.length >= 2 && Date.now() >= browserFallbackUntil) {
      const res = await apiRequest<{
        audioBase64: string | null;
        mimeType: string | null;
        provider: 'gemini' | 'browser_fallback';
      }>('/api/ai/tts', {
        method: 'POST',
        body: JSON.stringify({
          dialogueTurns: cleanTurns,
          language: lang,
        }),
      });

      if (activePodcastSession !== sessionToken) return;

      if (res.provider === 'browser_fallback' && !res.audioBase64) {
        browserFallbackUntil = Date.now() + 15_000;
      }

      if (res.audioBase64) {
        const audio = new Audio(`data:${res.mimeType || 'audio/wav'};base64,${res.audioBase64}`);
        audio.volume = Math.max(0.05, Math.min(1, currentPrefs.volume));
        activeAudioEl = audio;
        opts?.onLineChange?.(0);
        setVoiceState({ activeId, loading: false, speaking: true });
        await new Promise<void>((resolve) => {
          const finish = () => {
            if (playbackState.activeId === activeId) {
              activeAudioEl = null;
              setVoiceState({ activeId: null, loading: false, speaking: false });
            }
            resolve();
          };
          audio.onended = finish;
          audio.onerror = finish;
          audio.play().catch(finish);
        });
        if (activePodcastSession === sessionToken) {
          opts?.onLineChange?.(null);
        }
        return;
      }
    }
  } catch {
    // Fall through cleanly to sequential single-speaker playback per turn
  }

  for (let i = 0; i < cleanTurns.length; i++) {
    if (activePodcastSession !== sessionToken) break;
    opts?.onLineChange?.(i);
    const turn = cleanTurns[i];
    const isAdam = /adam|آدم/i.test(turn.speaker);
    await playAiVoice(turn.text, lang, {
      id: `${activeId}-turn-${i}`,
      force: true,
      waitForEnd: true,
      voiceName: isAdam ? 'Puck' : 'Kore',
    }).catch(() => {});
    if (activePodcastSession !== sessionToken) break;
    await new Promise((r) => window.setTimeout(r, 150));
  }

  if (activePodcastSession === sessionToken) {
    opts?.onLineChange?.(null);
  }
}

