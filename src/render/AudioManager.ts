export type AudioMode = 'full' | 'cues' | 'muted';

export interface SoundGuideItem {
  sound: string;
  emoji: string;
  label: string;
  desc: string;
}

export const SOUND_GUIDE_ITEMS: SoundGuideItem[] = [
  { sound: 'spawn', emoji: '🥁', label: '方阵出征', desc: '双拍牛皮战鼓+甲胄轻碰——整编方阵集结出发' },
  { sound: 'hit', emoji: '🗡', label: '刀剑交锋', desc: '四变体冷钢泛音+擦刃噪声——真实兵刃搏杀声' },
  { sound: 'charge', emoji: '⚔', label: '全军冲锋', desc: '四拍铁蹄雷鸣+铜号唇震——冲锋号令挑飞敌阵' },
  { sound: 'heal', emoji: '🛡', label: '铁壁盾阵', desc: '温暖圣咏+护盾共振——举盾减伤与全军回血' },
  { sound: 'arrow', emoji: '🏹', label: '万箭齐发', desc: '紧绷弓弦弹射+破空呼啸——高弧箭雨覆压敌阵' },
  { sound: 'siege', emoji: '💣', label: '重炮轰鸣', desc: '低频火炮重震+碎屑爆裂——攻城重器开火命中' },
  { sound: 'era', emoji: '📯', label: '纪元晋升', desc: '铜管五度+钟鸣——T1→T5 升本直出王牌重器' },
  { sound: 'boss', emoji: '🚨', label: '统帅警报', desc: '低沉双号警示——敌军巨龙/王牌统帅降临' },
  { sound: 'coin', emoji: '🪙', label: '拾取战利', desc: '清脆双音叮当——吸宝或拾取金币符文' },
];

