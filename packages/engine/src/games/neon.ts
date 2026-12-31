/**
 * Neon Trails — versus light-trail arena for 2-4 players.
 * Glow-darts skim a dark board, each drawing a solid line of light behind it.
 * Touch a line, a block or the wall and you are out; the last dart gliding takes
 * the round, and five rounds take the match.
 *
 * The board is 64x56 cells of 4 pixels. A trail is stored as its turn points only,
 * so the state stays small; blocks come from the level, which is never copied.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, chance, feelFor, sfxFor, findTiles, flood, level, mapRows, pick, px, rnd32, rndInt } from '../core.ts';
import { FONT, pad } from '../font.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'neon';
const CELL = 4;
/** Arena size in cells. A packed cell is x + y * 64. */
const GW = 64;
const GH = 56;
/** Level size in tiles; one tile covers 4x4 cells. */
const TW = 16;
const TH = 14;
const TS = 16;
const OY = 16;

// Directions: 0 up, 1 right, 2 down, 3 left.
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const DIR_BTN = [BTN.UP, BTN.RIGHT, BTN.DOWN, BTN.LEFT];
const DIR_NAME = ['up', 'right', 'down', 'left'];

/** A dart moves one cell each time its counter reaches STEP; speed is added every tick. */
const STEP = 120;
const SPD_START = 32;
const SPD_MAX = 72;
/** Ticks of racing per +1 speed. */
const RAMP = 36;
const BOOST_MAX = 90;
/** Meter needed to light the booster again after letting go. */
const BOOST_MIN = 20;
/** Cells flown over in a leap (the dart lands on the next one). */
const HOP_AIR = 3;
const CLOSE_AT = 45 * 60;
const CLOSE_EVERY = 20;
const MAX_SHRINK = GH / 2;
const WINS = 5;
/** Dead heats that end a match nobody is winning (e.g. every player has left). */
const DRAW_CAP = 6;
const BEAT = 32;
const COUNT_T = BEAT * 3;
const RESULT_T = 70;
const OVER_T = 180;
/** Turn points one trail may hold; keeps the state small however a player steers. */
const MAX_PTS = 420;
const RUNUP = 3;
const MIN_OPEN = 130;

interface Rider {
  x: number;
  y: number;
  d: number;
  /** Turns waiting for the next cells (at most two, so quick double taps are not lost). */
  q: number[];
  /** Trail as packed turn points, oldest first; the last one joins the head. -1 lifts the pen (a leap). */
  tr: number[];
  alive: boolean;
  acc: number;
  boost: number;
  /** 1 while the booster is lit. */
  bz: number;
  /** Leap: 1 ready, 2 armed (takes off at the next cell), 0 spent. */
  hop: number;
  /** Cells still to fly over. */
  air: number;
  /** Buttons held on the previous tick. */
  prev: number;
}

interface Fx { x: number; y: number; c: number; ttl: number }

interface S extends BaseState {
  riders: Rider[];
  wins: number[];
  scores: number[];
  round: number;
  draws: number;
  /** 0 countdown, 1 racing, 2 round result. */
  phase: number;
  phaseT: number;
  /** Ticks raced this round. */
  rt: number;
  /** Rings of cells the closing wall has swallowed. */
  shrink: number;
  /** Fresh every round; gives the bots their mood. */
  salt: number;
  /** Winner of the latest round, -1 for a dead heat. */
  last: number;
  fx: Fx[];
  over: number;
  overT: number;
  winner: number;
}

// ---------------------------------------------------------------- art

const DART = px(`
  ...ww...
  ...ww...
  ..wyyw..
  ..wyyw..
  .wyyyyw.
  .wyooyw.
  wyyooyyw
  ww.oo.ww
`);

const RING = px(`
  ..yyyy..
  .y....y.
  y......y
  y......y
  y......y
  y......y
  .y....y.
  ..yyyy..
`);

const WRECK = px(`
  ........
  .o....o.
  ..y..y..
  ...ss...
  ...ss...
  ..y..y..
  .o....o.
  ........
`);

const FLOOR = px(`
  d...............
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ........e.......
  ................
  ................
  ................
  ................
  ................
  ................
  ................
`);

const BLOCK = px(`
  SSSSSSSSSSSSSSSs
  SsssssssssssssmT
  SsmmmmmmmmmmmmmT
  SsmhhmmmmmmmmmmT
  SsmhmmmmmmmmmmmT
  SsmmmmmmmmmmmmmT
  SsmmmmtTTtmmmmmT
  SsmmmmTttTmmmmmT
  SsmmmmTttTmmmmmT
  SsmmmmtTTtmmmmmT
  SsmmmmmmmmmmmmmT
  SsmmmmmmmmmmsmmT
  SsmmmmmmmmmssmmT
  SsmmmmmmmmmmmmmT
  SmmmmmmmmmmmmmmT
  sTTTTTTTTTTTTTTT
`);

const BURST0 = px(`
  ................
  ................
  ................
  ................
  ................
  .......ww.......
  ......wyyw......
  .....wywwyw.....
  .....wywwyw.....
  ......wyyw......
  .......ww.......
  ................
  ................
  ................
  ................
  ................
`);

const BURST1 = px(`
  ................
  ................
  ...y........y...
  ....y..ww..y....
  .....y.ww.y.....
  ......y..y......
  ................
  ...ww......ww...
  ...ww......ww...
  ................
  ......y..y......
  .....y.ww.y.....
  ....y..ww..y....
  ...y........y...
  ................
  ................
`);

const BURST2 = px(`
  .......oo.......
  .o............o.
  ..o..........o..
  ................
  ................
  ................
  ................
  o..............o
  o..............o
  ................
  ................
  ................
  ................
  ..o..........o..
  .o............o.
  .......oo.......
`);

const PAD = px(`
  ................
  .....oo..oo.....
  ...oo......oo...
  ..o....ww....o..
  ..o....ww....o..
  .o....wyyw....o.
  .o....wyyw....o.
  .....wyyyyw.....
  .....wyooyw.....
  .o..wyyooyyw..o.
  .o..ww.oo.ww..o.
  ..o..........o..
  ..o..........o..
  ...oo......oo...
  .....oo..oo.....
  ................
`);

const HALO = px(`
  ................
  .....yy..yy.....
  ...yy......yy...
  ..y..........y..
  ..y..........y..
  .y............y.
  .y............y.
  ................
  ................
  .y............y.
  .y............y.
  ..y..........y..
  ..y..........y..
  ...yy......yy...
  .....yy..yy.....
  ................
`);

const ICON = px(`
  ................
  .gggggggggggg...
  .g..........g...
  .g..........g...
  .g.....ww...g...
  .g.....ww...g...
  .g....wyyw..g...
  .g....wyyw......
  .g...wyyyyw.....
  .....wyooyw.....
  ....wyyooyyw.pp.
  ....ww.yy.ww.p..
  .......yy....p..
  .......yy....p..
  .bbbbb.yy.pppp..
  ................
`);

