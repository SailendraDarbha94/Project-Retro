/**
 * Sounds that last: engines, a wheel, tracks, a lift's motor. They are built from the same oscillators and
 * hiss as the short sounds in audio.ts, but are left running and retuned every frame from what the game
 * lists (`GameDef.lasting`). Still no audio files.
 *
 * A phone's own speaker gives little below about 300 Hz, so nothing here leans on its low end: the
 * engines run higher than real ones and the part no phone can play is cut away.
 */
import type { Lasting, LastingName } from '@retro/engine';

/** What a lasting sound is built with and plays into. */
export interface Kit {
  ctx: AudioContext;
  out: AudioNode;
  /** A second of hiss, shared. */
  noise: AudioBuffer;
}

export interface Voice {
  /** Follow the game. Called every frame the sound is listed, with the time on the audio clock. */
  set(t: number, l: Lasting): void;
  /** Fade out and let everything go. */
  stop(t: number): void;
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

export function osc(ctx: AudioContext, type: OscillatorType, f: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = f;
  return o;
}
export function gain(ctx: AudioContext, v: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}
export function filter(ctx: AudioContext, type: BiquadFilterType, f: number, q?: number): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = f;
  if (q !== undefined) b.Q.value = q;
  return b;
}
/** Connect each node to the next and hand back the last. */
export function chain<T extends AudioNode>(...nodes: [...AudioNode[], T]): T {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1] as T;
}
/**
 * Lean a setting towards a value: it glides there, most of the way within three times `ease` seconds.
 * Asked again for the value it is already heading to, it does nothing, so a car holding its speed costs
 * the phone no work.
 */
const heading = new WeakMap<AudioParam, number>();
export function lean(p: AudioParam, v: number, t: number, ease: number): void {
  if (heading.get(p) === v) return;
  heading.set(p, v);
  p.setTargetAtTime(v, t, ease);
}
function hiss({ ctx, noise }: Kit): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  s.loop = true;
  return s;
}
/** Turns a wave swinging between -1 and 1 into short pulses: nothing most of the way round, then a peak. */
function pulses(ctx: AudioContext, sharp: number): WaveShaperNode {
  const ws = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < curve.length; i++) curve[i] = (i / (curve.length - 1)) ** sharp;
  ws.curve = curve;
  return ws;
}
/** A voice made of gains that fade and sources that stop. */
function ending(gains: GainNode[], sources: AudioScheduledSourceNode[]): (t: number) => void {
  return (t) => {
    for (const g of gains) g.gain.setTargetAtTime(0, t, 0.04);
    for (const s of sources) s.stop(t + 0.4);
  };
}

/** Each seat's engine is tuned a little apart, so that cars side by side stay separate cars to the ear. */
const SEAT_TUNE = [1, 1.09, 0.92, 1.045];
/**
 * Where the gears change, as shares of top speed. The gearbox is only for the ear: the pitch climbs, drops
 * at each change and climbs again. The last gear is for the burner and the boost pads.
 */
const GEARS = [0, 0.42, 0.74, 1.05, 1.46];
const IDLE_HZ = 70;
const TOP_HZ = 250;

