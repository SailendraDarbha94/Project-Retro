/**
 * Chiptune sound synthesised with Web Audio. No audio files: every short sound is a recipe of oscillator
 * sweeps and noise bursts, the sounds that last (lasting.ts) are the same parts left running, and the
 * tunes (tunes.ts) are notes read from text.
 */
import type { Lasting, Tune } from '@retro/engine';
import { VOICES, type Voice } from './lasting';
import { TunePlayer } from './tunes';

interface Blip {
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

const sq = (f0: number, f1: number, dur: number, vol = 0.12, at = 0): Blip => ({ wave: 'square', f0, f1, dur, vol, at });
const tri = (f0: number, f1: number, dur: number, vol = 0.2, at = 0): Blip => ({ wave: 'triangle', f0, f1, dur, vol, at });
const saw = (f0: number, f1: number, dur: number, vol = 0.1, at = 0): Blip => ({ wave: 'sawtooth', f0, f1, dur, vol, at });
const noise = (dur: number, vol = 0.2, at = 0): Blip => ({ wave: 'noise', f0: 0, f1: 0, dur, vol, at });

const SOUNDS: Record<string, Blip[]> = {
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

/** What the note button beside a match leaves on: everything, everything but the tunes, or no game sound at all. */
export type SoundMode = 'all' | 'effects' | 'none';

/**
 * The limiter that keeps a pile of sounds from distorting: above half of full loudness it lets through a
 * twentieth of any further rise. A browser's compressor also turns everything up to make good what it
 * takes off the top, by an amount fixed by these numbers (the 0.6th power of what full loudness loses),
 * and `LIMIT_TRIM` turns it down again by exactly that. So a single beep is as loud as it was without.
 */
const LIMIT_DB = -6;
const LIMIT_RATIO = 20;
const LIMIT_TRIM = 10 ** ((0.6 * (LIMIT_DB - LIMIT_DB / LIMIT_RATIO)) / 20);

/** With nothing asking for them for this long, the lasting sounds stop: a page that has stopped drawing must not drone on. */
const FORGOTTEN_MS = 400;

export class Audio {
  mode: SoundMode = 'all';
  private ctx: AudioContext | null = null;
  /** Effects: the short sounds and the ones that last. */
  private gameBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private level = { game: 1, music: 1, voice: 1, talking: false, listening: false };
  private noiseBuf: AudioBuffer | null = null;
  private last = new Map<string, number>();
  private voices = new Map<string, Voice>();
  private tunes = new Map<Tune, TunePlayer>();
  private followed = 0;
  private watch = 0;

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
        const limit = this.ctx.createDynamicsCompressor();
        limit.threshold.value = LIMIT_DB;
        limit.knee.value = 0;
        limit.ratio.value = LIMIT_RATIO;
        limit.attack.value = 0.003;
        limit.release.value = 0.25;
        const trim = this.ctx.createGain();
        trim.gain.value = LIMIT_TRIM;
        limit.connect(trim).connect(this.ctx.destination);
        this.gameBus = this.ctx.createGain();
        this.gameBus.connect(limit);
        this.musicBus = this.ctx.createGain();
        this.musicBus.connect(limit);
        // Voices lose their lowest rumble, which small phone speakers only turn into buzz.
        const cut = this.ctx.createBiquadFilter();
        cut.type = 'highpass';
        cut.frequency.value = 180;
        this.voiceBus = this.ctx.createGain();
        this.voiceBus.connect(cut).connect(this.ctx.destination);
        this.applyLevels(true);
      }
      // Not only "suspended": iPhones report "interrupted" after the microphone or a call took the speaker.
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
    } catch {
      this.ctx = null;
    }
  }

  /**
   * Volumes from 0 to 1. While this player is talking everything else drops away, so the microphone
   * does not pick the phone's own speaker up again; while someone else is (`listening`), the game dips,
   * and its tunes dip further, since a tune gets in a voice's way more than a beep does.
   */
  setLevels(next: Partial<{ game: number; music: number; voice: number; talking: boolean; listening: boolean }>): void {
    if (next.listening !== undefined && next.listening !== this.level.listening) {
      // An iPhone with its silent switch on mutes web sound. A friend talking should still be heard, the way a call is.
      const session = (navigator as { audioSession?: { type: string } }).audioSession;
      if (session) session.type = next.listening ? 'playback' : 'auto';
    }
    this.level = { ...this.level, ...next };
    this.applyLevels();
  }

  /** The note button: see `SoundMode`. */
  setMode(mode: SoundMode): void {
    this.mode = mode;
    this.applyLevels();
  }

  /** `first` is for the moment the sound is switched on, when there is nothing to glide from. */
  private applyLevels(first = false): void {
    if (!this.ctx || !this.gameBus || !this.musicBus || !this.voiceBus) return;
    const { game, music, voice, talking, listening } = this.level;
    const effects = this.mode === 'none' ? 0 : game * (talking ? 0.15 : listening ? 0.4 : 1);
    const tunes = this.mode === 'all' ? music * (talking ? 0.1 : listening ? 0.15 : 1) : 0;
    if (first) {
      this.gameBus.gain.value = effects;
      this.musicBus.gain.value = tunes;
    } else {
      // Glided, not jumped: with an engine or a tune sounding, a jump in loudness is a click.
      const t = this.ctx.currentTime;
      this.gameBus.gain.setTargetAtTime(effects, t, 0.03);
      this.musicBus.gain.setTargetAtTime(tunes, t, 0.05);
    }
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
    if (this.mode === 'none' || !ctx || !this.gameBus || ctx.state !== 'running') return;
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

  /**
   * Keep the sounds that last in step with the game. Called every frame of a match with what the game
   * lists for this player (`GameDef.lasting`), the match's clock in ticks, and the game's tunes. What is
   * newly listed starts, what is still listed follows its numbers, and what is no longer listed fades
   * out, so an empty list silences them all.
   */
  follow(list: readonly Lasting[], tick = 0, tunes?: Record<string, Tune>): void {
    const { ctx, gameBus, musicBus, noiseBuf } = this;
    if (!ctx || !gameBus || !musicBus || !noiseBuf) return;
    // A sound nobody can hear is not worth the battery.
    const effects = ctx.state === 'running' && this.mode !== 'none' && this.level.game > 0;
    const music = ctx.state === 'running' && this.mode === 'all' && this.level.music > 0;
    const t = ctx.currentTime;
    const voices = new Set<string>();
    const playing = new Set<Tune>();
    for (const l of list) {
      if (!(l.a > 0)) continue;
      if (l.k === 'tune') {
        const tune = l.tune ? tunes?.[l.tune] : undefined;
        if (!tune || !music) continue;
        playing.add(tune);
        let p = this.tunes.get(tune);
        if (!p) this.tunes.set(tune, (p = new TunePlayer({ ctx, out: musicBus, noise: noiseBuf }, tune)));
        p.set(t, tick, Math.min(1, l.a));
      } else if (effects && l.k in VOICES) {
        const key = `${l.k} ${l.id ?? 0}`;
        if (voices.has(key)) continue;
        voices.add(key);
        let v = this.voices.get(key);
        if (!v) this.voices.set(key, (v = VOICES[l.k as keyof typeof VOICES]({ ctx, out: gameBus, noise: noiseBuf }, l)));
        v.set(t, { ...l, a: Math.min(1, l.a) });
      }
    }
    for (const [key, v] of this.voices) {
      if (voices.has(key)) continue;
      v.stop(t);
      this.voices.delete(key);
    }
    for (const [tune, p] of this.tunes) {
      if (playing.has(tune)) continue;
      p.stop(t);
      this.tunes.delete(tune);
    }
    this.followed = performance.now();
    if (this.voices.size || this.tunes.size) {
      this.watch ||= window.setInterval(() => {
        if (performance.now() - this.followed > FORGOTTEN_MS) this.follow([]);
      }, FORGOTTEN_MS / 2);
    } else if (this.watch) {
      clearInterval(this.watch);
      this.watch = 0;
    }
  }
}
