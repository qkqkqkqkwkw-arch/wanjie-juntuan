export type AudioMode = 'full' | 'cues' | 'muted';

export interface SoundGuideItem {
  sound: string;
  emoji: string;
  label: string;
  desc: string;
}

export const SOUND_GUIDE_ITEMS: SoundGuideItem[] = [
  { sound: 'spawn', emoji: '🥁', label: '方阵出征', desc: '低沉战鼓「咚」——派出整编方阵时响起' },
  { sound: 'charge', emoji: '⚔', label: '全军冲锋', desc: '铁蹄雷鸣+铜号齐啸——触发冲锋号令挑飞敌阵' },
  { sound: 'heal', emoji: '🛡', label: '铁壁盾阵', desc: '温暖圣咏+护盾共振——举盾减伤与全军回血' },
  { sound: 'arrow', emoji: '🏹', label: '万箭齐发', desc: '密集弓弦破空呼啸——高弧箭雨覆压敌阵' },
  { sound: 'era', emoji: '📯', label: '纪元晋升', desc: '铜管五度+钟鸣——T1→T5 升本直出王牌重器' },
  { sound: 'boss', emoji: '🚨', label: '统帅警报', desc: '低沉双号警示——敌军巨龙/王牌统帅降临' },
  { sound: 'coin', emoji: '🪙', label: '拾取战利', desc: '清脆双音叮当——吸宝或拾取金币符文' },
];

const CUE_ONLY_SOUNDS = new Set([
  'spawn',
  'charge',
  'crit',
  'blocked',
  'coin',
  'drop',
  'upgrade',
  'merge',
  'era',
  'mythic',
  'heal',
  'meteor',
  'horn',
  'boss',
  'victory',
  'defeat',
  'ui',
]);

const REVERB_SOUNDS = new Set(['horn', 'charge', 'boss', 'era', 'mythic', 'heal', 'victory', 'defeat', 'coin', 'merge', 'upgrade']);