const BG = '#07080f';
const HUD_BG = '#0d0f1c';
const HUD_ME = '#1a1e36';
const LINE = '#2a2f4a';
const DIM = '#6b7890';
const WALL = '#3d1226';
const WALL_EDGE = '#ff4d6d';
/** Trail colours per slot: the tube's edge, and the cooled colours of a knocked-out dart's line. */
const GLOW = ['#8a6412', '#2a7a34', '#2b5fb8', '#a8305e'];
const COLD = ['#b89232', '#479038', '#4d82c4', '#c05880'];
const COLD_GLOW = ['#4a370c', '#18451f', '#19366b', '#5e1b36'];

// ---------------------------------------------------------------- levels

const LEVELS: LevelData[] = [
  level(ID, 'Open Circuit', [
    '................',
    '.1............3.',
    '................',
    '................',
    '....#......#....',
    '................',
    '................',
    '................',
    '................',
    '....#......#....',
    '................',
    '................',
    '.4............2.',
    '................',
  ], { difficulty: 1 }),
  level(ID, 'Crossroads', [
    '................',
    '.......3........',
    '................',
    '...##......##...',
    '...#........#...',
    '................',
    '.1....####......',
    '......####....2.',
    '................',
    '...#........#...',
    '...##......##...',
    '................',
    '........4.......',
    '................',
  ], { difficulty: 2 }),
  level(ID, 'Pillar Hall', [
    '................',
    '.....1....3.....',
    '................',
    '...#..#..#..#...',
    '................',
    '................',
    '...#..#..#..#...',
    '...#..#..#..#...',
    '................',
    '................',
    '...#..#..#..#...',
    '................',
    '.....4....2.....',
    '................',
  ], { difficulty: 3 }),
  level(ID, 'The Vault', [
    '................',
    '.1............3.',
    '................',
    '....###..###....',
    '....#......#....',
    '....#......#....',
    '................',
    '................',
    '....#......#....',
    '....#......#....',
    '....###..###....',
    '................',
    '.4............2.',
    '................',
  ], { difficulty: 3 }),
  level(ID, 'Switchback', [
    '................',
    '.1............3.',
    '................',
    '..#########.....',
    '..........#.....',
    '................',
    '....#......#....',
    '....#......#....',
    '................',
    '.....#..........',
    '.....#########..',
    '................',
    '.4............2.',
    '................',
  ], { difficulty: 4 }),
  level(ID, 'Diamond Cut', [
    '................',
    '........3.......',
    '................',
    '......#..#......',
    '.....#....#.....',
    '....#......#....',
    '.1..............',
    '..............2.',
    '....#......#....',
    '.....#....#.....',
    '......#..#......',
    '................',
    '.......4........',
    '................',
  ], { difficulty: 5 }),
];

/** Cell a dart starts on inside a start tile: the inner pair nearest the middle, so mirrored arenas stay mirrored. */
function startCell(t: number, n: number): number {
  return t * 4 + (t * 2 < n ? 1 : 2);
}

/** Heading of a dart starting on tile (tx, ty): along the longer way to the arena centre. */
function facing(tx: number, ty: number): number {
  const ax = 2 * startCell(tx, TW) - (GW - 1);
  const ay = 2 * startCell(ty, TH) - (GH - 1);
  if (Math.abs(ax) >= Math.abs(ay)) return ax < 0 ? 1 : 3;
  return ay < 0 ? 2 : 0;
}

const FALLBACK_STARTS = [[1, 1], [14, 12], [14, 1], [1, 12]];

function startsOf(lv: LevelData): { x: number; y: number; d: number }[] {
  const out: { x: number; y: number; d: number }[] = [];
  for (let n = 0; n < 4; n++) {
    let tx = FALLBACK_STARTS[n][0];
    let ty = FALLBACK_STARTS[n][1];
    const ch = String(n + 1);
    for (let y = 0; y < TH; y++) {
      const x = (lv.tiles[y] ?? '').indexOf(ch);
      if (x >= 0 && x < TW) {
        tx = x;
        ty = y;
        break;
      }
    }
    out.push({ x: startCell(tx, TW), y: startCell(ty, TH), d: facing(tx, ty) });
  }
  return out;
}

function validate(lv: LevelData): string[] {
  const errs: string[] = [];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= TW || y >= TH ? '#' : (lv.tiles[y]?.[x] ?? '#'));
  const starts: { n: number; x: number; y: number }[] = [];
  for (let n = 1; n <= 4; n++) {
    const found = findTiles(lv, String(n));
    if (found.length === 0) errs.push(`Place a start for player ${n}`);
    else if (found.length > 1) errs.push(`Only one start for player ${n} (found ${found.length})`);
    else starts.push({ n, x: found[0].x, y: found[0].y });
  }
  if (errs.length) return errs;
  for (const st of starts) {
    const d = facing(st.x, st.y);
    for (let k = 1; k <= RUNUP; k++) {
      if (at(st.x + DX[d] * k, st.y + DY[d] * k) === '.') continue;
      errs.push(`Player ${st.n} starts facing ${DIR_NAME[d]} and needs ${RUNUP} open tiles ahead`);
      break;
    }
  }
  const reach = flood(lv, [starts[0]], (c) => c !== '#');
  let open = 0;
  let cut = 0;
  for (let y = 0; y < lv.h; y++) {
    for (let x = 0; x < lv.w; x++) {
      if (at(x, y) === '#') continue;
      open++;
      if (!reach[y * lv.w + x]) cut++;
    }
  }
  if (cut) errs.push(`All open floor must connect (${cut} tiles are walled off)`);
  if (open < MIN_OPEN) errs.push(`Too many blocks: leave at least ${MIN_OPEN} tiles open (now ${open})`);
  return errs;
}

/** A difficulty of 1..5 from anything (levels are user data); 2 when it is not a number. */
function grade(v: unknown): number {
  const n = Number(v);
  return n >= 1 ? (n >= 5 ? 5 : Math.floor(n)) : 2;
}

/** Start tiles (top-left quarter) the generator may use; the other three are mirrored from it. */
const START_SPOTS = [[1, 1], [2, 2], [1, 3], [1, 5], [2, 4], [5, 1], [6, 1], [3, 1], [4, 2]];

