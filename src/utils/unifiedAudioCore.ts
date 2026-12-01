export type UnifiedAmbientSoundKey =
  | 'rain'
  | 'brown'
  | 'ocean'
  | 'alpha'
  | 'forest'
  | 'wind'
  | 'night_cosmos'
  | 'lofi_chimes';

class UnifiedAmbientAudioCore {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private activeNodes: AudioNode[] = [];
  private activeIntervals: number[] = [];
  private currentSound: UnifiedAmbientSoundKey | null = null;
  private currentNamespace: 'focus' | 'mindspace' | null = null;
  private playing = false;
  private volume = 0.5;

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    return Boolean(w.AudioContext || w.webkitAudioContext);
  }

  private async ensureContext(): Promise<AudioContext> {
    if (!this.isSupported()) {
      throw new Error('Your browser does not support Web Audio playback.');
    }
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const AudioCtx = w.AudioContext || w.webkitAudioContext!;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
      this.masterGain = null;
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private ensureContextSync(): AudioContext {
    if (!this.isSupported()) {
      throw new Error('Your browser does not support Web Audio playback.');
    }
    const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
    const AudioCtx = w.AudioContext || w.webkitAudioContext!;
    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
      this.masterGain = null;
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (!this.masterGain) {
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(this.volume, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  /**
   * Generates a seamless 8-second loop buffer with equal-power loop-edge crossfade
   * to prevent audible clicks when looping.
   */
  private createSeamlessNoiseBuffer(ctx: AudioContext, seconds = 8, color: 'pink' | 'brown' = 'pink'): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.5), Math.floor(sampleRate * seconds * 0.25));
    const totalLength = sampleRate * seconds;
    const rawLength = totalLength + fadeSamples;
    const raw = new Float32Array(rawLength);

    if (color === 'brown') {
      let lastOut = 0;
      for (let i = 0; i < rawLength; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        raw[i] = lastOut * 2.5;
      }
    } else {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < rawLength; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.065;
        b6 = white * 0.115926;
      }
    }

    const buffer = ctx.createBuffer(1, totalLength, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < totalLength; i++) {
      data[i] = raw[i];
    }
    // Equal-power crossfade the extra tail into the opening segment
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const fadeIn = Math.sin(t * Math.PI * 0.5);
      const fadeOut = Math.cos(t * Math.PI * 0.5);
      data[i] = raw[i] * fadeIn + raw[totalLength + i] * fadeOut;
    }

    return buffer;
  }

  private clearActiveNodes(): void {
    for (const id of this.activeIntervals) {
      window.clearInterval(id);
    }
    this.activeIntervals = [];
    for (const node of this.activeNodes) {
      try {
        if ('stop' in node && typeof (node as AudioScheduledSourceNode).stop === 'function') {
          (node as AudioScheduledSourceNode).stop();
        }
        node.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeNodes = [];
  }

  private buildGraph(ctx: AudioContext, key: UnifiedAmbientSoundKey): void {
    if (!this.masterGain) return;
    const now = ctx.currentTime;

    if (key === 'rain') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.createSeamlessNoiseBuffer(ctx, 8, 'pink');
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1350, now);

      const rainGain = ctx.createGain();
      rainGain.gain.setValueAtTime(0.01, now);
      rainGain.gain.linearRampToValueAtTime(0.62, now + 0.6);

      noise.connect(filter);
      filter.connect(rainGain);
      rainGain.connect(this.masterGain);
      noise.start(now);

      const dropInt = window.setInterval(() => {
        if (!this.ctx || !this.masterGain || !this.playing) return;
        const osc = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        const t = this.ctx.currentTime;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(750 + Math.random() * 520, t);
        osc.frequency.exponentialRampToValueAtTime(340, t + 0.16);
        g.gain.setValueAtTime(0.022, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.2);
      }, 950);

      this.activeNodes.push(noise, filter, rainGain);
      this.activeIntervals.push(dropInt);
      return;
    }

    if (key === 'brown') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.createSeamlessNoiseBuffer(ctx, 8, 'brown');
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.01, now);
      g.gain.linearRampToValueAtTime(0.75, now + 0.5);

      noise.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain);
      noise.start(now);
      this.activeNodes.push(noise, filter, g);
      return;
    }

    if (key === 'ocean') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.createSeamlessNoiseBuffer(ctx, 9, 'brown');
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(440, now);

      const waveGain = ctx.createGain();
      waveGain.gain.setValueAtTime(0.38, now);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.11, now);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(0.26, now);
      lfo.connect(lfoGain);
      lfoGain.connect(waveGain.gain);

      noise.connect(filter);
      filter.connect(waveGain);
      waveGain.connect(this.masterGain);

      noise.start(now);
      lfo.start(now);
      this.activeNodes.push(noise, filter, waveGain, lfo, lfoGain);
      return;
    }

    if (key === 'alpha') {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const droneGain = ctx.createGain();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(174, now);
      osc2.frequency.setValueAtTime(261.63, now);
      droneGain.gain.setValueAtTime(0.001, now);
      droneGain.gain.linearRampToValueAtTime(0.12, now + 0.8);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(420, now);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(droneGain);
      droneGain.connect(this.masterGain);
      osc1.start(now);
      osc2.start(now);
      this.activeNodes.push(osc1, osc2, filter, droneGain);
      return;
    }

    if (key === 'forest') {
      const breeze = ctx.createBufferSource();
      breeze.buffer = this.createSeamlessNoiseBuffer(ctx, 8, 'pink');
      breeze.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(620, now);
      filter.Q.setValueAtTime(0.7, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      breeze.connect(filter);
      filter.connect(g);
      g.connect(this.masterGain);
      breeze.start(now);

      const chirpNotes = [880, 1046.5, 1174.66, 1318.5];
      const birdInt = window.setInterval(() => {
        if (!this.ctx || !this.masterGain || !this.playing) return;
        const osc = this.ctx.createOscillator();
        const cg = this.ctx.createGain();
        const t = this.ctx.currentTime;
        const freq = chirpNotes[Math.floor(Math.random() * chirpNotes.length)];
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.12, t + 0.14);
        cg.gain.setValueAtTime(0.001, t);
        cg.gain.linearRampToValueAtTime(0.035, t + 0.05);
        cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
        osc.connect(cg);
        cg.connect(this.masterGain);
        osc.start(t);
        osc.stop(t + 0.3);
      }, 2400);

      this.activeNodes.push(breeze, filter, g);
      this.activeIntervals.push(birdInt);
      return;
    }

    if (key === 'wind') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.createSeamlessNoiseBuffer(ctx, 8, 'pink');
      noise.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(340, now);
      filter.Q.setValueAtTime(1.8, now);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.14, now);
      const lfoGain = ctx.createGain();
      lfoGain.gain.setValueAtTime(180, now);
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      const wg = ctx.createGain();
      wg.gain.setValueAtTime(0.45, now);

      noise.connect(filter);
      filter.connect(wg);
      wg.connect(this.masterGain);
      noise.start(now);
      lfo.start(now);
      this.activeNodes.push(noise, filter, lfo, lfoGain, wg);
      return;
    }

    if (key === 'night_cosmos') {
      const freqs = [130.81, 196.0, 261.63];
      for (const f of freqs) {
        const osc = ctx.createOscillator();
        const padGain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now);
        padGain.gain.setValueAtTime(0.001, now);
        padGain.gain.linearRampToValueAtTime(0.09, now + 1.2);
        osc.connect(padGain);
        padGain.connect(this.masterGain);
        osc.start(now);
        this.activeNodes.push(osc, padGain);
      }
      return;
    }

    // lofi_chimes
    const scale = [392.0, 440.0, 523.25, 587.33, 659.25];
    const playChime = () => {
      if (!this.ctx || !this.masterGain || !this.playing) return;
      const osc = this.ctx.createOscillator();
      const cg = this.ctx.createGain();
      const t = this.ctx.currentTime;
      const f = scale[Math.floor(Math.random() * scale.length)];
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      cg.gain.setValueAtTime(0.001, t);
      cg.gain.linearRampToValueAtTime(0.075, t + 0.08);
      cg.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
      osc.connect(cg);
      cg.connect(this.masterGain);
      osc.start(t);
      osc.stop(t + 1.8);
    };
    playChime();
    const chimeInt = window.setInterval(playChime, 1900);
    this.activeIntervals.push(chimeInt);
  }

  public async playAsync(
    key: UnifiedAmbientSoundKey,
    volume: number,
    namespace: 'focus' | 'mindspace'
  ): Promise<boolean> {
    if (!this.isSupported()) return false;
    const ctx = await this.ensureContext();
    this.clearActiveNodes();
    this.currentSound = key;
    this.currentNamespace = namespace;
    this.playing = true;
    this.setVolume(volume);
    this.buildGraph(ctx, key);
    return true;
  }

  public playSync(
    key: UnifiedAmbientSoundKey,
    volume: number,
    namespace: 'focus' | 'mindspace'
  ): void {
    const ctx = this.ensureContextSync();
    this.clearActiveNodes();
    this.currentSound = key;
    this.currentNamespace = namespace;
    this.playing = true;
    this.setVolume(volume);
    this.buildGraph(ctx, key);
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.08);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public pause(namespace?: 'focus' | 'mindspace'): void {
    if (namespace && this.currentNamespace && this.currentNamespace !== namespace) return;
    this.playing = false;
    this.clearActiveNodes();
  }

  public stop(namespace?: 'focus' | 'mindspace'): void {
    if (namespace && this.currentNamespace && this.currentNamespace !== namespace) return;
    this.playing = false;
    this.clearActiveNodes();
    this.currentSound = null;
    this.currentNamespace = null;
  }

  public isPlaying(key?: UnifiedAmbientSoundKey, namespace?: 'focus' | 'mindspace'): boolean {
    if (!this.playing) return false;
    if (namespace && this.currentNamespace !== namespace) return false;
    return key ? this.currentSound === key : true;
  }

  public getCurrentSound(namespace?: 'focus' | 'mindspace'): UnifiedAmbientSoundKey | null {
    if (!this.playing && !this.currentSound) return null;
    if (namespace && this.currentNamespace !== namespace) return null;
    return this.currentSound;
  }
}

export const unifiedAmbientAudio = new UnifiedAmbientAudioCore();
