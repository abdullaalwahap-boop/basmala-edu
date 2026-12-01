import { unifiedAmbientAudio } from '../../utils/unifiedAudioCore';

export type AmbientSoundKey = 'rain' | 'ocean' | 'forest' | 'wind' | 'night_cosmos' | 'lofi_chimes';

class AmbientSoundEngine {
  private lastMindSpaceSound: AmbientSoundKey | null = null;

  public play(soundKey: AmbientSoundKey, volume = unifiedAmbientAudio.getVolume()): void {
    this.lastMindSpaceSound = soundKey;
    unifiedAmbientAudio.playSync(soundKey, volume, 'mindspace');
  }

  public setVolume(vol: number): void {
    unifiedAmbientAudio.setVolume(vol);
  }

  public pause(): void {
    unifiedAmbientAudio.pause('mindspace');
  }

  public stop(): void {
    unifiedAmbientAudio.stop('mindspace');
    this.lastMindSpaceSound = null;
  }

  public isPlaying(key?: AmbientSoundKey): boolean {
    return unifiedAmbientAudio.isPlaying(key, 'mindspace');
  }

  public getCurrentSound(): AmbientSoundKey | null {
    const cur = unifiedAmbientAudio.getCurrentSound('mindspace');
    if (cur === 'rain' || cur === 'ocean' || cur === 'forest' || cur === 'wind' || cur === 'night_cosmos' || cur === 'lofi_chimes') {
      return cur;
    }
    return this.lastMindSpaceSound;
  }
}

export const ambientAudio = new AmbientSoundEngine();
