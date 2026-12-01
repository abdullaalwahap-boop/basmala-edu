import { unifiedAmbientAudio } from './unifiedAudioCore';

export type SoundscapePreset = 'rain' | 'brown' | 'ocean' | 'alpha';

class OfflineSoundscapeEngine {
  isSupported(): boolean {
    return unifiedAmbientAudio.isSupported();
  }

  getActivePreset(): SoundscapePreset | null {
    const cur = unifiedAmbientAudio.getCurrentSound('focus');
    if (cur === 'rain' || cur === 'brown' || cur === 'ocean' || cur === 'alpha') {
      return unifiedAmbientAudio.isPlaying(cur, 'focus') ? cur : null;
    }
    return null;
  }

  getVolume(): number {
    return unifiedAmbientAudio.getVolume();
  }

  setVolume(vol: number): void {
    unifiedAmbientAudio.setVolume(vol);
  }

  stop(): void {
    unifiedAmbientAudio.stop('focus');
  }

  async play(preset: SoundscapePreset, volume = this.getVolume()): Promise<boolean> {
    return unifiedAmbientAudio.playAsync(preset, volume, 'focus');
  }
}

export const soundscapeEngine = new OfflineSoundscapeEngine();

// ---------- OFFLINE TEXT-TO-SPEECH (READ ALOUD) ----------
export function isTtsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export function stopTts(): void {
  if (isTtsSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakTts(text: string, lang: 'en' | 'ar', onEnd?: () => void): boolean {
  if (!isTtsSupported() || !text.trim()) return false;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text.slice(0, 2200));
  utter.lang = lang === 'ar' ? 'ar-EG' : 'en-US';
  utter.rate = 0.98;
  utter.pitch = 1;
  if (onEnd) {
    utter.onend = onEnd;
    utter.onerror = onEnd;
  }
  window.speechSynthesis.speak(utter);
  return true;
}

// ---------- BROWSER SPEECH RECOGNITION (DICTATION) ----------
interface SpeechRecInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function isVoiceInputSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function createVoiceDictation(
  lang: 'en' | 'ar',
  callbacks: {
    onTranscript: (text: string) => void;
    onEnd: () => void;
    onError: (err: string) => void;
  }
): { start: () => void; stop: () => void } | null {
  if (!isVoiceInputSupported()) return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecInstance;
    webkitSpeechRecognition?: new () => SpeechRecInstance;
  };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;

  const rec = new Ctor();
  rec.lang = lang === 'ar' ? 'ar-EG' : 'en-US';
  rec.continuous = true;
  rec.interimResults = false;

  rec.onresult = (ev) => {
    let combined = '';
    for (let i = 0; i < ev.results.length; i++) {
      const seg = ev.results[i]?.[0]?.transcript;
      if (seg) combined += (combined ? ' ' : '') + seg.trim();
    }
    if (combined) callbacks.onTranscript(combined);
  };
  rec.onerror = (ev) => callbacks.onError(ev.error || 'microphone_error');
  rec.onend = () => callbacks.onEnd();

  return {
    start: () => rec.start(),
    stop: () => rec.stop(),
  };
}