/**
 * Studio-filtered zero-dependency Web Audio synthesizer.
 * Features a master dynamics compressor (safe on phone speakers),
 * subtle procedural valley reverb, rate-limited combat chatter,
 * and 3 audio modes: 'full' | 'cues' | 'muted'.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  public mode: AudioMode = 'full';
  private lastPlayed: Record<string, number> = {};

  public get muted(): boolean {
    return this.mode === 'muted';
  }

  public set muted(val: boolean) {
    this.mode = val ? 'muted' : this.mode === 'muted' ? 'full' : this.mode;
  }

  public setMode(mode: AudioMode): void {
    this.mode = mode;
  }

  private ensureContext(allowWhenMuted = false): AudioContext | null {
    if (!allowWhenMuted && this.mode === 'muted') return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.18;

      const master = ctx.createGain();
      master.gain.value = 0.78;
      master.connect(comp);
      comp.connect(ctx.destination);

      // Subtle warm stereo impulse response (0.42s valley tail)
      const irLen = Math.floor(ctx.sampleRate * 0.42);
      const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = irBuf.getChannelData(ch);
        for (let i = 0; i < irLen; i++) {
          const env = Math.pow(1 - i / irLen, 2.8);
          d[i] = (Math.random() * 2 - 1) * env * 0.45;
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = irBuf;
      const wet = ctx.createGain();
      wet.gain.value = 0.2;
      convolver.connect(wet);
      wet.connect(master);

      this.ctx = ctx;
      this.masterGain = master;
      this.reverbNode = convolver;
      this.reverbSend = wet;
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureContext(true);
  }

  public play(sound: string, forcePreview = false): void {
    if (!forcePreview) {
      if (this.mode === 'muted') return;
      if (this.mode === 'cues' && !CUE_ONLY_SOUNDS.has(sound)) return;
    }

    const nowMs = performance.now();
    const minGap =
      sound === 'hit'
        ? 110
        : sound === 'crit'
          ? 120
          : sound === 'blocked'
            ? 120
            : sound === 'arrow'
              ? 150
              : sound === 'magic'
                ? 240
                : sound === 'lightning'
                  ? 200
                  : sound === 'coin'
                    ? 90
                    : sound === 'spawn'
                      ? 80
                      : sound === 'breath'
                        ? 260
                        : 45;
    if (!forcePreview && nowMs - (this.lastPlayed[sound] ?? 0) < minGap) return;
    this.lastPlayed[sound] = nowMs;

    const ctx = this.ensureContext(forcePreview);
    if (!ctx || !this.masterGain) return;
    const dest: AudioNode = this.masterGain;
    const useReverb = REVERB_SOUNDS.has(sound) && this.reverbNode ? this.reverbNode : null;
    const t = ctx.currentTime;
    const jitter = () => 0.92 + Math.random() * 0.16;

    switch (sound) {
      case 'spawn': {
        // Warm war-drum thump + brief leather slap
        this.tone(ctx, dest, null, 'sine', 96, 46, 0.16, 0.24, t, 0.004);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 900, 420, 0.045, 0.08, t, 2.0);
        break;
      }
      case 'hit': {
        // Weighty chest/shield thump + crisp steel transient
        const j = jitter();
        this.tone(ctx, dest, null, 'sine', 175 * j, 55 * j, 0.055, 0.11, t, 0.002);
        this.tone(ctx, dest, null, 'triangle', 1650 * j, 920 * j, 0.035, 0.05, t, 0.001);
        this.tone(ctx, dest, null, 'sine', 2600 * j, 1850 * j, 0.032, 0.035, t, 0.001);
        break;
      }
      case 'crit': {
        // Visceral heavy critical crunch + metallic ring
        const j = jitter();
        this.tone(ctx, dest, useReverb, 'sine', 135 * j, 42 * j, 0.09, 0.18, t, 0.002);
        this.tone(ctx, dest, useReverb, 'triangle', 2200 * j, 1480 * j, 0.08, 0.08, t, 0.001);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 1800 * j, 650 * j, 0.035, 0.09, t, 1.5);
        break;
      }
      case 'blocked': {
        // Soft muted low double-knock feedback for locked/unaffordable taps
        this.tone(ctx, dest, null, 'triangle', 160, 120, 0.045, 0.09, t, 0.002);
        this.tone(ctx, dest, null, 'triangle', 145, 105, 0.045, 0.075, t + 0.055, 0.002);
        break;
      }
      case 'arrow': {
        // Short bowstring twang + airy whoosh
        const j = jitter();
        this.tone(ctx, dest, null, 'triangle', 340 * j, 200 * j, 0.045, 0.032, t, 0.002);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 2600 * j, 1250 * j, 0.068, 0.036, t, 2.8);
        break;
      }
      case 'magic': {
        // Soft crystalline shimmer duet
        const j = jitter();
        this.tone(ctx, dest, null, 'sine', 880 * j, 980 * j, 0.12, 0.028, t, 0.015);
        this.tone(ctx, dest, null, 'sine', 1320 * j, 1480 * j, 0.13, 0.02, t + 0.01, 0.015);
        break;
      }
      case 'breath': {
        // Swept flame roar + subtle low rumble
        this.noiseFiltered(ctx, dest, null, 'bandpass', 1050, 240, 0.32, 0.09, t, 1.3);
        this.tone(ctx, dest, null, 'triangle', 110, 70, 0.28, 0.06, t, 0.02);
        break;
      }
      case 'lightning': {
        // 3 rapid crisp crackle bursts + gentle low thunder pulse
        for (let i = 0; i < 3; i++) {
          this.noiseFiltered(ctx, dest, null, 'highpass', 3200, 1800, 0.026, 0.045, t + i * 0.028, 0.9);
        }
        this.tone(ctx, dest, null, 'sine', 120, 52, 0.14, 0.06, t, 0.005);
        break;
      }
      case 'coin': {
        // Iconic bright double coin chime (B5 -> E6)
        this.bell(ctx, dest, useReverb, 987.77, 0.14, 0.1, t);
        this.bell(ctx, dest, useReverb, 1318.51, 0.22, 0.11, t + 0.06);
        break;
      }
      case 'drop': {
        // Delicate high crystal ping for rare core/rune drop
        this.bell(ctx, dest, useReverb, 1567.98, 0.18, 0.075, t);
        break;
      }
      case 'upgrade': {
        // Crisp 2-note ascending chime (E5 -> B5)
        this.bell(ctx, dest, useReverb, 659.25, 0.15, 0.09, t);
        this.bell(ctx, dest, useReverb, 987.77, 0.24, 0.1, t + 0.075);
        break;
      }
      case 'merge': {
        // Heavy anvil strike + rising D-major triad
        this.tone(ctx, dest, useReverb, 'triangle', 620, 590, 0.16, 0.075, t, 0.002);
        this.tone(ctx, dest, useReverb, 'sine', 970, 940, 0.18, 0.055, t, 0.002);
        this.tone(ctx, dest, useReverb, 'sine', 1540, 1490, 0.12, 0.04, t, 0.002);
        const notes = [293.66, 369.99, 440, 587.33];
        notes.forEach((f, idx) => this.bell(ctx, dest, useReverb, f, 0.24, 0.075, t + 0.05 + idx * 0.055));
        break;
      }
      case 'era': {
        // Warm brass fifth (D4 -> A4 -> D5) + temple bell
        this.brass(ctx, dest, useReverb, 293.66, 0.22, 0.11, t, 1200);
        this.brass(ctx, dest, useReverb, 440.0, 0.24, 0.11, t + 0.1, 1300);
        this.brass(ctx, dest, useReverb, 587.33, 0.42, 0.12, t + 0.2, 1450);
        this.bell(ctx, dest, useReverb, 1174.66, 0.48, 0.06, t + 0.2);
        break;
      }
      case 'mythic': {
        // War drum + grand warm brass chord (C4-E4-G4-C5)
        this.tone(ctx, dest, useReverb, 'sine', 100, 40, 0.28, 0.26, t, 0.004);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 700, 320, 0.06, 0.09, t, 1.5);
        [261.63, 329.63, 392.0, 523.25].forEach((f, idx) => {
          this.brass(ctx, dest, useReverb, f, 0.58, 0.075, t + 0.04 + idx * 0.025, 1350);
        });
        break;
      }
      case 'heal': {
        // Celestial harp arpeggio (C5-E5-G5-B5-D6)
        [523.25, 659.25, 783.99, 987.77, 1174.66].forEach((f, idx) => {
          this.bell(ctx, dest, useReverb, f, 0.34, 0.07, t + idx * 0.045);
        });
        break;
      }
      case 'meteor': {
        // Falling whistle -> sub-bass impact + filtered rumble
        this.tone(ctx, dest, null, 'sine', 1200, 320, 0.14, 0.06, t, 0.01);
        this.tone(ctx, dest, useReverb, 'sine', 92, 28, 0.46, 0.28, t + 0.12, 0.004);
        this.noiseFiltered(ctx, dest, useReverb, 'lowpass', 360, 90, 0.48, 0.2, t + 0.12, 1.1);
        break;
      }
      case 'horn': {
        // Epic layered brass fifth war-horn (G3 -> D4 -> G4)
        this.brass(ctx, dest, useReverb, 196.0, 0.34, 0.11, t, 960);
        this.brass(ctx, dest, useReverb, 293.66, 0.52, 0.12, t + 0.16, 1080);
        this.brass(ctx, dest, useReverb, 392.0, 0.50, 0.08, t + 0.24, 1200);
        break;
      }
      case 'charge': {
        // Galloping hoof-thunder + war-horn roar + steel clash accent
        for (let h = 0; h < 6; h++) {
          this.tone(ctx, dest, null, 'sine', 95 - h * 3, 42, 0.12, 0.16, t + h * 0.085, 0.004);
        }
        this.brass(ctx, dest, useReverb, 220.0, 0.42, 0.12, t + 0.05, 1180);
        this.brass(ctx, dest, useReverb, 329.63, 0.56, 0.13, t + 0.19, 1320);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 1900, 720, 0.08, 0.07, t + 0.22, 1.4);
        break;
      }
      case 'boss': {
        // Double menacing low-brass warning blast (F2 + C3)
        for (const off of [0, 0.28]) {
          this.brass(ctx, dest, useReverb, 87.31, 0.24, 0.14, t + off, 460);
          this.brass(ctx, dest, useReverb, 130.81, 0.24, 0.11, t + off, 500);
        }
        break;
      }
      case 'victory': {
        // Bright 4-note victory fanfare + drum accent
        this.tone(ctx, dest, null, 'sine', 100, 48, 0.16, 0.2, t, 0.004);
        this.brass(ctx, dest, useReverb, 261.63, 0.18, 0.1, t, 1200);
        this.brass(ctx, dest, useReverb, 329.63, 0.18, 0.1, t + 0.1, 1300);
        this.brass(ctx, dest, useReverb, 392.0, 0.22, 0.11, t + 0.2, 1400);
        this.brass(ctx, dest, useReverb, 523.25, 0.56, 0.12, t + 0.3, 1550);
        this.bell(ctx, dest, useReverb, 1046.5, 0.5, 0.06, t + 0.3);
        break;
      }
      case 'defeat': {
        // Somber descending minor brass cadence
        [220.0, 196.0, 174.61, 164.81].forEach((f, idx) => {
          this.brass(ctx, dest, useReverb, f, idx === 3 ? 0.54 : 0.24, 0.095, t + idx * 0.18, 680);
        });
        break;
      }
      case 'ui': {
        // Ultra-soft wooden click
        this.tone(ctx, dest, null, 'triangle', 520, 360, 0.022, 0.04, t, 0.002);
        break;
      }
      default:
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    dest: AudioNode,
    rev: AudioNode | null,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    t: number,
    attack = 0.005,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0), t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain);
    gain.connect(dest);
    if (rev) gain.connect(rev);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private bell(
    ctx: AudioContext,
    dest: AudioNode,
    rev: AudioNode | null,
    freq: number,
    dur: number,
    vol: number,
    t: number,
  ): void {
    this.tone(ctx, dest, rev, 'sine', freq, freq, dur, vol, t, 0.004);
    this.tone(ctx, dest, rev, 'triangle', freq * 2, freq * 2, dur * 0.55, vol * 0.32, t, 0.004);
  }

  private brass(
    ctx: AudioContext,
    dest: AudioNode,
    rev: AudioNode | null,
    freq: number,
    dur: number,
    vol: number,
    t: number,
    cutoff: number,
  ): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(cutoff * 0.45, t);
    filter.frequency.linearRampToValueAtTime(cutoff, t + 0.06);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, cutoff * 0.55), t + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.055);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    for (const detune of [-6, 6]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t);
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    }
    filter.connect(gain);
    gain.connect(dest);
    if (rev) gain.connect(rev);
  }

  private noiseFiltered(
    ctx: AudioContext,
    dest: AudioNode,
    rev: AudioNode | null,
    filterType: BiquadFilterType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    t: number,
    q = 1.2,
  ): void {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(Math.max(40, f0), t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    if (rev) gain.connect(rev);
    src.start(t);
  }

  public dispose(): void {
    if (this.reverbSend) this.reverbSend.disconnect();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.reverbNode = null;
    this.reverbSend = null;
  }
}
