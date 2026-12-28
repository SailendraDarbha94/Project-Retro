import type { Buzz } from './prefs.ts';
import type { BaseState, Felt, GameDef, LevelData } from './types.ts';

/** Button bits in a player's input mask. */
export const BTN = {
  UP: 1,
  DOWN: 2,
  LEFT: 4,
  RIGHT: 8,
  A: 16,
  B: 32,
  START: 64,
} as const;

/** Simulation rate. Every game steps at this fixed rate. */
export const TICK_HZ = 60;
export const TICK_MS = 1000 / TICK_HZ;

/** Colours for player slots 0..3, shared by games and UI. */
export const PLAYER_COLORS = ['#f2c14e', '#63c74d', '#6fb3ff', '#ff77a8'];

// ---------------------------------------------------------------- random

/** Next 32-bit unsigned random value. Deterministic, integer-only (mulberry32). */
export function rnd32(s: { rng: number }): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return (t ^ (t >>> 14)) >>> 0;
}

/** Random integer in [0, n). */
export function rndInt(s: { rng: number }, n: number): number {
  return n <= 0 ? 0 : rnd32(s) % n;
}

/** True with probability num/den. */
export function chance(s: { rng: number }, num: number, den: number): boolean {
  return rnd32(s) % den < num;
}

export function pick<T>(s: { rng: number }, arr: T[]): T {
  return arr[rndInt(s, arr.length)];
}

// ---------------------------------------------------------------- maths

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function overlap(
  ax: number, ay: number, aw: number, ah: number,
  bx: number, by: number, bw: number, bh: number,
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

/** Was `btn` pressed this tick but not on the previous one? */
export function pressed(now: number, prev: number, btn: number): boolean {
  return (now & btn) !== 0 && (prev & btn) === 0;
}

// ---------------------------------------------------------------- sprites

/** Turn a multi-line pixel drawing into sprite rows. Blank lines and indentation are ignored. */
export function px(src: string): string[] {
  return src
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}

/** Repeat a sprite nx by ny times (for tiling small patterns up to a full tile). */
export function tileRows(rows: string[], nx: number, ny: number): string[] {
  const out: string[] = [];
  for (let j = 0; j < ny; j++) for (const r of rows) out.push(r.repeat(nx));
  return out;
}

/** Shift every row left by n pixels, wrapping around (cheap scrolling animation frames). */
export function shiftRows(rows: string[], n: number): string[] {
  return rows.map((r) => r.slice(n) + r.slice(0, n));
}

/** Replace characters in a sprite: `mapRows(rows, {a:'b'})` turns every a into b. */
export function mapRows(rows: string[], map: Record<string, string>): string[] {
  return rows.map((r) => r.split('').map((c) => map[c] ?? c).join(''));
}

/** Mirror a sprite left to right. */
export function flipRows(rows: string[]): string[] {
  return rows.map((r) => r.split('').reverse().join(''));
}

// ---------------------------------------------------------------- levels

/** Build a level from rows, checking nothing. Convenience for built-in levels. */
export function level(game: string, name: string, tiles: string[], props?: LevelData['props']): LevelData {
  return { game, name, w: tiles[0].length, h: tiles.length, tiles, ...(props ? { props } : {}) };
}

export function tileCh(lv: LevelData, x: number, y: number): string {
  if (y < 0 || y >= lv.h || x < 0 || x >= lv.w) return ' ';
  return lv.tiles[y][x];
}

/** Count how many times each character appears in a level. */
export function countTiles(lv: LevelData): Record<string, number> {
  const n: Record<string, number> = {};
  for (const row of lv.tiles) for (const c of row) n[c] = (n[c] ?? 0) + 1;
  return n;
}

/** All positions of a character in a level, in reading order. */
export function findTiles(lv: LevelData, ch: string): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let y = 0; y < lv.h; y++) for (let x = 0; x < lv.w; x++) if (lv.tiles[y][x] === ch) out.push({ x, y });
  return out;
}

/**
 * Flood fill over a level grid. Returns a flat w*h array of 1 (reached) / 0.
 * `open(ch, x, y)` says whether a cell can be walked through.
 */