const CUE_ONLY_SOUNDS = new Set([
  'spawn',
  'charge',
  'crit',
  'blocked',
  'siege',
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

const REVERB_SOUNDS = new Set([
  'horn',
  'charge',
  'boss',
  'era',
  'mythic',
  'heal',
  'siege',
  'meteor',
  'victory',
  'defeat',
  'coin',
  'merge',
  'upgrade',
]);

/**
 * Spatial zero-dependency Web Audio synthesizer.
 * Features StereoPannerNode battlefield positioning, a dynamics compressor
 * (safe on phone speakers), warm 0.62s early-reflection valley reverb,
 * layered metallic/impact/brass foley, a gentle distant war ambience bed,
 * and 3 audio modes: 'full' | 'cues' | 'muted'.
 */
export class AudioManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private ambienceGain: GainNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;
  private ambienceTimer: number | null = null;
  private ambienceNoiseSrc: AudioBufferSourceNode | null = null;
  private ambienceActive = false;
  private ambienceIntensity = 0;
  public mode: AudioMode = 'full';
  private lastPlayed: Record<string, number> = {};

  public get muted(): boolean {
    return this.mode === 'muted';
  }

  public set muted(val: boolean) {
    this.mode = val ? 'muted' : this.mode === 'muted' ? 'full' : this.mode;
    if (this.mode !== 'full') this.fadeAmbience(0, 0.05);
  }

  public setMode(mode: AudioMode): void {
    this.mode = mode;
    if (mode !== 'full') {
      this.fadeAmbience(0, 0.05);
    } else if (this.ambienceActive) {
      this.syncAmbience(true, this.ambienceIntensity);
    }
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
      master.gain.value = 0.8;
      master.connect(comp);
      comp.connect(ctx.destination);

      // Warm 0.62s valley impulse response with discrete early reflections + soft tail
      const irLen = Math.floor(ctx.sampleRate * 0.62);
      const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = irBuf.getChannelData(ch);
        const taps = ch === 0 ? [0.018, 0.039, 0.068, 0.105] : [0.023, 0.044, 0.075, 0.118];
        for (let k = 0; k < taps.length; k++) {
          const idx = Math.min(irLen - 1, Math.floor(taps[k] * ctx.sampleRate));
          d[idx] += (0.34 - k * 0.06) * (ch === 0 ? 1 : 0.92);
        }
        let lp = 0;
        for (let i = 0; i < irLen; i++) {
          const p = i / irLen;
          const env = Math.pow(1 - p, 2.35);
          const raw = (Math.random() * 2 - 1) * env * 0.36;
          lp = lp * 0.72 + raw * 0.28;
          d[i] += lp;
        }
      }
      const convolver = ctx.createConvolver();
      convolver.buffer = irBuf;
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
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

  private ensureAmbienceBed(ctx: AudioContext): void {
    if (this.ambienceGain || !this.masterGain) return;
    const len = Math.floor(ctx.sampleRate * 2.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      // Smooth looping wind/distant rumble pink-ish bed
      const white = Math.random() * 2 - 1;
      lp = lp * 0.94 + white * 0.06;
      const fade = i < 400 ? i / 400 : i > len - 400 ? (len - i) / 400 : 1;
      d[i] = lp * fade * 1.4;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;
    filter.Q.value = 0.8;

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();

    this.ambienceNoiseSrc = src;
    this.ambienceFilter = filter;
    this.ambienceGain = gain;
  }

  private fadeAmbience(target: number, dur = 0.06): void {
    if (!this.ctx || !this.ambienceGain) return;
    const t = this.ctx.currentTime;
    const g = this.ambienceGain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(0.0001, g.value), t);
    g.linearRampToValueAtTime(Math.max(0.0001, target), t + dur);
  }

  private stopAmbienceTimer(): void {
    if (this.ambienceTimer !== null) {
      window.clearTimeout(this.ambienceTimer);
      this.ambienceTimer = null;
    }
  }

  public syncAmbience(active: boolean, intensity: number): void {
    this.ambienceActive = active;
    this.ambienceIntensity = Math.max(0, Math.min(1, intensity));
    if (!active || this.mode !== 'full') {
      this.stopAmbienceTimer();
      this.fadeAmbience(0, 0.055);
      return;
    }
    if (!this.ctx || this.ctx.state !== 'running' || !this.masterGain) return;
    this.ensureAmbienceBed(this.ctx);
    const level = 0.018 + this.ambienceIntensity * 0.042;
    this.fadeAmbience(level, 0.08);
    if (this.ambienceFilter) {
      this.ambienceFilter.frequency.setTargetAtTime(220 + this.ambienceIntensity * 220, this.ctx.currentTime, 0.12);
    }
    if (this.ambienceTimer === null && typeof window !== 'undefined') {
      const schedulePulse = () => {
        this.ambienceTimer = null;
        if (!this.ambienceActive || this.mode !== 'full' || !this.ctx || !this.masterGain || this.ctx.state !== 'running') {
          return;
        }
        const t = this.ctx.currentTime;
        const p = (Math.random() * 2 - 1) * 0.65;
        const dest = this.createPanner(this.ctx, this.masterGain, p);
        const rev = this.reverbNode ?? null;
        // Distant muffled war-drum cadence + occasional faint steel glint
        const vol = 0.014 + this.ambienceIntensity * 0.022;
        this.tone(this.ctx, dest, rev, 'sine', 78, 38, 0.18, vol, t, 0.008);
        if (Math.random() < 0.55) {
          this.tone(this.ctx, dest, null, 'sine', 72, 36, 0.16, vol * 0.72, t + 0.19, 0.008);
        }
        if (this.ambienceIntensity > 0.25 && Math.random() < 0.48) {
          this.noiseFiltered(this.ctx, dest, null, 'bandpass', 2500 + Math.random() * 1100, 1400, 0.032, vol * 0.42, t + 0.08 + Math.random() * 0.25, 3.6);
        }
        const gapMs = Math.max(520, 1180 - this.ambienceIntensity * 520) + Math.random() * 280;
        this.ambienceTimer = window.setTimeout(schedulePulse, gapMs);
      };
      this.ambienceTimer = window.setTimeout(schedulePulse, 480);
    }
  }

  private createPanner(ctx: AudioContext, dest: AudioNode, pan: number): AudioNode {
    const clamped = Math.max(-0.85, Math.min(0.85, pan));
    if (Math.abs(clamped) < 0.02 || typeof ctx.createStereoPanner !== 'function') {
      return dest;
    }
    try {
      const panner = ctx.createStereoPanner();
      panner.pan.value = clamped;
      panner.connect(dest);
      return panner;
    } catch {
      return dest;
    }
  }

  public play(sound: string, forcePreview = false, pan = 0): void {
    if (!forcePreview) {
      if (this.mode === 'muted') return;
      if (this.mode === 'cues' && !CUE_ONLY_SOUNDS.has(sound)) return;
    }

    const nowMs = performance.now();
    const minGap =
      sound === 'hit'
        ? 95
        : sound === 'crit'
          ? 110
          : sound === 'blocked'
            ? 110
            : sound === 'siege'
              ? 145
              : sound === 'arrow'
                ? 140
                : sound === 'magic'
                  ? 220
                  : sound === 'lightning'
                    ? 190
                    : sound === 'coin'
                      ? 85
                      : sound === 'spawn'
                        ? 85
                        : sound === 'breath'
                          ? 250
                          : 45;
    if (!forcePreview && nowMs - (this.lastPlayed[sound] ?? 0) < minGap) return;
    this.lastPlayed[sound] = nowMs;

    const ctx = this.ensureContext(forcePreview);
    if (!ctx || !this.masterGain) return;
    const dest = this.createPanner(ctx, this.masterGain, pan);
    const useReverb = REVERB_SOUNDS.has(sound) && this.reverbNode ? this.createPanner(ctx, this.reverbNode, pan * 0.65) : null;
    const t = ctx.currentTime;
    const jitter = () => 0.9 + Math.random() * 0.2;

    switch (sound) {
      case 'spawn': {
        // Double-beat hide war-drum + subtle leather/chainmail armor clink
        this.tone(ctx, dest, null, 'sine', 102, 46, 0.16, 0.23, t, 0.004);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 820, 340, 0.048, 0.075, t, 2.0);
        this.tone(ctx, dest, null, 'sine', 92, 42, 0.18, 0.19, t + 0.115, 0.004);
        this.noiseFiltered(ctx, dest, null, 'highpass', 3200, 1900, 0.032, 0.028, t + 0.09, 1.8);
        this.tone(ctx, dest, null, 'triangle', 1940, 1680, 0.028, 0.022, t + 0.11, 0.001);
        break;
      }
      case 'hit': {
        // 4 randomized metallic blade clash variants with inharmonic steel partials + scrape burst + armor thud
        const v = Math.floor(Math.random() * 4);
        const baseFreq = [1220, 1480, 1730, 1360][v] * jitter();
        const partials = [1.0, 1.47, 2.09, 2.84];
        const decay = [0.072, 0.064, 0.052, 0.04];
        const amps = [0.042, 0.032, 0.022, 0.015];
        for (let i = 0; i < partials.length; i++) {
          const f = baseFreq * partials[i];
          this.tone(ctx, dest, null, i % 2 === 0 ? 'triangle' : 'sine', f, f * 0.91, decay[i], amps[i], t, 0.001);
        }
        const scrapeF0 = 2600 + Math.random() * 1200;
        this.noiseFiltered(ctx, dest, null, 'bandpass', scrapeF0, scrapeF0 * 0.52, 0.044, 0.065, t, 4.2);
        this.tone(ctx, dest, null, 'sine', 135 * jitter(), 52, 0.062, 0.115, t, 0.002);
        break;
      }
      case 'crit': {
        // Heavy armor-crushing sub punch + bright ringing steel crack
        const j = jitter();
        this.tone(ctx, dest, useReverb, 'sine', 148 * j, 36 * j, 0.13, 0.22, t, 0.002);
        this.tone(ctx, dest, useReverb, 'sine', 68, 30, 0.16, 0.18, t, 0.002);
        for (const p of [1.0, 1.47, 2.09]) {
          this.tone(ctx, dest, useReverb, 'triangle', 1620 * j * p, 1280 * j * p, 0.095, 0.05 / p, t, 0.001);
        }
        this.noiseFiltered(ctx, dest, null, 'bandpass', 3100 * j, 820 * j, 0.055, 0.11, t, 2.6);
        break;
      }
      case 'blocked': {
        // Oak wood shield thump + iron boss ring
        const j = jitter();
        this.tone(ctx, dest, null, 'sine', 115 * j, 58, 0.075, 0.145, t, 0.002);
        this.tone(ctx, dest, null, 'triangle', 820 * j, 690 * j, 0.055, 0.052, t, 0.001);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 520 * j, 260, 0.042, 0.06, t, 1.8);
        break;
      }
      case 'arrow': {
        // Taut bowstring pluck + crisp air whoosh
        const j = jitter();
        this.tone(ctx, dest, null, 'triangle', 390 * j, 165 * j, 0.055, 0.042, t, 0.0015);
        this.tone(ctx, dest, null, 'sine', 780 * j, 280 * j, 0.04, 0.022, t, 0.001);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 3100 * j, 1180 * j, 0.078, 0.048, t + 0.008, 3.0);
        break;
      }
      case 'siege': {
        // Cannon / trebuchet heavy boom (96->32Hz punch + lowpass debris burst)
        const j = jitter();
        this.tone(ctx, dest, useReverb, 'sine', 96 * j, 32, 0.34, 0.28, t, 0.003);
        this.tone(ctx, dest, useReverb, 'triangle', 142 * j, 42, 0.18, 0.12, t, 0.002);
        this.noiseFiltered(ctx, dest, useReverb, 'lowpass', 760 * j, 110, 0.36, 0.21, t, 1.1);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 1800 * j, 420, 0.14, 0.065, t + 0.015, 1.4);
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
        // Turbulent dual-filter roaring fire + highpass ember crackle
        this.noiseFiltered(ctx, dest, null, 'bandpass', 920, 210, 0.38, 0.11, t, 1.2);
        this.noiseFiltered(ctx, dest, null, 'lowpass', 480, 120, 0.36, 0.095, t, 0.9);
        for (let i = 0; i < 4; i++) {
          this.noiseFiltered(ctx, dest, null, 'highpass', 3400 + i * 350, 2100, 0.028, 0.026, t + 0.04 + i * 0.075, 1.4);
        }
        this.tone(ctx, dest, null, 'triangle', 105, 58, 0.34, 0.068, t, 0.02);
        break;
      }
      case 'lightning': {
        // 3 rapid crisp crackle bursts + gentle low thunder pulse
        for (let i = 0; i < 3; i++) {
          this.noiseFiltered(ctx, dest, null, 'highpass', 3400, 1800, 0.026, 0.048, t + i * 0.028, 0.9);
        }
        this.tone(ctx, dest, null, 'sine', 124, 48, 0.15, 0.07, t, 0.004);
        break;
      }
      case 'coin': {
        // Bright double coin chime (B5 -> E6)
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
        // Layered brass fifth war-horn with lip-swell pitch bend
        this.brass(ctx, dest, useReverb, 196.0, 0.38, 0.12, t, 960, true);
        this.brass(ctx, dest, useReverb, 293.66, 0.56, 0.125, t + 0.15, 1120, true);
        this.brass(ctx, dest, useReverb, 392.0, 0.54, 0.085, t + 0.23, 1260, true);
        break;
      }
      case 'charge': {
        // 4-beat gallop hoof rumble + lip-swell brass war-horn + steel clash accent
        const beats = [0, 0.095, 0.21, 0.305, 0.42, 0.515, 0.63, 0.725];
        beats.forEach((off, idx) => {
          const strong = idx % 2 === 0;
          this.tone(ctx, dest, null, 'sine', strong ? 104 : 86, 40, 0.085, strong ? 0.165 : 0.11, t + off, 0.003);
          this.noiseFiltered(ctx, dest, null, 'bandpass', strong ? 480 : 390, 180, 0.036, strong ? 0.055 : 0.036, t + off, 1.6);
        });
        this.brass(ctx, dest, useReverb, 220.0, 0.46, 0.125, t + 0.04, 1200, true);
        this.brass(ctx, dest, useReverb, 329.63, 0.6, 0.13, t + 0.18, 1360, true);
        this.noiseFiltered(ctx, dest, null, 'bandpass', 2600, 960, 0.068, 0.075, t + 0.26, 3.2);
        break;
      }
      case 'boss': {
        // Double menacing low-brass warning blast (F2 + C3)
        for (const off of [0, 0.28]) {
          this.brass(ctx, dest, useReverb, 87.31, 0.26, 0.145, t + off, 460, true);
          this.brass(ctx, dest, useReverb, 130.81, 0.26, 0.115, t + off, 510, true);
        }
        break;
      }
      case 'victory': {
        // Bright 4-note victory fanfare + drum accent
        this.tone(ctx, dest, null, 'sine', 100, 48, 0.16, 0.2, t, 0.004);
        this.brass(ctx, dest, useReverb, 261.63, 0.18, 0.1, t, 1200);
        this.brass(ctx, dest, useReverb, 329.63, 0.18, 0.1, t + 0.1, 1300);
        this.brass(ctx, dest, useReverb, 392.0, 0.22, 0.11, t + 0.2, 1400);
        this.brass(ctx, dest, useReverb, 523.25, 0.56, 0.12, t + 0.3, 1550, true);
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
    lipSwell = false,
  ): void {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.15;
    filter.frequency.setValueAtTime(cutoff * 0.42, t);
    filter.frequency.linearRampToValueAtTime(cutoff, t + (lipSwell ? 0.085 : 0.06));
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, cutoff * 0.52), t + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + (lipSwell ? 0.075 : 0.055));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    for (const detune of [-7, 0, 7]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      if (lipSwell) {
        osc.frequency.setValueAtTime(freq * 0.965, t);
        osc.frequency.exponentialRampToValueAtTime(freq, t + 0.068);
      } else {
        osc.frequency.setValueAtTime(freq, t);
      }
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
    this.stopAmbienceTimer();
    if (this.ambienceNoiseSrc) {
      try {
        this.ambienceNoiseSrc.stop();
        this.ambienceNoiseSrc.disconnect();
      } catch {
        // Ignore already stopped source
      }
      this.ambienceNoiseSrc = null;
    }
    if (this.ambienceGain) {
      this.ambienceGain.disconnect();
      this.ambienceGain = null;
    }
    this.ambienceFilter = null;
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