function generate(seed: number, difficulty = 2): LevelData {
  const r = { rng: seed | 0 };
  const d = grade(difficulty);
  const name = `Grid ${(seed >>> 0) % 1000}`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const g: string[][] = Array.from({ length: TH }, () => new Array<string>(TW).fill('.'));
    const [a, b] = pick(r, START_SPOTS);
    // Keep the start, its run-up and the tiles around it clear.
    const keep = new Set<number>();
    const fd = facing(a, b);
    for (let k = 0; k <= RUNUP + 1; k++) keep.add((b + DY[fd] * k) * TW + a + DX[fd] * k);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) keep.add((b + dy) * TW + a + dx);
    // Bars and dots in one quarter, mirrored both ways so every start is equally good.
    const pieces = 1 + d + rndInt(r, 2);
    for (let p = 0; p < pieces; p++) {
      const len = 1 + rndInt(r, 3);
      const horiz = chance(r, 1, 2);
      const x = rndInt(r, TW / 2);
      const y = rndInt(r, TH / 2);
      for (let k = 0; k < len; k++) {
        const bx = x + (horiz ? k : 0);
        const by = y + (horiz ? 0 : k);
        if (bx >= TW / 2 || by >= TH / 2 || keep.has(by * TW + bx)) continue;
        g[by][bx] = g[by][TW - 1 - bx] = g[TH - 1 - by][bx] = g[TH - 1 - by][TW - 1 - bx] = '#';
      }
    }
    g[b][a] = '1';
    g[TH - 1 - b][TW - 1 - a] = '2';
    g[b][TW - 1 - a] = '3';
    g[TH - 1 - b][a] = '4';
    const lv = level(ID, name, g.map((row) => row.join('')), { difficulty: d });
    if (validate(lv).length === 0) return lv;
  }
  return { ...LEVELS[0], name, props: { difficulty: d } };
}

// ---------------------------------------------------------------- rules

function flying(r: Rider): boolean {
  return r.tr[r.tr.length - 1] < 0;
}

/**
 * Every straight piece of a trail as an inclusive cell box (x0 <= x1, y0 <= y1).
 * A turn point followed by a pen lift is a single cell; the last point runs to the head.
 */
function eachSeg(r: Rider, f: (x0: number, y0: number, x1: number, y1: number) => void): void {
  const tr = r.tr;
  for (let i = 0; i < tr.length; i++) {
    const a = tr[i];
    if (a < 0) continue;
    const b = i + 1 < tr.length ? (tr[i + 1] < 0 ? a : tr[i + 1]) : r.x + r.y * GW;
    const ax = a % GW, ay = (a - ax) / GW, bx = b % GW, by = (b - bx) / GW;
    f(ax < bx ? ax : bx, ay < by ? ay : by, ax > bx ? ax : bx, ay > by ? ay : by);
  }
}

function onTrail(r: Rider, cx: number, cy: number): boolean {
  const tr = r.tr;
  for (let i = 0; i < tr.length; i++) {
    const a = tr[i];
    if (a < 0) continue;
    const b = i + 1 < tr.length ? (tr[i + 1] < 0 ? a : tr[i + 1]) : r.x + r.y * GW;
    const ax = a % GW, ay = (a - ax) / GW, bx = b % GW, by = (b - bx) / GW;
    if (ax === bx) {
      if (cx === ax && (ay < by ? cy >= ay && cy <= by : cy >= by && cy <= ay)) return true;
    } else if (cy === ay && (ax < bx ? cx >= ax && cx <= bx : cx >= bx && cx <= ax)) return true;
  }
  return false;
}

/** Outer wall (wherever it has closed in to) or an arena block. */
function walled(s: S, lv: LevelData, x: number, y: number): boolean {
  const k = s.shrink;
  if (x < k || y < k || x >= GW - k || y >= GH - k) return true;
  const row = lv.tiles[y >> 2];
  return row !== undefined && row[x >> 2] === '#';
}

/** Speed after `rt` ticks of a round. Harder arenas start a little quicker; every round keeps speeding up. */
function speedAt(rt: number, lv: LevelData): number {
  const v = SPD_START + 2 * grade(lv.props?.difficulty) + Math.floor(rt / RAMP);
  return v > SPD_MAX ? SPD_MAX : v;
}

/** Counter gained in one tick: boosting doubles it, but never beyond one cell a tick. */
function gain(base: number, boosting: boolean): number {
  return boosting ? (base * 2 > STEP ? STEP : base * 2) : base;
}

/** Record the head's cell as a turn point (once). */
function mark(r: Rider): void {
  const p = r.x + r.y * GW;
  if (r.tr[r.tr.length - 1] !== p) r.tr.push(p);
}

/** Queue a turn. Only a quarter turn from the heading planned so far counts, so reversing is impossible. */
function steer(r: Rider, nd: number): void {
  const q = r.q;
  if (q.length >= 2) {
    if ((nd ^ q[0]) & 1) q[1] = nd;
  } else if ((nd ^ (q.length ? q[0] : r.d)) & 1) q.push(nd);
}

function startRound(s: S, lv: LevelData): void {
  const st = startsOf(lv);
  s.riders = [];
  for (let i = 0; i < s.scores.length; i++) {
    const p = st[i % 4];
    s.riders.push({
      x: p.x, y: p.y, d: p.d, q: [], tr: [p.x + p.y * GW], alive: true,
      acc: 0, boost: BOOST_MAX, bz: 0, hop: 1, air: 0, prev: 0,
    });
  }
  s.phase = 0;
  s.phaseT = COUNT_T;
  s.rt = 0;
  s.shrink = 0;
  s.salt = rnd32(s) & 0xffff;
}

function init(o: { level: LevelData; players: number; seed: number }): S {
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    riders: [],
    wins: new Array(o.players).fill(0),
    scores: new Array(o.players).fill(0),
    round: 1, draws: 0,
    phase: 0, phaseT: 0, rt: 0, shrink: 0, salt: 0, last: -1,
    fx: [],
    over: 0, overT: 0, winner: -1,
  };
  startRound(s, o.level);
  // A little longer before the very first GO, so everyone can find their dart.
  s.phaseT += 45;
  return s;
}

function finish(s: S, winner: number): void {
  s.over = 1;
  s.overT = OVER_T;
  s.winner = winner;
  s.sfx.push(winner >= 0 ? 'win' : 'lose');
}

/** Whoever is clearly ahead (wins, then score), or -1. */
function leader(s: S): number {
  let best = -1;
  let tie = false;
  for (let i = 0; i < s.wins.length; i++) {
    if (best < 0) {
      best = i;
      continue;
    }
    const a = s.wins[i] * 100000 + s.scores[i];
    const b = s.wins[best] * 100000 + s.scores[best];
    if (a > b) {
      best = i;
      tie = false;
    } else if (a === b) tie = true;
  }
  return tie ? -1 : best;
}

function endRound(s: S): void {
  let w = -1;
  for (let i = 0; i < s.riders.length; i++) if (s.riders[i].alive) w = i;
  s.last = w;
  if (w >= 0) {
    s.wins[w]++;
    s.scores[w] += 100 + 10 * (s.riders.length - 1);
    s.riders[w].bz = 0;
  } else s.draws++;
  if (w >= 0 && s.wins[w] >= WINS) finish(s, w);
  else if (s.draws >= DRAW_CAP) finish(s, leader(s));
  else {
    s.phase = 2;
    s.phaseT = RESULT_T;
    s.sfx.push(w >= 0 ? 'coin' : 'lose');
  }
}