export function flood(
  lv: LevelData,
  starts: { x: number; y: number }[],
  open: (ch: string, x: number, y: number) => boolean,
): Uint8Array {
  const seen = new Uint8Array(lv.w * lv.h);
  const q: number[] = [];
  for (const s of starts) {
    if (s.x < 0 || s.y < 0 || s.x >= lv.w || s.y >= lv.h) continue;
    const i = s.y * lv.w + s.x;
    if (!seen[i]) {
      seen[i] = 1;
      q.push(i);
    }
  }
  while (q.length) {
    const i = q.pop()!;
    const x = i % lv.w;
    const y = (i - x) / lv.w;
    const nb = [
      [x + 1, y],
      [x - 1, y],
      [x, y + 1],
      [x, y - 1],
    ];
    for (const [nx, ny] of nb) {
      if (nx < 0 || ny < 0 || nx >= lv.w || ny >= lv.h) continue;
      const j = ny * lv.w + nx;
      if (seen[j]) continue;
      if (!open(lv.tiles[ny][nx], nx, ny)) continue;
      seen[j] = 1;
      q.push(j);
    }
  }
  return seen;
}

/**
 * Checks that apply to every game: shape, size limits and known characters.
 * Game-specific rules are added by `GameDef.validate`.
 */
export function validateLevel(game: GameDef, lv: LevelData): string[] {
  const errs: string[] = [];
  if (!lv || typeof lv !== 'object') return ['Level is missing'];
  if (lv.game !== game.id) errs.push(`Level is for "${lv.game}", not "${game.id}"`);
  if (typeof lv.name !== 'string' || lv.name.trim().length === 0) errs.push('Level needs a name');
  else if (lv.name.length > 40) errs.push('Level name is longer than 40 characters');
  if (!Array.isArray(lv.tiles) || lv.tiles.length === 0) return [...errs, 'Level has no tiles'];
  const { w, h, minW, maxW, minH, maxH } = game.levelSize;
  const lo = minW ?? w;
  const hi = maxW ?? w;
  const loH = minH ?? h;
  const hiH = maxH ?? h;
  if (lv.tiles.length !== lv.h) errs.push('Level height does not match its rows');
  if (lv.h < loH || lv.h > hiH) errs.push(loH === hiH ? `Level must be ${loH} rows tall` : `Level height must be ${loH}-${hiH} rows`);
  if (lv.w < lo || lv.w > hi) errs.push(lo === hi ? `Level must be ${lo} tiles wide` : `Level width must be ${lo}-${hi} tiles`);
  const known = new Set(game.tiles.map((t) => t.ch));
  const bad = new Set<string>();
  for (let y = 0; y < lv.tiles.length; y++) {
    const row = lv.tiles[y];
    if (typeof row !== 'string' || row.length !== lv.w) {
      errs.push(`Row ${y + 1} is not ${lv.w} tiles wide`);
      continue;
    }
    for (const c of row) if (!known.has(c)) bad.add(c);
  }
  if (bad.size) errs.push(`Unknown tiles: ${[...bad].join(' ')}`);
  if (lv.props) {
    for (const [k, v] of Object.entries(lv.props)) {
      if (typeof v !== 'number' && typeof v !== 'string') errs.push(`Property "${k}" must be a number or text`);
    }
  }
  if (lv.skin !== undefined) errs.push(...validateSkin(game, lv.skin));
  if (errs.length) return errs;
  return game.validate(lv);
}

function validateSkin(game: GameDef, skin: unknown): string[] {
  const sk = skin as LevelData['skin'];
  if (!sk || typeof sk !== 'object' || typeof sk.sprites !== 'object' || !sk.sprites) return ['Custom art is malformed'];
  const errs: string[] = [];
  const colors = sk.colors ?? {};
  if (typeof colors !== 'object') return ['Custom art colours are malformed'];
  if (Object.keys(colors).length > 48) errs.push('Custom art uses more than 48 extra colours');
  for (const [ch, col] of Object.entries(colors)) {
    if (ch.length !== 1 || ch === '.' || ch in game.palette) errs.push(`Custom colour "${ch}" clashes with the game's palette`);
    if (typeof col !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(col)) errs.push(`Custom colour "${ch}" is not a hex colour`);
  }
  const names = Object.keys(sk.sprites);
  if (names.length > 32) errs.push('Custom art replaces more than 32 sprites');
  for (const name of names) {
    const base = game.sprites[name] ?? game.retired?.[name];
    const rows = sk.sprites[name];
    if (!base) {
      errs.push(`Custom art replaces unknown sprite "${name}"`);
      continue;
    }
    if (!Array.isArray(rows) || rows.length !== base.length || rows.some((r) => typeof r !== 'string' || r.length !== base[0].length)) {
      errs.push(`Custom sprite "${name}" must be ${base[0].length}x${base.length}`);
      continue;
    }
    for (const r of rows) for (const c of r) if (c !== '.' && !(c in game.palette) && !(c in colors)) {
      errs.push(`Custom sprite "${name}" uses an unknown colour`);
      break;
    }
  }
  return errs;
}

