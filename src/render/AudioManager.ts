/** Zero-dependency Web Audio synthesizer for crisp mobile-safe combat SFX */
export class AudioManager {
  private ctx: AudioContext | null = null;
  public muted = false;
  private lastPlayed: Record<string, number> = {};

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext();
  }

  public play(sound: string): void {
    const nowMs = performance.now();
    // Rate-limit noisy battle sounds so mobile speakers stay clean
    const minGap = sound === 'hit' || sound === 'arrow' ? 85 : sound === 'magic' ? 110 : 40;
    if (nowMs - (this.lastPlayed[sound] ?? 0) < minGap) return;
    this.lastPlayed[sound] = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    switch (sound) {
      case 'spawn':
        this.tone(ctx, 'triangle', 220, 330, 0.08, 0.08, t);
        break;
      case 'hit':
        this.noiseBurst(ctx, 0.045, 750, 0.055, t);
        break;
      case 'arrow':
        this.tone(ctx, 'sine', 950, 380, 0.05, 0.035, t);
        break;
      case 'magic':
        this.tone(ctx, 'sine', 520, 880, 0.12, 0.055, t);
        break;
      case 'breath':
        this.noiseBurst(ctx, 0.25, 420, 0.09, t);
        break;
      case 'lightning':
        this.tone(ctx, 'sawtooth', 1200, 180, 0.09, 0.05, t);
        break;
      case 'drop':
        this.tone(ctx, 'sine', 780, 1240, 0.1, 0.06, t);
        break;
      case 'merge':
      case 'era':
        this.tone(ctx, 'triangle', 392, 587, 0.14, 0.09, t);
        this.tone(ctx, 'triangle', 587, 784, 0.22, 0.09, t + 0.08);
        break;
      case 'mythic':
      case 'victory':
        this.tone(ctx, 'sawtooth', 261, 392, 0.18, 0.08, t);
        this.tone(ctx, 'triangle', 392, 523, 0.22, 0.09, t + 0.1);
        this.tone(ctx, 'triangle', 523, 784, 0.38, 0.1, t + 0.2);
        break;
      case 'horn':
        this.tone(ctx, 'sawtooth', 146, 164, 0.35, 0.07, t);
        break;
      case 'meteor':
        this.noiseBurst(ctx, 0.38, 220, 0.14, t);
        this.tone(ctx, 'sawtooth', 140, 48, 0.36, 0.12, t);
        break;
      case 'defeat':
        this.tone(ctx, 'sawtooth', 220, 110, 0.45, 0.08, t);
        break;
      default:
        break;
    }
  }

  private tone(ctx: AudioContext, type: OscillatorType, f0: number, f1: number, dur: number, vol: number, t: number): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  private noiseBurst(ctx: AudioContext, dur: number, cutoff: number, vol: number, t: number): void {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t);
  }
}