function step(s: S, inputs: number[], lv: LevelData): void {
  // Sparks always animate, even after the match is decided.
  for (const f of s.fx) f.ttl--;
  if (s.fx.length) s.fx = s.fx.filter((f) => f.ttl > 0);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }
  const n = s.riders.length;

  if (s.phase === 0) {
    // Directions held through the countdown count as fresh presses on GO; A and B do not.
    for (let i = 0; i < n; i++) s.riders[i].prev = (inputs[i] | 0) & (BTN.A | BTN.B);
    s.phaseT--;
    if (s.phaseT <= 0) {
      s.phase = 1;
      s.sfx.push('start');
    } else if (s.phaseT % BEAT === 0 && s.phaseT <= COUNT_T) s.sfx.push('tick');
    return;
  }
  if (s.phase === 2) {
    if (--s.phaseT <= 0) {
      s.round++;
      startRound(s, lv);
      s.sfx.push('tick');
    }
    return;
  }

  s.rt++;
  const base = speedAt(s.rt, lv);
  let outBefore = 0;
  const movers: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = s.riders[i];
    const inp = inputs[i] | 0;
    const fresh = inp & ~r.prev;
    r.prev = inp;
    if (!r.alive) {
      outBefore++;
      continue;
    }
    const nd = fresh & BTN.UP ? 0 : fresh & BTN.DOWN ? 2 : fresh & BTN.LEFT ? 3 : fresh & BTN.RIGHT ? 1 : -1;
    if (nd >= 0) steer(r, nd);
    if (fresh & BTN.B && r.hop === 1 && !flying(r)) r.hop = 2;
    if (inp & BTN.A && (r.bz ? r.boost > 0 : r.boost >= BOOST_MIN)) {
      if (!r.bz) sfxFor(s, i, 'zap');
      r.bz = 1;
      r.boost--;
    } else {
      r.bz = 0;
      if (r.boost < BOOST_MAX && s.rt % 3 === 0) r.boost++;
    }
    r.acc += gain(base, r.bz === 1);
    if (r.acc >= STEP) {
      r.acc -= STEP;
      movers.push(i);
    }
  }

  // Everyone who moves this tick picks a cell first; crashes are judged against the
  // board as it stood, so the order of the slots never matters.
  const tx: number[] = [];
  const ty: number[] = [];
  const air: boolean[] = [];
  const hit: boolean[] = [];
  for (const i of movers) {
    const r = s.riders[i];
    if (!flying(r)) {
      if (r.q.length) {
        const nd = r.q.shift()!;
        if ((nd ^ r.d) & 1 && r.tr.length < MAX_PTS) {
          mark(r);
          r.d = nd;
        }
      }
      if (r.hop === 2) {
        r.hop = 0;
        r.air = HOP_AIR;
        mark(r);
        r.tr.push(-1);
        s.sfx.push('jump');
      }
    }
    tx[i] = r.x + DX[r.d];
    ty[i] = r.y + DY[r.d];
    air[i] = r.air > 0;
    hit[i] = walled(s, lv, tx[i], ty[i]);
    if (!hit[i] && !air[i]) for (const o of s.riders) if (onTrail(o, tx[i], ty[i])) hit[i] = true;
  }
  // Two darts into the same cell: both are out.
  for (let a = 0; a < movers.length; a++) {
    for (let b = a + 1; b < movers.length; b++) {
      const i = movers[a], j = movers[b];
      if (!air[i] && !air[j] && tx[i] === tx[j] && ty[i] === ty[j]) hit[i] = hit[j] = true;
    }
  }
  const out: number[] = [];
  for (const i of movers) {
    const r = s.riders[i];
    if (hit[i]) {
      out.push(i);
      continue;
    }
    r.x = tx[i];
    r.y = ty[i];
    if (air[i]) r.air--;
    else if (flying(r)) {
      r.tr.push(r.x + r.y * GW);
      s.sfx.push('blip');
    }
  }

  // The wall closes in so no round lasts forever.
  if (s.rt < CLOSE_AT) {
    if (s.rt >= CLOSE_AT - 180 && (CLOSE_AT - s.rt) % 60 === 0) s.sfx.push('tink');
  } else if (s.shrink < MAX_SHRINK && (s.rt - CLOSE_AT) % CLOSE_EVERY === 0) {
    s.shrink++;
    s.sfx.push(s.shrink === 1 ? 'door' : 'tick');
    for (let i = 0; i < n; i++) {
      const r = s.riders[i];
      if (r.alive && !out.includes(i) && walled(s, lv, r.x, r.y)) out.push(i);
    }
  }

  for (const i of out) {
    const r = s.riders[i];
    r.alive = false;
    r.bz = 0;
    // Survival bonus: ten points for every dart that was out before you.
    s.scores[i] += 10 * outBefore;
    s.fx.push({ x: r.x, y: r.y, c: i, ttl: 18 });
    // One crash sound however many darts go out together; each of them feels their own.
    feelFor(s, i, 'die');
  }
  if (out.length) s.sfx.push('boom');

  let alive = 0;
  for (const r of s.riders) if (r.alive) alive++;
  if (alive <= (n > 1 ? 1 : 0)) endRound(s);
}

// ---------------------------------------------------------------- bot

/** Scratch board for the bot: 0 free, 1 solid, 2 about to be swallowed by the closing wall. */
const occ = new Uint8Array(GW * GH);
const seen = new Uint8Array(GW * GH);
const fq = new Int16Array(GW * GH);
/** The bot only tells small pockets from "plenty of room"; it does not measure big spaces. */
const ROOM_CAP = 200;
/** Reaction time in ticks: the least, and how much slower a bot can be in a sleepy mood. */
const REACT_MIN = 8;
const REACT_VAR = 8;
/** Ticks a bot needs between two turns, like a thumb crossing the d-pad. */
const THUMB = 6;
/** Cells in front of another dart the bot treats as taken. */
const NOSE = 4;
/** Where the bot believes each other dart's head is, and where it is heading. */
const estX = [0, 0, 0, 0];
const estY = [0, 0, 0, 0];
const estD = [0, 0, 0, 0];

