/**
 * Chiptune sound effects synthesised with Web Audio. No audio files: every
 * sound is a short recipe of oscillator sweeps and noise bursts.
 */
interface Voice {
  wave: OscillatorType | 'noise';
  /** Start and end frequency in Hz (ignored for noise). */
  f0: number;
  f1: number;
  /** Length in seconds. */
  dur: number;
  vol: number;
  /** Delay before this voice starts, in seconds. */
  at?: number;
}

const sq = (f0: number, f1: number, dur: number, vol = 0.12, at = 0): Voice => ({ wave: 'square', f0, f1, dur, vol, at });
const tri = (f0: number, f1: number, dur: number, vol = 0.2, at = 0): Voice => ({ wave: 'triangle', f0, f1, dur, vol, at });
const saw = (f0: number, f1: number, dur: number, vol = 0.1, at = 0): Voice => ({ wave: 'sawtooth', f0, f1, dur, vol, at });
const noise = (dur: number, vol = 0.2, at = 0): Voice => ({ wave: 'noise', f0: 0, f1: 0, dur, vol, at });

const SOUNDS: Record<string, Voice[]> = {
  shoot: [sq(900, 240, 0.09)],
  hit: [noise(0.06, 0.18)],
  boom: [noise(0.28, 0.3), tri(140, 40, 0.28)],
  bigboom: [noise(0.6, 0.4), tri(110, 30, 0.6, 0.3)],
  pickup: [sq(660, 990, 0.08)],
  power: [sq(523, 523, 0.07), sq(659, 659, 0.07, 0.12, 0.07), sq(784, 784, 0.07, 0.12, 0.14), sq(1047, 1047, 0.12, 0.12, 0.21)],
  jump: [sq(280, 620, 0.12, 0.1)],
  bounce: [tri(220, 520, 0.1)],
  hurt: [saw(420, 110, 0.2)],
  die: [sq(520, 60, 0.5, 0.14), noise(0.2, 0.12)],
  coin: [sq(988, 988, 0.06), sq(1319, 1319, 0.14, 0.12, 0.06)],
  door: [sq(160, 110, 0.1)],
  step: [noise(0.02, 0.05)],
  tink: [sq(1800, 1500, 0.04, 0.08)],
  blip: [sq(700, 700, 0.04, 0.08)],
  win: [sq(523, 523, 0.1), sq(659, 659, 0.1, 0.12, 0.1), sq(784, 784, 0.1, 0.12, 0.2), sq(1047, 1047, 0.3, 0.12, 0.3)],
  lose: [sq(392, 392, 0.14), sq(330, 330, 0.14, 0.12, 0.14), sq(262, 262, 0.14, 0.12, 0.28), sq(196, 196, 0.4, 0.12, 0.42)],
  start: [sq(440, 440, 0.08), sq(880, 880, 0.16, 0.12, 0.08)],
  tick: [sq(1200, 1200, 0.02, 0.06)],
  zap: [saw(1300, 180, 0.16)],
  splash: [noise(0.22, 0.14)],
  engine: [saw(80, 95, 0.1, 0.05)],
  // A walkie-talkie opening and closing its channel.
  radio: [noise(0.05, 0.05), sq(1250, 1250, 0.05, 0.05, 0.03)],
  over: [sq(1250, 900, 0.07, 0.05), noise(0.05, 0.04, 0.05)],
};

export class Audio {
  muted = false;
  private ctx: AudioContext | null = null;
  private gameBus: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private level = { game: 1, voice: 1, talking: false, listening: false };
  private noiseBuf: AudioBuffer | null = null;
  private last = new Map<string, number>();

  /** Must be called from a user gesture at least once (browser autoplay rules). */
  unlock(): void {
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext = (window as any).AudioContext ?? (window as any).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, len);
        const data = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        this.gameBus = this.ctx.createGain();
        this.gameBus.connect(this.ctx.destination);
        // Voices lose their lowest rumble, which small phone speakers only turn into buzz.
        const cut = this.ctx.createBiquadFilter();
        cut.type = 'highpass';
        cut.frequency.value = 180;
        this.voiceBus = this.ctx.createGain();
        this.voiceBus.connect(cut).connect(this.ctx.destination);
        this.applyLevels();
      }
      // Not only "suspended": iPhones report "interrupted" after the microphone or a call took the speaker.
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    } catch {
      this.ctx = null;
    }
  }

  /**
   * Volumes from 0 to 1. While this player is talking everything else drops away, so the microphone
   * does not pick the phone's own speaker up again; while someone else is (`listening`), the game dips.
   */
  setLevels(next: Partial<{ game: number; voice: number; talking: boolean; listening: boolean }>): void {
    if (next.listening !== undefined && next.listening !== this.level.listening) {
      // An iPhone with its silent switch on mutes web sound. A friend talking should still be heard, the way a call is.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = next.listening ? 'playback' : 'auto';
    }
    this.level = { ...this.level, ...next };
    this.applyLevels();
  }

  private applyLevels(): void {
    if (!this.gameBus || !this.voiceBus) return;
    const { game, voice, talking, listening } = this.level;
    this.gameBus.gain.value = game * (talking ? 0.15 : listening ? 0.4 : 1);
    // Speech is recorded well below full scale, so it needs lifting to sit above the sound effects.
    this.voiceBus.gain.value = talking ? 0 : voice * 1.5;
  }

  /** Where voices are played, or null while the browser still withholds sound. */
  voiceOut(): { ctx: AudioContext; node: AudioNode } | null {
    this.unlock();
    return this.ctx && this.voiceBus && this.ctx.state === 'running' ? { ctx: this.ctx, node: this.voiceBus } : null;
  }

  play(name: string): void {
    const ctx = this.ctx;
    if (this.muted || !ctx || !this.gameBus || ctx.state !== 'running') return;
    const voices = SOUNDS[name];
    if (!voices) return;
    const now = ctx.currentTime;
    // The same sound retriggered within 30 ms is just louder noise.
    if (now - (this.last.get(name) ?? -1) < 0.03) return;
    this.last.set(name, now);
    for (const v of voices) {
      const t0 = now + (v.at ?? 0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(v.vol, t0);
      gain.gain.exponentialRampToValueAtTime(0.001, t0 + v.dur);
      gain.connect(this.gameBus);
      if (v.wave === 'noise') {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        src.connect(gain);
        src.start(t0);
        src.stop(t0 + v.dur);
      } else {
        const osc = ctx.createOscillator();
        osc.type = v.wave;
        osc.frequency.setValueAtTime(v.f0, t0);
        if (v.f1 !== v.f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, v.f1), t0 + v.dur);
        osc.connect(gain);
        osc.start(t0);
        osc.stop(t0 + v.dur);
      }
    }
  }

  playAll(names: string[]): void {
    for (const n of names) this.play(n);
  }
}