/** A car's engine. Its pitch follows `v`, and the foot on the accelerator is read from how `v` changes. */
function car(kit: Kit, first: Lasting): Voice {
  const { ctx, out } = kit;
  const tune = SEAT_TUNE[(first.id ?? 0) % SEAT_TUNE.length];
  const t0 = ctx.currentTime;
  const main = osc(ctx, 'sawtooth', IDLE_HZ * tune);
  const sub = osc(ctx, 'square', (IDLE_HZ * tune) / 2);
  const edge = osc(ctx, 'sawtooth', IDLE_HZ * tune * 2.01);
  const lfo = osc(ctx, 'sine', (IDLE_HZ * tune) / 4);
  const mix = gain(ctx, 1);
  chain(main, gain(ctx, 0.55), mix);
  chain(sub, gain(ctx, 0.4), mix);
  chain(edge, gain(ctx, 0.18), mix);
  const tone = filter(ctx, 'lowpass', 700, 1.4);
  const amp = gain(ctx, 0);
  chain(mix, tone, filter(ctx, 'highpass', 120, 0.7), amp, out);
  // The lumpy tick-over of an engine at rest, which smooths out as the revs climb.
  const lump = gain(ctx, 0);
  chain(lfo, lump).connect(amp.gain);
  // Air: the intake at speed, and the rush of the burner.
  const air = hiss(kit);
  const band = filter(ctx, 'bandpass', 1200, 0.7);
  const rush = gain(ctx, 0);
  chain(air, band, rush, out);
  const sources = [main, sub, edge, lfo, air];
  for (const s of sources) s.start(t0);

  let gear = 0;
  let shiftUntil = -1;
  let lastV = first.v ?? 0;
  let changedAt = t0;
  let foot = 0;
  let push = 0;
  const top = GEARS.length - 2;

  return {
    set(t, l) {
      const speed = l.v ?? 0;
      // The accelerator is not in the state, but it shows: the car is gaining, or holding a speed worth
      // the name. A frame can come round before the next tick has, so an unchanged speed is given a moment.
      if (speed !== lastV) {
        foot = speed > lastV ? 1 : 0;
        changedAt = t;
      } else if (t - changedAt > 0.05) foot = speed > 0.25 ? 1 : 0;
      lastV = speed;
      push += (foot - push) * 0.3;

      while (gear < top && speed > GEARS[gear + 1]) {
        gear++;
        shiftUntil = t + 0.09;
      }
      while (gear > 0 && speed < GEARS[gear] - 0.05) gear--;
      const low = gear === 0 ? 0 : gear === top ? 0.72 : 0.58;
      const rev = low + (1 - low) * clamp01((speed - GEARS[gear]) / (GEARS[gear + 1] - GEARS[gear]));
      const f = (IDLE_HZ + (TOP_HZ - IDLE_HZ) * rev) * tune;
      lean(main.frequency, f, t, 0.045);
      lean(sub.frequency, f / 2, t, 0.045);
      lean(edge.frequency, f * 2.01, t, 0.045);
      lean(lfo.frequency, f / 4, t, 0.045);
      lean(tone.frequency, 700 + 2300 * rev * (0.35 + 0.65 * push), t, 0.06);
      // The engine lets go for an instant at each change of gear.
      const shifting = t < shiftUntil;
      const a = 0.13 * (0.55 + 0.45 * push) * (shifting ? 0.45 : 1) * l.a;
      lean(amp.gain, a, t, shifting ? 0.012 : 0.04);
      lean(lump.gain, a * 0.35 * (1 - rev), t, 0.05);
      lean(rush.gain, (0.1 * rev * rev * push + (speed > 1.05 ? 0.1 : 0)) * l.a, t, 0.08);
      lean(band.frequency, 1200 + 2600 * rev, t, 0.08);
    },
    stop: ending([amp, lump, rush], sources),
  };
}

/** The unicycle of Big Top Dash. No engine: a whirring wheel, ticking spokes, and a squeak on every turn of the pedals. */
function wheel(kit: Kit): Voice {
  const { ctx, out } = kit;
  const t0 = ctx.currentTime;
  const turn = osc(ctx, 'sine', 1.5);
  const spokes = osc(ctx, 'square', 12);
  const clicks = gain(ctx, 0);
  chain(spokes, filter(ctx, 'highpass', 2400, 0.7), clicks, out);
  const air = hiss(kit);
  const band = filter(ctx, 'bandpass', 700, 1.2);
  const whirr = gain(ctx, 0);
  chain(air, band, whirr, out);
  // Each push on a pedal swells the whirr.
  const stroke = osc(ctx, 'sine', 3);
  const swell = gain(ctx, 0);
  chain(stroke, swell).connect(whirr.gain);
  const squeak = osc(ctx, 'triangle', 1750);
  const gate = gain(ctx, 0);
  const squeaks = gain(ctx, 0);
  chain(squeak, gate, squeaks, out);
  chain(turn, pulses(ctx, 10)).connect(gate.gain);
  chain(turn, gain(ctx, 260)).connect(squeak.frequency);
  const sources = [turn, spokes, air, stroke, squeak];
  for (const s of sources) s.start(t0);

  return {
    set(t, l) {
      const speed = Math.min(1.5, l.v ?? 0);
      const pedalling = l.on !== false;
      const turns = 1.2 + 4.3 * speed;
      lean(turn.frequency, turns, t, 0.08);
      lean(stroke.frequency, turns * 2, t, 0.08);
      lean(spokes.frequency, turns * 9, t, 0.08);
      lean(band.frequency, 600 + 1500 * speed, t, 0.08);
      const rolling = speed > 0.02 ? l.a : 0;
      lean(clicks.gain, 0.06 * rolling * (0.4 + 0.6 * speed), t, 0.05);
      lean(whirr.gain, 0.2 * speed * l.a, t, 0.06);
      lean(swell.gain, pedalling ? 0.11 * speed * l.a : 0, t, 0.05);
      lean(squeaks.gain, pedalling ? 0.05 * rolling : 0, t, 0.05);
    },
    stop: ending([clicks, whirr, swell, squeaks], sources),
  };
}