function scan(s: S, lv: LevelData, me: number, lag: number): void {
  occ.fill(0);
  for (let ty = 0; ty < TH; ty++) {
    const row = lv.tiles[ty];
    if (!row) continue;
    for (let tx = 0; tx < TW; tx++) {
      if (row[tx] !== '#') continue;
      for (let y = ty * 4; y < ty * 4 + 4; y++) occ.fill(1, y * GW + tx * 4, y * GW + tx * 4 + 4);
    }
  }
  const hard = s.shrink;
  const soft = s.rt >= CLOSE_AT - 150 ? Math.min(MAX_SHRINK, hard + 3) : hard;
  for (let k = 0; k < soft; k++) {
    const v = k < hard ? 1 : 2;
    for (let x = k; x < GW - k; x++) {
      if (!occ[k * GW + x]) occ[k * GW + x] = v;
      if (!occ[(GH - 1 - k) * GW + x]) occ[(GH - 1 - k) * GW + x] = v;
    }
    for (let y = k; y < GH - k; y++) {
      if (!occ[y * GW + k]) occ[y * GW + k] = v;
      if (!occ[y * GW + GW - 1 - k]) occ[y * GW + GW - 1 - k] = v;
    }
  }
  for (const r of s.riders) {
    eachSeg(r, (x0, y0, x1, y1) => {
      for (let y = y0; y <= y1; y++) occ.fill(1, y * GW + x0, y * GW + x1 + 1);
    });
  }
  for (let j = 0; j < s.riders.length; j++) {
    const o = s.riders[j];
    estX[j] = o.x;
    estY[j] = o.y;
    estD[j] = o.d;
    if (j === me || !o.alive || flying(o)) continue;
    misjudge(o, j, lag);
    // Expect it to carry on: the cells in front of its nose are best left alone.
    let x = estX[j], y = estY[j];
    for (let k = o.bz ? NOSE * 2 : NOSE; k > 0; k--) {
      x += DX[estD[j]];
      y += DY[estD[j]];
      if (x < 0 || y < 0 || x >= GW || y >= GH || occ[y * GW + x]) break;
      occ[y * GW + x] = 2;
    }
  }
}

/**
 * Bots react like people: a turn another dart made within its last `lag` cells has
 * not registered yet, so the bot still pictures that dart carrying straight on.
 */
function misjudge(o: Rider, j: number, lag: number): void {
  const tr = o.tr;
  let i = tr.length - 1;
  let v = tr[i];
  if (Math.abs(o.x - (v % GW)) + Math.abs(o.y - Math.floor(v / GW)) >= lag) return;
  let x = o.x, y = o.y, d = o.d, n = 0;
  while (n < lag) {
    let vx = v % GW, vy = (v - vx) / GW;
    if (x === vx && y === vy) {
      if (i === 0 || tr[i - 1] < 0) break;
      v = tr[--i];
      vx = v % GW;
      vy = (v - vx) / GW;
    }
    occ[y * GW + x] = 0;
    const sx = vx > x ? 1 : vx < x ? -1 : 0, sy = vy > y ? 1 : vy < y ? -1 : 0;
    d = sx > 0 ? 3 : sx < 0 ? 1 : sy > 0 ? 0 : 2;
    x += sx;
    y += sy;
    n++;
  }
  for (let k = 1; k <= n; k++) {
    const px = x + DX[d], py = y + DY[d];
    if (px < 0 || py < 0 || px >= GW || py >= GH || occ[py * GW + px] === 1) break;
    x = px;
    y = py;
    occ[y * GW + x] = 1;
  }
  estX[j] = x;
  estY[j] = y;
  estD[j] = d;
}

/** Free cells reachable from (x, y), counted up to ROOM_CAP. */
function room(x: number, y: number): number {
  let n = 0;
  fq[n++] = y * GW + x;
  seen[y * GW + x] = 1;
  for (let h = 0; h < n && n < ROOM_CAP; h++) {
    const i = fq[h];
    const cx = i % GW;
    if (cx > 0 && !occ[i - 1] && !seen[i - 1]) (seen[i - 1] = 1), (fq[n++] = i - 1);
    if (cx < GW - 1 && !occ[i + 1] && !seen[i + 1]) (seen[i + 1] = 1), (fq[n++] = i + 1);
    if (i >= GW && !occ[i - GW] && !seen[i - GW]) (seen[i - GW] = 1), (fq[n++] = i - GW);
    if (i < GW * (GH - 1) && !occ[i + GW] && !seen[i + GW]) (seen[i + GW] = 1), (fq[n++] = i + GW);
  }
  for (let k = 0; k < n; k++) seen[fq[k]] = 0;
  return n > ROOM_CAP ? ROOM_CAP : n;
}

/** State of a cell on the scratch board; off the board counts as solid. */
function cellAt(x: number, y: number): number {
  return x < 0 || y < 0 || x >= GW || y >= GH ? 1 : occ[y * GW + x];
}

/** Free cells in a straight line beyond (x, y), up to 30. */
function ray(x: number, y: number, d: number): number {
  let n = 0;
  while (n < 30 && cellAt(x + DX[d] * (n + 1), y + DY[d] * (n + 1)) === 0) n++;
  return n;
}

/** Cells the bot plans ahead, and the most board cells one plan may try. */
const PLAN = 10;
const PLAN_NODES = 2500;
let planNodes = 0;

/**
 * How many more cells (up to `left`) could a dart at (x, y) heading d still drive?
 * It may only turn once it has gone `minRun` cells since its last turn (`since`).
 */
function reach(x: number, y: number, d: number, since: number, minRun: number, left: number): number {
  if (left <= 0 || ++planNodes > PLAN_NODES) return left;
  let best = 0;
  for (let pass = 0; pass < 3; pass++) {
    if (pass > 0 && since < minRun) break;
    const nd = pass === 0 ? d : pass === 1 ? (d + 3) & 3 : (d + 1) & 3;
    const nx = x + DX[nd], ny = y + DY[nd];
    if (cellAt(nx, ny) !== 0) continue;
    occ[ny * GW + nx] = 1;
    const got = 1 + reach(nx, ny, nd, pass === 0 ? since + 1 : 1, minRun, left - 1);
    occ[ny * GW + nx] = 0;
    if (got > best) best = got;
    if (best >= left) break;
  }
  return best;
}

/** Cells (up to PLAN) a dart survives if it enters free cell (x, y) heading d. */
function lifeFrom(x: number, y: number, d: number, since: number, minRun: number): number {
  const was = occ[y * GW + x];
  occ[y * GW + x] = 1;
  planNodes = 0;
  const n = 1 + reach(x, y, d, since, minRun, PLAN - 1);
  occ[y * GW + x] = was;
  return n;
}

function mix(a: number, b: number, c: number): number {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b) ^ Math.imul(c + 13, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return (h ^ (h >>> 13)) >>> 0;
}

/**
 * Computer player. Decides only on the tick its dart is about to enter a new cell:
 * keeps straight while the way ahead is long, otherwise takes the turn with the
 * most room; now and then it races a neighbour and cuts across their nose.
 */