// ---------------------------------------------------------------- stepping

/** Advance a game state by one tick. The only correct way to call `GameDef.step`. */
export function stepGame<S extends BaseState>(game: GameDef<S>, s: S, inputs: number[], level: LevelData): void {
  s.sfx.length = 0;
  // A state from before moments had owners (a match under way while the server is updated) gains the list here.
  (s.felt ??= []).length = 0;
  game.step(s, inputs, level);
  s.t++;
}

/** Sounds the runtime knows how to synthesise. Games raise them by pushing onto `state.sfx`. */
export const SFX = [
  'shoot', 'hit', 'boom', 'bigboom', 'pickup', 'power', 'jump', 'bounce', 'hurt', 'die',
  'coin', 'door', 'step', 'tink', 'blip', 'win', 'lose', 'start', 'tick', 'zap', 'splash', 'engine',
] as const;
export type SfxName = (typeof SFX)[number];

/**
 * Sounds that last, which the runtime knows how to keep going. A game lists the ones sounding now from
 * `GameDef.lasting`: `car` an engine whose pitch follows `v`, `wheel` a unicycle, `tank` an engine and
 * tracks that clatter while `v` is above nothing, `lift` a lift's motor that chimes as `v` falls to 0,
 * and `tune` one of the game's `tunes`.
 */
export const LASTING = ['car', 'wheel', 'tank', 'lift', 'tune'] as const;
export type LastingName = (typeof LASTING)[number];

/** The slot in a `felt` entry that stands for the whole room. */
export const EVERYONE = -1;

/**
 * Raise a sound that is one player's own: the shot they fired, the hit they took, the crate they grabbed.
 * Everyone hears it, and that player's phone alone vibrates. With a slot below zero (nobody's) it is only
 * heard, like a sound pushed onto `sfx` directly.
 */
export function sfxFor(s: BaseState, slot: number, name: SfxName): void {
  s.sfx.push(name);
  feelFor(s, slot, name);
}

/** Raise a sound for a moment the whole room shares, such as the base falling: every phone vibrates. */
export function sfxForAll(s: BaseState, name: SfxName): void {
  s.sfx.push(name);
  s.felt.push([EVERYONE, name]);
}

/**
 * Let one player feel a moment without adding a sound, for when the sound is already playing or names the
 * moment badly. `name` picks how it feels: `shoot` and `zap` like the press of a button, `hurt`, `die` and
 * `bigboom` heavy, `boom` and `bounce` light, `power` like good news. The rest are not felt.
 */
export function feelFor(s: BaseState, slot: number, name: SfxName): void {
  if (Number.isInteger(slot) && slot >= 0) s.felt.push([slot, name]);
}

/**
 * How a moment feels to the player it belongs to. `shoot` and `zap` are a button doing its work, also again
 * and again while it is held, and feel like pressing it.
 */
const FEEL: Partial<Record<SfxName, Buzz>> = { shoot: 'press', zap: 'press', hurt: 'heavy', die: 'heavy', bigboom: 'heavy', boom: 'light', bounce: 'light', power: 'good' };
/** Weakest first. */
const FEEL_WEIGHT: Buzz[] = ['press', 'light', 'good', 'heavy'];

/**
 * The one vibration a tick's moments come to for the player in `seat`: the strongest of their own and of
 * the whole room's. Nothing when the tick held none for them. A watcher (`seat` below zero) has no moments
 * of their own.
 */
export function feltBy(felt: readonly Felt[], seat: number): Buzz | undefined {
  let best = -1;
  for (const [slot, name] of felt) {
    if (slot !== EVERYONE && (slot !== seat || seat < 0)) continue;
    const kind = FEEL[name as SfxName];
    if (kind) best = Math.max(best, FEEL_WEIGHT.indexOf(kind));
  }
  return best < 0 ? undefined : FEEL_WEIGHT[best];
}
