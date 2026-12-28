/**
 * Plays a game's tunes (`Tune` in the engine). A tune is a list of notes; each note is an oscillator or
 * two with a shaped loudness, started a moment ahead of time so that the beat stays even whatever the
 * picture is doing.
 */
import { noteHz, tuneRows, type Tune, type TuneEnv, type TuneRows, type TuneWave } from '@retro/engine';
import { chain, filter, gain, lean, osc, type Kit } from './lasting';

/** How far ahead of the clock notes are handed to the phone, in seconds. Frames come much oftener. */
const AHEAD = 0.2;
/** How far the tune may wander from the match's clock before it is put back on it. */
const SLACK = 0.12;

/** The thin, nasal pulse waves of old sound chips, which the browser's own "square" (half on, half off) is not. */
const pulseWaves = new WeakMap<BaseAudioContext, Map<number, PeriodicWave>>();
function pulse(ctx: AudioContext, duty: number): PeriodicWave {
  let made = pulseWaves.get(ctx);
  if (!made) pulseWaves.set(ctx, (made = new Map()));
  let w = made.get(duty);
  if (!w) {
    const n = 48;
    const re = new Float32Array(n);
    for (let k = 1; k < n; k++) re[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    w = ctx.createPeriodicWave(re, new Float32Array(n));
    made.set(duty, w);
  }
  return w;
}

/** One note. `len` is how long it is held, in seconds. */
function note({ ctx }: Kit, out: AudioNode, wave: TuneWave, env: TuneEnv, f: number, t: number, len: number, vol: number): void {
  const g = ctx.createGain();
  const end = t + len;
  let tail = 0.03;
  g.gain.setValueAtTime(0.0001, t);
  if (env === 'pluck') {
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(vol * 0.02, end + 0.04);
    tail = 0.05;
  } else if (env === 'bell') {
    g.gain.exponentialRampToValueAtTime(vol, t + 0.004);
    g.gain.exponentialRampToValueAtTime(vol * 0.3, t + 0.1);
    g.gain.exponentialRampToValueAtTime(0.0002, Math.max(end, t + 0.2) + 0.3);
    tail = Math.max(0, t + 0.2 - end) + 0.32;
  } else if (env === 'soft') {
    g.gain.linearRampToValueAtTime(vol, t + 0.03);
    g.gain.setValueAtTime(vol, Math.max(t + 0.03, end - 0.03));
    g.gain.linearRampToValueAtTime(0.0001, end + 0.03);
    tail = 0.05;
  } else {
    // `bass` thumps and settles; `lead` leans into the note the way a played one does.
    const settle = env === 'bass' ? 0.55 : 0.7;
    const by = env === 'bass' ? 0.12 : 0.09;
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(vol * settle, t + Math.min(len, by));
    g.gain.setValueAtTime(vol * settle, Math.max(t + by, end - 0.015));
    g.gain.linearRampToValueAtTime(0.0001, end + 0.012);
  }
  g.connect(out);
  const add = (type: OscillatorType | 'pulse25' | 'pulse12', freq: number, level = 1): void => {
    const o = ctx.createOscillator();
    if (type === 'pulse25') o.setPeriodicWave(pulse(ctx, 0.25));
    else if (type === 'pulse12') o.setPeriodicWave(pulse(ctx, 0.125));
    else o.type = type;
    o.frequency.value = freq;
    if (level === 1) o.connect(g);
    else chain(o, gain(ctx, level), g);
    o.start(t);
    o.stop(end + tail + 0.02);
  };
  if (wave === 'bass') {
    // A bare triangle bass vanishes on a phone's small speaker; the thin pulse beside it is what carries.
    add('triangle', f);
    add('pulse25', f, 0.3);
  } else if (wave === 'pan') {
    // A steel pan: a round note with a brighter ring an octave up.
    add('sine', f);
    add('triangle', f * 2, 0.35);
    add('sine', f * 3.01, 0.08);
  } else if (wave === 'box') {
    // A music box: a pure note with a glint two octaves above.
    add('sine', f);
    add('sine', f * 4, 0.22);
  } else add(wave, f);
}

function drum(kit: Kit, out: AudioNode, kind: string, t: number, vol: number): void {
  const { ctx } = kit;
  const hit = (level: number, len: number): GainNode => {
    const g = ctx.createGain();
    g.gain.setValueAtTime(level * vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    return g;
  };
  const tone = (type: OscillatorType, f: number, level: number, len: number): OscillatorNode => {
    const o = osc(ctx, type, f);
    chain(o, hit(level, len), out);
    o.start(t);
    o.stop(t + len + 0.02);
    return o;
  };
  if (kind === 'k') {
    tone('sine', 160, 0.3, 0.14).frequency.exponentialRampToValueAtTime(48, t + 0.11);
    // A click on top, so the kick still lands on a speaker that cannot move the low part.
    tone('triangle', 900, 0.06, 0.02);
  } else if (kind === 't') tone('square', 1500, 0.045, 0.025);
  else if (kind === 's' || kind === 'h') {
    const snare = kind === 's';
    const len = snare ? 0.11 : 0.035;
    const n = ctx.createBufferSource();
    n.buffer = kit.noise;
    chain(n, filter(ctx, snare ? 'bandpass' : 'highpass', snare ? 1900 : 7000, 0.6), hit(snare ? 0.16 : 0.07, len), out);
    n.start(t, Math.random() * 0.8);
    n.stop(t + len + 0.01);
    if (snare) tone('triangle', 190, 0.09, 0.07);
  }
}

/** One tune, playing for as long as `set` keeps being called. */
export class TunePlayer {
  private rows: TuneRows;
  private drumVol: number;
  private once: boolean;
  private level: GainNode;
  /** Where the tune's very first step falls on the audio clock, and the next step still to be handed over. */
  private t0 = NaN;
  private next = 0;

  constructor(private kit: Kit, tune: Tune) {
    const { ctx, out } = kit;
    this.rows = tuneRows(tune);
    this.drumVol = tune.drumVol ?? 1;
    this.once = tune.once === true;
    this.level = gain(ctx, 0);
    // A small speaker overhead has neither bottom nor top.
    if (tune.through === 'ceiling') chain(this.level, filter(ctx, 'highpass', 420, 0.7), filter(ctx, 'lowpass', 3200, 0.7), out);
    else this.level.connect(out);
  }

  /**
   * Keep playing. `tick` is the match's clock: the tune is always where that clock puts it, so it comes
   * in mid-phrase when it has been away, and every phone in the room is on the same beat.
   */
  set(t: number, tick: number, level: number): void {
    const { stepS, steps } = this.rows;
    if (!steps) return;
    lean(this.level.gain, level, t, 0.06);
    const want = t - tick / 60;
    if (!(Math.abs(want - this.t0) < SLACK)) {
      this.t0 = want;
      this.next = Math.ceil((t + 0.02 - want) / stepS);
    }
    const upTo = Math.ceil((t + AHEAD - this.t0) / stepS);
    for (; this.next < upTo; this.next++) {
      // A fanfare is over when it has been through once.
      if (this.once && this.next >= steps) break;
      const at = this.t0 + this.next * stepS;
      // After a stall, what should already have sounded is let go instead of all landing at once.
      if (at < t - 0.03) continue;
      const k = ((this.next % steps) + steps) % steps;
      for (const tr of this.rows.tracks) {
        for (const name of tr.starts[k]) {
          const f = noteHz(name);
          if (f) note(this.kit, this.level, tr.wave, tr.env, f, at, tr.lasts[k] * stepS * 0.96, tr.vol);
        }
      }
      const d = this.rows.drums[k];
      if (d && d !== '.') drum(this.kit, this.level, d, at, this.drumVol);
    }
  }

  stop(t: number): void {
    this.level.gain.setTargetAtTime(0, t, 0.03);
    const level = this.level;
    window.setTimeout(() => level.disconnect(), 600);
  }
}