function bot(s: S, slot: number, lv: LevelData): number {
  const r = s.riders[slot];
  // Nothing to steer before GO, in the air, or once a leap is armed.
  if (!r || !r.alive || s.over || s.phase !== 1 || flying(r) || r.hop === 2) return 0;
  const wasA = (r.prev & BTN.A) !== 0;
  const canBoost = r.bz ? r.boost > 0 : r.boost >= BOOST_MIN;
  const base = speedAt(s.rt + 1, lv);
  // A turn already asked for stays pressed until the dart takes it.
  if (r.q.length) return DIR_BTN[r.q[0]] | (wasA ? BTN.A : 0);
  // Between cells there is nothing to decide: carry on as before.
  if (r.acc + gain(base, wasA && canBoost) < STEP) return wasA ? BTN.A : 0;

  // Mood: changes about once a second, differently for every slot and round.
  const h = mix(s.salt, slot, (s.rt + slot * 23) >> 6);
  const look = 2 + (h & 3);
  const aggro = ((h >>> 2) & 7) % 3 !== 0;
  const sprint = ((h >>> 5) & 3) === 0;
  const bored = 12 + ((h >>> 8) & 255) % 24;
  const react = REACT_MIN + ((h >>> 24) & 255) % REACT_VAR;

  scan(s, lv, slot, Math.floor((react * base) / STEP));
  const d = r.d;
  const dirs = [d, (d + 3) & 3, (d + 1) & 3]; // straight, left, right
  const ok = [false, false, false];
  const area = [0, 0, 0];
  const run = [0, 0, 0];
  const life = [0, 0, 0];
  let maxArea = 0;
  // Cells it must travel after a turn before it can turn again: more as the pace picks up.
  const minRun = Math.floor((THUMB * base + STEP - 1) / STEP);
  const last = r.tr[r.tr.length - 1];
  // Cells since its last turn; a leap is flown straight, so it counts as well.
  const landed = r.tr.length > 1 && r.tr[r.tr.length - 2] < 0;
  const straightFor = Math.abs(r.x - (last % GW)) + Math.abs(r.y - Math.floor(last / GW)) + (landed ? HOP_AIR + 1 : 0);
  const canTurn = straightFor >= minRun;
  for (let k = 0; k < 3; k++) {
    const cx = r.x + DX[dirs[k]], cy = r.y + DY[dirs[k]];
    if (cellAt(cx, cy) === 1 || (k > 0 && !canTurn)) continue;
    ok[k] = true;
    area[k] = room(cx, cy);
    run[k] = ray(cx, cy, dirs[k]);
    life[k] = lifeFrom(cx, cy, dirs[k], k === 0 ? straightFor + 1 : 1, minRun);
    if (area[k] > maxArea) maxArea = area[k];
  }

  // Other darts: stay out of the cell right in front of them, and look for one to cut off.
  const risk = [0, 0, 0];
  let cut = -1;
  let chase = false;
  for (let j = 0; j < s.riders.length; j++) {
    const o = s.riders[j];
    if (j === slot || !o.alive || flying(o)) continue;
    const ox = estX[j], oy = estY[j], od = estD[j];
    for (let k = 0; k < 3; k++) {
      const cx = r.x + DX[dirs[k]], cy = r.y + DY[dirs[k]];
      if (cx === ox + DX[od] && cy === oy + DY[od]) risk[k] += 12000;
      else if (Math.abs(cx - ox) + Math.abs(cy - oy) === 1) risk[k] += 400;
    }
    if (!aggro || od !== d) continue;
    const rd = (d + 1) & 3;
    const lat = (ox - r.x) * DX[rd] + (oy - r.y) * DY[rd];
    const lead = (r.x - ox) * DX[d] + (r.y - oy) * DY[d];
    const gap = Math.abs(lat);
    if (gap < 2 || gap > 9) continue;
    const need = (o.bz ? 2 : 1) * gap + 2;
    const k = lat > 0 ? 2 : 1;
    if (lead >= need && lead <= need + 12) {
      if (ok[k] && area[k] >= ROOM_CAP && run[k] >= gap + 3) cut = k;
    } else if (lead > -8 && lead < need) chase = true;
  }

  const wander = straightFor >= bored && maxArea >= ROOM_CAP;

  let best = -1;
  let bestScore = -1e9;
  for (let k = 0; k < 3; k++) {
    if (!ok[k]) continue;
    // First of all a way it can still drive out of, then room, then taste.
    let sc = life[k] * 8000 + area[k] * 100 - risk[k];
    if (area[k] >= ROOM_CAP) {
      // Plenty of room: prefer the long view, and carrying on unless something is close.
      sc += run[k] * 3;
      if (k === 0 && run[0] >= look && !wander) sc += 300;
      if (k === cut) sc += 600;
      if (k !== 0 && wander && run[k] >= 8) sc += 60 + ((h >>> (16 + k * 4)) & 15);
    } else {
      // In a pocket: hug the walls so it lasts as long as it can.
      const cx = r.x + DX[dirs[k]], cy = r.y + DY[dirs[k]];
      let walls = 0;
      for (let e = 0; e < 4; e++) if (cellAt(cx + DX[e], cy + DY[e]) !== 0) walls++;
      sc += walls * 12 + (k === 0 ? 5 : 0);
    }
    if (sc > bestScore) {
      bestScore = sc;
      best = k;
    }
  }

  // Cornered: leap over whatever is in the way if there is a way on and more room behind it.
  if (r.hop === 1 && (best < 0 || life[best] < PLAN || area[best] < 16)) {
    let clear = true;
    for (let k = 1; k <= HOP_AIR; k++) if (walled(s, lv, r.x + DX[d] * k, r.y + DY[d] * k)) clear = false;
    const lx = r.x + DX[d] * (HOP_AIR + 1), ly = r.y + DY[d] * (HOP_AIR + 1);
    if (clear && cellAt(lx, ly) === 0) {
      const have = best < 0 ? 0 : area[best];
      const alive = best < 0 ? 0 : life[best];
      if (lifeFrom(lx, ly, d, HOP_AIR + 1, minRun) > alive && room(lx, ly) >= (alive < PLAN ? 12 : have + 24)) return BTN.B;
    }
  }
  if (best < 0) return 0;

  // Boost on a clear straight: to get ahead of a neighbour, or now and then just to claim ground.
  let a = false;
  if (canBoost && best === 0 && area[0] >= ROOM_CAP && run[0] >= 10) {
    if (chase) a = true;
    else if (sprint && run[0] >= 18 && (r.bz || r.boost >= 60)) a = true;
  }
  const btn = a ? BTN.A : 0;
  // Letting go of the booster can put the move off by a tick; decide again then.
  if (r.acc + gain(base, a) < STEP) return btn;
  return best > 0 ? btn | DIR_BTN[dirs[best]] : btn;
}

// ---------------------------------------------------------------- drawing

/** Only characters the font can draw (level names are free text). */
function plain(str: string): string {
  let out = '';
  for (const c of String(str).toUpperCase().slice(0, 22)) out += c in FONT ? c : ' ';
  return out;
}

function box(g: Gfx, x: number, y: number, w: number, h: number, edge: string): void {
  g.rect(x - 1, y - 1, w + 2, h + 2, edge);
  g.rect(x, y, w, h, BG);
}