/** A tank: a slow diesel that ticks over while it stands, and tracks that clatter only while it rolls. */
function tank(kit: Kit): Voice {
  const { ctx, out } = kit;
  const t0 = ctx.currentTime;
  const main = osc(ctx, 'sawtooth', 56);
  const sub = osc(ctx, 'square', 28);
  const mix = gain(ctx, 1);
  chain(main, gain(ctx, 0.6), mix);
  chain(sub, gain(ctx, 0.5), mix);
  const amp = gain(ctx, 0);
  chain(mix, filter(ctx, 'lowpass', 1300, 1), filter(ctx, 'highpass', 110, 0.7), amp, out);
  const chug = osc(ctx, 'sine', 14);
  const chugs = gain(ctx, 0);
  chain(chug, chugs).connect(amp.gain);
  const air = hiss(kit);
  const gate = gain(ctx, 0);
  const tracks = gain(ctx, 0);
  chain(air, filter(ctx, 'bandpass', 1900, 2.5), gate, tracks, out);
  const links = osc(ctx, 'sine', 11);
  chain(links, pulses(ctx, 5)).connect(gate.gain);
  const sources = [main, sub, chug, air, links];
  for (const s of sources) s.start(t0);

  return {
    set(t, l) {
      const speed = clamp01(l.v ?? 0);
      const f = 56 + 34 * speed;
      lean(main.frequency, f, t, 0.12);
      lean(sub.frequency, f / 2, t, 0.12);
      lean(chug.frequency, f / 4, t, 0.12);
      lean(links.frequency, 7 + 9 * speed, t, 0.1);
      const a = (0.13 + 0.07 * speed) * l.a;
      lean(amp.gain, a, t, 0.08);
      lean(chugs.gain, a * 0.45, t, 0.08);
      lean(tracks.gain, 0.22 * speed * l.a, t, 0.1);
    },
    stop: ending([amp, chugs, tracks], sources),
  };
}

/** The chime of a lift arriving. */
function ding({ ctx, out }: Kit, t: number, level: number): void {
  for (const [f, v, d] of [[1318.5, 0.16, 1.1], [2637, 0.05, 0.7], [3955.5, 0.02, 0.35]]) {
    const o = osc(ctx, 'sine', f);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * level), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    chain(o, g, out);
    o.start(t);
    o.stop(t + d + 0.05);
  }
}

/** A lift's motor: it winds up as the car sets off, winds down as it arrives, and then the chime goes. */
function lift(kit: Kit, first: Lasting): Voice {
  const { ctx, out } = kit;
  const t0 = ctx.currentTime;
  const a = osc(ctx, 'triangle', 140);
  const b = osc(ctx, 'sawtooth', 141);
  const amp = gain(ctx, 0);
  chain(a, gain(ctx, 0.7), amp);
  chain(b, gain(ctx, 0.3), filter(ctx, 'lowpass', 1100, 0.8), amp);
  amp.connect(out);
  const wobble = osc(ctx, 'sine', 6);
  const wobbles = gain(ctx, 0);
  chain(wobble, wobbles).connect(amp.gain);
  const sources = [a, b, wobble];
  for (const s of sources) s.start(t0);
  let moving = (first.v ?? 0) > 0;

  return {
    set(t, l) {
      const now = (l.v ?? 0) > 0;
      if (moving && !now) ding(kit, t + 0.12, l.a);
      moving = now;
      lean(a.frequency, now ? 196 : 140, t, 0.18);
      lean(b.frequency, now ? 197.5 : 141, t, 0.18);
      lean(amp.gain, now ? 0.1 * l.a : 0, t, now ? 0.08 : 0.15);
      lean(wobbles.gain, now ? 0.02 * l.a : 0, t, 0.1);
    },
    stop: ending([amp, wobbles], sources),
  };
}

/**
 * How to start each lasting sound of `LASTING` in the engine, apart from tunes, which tunes.ts plays. The
 * type check fails if the engine names a kind that has no voice here.
 */
export const VOICES: Record<Exclude<LastingName, 'tune'>, (kit: Kit, first: Lasting) => Voice> = { car, wheel, tank, lift };