function draw(s: S, g: Gfx, viewer: number, lv: LevelData): void {
  g.clear(BG);
  for (let ty = 0; ty < TH; ty++) {
    const row = lv.tiles[ty] ?? '';
    for (let tx = 0; tx < TW; tx++) g.spr(row[tx] === '#' ? 'block' : 'floor', tx * TS, OY + ty * TS);
  }
  const W = GW * CELL, H = GH * CELL;
  const warn = s.phase === 1 && s.rt >= CLOSE_AT - 180 && s.rt < CLOSE_AT + 90 && ((s.t >> 3) & 1) === 0;
  const frame = warn ? WALL_EDGE : LINE;
  g.rect(0, OY, W, 1, frame);
  g.rect(0, OY + H - 1, W, 1, frame);
  g.rect(0, OY, 1, H, frame);
  g.rect(W - 1, OY, 1, H, frame);

  // Trails: a dark tube with a bright core. Lines of knocked-out darts cool down but stay solid.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < s.riders.length; i++) {
      const r = s.riders[i];
      if (r.alive !== (pass === 1)) continue;
      const glow = r.alive ? GLOW[i] : COLD_GLOW[i];
      const core = r.alive ? PLAYER_COLORS[i] : COLD[i];
      eachSeg(r, (x0, y0, x1, y1) => g.rect(x0 * CELL, OY + y0 * CELL, (x1 - x0 + 1) * CELL, (y1 - y0 + 1) * CELL, glow));
      eachSeg(r, (x0, y0, x1, y1) => g.rect(x0 * CELL + 1, OY + y0 * CELL + 1, (x1 - x0 + 1) * CELL - 2, (y1 - y0 + 1) * CELL - 2, core));
      if (r.alive && r.bz && !flying(r)) {
        // Boosting: the newest stretch of the line runs white hot.
        const v = r.tr[r.tr.length - 1];
        const len = Math.min(4, Math.abs(r.x - (v % GW)) + Math.abs(r.y - Math.floor(v / GW)));
        const bx = r.x - DX[r.d] * len, by = r.y - DY[r.d] * len;
        const x0 = Math.min(bx, r.x), y0 = Math.min(by, r.y);
        g.rect(x0 * CELL + 1, OY + y0 * CELL + 1, (Math.abs(bx - r.x) + 1) * CELL - 2, (Math.abs(by - r.y) + 1) * CELL - 2, '#ffffff');
      }
    }
  }

  // The closing wall.
  if (s.shrink > 0) {
    const k = s.shrink * CELL;
    g.rect(0, OY, W, k, WALL);
    g.rect(0, OY + H - k, W, k, WALL);
    g.rect(0, OY + k, k, H - 2 * k, WALL);
    g.rect(W - k, OY + k, k, H - 2 * k, WALL);
    if (H - 2 * k > 0) {
      g.rect(k - 1, OY + k - 1, W - 2 * k + 2, 1, WALL_EDGE);
      g.rect(k - 1, OY + H - k, W - 2 * k + 2, 1, WALL_EDGE);
      g.rect(k - 1, OY + k, 1, H - 2 * k, WALL_EDGE);
      g.rect(W - k, OY + k, 1, H - 2 * k, WALL_EDGE);
    }
  }

  // Darts.
  for (let i = 0; i < s.riders.length; i++) {
    const r = s.riders[i];
    const swap = i === 0 ? undefined : `p${i}`;
    const hx = r.x * CELL - 2, hy = OY + r.y * CELL - 2;
    if (!r.alive) {
      g.spr('wreck', hx, hy, { swap });
      continue;
    }
    if (s.phase === 0 && ((s.t >> 3) & 1) === 0) g.spr('halo', hx - 4, hy - 4, { swap });
    if (flying(r)) {
      // Mid-leap: dots mark the cells flown over, a ring the spot below the dart.
      for (let k = 1; k <= HOP_AIR - r.air; k++) {
        g.rect((r.x - DX[r.d] * k) * CELL + 1, OY + (r.y - DY[r.d] * k) * CELL + 1, 2, 2, GLOW[i]);
      }
      g.spr('ring', hx, hy, { swap });
      g.spr('dart', hx - DX[r.d], hy - 3 - DY[r.d], { rot: r.d, swap });
    } else g.spr('dart', hx, hy, { rot: r.d, swap });
  }
  for (const f of s.fx) {
    const spr = f.ttl > 12 ? 'burst0' : f.ttl > 6 ? 'burst1' : 'burst2';
    g.spr(spr, f.x * CELL + 2 - 8, OY + f.y * CELL + 2 - 8, { swap: f.c === 0 ? undefined : `p${f.c}` });
  }
  if (warn) g.text('WALLS CLOSING', 128, OY + 6 + s.shrink * CELL, WALL_EDGE, { align: 'center' });

  // HUD: wins as pips, leap star, boost meter.
  g.rect(0, 0, 256, OY, HUD_BG);
  for (let i = 0; i < s.riders.length; i++) {
    const r = s.riders[i];
    const x = i * 64;
    if (i === viewer) g.rect(x, 0, 64, OY - 1, HUD_ME);
    g.text(`P${i + 1}`, x + 3, 2, r.alive ? PLAYER_COLORS[i] : DIM);
    for (let k = 0; k < WINS; k++) g.rect(x + 18 + k * 6, 3, 4, 5, k < s.wins[i] ? PLAYER_COLORS[i] : LINE);
    // The leap, as the B button shows it: lit while there is one left.
    g.spr('btnB', x + 50, 1, r.hop > 0 ? undefined : { swap: 'spent' });
    g.rect(x + 3, 11, 54, 3, LINE);
    const w = Math.floor((r.boost * 54) / BOOST_MAX);
    if (w > 0) g.rect(x + 3, 11, w, 3, r.bz ? '#ffffff' : r.boost >= BOOST_MIN ? '#3ad6c6' : '#e43b44');
  }
  if (s.riders.length < 4) g.text(`ROUND ${s.round}`, 252, 5, DIM, { align: 'right' });
  g.rect(0, OY - 1, 256, 1, LINE);

  // Banners.
  if (s.over) {
    const w = s.winner;
    const n = s.riders.length;
    const h = 44 + n * 10;
    const y = 120 - (h >> 1);
    box(g, 44, y, 168, h, w >= 0 ? PLAYER_COLORS[w] : DIM);
    g.text(w >= 0 ? `P${w + 1} WINS!` : 'NO WINNER', 128, y + 7, w >= 0 ? PLAYER_COLORS[w] : '#ffffff', { align: 'center', scale: 2 });
    g.text('MATCH OVER', 128, y + 26, DIM, { align: 'center' });
    for (let i = 0; i < n; i++) {
      g.text(`P${i + 1}  ★${s.wins[i]}  ${pad(s.scores[i], 4)}`, 128, y + 39 + i * 10, PLAYER_COLORS[i], { align: 'center' });
    }
  } else if (s.phase === 0) {
    // Kept small: this is when players read the arena.
    box(g, 60, 104, 136, 32, LINE);
    g.text(`ROUND ${s.round}`, 67, 108, '#ffffff', { scale: 2 });
    g.text(String(Math.min(3, Math.ceil(s.phaseT / BEAT))), 189, 108, '#3ad6c6', { align: 'right', scale: 2 });
    g.text(plain(lv.name), 128, 126, DIM, { align: 'center' });
    for (let i = 0; i < s.riders.length; i++) {
      const r = s.riders[i];
      const lx = Math.max(12, Math.min(244, r.x * CELL + 2));
      const ly = OY + r.y * CELL + (r.y < 8 ? 12 : -15);
      g.text(i === viewer ? 'YOU' : `P${i + 1}`, lx, ly, PLAYER_COLORS[i], { align: 'center' });
    }
  } else if (s.phase === 2) {
    const w = s.last;
    box(g, 64, 102, 128, 34, w >= 0 ? PLAYER_COLORS[w] : DIM);
    g.text(w >= 0 ? `P${w + 1} WINS` : 'DEAD HEAT', 128, 107, w >= 0 ? PLAYER_COLORS[w] : '#ffffff', { align: 'center', scale: 2 });
    g.text(`ROUND ${s.round}`, 128, 125, DIM, { align: 'center' });
  }
}

/**
 * A pulse more than a melody: stabs on the off-beats over a bass that jumps the octave, the way the
 * darts never stop moving. A minor. Once the walls start to close it runs faster.
 */
const PULSE_TUNE: Tune = {
  bpm: 128,
  key: 'A B C D E F G G#',
  tracks: [
    {
      wave: 'square', env: 'lead', vol: 0.06,
      notes: `
        A4 . . A4 . . C5 . E5 - . D5 . . C5 . |
        A4 . . A4 . . C5 . D5 - - - . . . . |
        F4 . . F4 . . A4 . C5 - . A4 . . C5 . |
        G4 . . G4 . . B4 . D5 - - - . . B4 . |
        E5 . . E5 . . A5 . G5 - . E5 . . D5 . |
        C5 . . C5 . . E5 . A4 - - - . . . . |
        F5 . . F5 . . C5 . A4 - . C5 . . F5 . |
        E5 . . E5 . . G#5 . B5 - - - G#5 - E5 -`,
    },
    {
      wave: 'triangle', env: 'soft', vol: 0.045,
      set: { a: 'A3+C4+E4', f: 'F3+A3+C4', g: 'G3+B3+D4', e: 'E3+G#3+B3' },
      notes: riff('1 - - - - - - - - - - - - - - -', 'a', 'a', 'f', 'g', 'a', 'a', 'f', 'e'),
    },
    {
      wave: 'bass', env: 'bass', vol: 0.16,
      notes: riff('1 . 2 . 1 . 2 . 1 . 2 . 1 . 2 .', 'A2 A3', 'A2 A3', 'F2 F3', 'G2 G3', 'A2 A3', 'A2 A3', 'F2 F3', 'E2 E3'),
    },
  ],
  drums: new Array(8).fill('k . h . s . h . k . h . s . h .').join(' | '),
  drumVol: 0.8,
};

/** Music only: the pulse, and the same pulse faster from the first ring the closing wall takes. */
const lasting = (s: S): Lasting[] => (s.over ? [] : [{ k: 'tune', tune: s.shrink > 0 ? 'tight' : 'pulse', a: 1 }]);

export const neon: GameDef<S> = {
  id: ID,
  name: 'Neon Trails',
  tagline: 'Draw the line. Do not cross it.',
  genre: 'Light-trail arena',
  howTo: ['D-PAD steer (no U-turns)', 'A boost while the meter lasts', 'B leap over a trail, once a round', 'Last dart gliding wins the round. First to 5!'],
  buttons: { a: { does: 'BOOST', icon: 'btnA' }, b: { does: 'LEAP', icon: 'btnB' } },
  // A dart turns on a fresh press, so two directions at once would be two turns.
  ways: 'four',
  minPlayers: 2,
  maxPlayers: 4,
  coop: false,
  view: { w: 256, h: 240 },
  palette: {
    d: '#2a2f4a', e: '#171a2c', w: '#ffffff',
    y: PLAYER_COLORS[0], o: '#a8741a',
    g: PLAYER_COLORS[1], G: '#2e8b3d',
    b: PLAYER_COLORS[2], B: '#2f6fd0',
    p: PLAYER_COLORS[3], P: '#b0305c',
    S: '#a9b4d6', s: '#69759c', m: '#333a5c', T: '#1c2038', t: '#262b47', h: '#e6ecff',
  },
  swaps: {
    p1: { y: PLAYER_COLORS[1], o: '#2e8b3d' },
    p2: { y: PLAYER_COLORS[2], o: '#2f6fd0' },
    p3: { y: PLAYER_COLORS[3], o: '#b0305c' },
    spent: { w: LINE },
  },
  sprites: {
    btnA: buttonArt('boost', 'w'),
    btnB: buttonArt('leap', 'w'),
    dart: DART,
    ring: RING,
    halo: HALO,
    wreck: WRECK,
    floor: FLOOR,
    block: BLOCK,
    burst0: BURST0,
    burst1: BURST1,
    burst2: BURST2,
    pad0: PAD,
    pad1: mapRows(PAD, { y: 'g', o: 'G' }),
    pad2: mapRows(PAD, { y: 'b', o: 'B' }),
    pad3: mapRows(PAD, { y: 'p', o: 'P' }),
    icon: ICON,
  },
  icon: 'icon',
  tiles: [
    { ch: '.', name: 'Open floor', color: '#0b0d18' },
    { ch: '#', name: 'Block', sprite: 'block', hint: 'Solid. Darts cannot leap over it' },
    { ch: '1', name: 'Player 1 start', sprite: 'pad0', hint: 'Exactly one. Faces the arena centre; keep 3 tiles ahead open' },
    { ch: '2', name: 'Player 2 start', sprite: 'pad1', hint: 'Exactly one. Faces the arena centre; keep 3 tiles ahead open' },
    { ch: '3', name: 'Player 3 start', sprite: 'pad2', hint: 'Exactly one. Faces the arena centre; keep 3 tiles ahead open' },
    { ch: '4', name: 'Player 4 start', sprite: 'pad3', hint: 'Exactly one. Faces the arena centre; keep 3 tiles ahead open' },
  ],
  levelSize: { w: TW, h: TH },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { pulse: PULSE_TUNE, tight: { ...PULSE_TUNE, bpm: 146 } },
  status: (s) => ({ over: s.over > 0 && s.overT <= 0, won: s.over > 0 && s.winner >= 0, scores: s.scores, winner: s.winner }),
  bot,
};
