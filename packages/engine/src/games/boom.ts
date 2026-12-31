/**
 * Boom Room — versus bomb arena.
 * Wind-up tin robots drop fuse-bombs to crack crates and clonk each other.
 * Last robot ticking takes the round; first to three rounds takes the match.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, chance, feelFor, sfxFor, sfxForAll, findTiles, flood, level, mapRows, overlap, px, rndInt } from '../core.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'boom';
const TS = 16;
const FW = 15;
const FH = 13;
const N = FW * FH;
const OX = 8;
const OY = 24;
const FIELD_W = FW * TS;
const FIELD_H = FH * TS;

// Grid codes. A burning crate is BURN + ticks left.
const FLOOR = 0, PILLAR = 1, CRATE = 2, SLAB = 3, I_BOMB = 4, I_FIRE = 5, I_SPEED = 6, I_TRIG = 7, BURN = 20;

// Directions: 0 up, 1 right, 2 down, 3 left.
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];
const DIR_BTN = [BTN.UP, BTN.RIGHT, BTN.DOWN, BTN.LEFT];

const FUSE = 150; // 2.5 s
const CHAIN = 4; // a bomb caught in a blast goes off this many ticks later
const BLAST_T = 24; // how long flames (and burning crates) last
const BASE_SPD = 16; // sixteenths of a pixel per tick
const SPD_STEP = 3;
const MAX_SPD = 4;
const MAX_CAP = 5;
const MAX_POW = 7;
const WIN_TARGET = 3;
const MAX_ROUNDS = 12;
const SD_START = 75 * 60; // sudden death begins
const SD_EVERY = 6; // ticks between falling slabs
const INTRO_T = 100;
const GRACE_T = 40;
const RESULT_T = 120;
const OVER_T = 240;
const DEAD_T = 50;

/** Sudden-death order: every tile, spiralling clockwise from the top-left corner to the middle. */
const SPIRAL: number[] = (() => {
  const out: number[] = [];
  let x0 = 0, y0 = 0, x1 = FW - 1, y1 = FH - 1;
  while (x0 <= x1 && y0 <= y1) {
    for (let x = x0; x <= x1; x++) out.push(y0 * FW + x);
    for (let y = y0 + 1; y <= y1; y++) out.push(y * FW + x1);
    if (y1 > y0) for (let x = x1 - 1; x >= x0; x--) out.push(y1 * FW + x);
    if (x1 > x0) for (let y = y1 - 1; y > y0; y--) out.push(y * FW + x0);
    x0++;
    y0++;
    x1--;
    y1--;
  }
  return out;
})();

interface Bot {
  x: number;
  y: number;
  d: number;
  acc: number;
  alive: boolean;
  mv: boolean;
  /** Bombs it can have ticking at once. */
  cap: number;
  /** Blast range in tiles. */
  pow: number;
  /** Speed-ups collected. */
  spd: number;
  /** Carries the remote trigger. */
  trig: boolean;
  /** A/B bits held on the previous tick. */
  prev: number;
  /** Ticks of scrap-heap animation left. */
  dead: number;
}

interface Bomb { x: number; y: number; o: number; f: number; r: number }
/** Flames: centre tile plus arm lengths [up, right, down, left]. */
interface Blast { x: number; y: number; a: number[]; t: number; o: number }
interface Fx { x: number; y: number; t: number }

interface S extends BaseState {
  name: string;
  grid: number[];
  pl: Bot[];
  bombs: Bomb[];
  blasts: Blast[];
  fx: Fx[];
  wins: number[];
  pts: number[];
  round: number;
  /** 0 intro banner, 1 playing, 2 last one standing (grace), 3 round result. */
  phase: number;
  pt: number;
  /** Ticks played this round. */
  rt: number;
  /** Sudden-death slabs dropped so far. */
  sd: number;
  /** Winner of the round just finished, -1 for a draw. */
  rw: number;
  over: number;
  overT: number;
  /** Match winner, -1 for a draw. */
  win: number;
}

// ---------------------------------------------------------------- art

const KEY_WIDE = px(`
  ....ss....ss....
  ....sSssssSs....
  .......SS.......
`);

const KEY_THIN = px(`
  .......ss.......
  .......sS.......
  .......SS.......
`);

const FRONT = px(`
  ...kkkkkkkkkk...
  ..kywyyyyyyyyk..
  ..kyKKKKKKKKyk..
  ..kyKwwKKwwKyk..
  ..kyKwwKKwwKyk..
  ..kyKKKKKKKKyk..
  ..koyyyyyyyyok..
  ...kkkkkkkkkk...
  ..kykyyeeyykyk..
  ..kokyoyyoykok..
  ...kkkkkkkkkk...
`);

const BACK = px(`
  ...kkkkkkkkkk...
  ..kywyyyyyyyyk..
  ..kyyyyyyyyyyk..
  ..kyoyyyyyyoyk..
  ..kyyyyyyyyyyk..
  ..kyyooooooyyk..
  ..koyyyyyyyyok..
  ...kkkkkkkkkk...
  ..kykyyyyyykyk..
  ..kokyySSyykok..
  ...kkkkkkkkkk...
`);

const SIDE = px(`
  ...kkkkkkkkkk...
  ..kywyyyyyyyyk..
  ..kyyyyyKKKKKk..
  ..kyyyyyKKwwKk..
  ..kyyyyyKKwwKk..
  ..kyyyyyKKKKKk..
  ..koyyyyyyyyok..
  ...kkkkkkkkkk...
  ....kyykykyk....
  ....kyykokyk....
  ....kkkkkkkk....
`);

const FEET = [
  px(`
    ....kok..kok....
    ...kkkk..kkkk...
  `),
  px(`
    ....kok..kkk....
    ...kkkk.........
  `),
  px(`
    ....kkk..kok....
    .........kkkk...
  `),
];

const SIDE_FEET = [
  px(`
    .....kok.kok....
    .....kkkkkkkk...
  `),
  px(`
    ....kok...kok...
    ....kkkk..kkkk..
  `),
  px(`
    ......kokok.....
    ......kkkkkk....
  `),
];

/** Three frames of a robot: standing, then the two walking steps (the key on its head turns as it walks). */
function frames(mid: string[], feet: string[][]): string[][] {
  return [
    [...KEY_WIDE, ...mid, ...feet[0]],
    [...KEY_THIN, ...mid, ...feet[1]],
    [...KEY_WIDE, ...mid, ...feet[2]],
  ];
}

const BOT_D = frames(FRONT, FEET);
const BOT_U = frames(BACK, FEET);
const BOT_S = frames(SIDE, SIDE_FEET);

const SCRAP = px(`
  ................
  ................
  ................
  ........s.......
  .......s........
  ........s.......
  .......s........
  ........s...ss..
  .......s...sSSs.
  ...kkkkskk..ss..
  ..kyyyyyyyk.....
  ..kyKkKKkKyk....
  ..kyKKKKKKyk.kk.
  ..koyyyyyyokkok.
  ...kkkkkkkkkkkk.
  ................
`);

const BOMB_A = px(`
  ..........F.....
  .........FWF....
  ..........n.....
  .........n......
  ......kssk......
  ....kkKKKKkk....
  ...kKKKKKKKKk...
  ..kKKsKKKKKKKk..
  ..kKsKKKKKKKKk..
  ..kEEEEEEEEEEk..
  ..kEEEEEEEEEEk..
  ..kKKKKKKKKKKk..
  ..kKKKKKKKKKKk..
  ...kKKKKKKKKk...
  ....kkKKKKkk....
  ......kkkk......
`);

const BOMB_B = px(`
  .........F.F....
  ..........W.....
  .........FnF....
  .........n......
  ......kssk......
  ...kkkKKKKkkk...
  ..kKKKKKKKKKKk..
  .kKKKsKKKKKKKKk.
  .kKKsKKKKKKKKKk.
  .keeeeeeeeeeeek.
  .keeeeeeeeeeeek.
  .kKKKKKKKKKKKKk.
  .kKKKKKKKKKKKKk.
  ..kKKKKKKKKKKk..
  ...kkKKKKKKkk...
  .....kkkkkk.....
`);

const FIRE_H = px(`
  ................
  ..f.....f....f..
  .fff.ff.ff.ffff.
  ffffffffffffffff
  fFFffFFFfFFFffFF
  FFFFFFFFFFFFFFFF
  FWWFWWWWFWWWFFWW
  WWWWWWWWWWWWWWWW
  WWWWWWWWWWWWWWWW
  WFFWWWFWWWWFFWWW
  FFFFFFFFFFFFFFFF
  FFfFFFffFFFfFFff
  ffffffffffffffff
  ff.fff.ff.ffff.f
  .....f....f.....
  ................
`);

const FIRE_E = px(`
  ................
  ..f.............
  .ffff.f.........
  fffffffff.......
  fFFffFFffff.....
  FFFFFFFFffff....
  FWWFWWFFFfff....
  WWWWWWWFFFfff...
  WWWWWWWFFFfff...
  WFFWWWFFFfff....
  FFFFFFFFffff....
  FFfFFFFffff.....
  fffffffff.......
  ff.fff.f........
  ....f...........
  ................
`);

const FIRE_H_THIN = px(`
  ................
  ................
  ................
  ................
  ................
  ...f.....f......
  ffffffffffffffff
  FFFFFFFFFFFFFFFF
  FFFFFFFFFFFFFFFF
  ffffffffffffffff
  ......f.....f...
  ................
  ................
  ................
  ................
  ................
`);

const FIRE_E_THIN = px(`
  ................
  ................
  ................
  ................
  ................
  ...f............
  ffffffffff......
  FFFFFFFFFff.....
  FFFFFFFFFff.....
  ffffffffff......
  ......f.........
  ................
  ................
  ................
  ................
  ................
`);

const HEAT = '.efFW';

/** Centre of a blast: a horizontal band and its own transpose, keeping the hotter pixel. */
function cross(h: string[]): string[] {
  return h.map((row, y) => row.split('').map((c, x) => (HEAT.indexOf(h[x][y]) > HEAT.indexOf(c) ? h[x][y] : c)).join(''));
}

const COOL = { W: 'F', F: 'f', f: 'e' };

const PILLAR_SPR = px(`
  kkkkkkkkkkkkkkkk
  kPPPPPPPPPPPPPqk
  kPppppppppppppqk
  kPpPPppppppPPpqk
  kPpPqppppppPqpqk
  kPppppppppppppqk
  kPpppppPPpppppqk
  kPppppPppqppppqk
  kPppppPppqppppqk
  kPpppppqqpppppqk
  kPppppppppppppqk
  kPpPPppppppPPpqk
  kPpPqppppppPqpqk
  kPppppppppppppqk
  kqqqqqqqqqqqqqqk
  kkkkkkkkkkkkkkkk
`);

const CRATE_SPR = px(`
  kkkkkkkkkkkkkkkk
  kmmmmmmmmmmmmmmk
  kmnnnnnnnnnnnnNk
  kmnNNnnnnnnNNnNk
  kmnNmNnnnnNmNnNk
  kmnnNmNnnNmNnnNk
  kmnnnNmNNmNnnnNk
  kmnnnnNmmNnnnnNk
  kmnnnnNmmNnnnnNk
  kmnnnNmNNmNnnnNk
  kmnnNmNnnNmNnnNk
  kmnNmNnnnnNmNnNk
  kmnNNnnnnnnNNnNk
  kmnnnnnnnnnnnnNk
  kNNNNNNNNNNNNNNk
  kkkkkkkkkkkkkkkk
`);

const MAYBE_SPR = px(`
  kkkkkkkkkkkkkkkk
  kssssssssssssssk
  ksSSSSSSSSSSSSKk
  ksSSSSWWWWSSSSKk
  ksSSSWWSSWWSSSKk
  ksSSSWWSSWWSSSKk
  ksSSSSSSSWWSSSKk
  ksSSSSSSWWSSSSKk
  ksSSSSSWWSSSSSKk
  ksSSSSSWWSSSSSKk
  ksSSSSSSSSSSSSKk
  ksSSSSSWWSSSSSKk
  ksSSSSSWWSSSSSKk
  ksSSSSSSSSSSSSKk
  kKKKKKKKKKKKKKKk
  kkkkkkkkkkkkkkkk
`);

const ASH_SPR = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ......k...k.....
  ...k.kNk.kNk....
  ..kNkNNNkNNNk...
  .kNNNNNNNNNNNk..
  .kNkNNkNNNkNNk..
  .kkkkkkkkkkkkk..
  ................
`);

const SLAB_SPR = px(`
  kkkkkkkkkkkkkkkk
  kssssssssssssssk
  ksSSSSSSSSSSSSKk
  ksFFkkFFkkFFkkKk
  kskFFkkFFkkFFkKk
  kskkFFkkFFkkFFKk
  ksSSSSSSSSSSSSKk
  ksSsSSSSSSSSsSKk
  ksSSSSSSSSSSSSKk
  ksSSSSSSSSSSSSKk
  ksSsSSSSSSSSsSKk
  ksSSSSSSSSSSSSKk
  ksFFkkFFkkFFkkKk
  kskFFkkFFkkFFkKk
  kKKKKKKKKKKKKKKk
  kkkkkkkkkkkkkkkk
`);

/** A power-up token: a 10x10 icon on a coloured plate. */
function plate(fill: string, rim: string, icon: string[]): string[] {
  const rows = ['................', '..kkkkkkkkkkkk..', `.k${rim.repeat(12)}k.`];
  for (const r of icon) rows.push(`.k${rim}${r.split('').map((c) => (c === '.' ? fill : c)).join('')}${fill}k.`);
  rows.push(`.k${fill.repeat(12)}k.`, '..kkkkkkkkkkkk..', '................');
  return rows;
}

const IT_BOMB = plate('b', 'B', px(`
  .......F..
  ......n...
  ...kkkk...
  ..kKKKKk..
  .kKsKKKKk.
  .kKKKKKKk.
  .kKKKKKKk.
  .kKKKKKKk.
  ..kKKKKk..
  ...kkkk...
`));

const IT_FIRE = plate('E', 'e', px(`
  ....f.....
  ....ff....
  ...fFf....
  ...fFFf.f.
  ..fFFFfff.
  ..fFWFFFf.
  .fFFWWFFf.
  .fFWWWWFf.
  ..fFWWFf..
  ...ffff...
`));

const IT_SPEED = plate('g', 'G', px(`
  ......WW..
  .....WF...
  ....WF....
  ...WFF....
  ..WFFFFF..
  ....FFF...
  ....FF....
  ...FF.....
  ..FF......
  ..F.......
`));

const IT_TRIG = plate('p', 'P', px(`
  ..kkkkkk..
  ..kwwwwk..
  ..kkkkkk..
  ....ss....
  ....ss....
  .kkkkkkkk.
  .keeeeeek.
  .keEEEEek.
  .keeeeeek.
  .kkkkkkkk.
`));

const HUD_BOMB = px(`
  ....F..
  ...n...
  .SSSS..
  SsSSSS.
  SSSSSS.
  SSSSSS.
  .SSSS..
`);

const HUD_FIRE = px(`
  ..f....
  ..ff...
  .fFf.f.
  .fFFff.
  fFWFFf.
  fFWWFf.
  .ffff..
`);

const HUD_BOLT = px(`
  ....FF.
  ...FF..
  ..FF...
  .FFFFF.
  ...FF..
  ..FF...
  .FF....
`);

const HUD_TRIG = px(`
  .sssss.
  ...s...
  ...s...
  .eeeee.
  .eEEEe.
  .eeeee.
  .......
`);

// ---------------------------------------------------------------- levels

const LEVELS: LevelData[] = [
  level(ID, 'Tin Yard', [
    '1..?????????..3',
    '.#?#?#?#?#?#?#.',
    '.?????????????.',
    '?#?#?#?#?#?#?#?',
    '?????.....?????',
    '?#?#?.#.#.?#?#?',
    '?????..c..?????',
    '?#?#?.#.#.?#?#?',
    '?????.....?????',
    '?#?#?#?#?#?#?#?',
    '.?????????????.',
    '.#?#?#?#?#?#?#.',
    '4..?????????..2',
  ], { difficulty: 1, fill: 62 }),
  level(ID, 'Crossroads', [
    '1..??c?.?c??..3',
    '.##?#??.??#?##.',
    '.?????#.#?????.',
    '?#?##??.??##?#?',
    '???????.???????',
    'c?#??#?.?#??#?c',
    '...............',
    'c?#??#?.?#??#?c',
    '???????.???????',
    '?#?##??.??##?#?',
    '.?????#.#?????.',
    '.##?#??.??#?##.',
    '4..??c?.?c??..2',
  ], { difficulty: 2, fill: 66 }),
  level(ID, 'Ring Road', [
    '1..?????????..3',
    '.###?##?##?###.',
    '.#???????????#.',
    '?#?###?#?###?#?',
    '???#???????#???',
    '?#?#?##?##?#?#?',
    '?#????.c.????#?',
    '?#?#?##?##?#?#?',
    '???#???????#???',
    '?#?###?#?###?#?',
    '.#???????????#.',
    '.###?##?##?###.',
    '4..?????????..2',
  ], { difficulty: 3, fill: 60 }),
  level(ID, 'Sawmill', [
    '1..?????????..3',
    '.#???#???#???#.',
    '.?#???#?#???#?.',
    '???#???#???#???',
    '?#??#?????#??#?',
    '??#??#?.?#??#??',
    '???#?..c..?#???',
    '??#??#?.?#??#??',
    '?#??#?????#??#?',
    '???#???#???#???',
    '.?#???#?#???#?.',
    '.#???#???#???#.',
    '4..?????????..2',
  ], { difficulty: 3, fill: 70 }),
  level(ID, 'Pinwheel', [
    '1..?????????..3',
    '.??????####???.',
    '.???#??#???#??.',
    '??#????c???????',
    '??#??#?#???#???',
    '??#????.???????',
    '??#c##...##c#??',
    '???????.????#??',
    '???#???#?#??#??',
    '???????c????#??',
    '.??#???#??#???.',
    '.???####??????.',
    '4..?????????..2',
  ], { difficulty: 4, fill: 72 }),
  level(ID, 'Block Party', [
    '1..?????????..3',
    '.##?##???##?##.',
    '.##?##?c?##?##.',
    '???????????????',
    '?##?##???##?##?',
    '?##?##?.?##?##?',
    '??c???...???c??',
    '?##?##?.?##?##?',
    '?##?##???##?##?',
    '???????????????',
    '.##?##?c?##?##.',
    '.##?##???##?##.',
    '4..?????????..2',
  ], { difficulty: 5, fill: 80 }),
];

/** Is there an L of open floor at a start, so a robot can duck round a corner from its first bomb? */
function pocket(lv: LevelData, p: { x: number; y: number }): boolean {
  const open = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= lv.w || y >= lv.h) return false;
    const c = lv.tiles[y][x];
    return c === '.' || (c >= '1' && c <= '4');
  };
  for (let d = 0; d < 4; d++) {
    const ax = p.x + DX[d], ay = p.y + DY[d];
    if (!open(ax, ay)) continue;
    for (const e of [(d + 1) & 3, (d + 3) & 3]) {
      // The start is the corner of the L, or its far end.
      if (open(p.x + DX[e], p.y + DY[e]) || open(ax + DX[e], ay + DY[e])) return true;
    }
  }
  return false;
}

function validate(lv: LevelData): string[] {
  const errs: string[] = [];
  const starts: { x: number; y: number }[] = [];
  for (const ch of ['1', '2', '3', '4']) {
    const f = findTiles(lv, ch);
    if (f.length !== 1) errs.push(`Place exactly one start for player ${ch}`);
    else starts.push(f[0]);
  }
  if (errs.length) return errs;
  starts.forEach((p, i) => {
    if (!pocket(lv, p)) errs.push(`Start ${i + 1} needs an L-shaped pocket of clear floor to dodge its first bomb`);
  });
  const seen = flood(lv, [starts[0]], (c) => c !== '#');
  if (starts.some((p) => !seen[p.y * lv.w + p.x])) errs.push('All four starts must be connected (pillars block, crates do not)');
  return errs;
}

function generate(seed: number, difficulty = 2): LevelData {
  const r = { rng: seed | 0 };
  const d = Math.max(1, Math.min(5, Math.round(difficulty) || 1));
  const name = `Room ${(seed >>> 0) % 1000}`;
  for (let attempt = 0; attempt < 40; attempt++) {
    // Build the top-left quarter, then mirror it so every corner is equally fair.
    const style = rndInt(r, 4);
    const q: string[][] = [];
    for (let y = 0; y < 7; y++) {
      const row: string[] = [];
      for (let x = 0; x < 8; x++) {
        const v = rndInt(r, 100);
        let pillar: boolean;
        if (style === 0) pillar = (x & 1) === 1 && (y & 1) === 1 && v < 88; // lattice with a few gaps
        else if (style === 1) pillar = (y & 1) === 1 && x % 3 !== 0 && v < 68 + d * 3; // short bars
        else if (style === 2) pillar = x % 3 !== 0 && y % 3 !== 0 && v < 84; // chunky blocks
        else pillar = v < 11 + d * 2; // scattered posts
        const w = rndInt(r, 100);
        row.push(pillar ? '#' : w < 8 ? 'c' : w < 24 - d * 3 ? '.' : '?');
      }
      q.push(row);
    }
    q[6][7] = '.';
    q[0][0] = q[0][1] = q[0][2] = q[1][0] = q[2][0] = '.';
    const tiles: string[] = [];
    for (let y = 0; y < FH; y++) {
      let row = '';
      for (let x = 0; x < FW; x++) row += q[y < 7 ? y : FH - 1 - y][x < 8 ? x : FW - 1 - x];
      tiles.push(row);
    }
    tiles[0] = '1' + tiles[0].slice(1, FW - 1) + '3';
    tiles[FH - 1] = '4' + tiles[FH - 1].slice(1, FW - 1) + '2';
    const lv = level(ID, name, tiles, { difficulty: d, fill: 55 + d * 7 });
    if (validate(lv).length === 0) return lv;
  }
  return { ...LEVELS[(seed >>> 0) % LEVELS.length], name };
}

// ---------------------------------------------------------------- rules

function prop(lv: LevelData, key: string, def: number, lo: number, hi: number): number {
  const v = Math.floor(Number(lv.props?.[key] ?? def));
  return v >= lo && v <= hi ? v : def;
}

function newBot(x: number, y: number): Bot {
  return { x, y, d: 2, acc: 0, alive: true, mv: false, cap: 2, pow: 2, spd: 0, trig: false, prev: 0, dead: 0 };
}

function startRound(s: S, lv: LevelData): void {
  s.round++;
  const fill = prop(lv, 'fill', 70, 0, 100);
  s.grid = [];
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const ch = lv.tiles[y]?.[x] ?? '.';
      s.grid.push(ch === '#' ? PILLAR : ch === 'c' ? CRATE : ch === '?' && chance(s, fill, 100) ? CRATE : FLOOR);
    }
  }
  // Corners rotate between rounds so nobody keeps the same seat.
  const corners = [[0, 0], [FW - 1, FH - 1], [FW - 1, 0], [0, FH - 1]];
  for (let i = 0; i < s.pl.length; i++) {
    const k = (i ^ (s.round - 1)) & 3;
    const f = findTiles(lv, String(k + 1))[0];
    const tx = f ? f.x : corners[k][0];
    const ty = f ? f.y : corners[k][1];
    s.pl[i] = newBot(tx * TS, ty * TS);
    s.grid[ty * FW + tx] = FLOOR;
  }
  s.bombs = [];
  s.blasts = [];
  s.fx = [];
  s.phase = 0;
  s.pt = INTRO_T;
  s.rt = 0;
  s.sd = 0;
  s.rw = -1;
}

function init(o: { level: LevelData; players: number; seed: number }): S {
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    name: o.level.name.toUpperCase().replace(/[^A-Z0-9 .,!?'-]/g, ' ').slice(0, 18),
    grid: [], pl: [], bombs: [], blasts: [], fx: [],
    wins: new Array(o.players).fill(0),
    pts: new Array(o.players).fill(0),
    round: 0, phase: 0, pt: 0, rt: 0, sd: 0, rw: -1,
    over: 0, overT: 0, win: -1,
  };
  for (let i = 0; i < o.players; i++) s.pl.push(newBot(0, 0));
  startRound(s, o.level);
  return s;
}

function solid(c: number): boolean {
  return c === PILLAR || c === CRATE || c === SLAB || c >= BURN;
}

function bombAt(s: S, tx: number, ty: number): number {
  for (let i = 0; i < s.bombs.length; i++) if (s.bombs[i].x === tx && s.bombs[i].y === ty) return i;
  return -1;
}

/** Owner of a flame on this tile, or -1 when nothing is burning there. */
function fireAt(s: S, tx: number, ty: number): number {
  for (const f of s.blasts) {
    if (tx === f.x ? ty >= f.y - f.a[0] && ty <= f.y + f.a[2] : ty === f.y && tx >= f.x - f.a[3] && tx <= f.x + f.a[1]) return f.o;
  }
  return -1;
}

/** Can robot `p` not walk onto this tile? */
function shut(s: S, p: Bot, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= FW || ty >= FH) return true;
  if (solid(s.grid[ty * FW + tx])) return true;
  if (bombAt(s, tx, ty) < 0) return false;
  // A bomb only blocks once you have stepped off it.
  return !overlap(p.x, p.y, TS, TS, tx * TS, ty * TS, TS, TS);
}

/**
 * Move one pixel in direction `d`. A robot is always lined up with the grid on
 * at least one axis; when it is between two lanes it slides along towards an
 * open one, so corners can be taken early or late. `slide` limits that slide to
 * one direction (used for diagonal input), or -1 for either.
 */
function nudge(s: S, p: Bot, d: number, slide: number): boolean {
  const horiz = (d & 1) === 1;
  const along = horiz ? p.x : p.y;
  const perp = horiz ? p.y : p.x;
  const off = perp & 15;
  if (off === 0) {
    if ((along & 15) === 0 && shut(s, p, (p.x >> 4) + DX[d], (p.y >> 4) + DY[d])) return false;
    p.x += DX[d];
    p.y += DY[d];
    p.d = d;
    return true;
  }
  if ((along & 15) !== 0) return false;
  const lane = perp >> 4;
  const ahead = (along >> 4) + (horiz ? DX[d] : DY[d]);
  const open0 = horiz ? !shut(s, p, ahead, lane) : !shut(s, p, lane, ahead);
  const open1 = horiz ? !shut(s, p, ahead, lane + 1) : !shut(s, p, lane + 1, ahead);
  let dir = 0;
  if (slide >= 0) {
    const want = slide === 0 || slide === 3 ? -1 : 1;
    if (want < 0 ? open0 : open1) dir = want;
  } else {
    const near = off < 8 ? -1 : 1;
    if (near < 0 ? open0 : open1) dir = near;
    else if (near < 0 ? open1 : open0) dir = -near;
  }
  if (dir === 0) return false;
  if (horiz) p.y += dir;
  else p.x += dir;
  p.d = horiz ? (dir < 0 ? 0 : 2) : dir < 0 ? 3 : 1;
  return true;
}

function speedOf(p: Bot): number {
  return BASE_SPD + p.spd * SPD_STEP;
}

function movePlayer(s: S, p: Bot, inp: number): void {
  const h = inp & BTN.LEFT ? 3 : inp & BTN.RIGHT ? 1 : -1;
  const v = inp & BTN.UP ? 0 : inp & BTN.DOWN ? 2 : -1;
  if (h < 0 && v < 0) {
    p.acc = 0;
    return;
  }
  p.acc += speedOf(p);
  while (p.acc >= 16) {
    p.acc -= 16;
    let ok: boolean;
    if (h >= 0 && v >= 0) {
      // Diagonal: try the turn first, so holding a corner direction early takes the next opening.
      const a = p.d & 1 ? v : h;
      const b = p.d & 1 ? h : v;
      ok = nudge(s, p, a, b) || nudge(s, p, b, a);
    } else ok = nudge(s, p, h >= 0 ? h : v, -1);
    if (!ok) {
      p.acc = 0;
      break;
    }
    p.mv = true;
  }
}

function kill(s: S, i: number, by: number): void {
  const p = s.pl[i];
  if (!p.alive) return;
  p.alive = false;
  p.mv = false;
  p.dead = DEAD_T;
  sfxFor(s, i, 'die');
  if (by >= 0 && by !== i && by < s.pts.length) s.pts[by] += 5;
}

function dropBomb(s: S, i: number): void {
  const p = s.pl[i];
  let out = 0;
  for (const b of s.bombs) if (b.o === i) out++;
  if (out >= p.cap) return;
  const tx = (p.x + 8) >> 4, ty = (p.y + 8) >> 4;
  if (solid(s.grid[ty * FW + tx]) || bombAt(s, tx, ty) >= 0) return;
  s.bombs.push({ x: tx, y: ty, o: i, f: FUSE, r: p.pow });
  s.sfx.push('tick');
}

function explode(s: S, b: Bomb): void {
  const a = [0, 0, 0, 0];
  for (let d = 0; d < 4; d++) {
    for (let k = 1; k <= b.r; k++) {
      const tx = b.x + DX[d] * k, ty = b.y + DY[d] * k;
      if (tx < 0 || ty < 0 || tx >= FW || ty >= FH) break;
      const i = ty * FW + tx;
      const c = s.grid[i];
      if (c === PILLAR || c === SLAB || c >= BURN) break;
      if (c === CRATE) {
        s.grid[i] = BURN + BLAST_T;
        break;
      }
      if (c !== FLOOR) s.grid[i] = FLOOR; // power-ups left lying about burn up
      a[d] = k;
    }
  }
  s.blasts.push({ x: b.x, y: b.y, a, t: BLAST_T, o: b.o });
  if (!s.sfx.includes('boom')) s.sfx.push('boom');
  // Several bombs going off at once make one sound, and each is felt by whoever laid it.
  feelFor(s, b.o, 'boom');
}

/** A sudden-death slab lands on tile `i`. */
function dropSlab(s: S, i: number): void {
  const tx = i % FW, ty = (i - tx) / FW;
  s.grid[i] = SLAB;
  if (bombAt(s, tx, ty) >= 0) s.bombs = s.bombs.filter((b) => b.x !== tx || b.y !== ty);
  for (let k = 0; k < s.pl.length; k++) {
    const p = s.pl[k];
    if (!p.alive || !overlap(p.x, p.y, TS, TS, tx * TS, ty * TS, TS, TS)) continue;
    if (overlap(p.x + 4, p.y + 4, 8, 8, tx * TS, ty * TS, TS, TS)) kill(s, k, -1);
    else if (p.x & 15) p.x = p.x >> 4 === tx ? (tx + 1) * TS : (p.x >> 4) * TS; // clipped: shove it clear
    else if (p.y & 15) p.y = p.y >> 4 === ty ? (ty + 1) * TS : (p.y >> 4) * TS;
  }
  if (s.sd % 3 === 0) s.sfx.push('tink');
}

/** What a burnt crate leaves behind. */
function loot(s: S, lv: LevelData): number {
  if (!chance(s, prop(lv, 'items', 36, 0, 100), 100)) return FLOOR;
  const r = rndInt(s, 16);
  return r < 6 ? I_BOMB : r < 12 ? I_FIRE : r < 15 ? I_SPEED : I_TRIG;
}

/** Things that keep animating whatever the phase: flames, burning crates, scrap heaps, sparkles. */
function fade(s: S, lv: LevelData): void {
  if (s.blasts.length) {
    let gone = false;
    for (const f of s.blasts) if (--f.t <= 0) gone = true;
    if (gone) s.blasts = s.blasts.filter((f) => f.t > 0);
  }
  for (let i = 0; i < N; i++) {
    const c = s.grid[i];
    if (c > BURN) s.grid[i] = c - 1 > BURN ? c - 1 : loot(s, lv);
  }
  for (const p of s.pl) if (p.dead > 0) p.dead--;
  if (s.fx.length) {
    for (const f of s.fx) f.t--;
    s.fx = s.fx.filter((f) => f.t > 0);
  }
}

function endRound(s: S): void {
  let w = -1, n = 0;
  for (let i = 0; i < s.pl.length; i++) {
    if (s.pl[i].alive) {
      w = i;
      n++;
    }
  }
  if (n !== 1) w = -1;
  s.rw = w;
  s.phase = 3;
  s.pt = RESULT_T;
  if (w >= 0) s.wins[w]++;
  s.sfx.push(w >= 0 ? 'win' : 'lose');
  if (w >= 0 && s.wins[w] >= WIN_TARGET) {
    s.over = 1;
    s.win = w;
  } else if (s.round >= MAX_ROUNDS) {
    // Too many draws: whoever is clearly ahead takes it.
    let best = 0, tie = false;
    for (let i = 1; i < s.wins.length; i++) {
      if (s.wins[i] > s.wins[best]) {
        best = i;
        tie = false;
      } else if (s.wins[i] === s.wins[best]) tie = true;
    }
    s.over = 1;
    s.win = tie ? -1 : best;
  }
  if (s.over) s.overT = OVER_T;
}

function step(s: S, inputs: number[], lv: LevelData): void {
  fade(s, lv);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }
  if (s.phase === 0 || s.phase === 3) {
    for (let i = 0; i < s.pl.length; i++) s.pl[i].prev = (inputs[i] | 0) & (BTN.A | BTN.B);
    s.pt--;
    if (s.phase === 0) {
      if (s.pt === 60 || s.pt === 30) s.sfx.push('blip');
      if (s.pt <= 0) {
        s.phase = 1;
        s.sfx.push('start');
      }
    } else if (s.pt <= 0) startRound(s, lv);
    return;
  }
  s.rt++;

  // Robots
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    const inp = inputs[i] | 0;
    p.mv = false;
    if (!p.alive) continue;
    movePlayer(s, p, inp);
    if (inp & BTN.A && !(p.prev & BTN.A)) dropBomb(s, i);
    if (inp & BTN.B && !(p.prev & BTN.B) && p.trig) {
      // Remote trigger: set off your oldest bomb right now.
      for (const b of s.bombs) {
        if (b.o === i) {
          b.f = 1;
          s.sfx.push('zap');
          break;
        }
      }
    }
    p.prev = inp & (BTN.A | BTN.B);
  }

  // Bombs
  for (const b of s.bombs) b.f--;
  for (let i = 0; i < s.bombs.length; ) {
    if (s.bombs[i].f <= 0) explode(s, s.bombs.splice(i, 1)[0]);
    else i++;
  }
  for (const b of s.bombs) if (b.f > CHAIN && fireAt(s, b.x, b.y) >= 0) b.f = CHAIN;

  // Sudden death: slabs close in from the outside.
  if (s.rt === SD_START) sfxForAll(s, 'hurt');
  if (s.rt >= SD_START && s.sd < N && (s.rt - SD_START) % SD_EVERY === 0) dropSlab(s, SPIRAL[s.sd++]);

  // Power-ups and flames
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    if (!p.alive) continue;
    const x0 = (p.x + 4) >> 4, x1 = (p.x + 11) >> 4, y0 = (p.y + 4) >> 4, y1 = (p.y + 11) >> 4;
    let burnt = -1;
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const j = ty * FW + tx;
        const c = s.grid[j];
        if (c >= I_BOMB && c <= I_TRIG) {
          s.grid[j] = FLOOR;
          if (c === I_BOMB) p.cap = Math.min(MAX_CAP, p.cap + 1);
          else if (c === I_FIRE) p.pow = Math.min(MAX_POW, p.pow + 1);
          else if (c === I_SPEED) p.spd = Math.min(MAX_SPD, p.spd + 1);
          else p.trig = true;
          s.pts[i] += 1;
          s.fx.push({ x: tx * TS, y: ty * TS, t: 12 });
          sfxFor(s, i, 'power');
        }
        const o = fireAt(s, tx, ty);
        if (o >= 0) burnt = o;
      }
    }
    if (burnt >= 0) kill(s, i, burnt);
  }

  // Outcome: once one robot (or none) is left, wait a moment in case it is caught too.
  let alive = 0;
  for (const p of s.pl) if (p.alive) alive++;
  if (s.phase === 1 && alive <= 1) {
    s.phase = 2;
    s.pt = GRACE_T;
  }
  if (s.phase === 2 && (--s.pt <= 0 || alive === 0)) endRound(s);
}

function scoreOf(s: S, i: number): number {
  return s.wins[i] * 100 + Math.min(99, s.pts[i]);
}

// ---------------------------------------------------------------- computer player

const INF = 30000;
/** Spare ticks the computer player wants when it runs from a blast. */
const BOT_M = 5;
/** How soon it assumes a rival's remote-triggered bomb could go off. */
const TRIG_GUESS = 12;
/** How far ahead (ticks) it watches the sudden-death slabs. */
const SD_LOOK = 150;

interface Danger {
  /** Per tile: ticks until it first becomes deadly (INF: never). */
  ds: number[];
  /** Per tile: ticks until it is safe again. */
  de: number[];
  /** Per tile: ticks until a crate there has burnt away (INF: nobody is burning it). */
  cg: number[];
}

interface Scan {
  /** Pixels to walk to stand squarely on each tile, -1 when out of reach. */
  dist: number[];
  /** First direction to take from the start to get there. */
  first: number[];
  /** Reached tiles, nearest first. */
  order: number[];
}

/**
 * When and where the arena will burn: flames already out, every bomb's blast
 * (chain reactions included) and the next sudden-death slabs. `extra` adds a
 * bomb that has not been dropped yet; `force` pretends bomb number `force`
 * goes off this tick; `wary` assumes rivals holding a remote trigger will use it.
 */
function dangers(s: S, me: number, extra: Bomb | null, force: number, wary: boolean): Danger {
  const ds = new Array<number>(N).fill(INF);
  const de = new Array<number>(N).fill(-1);
  const cg = new Array<number>(N).fill(INF);
  const mark = (i: number, a: number, b: number) => {
    if (a < ds[i]) ds[i] = a;
    if (b > de[i]) de[i] = b;
  };
  for (const f of s.blasts) {
    mark(f.y * FW + f.x, 0, f.t);
    for (let d = 0; d < 4; d++) for (let k = 1; k <= f.a[d]; k++) mark((f.y + DY[d] * k) * FW + f.x + DX[d] * k, 0, f.t);
  }
  const bs = extra ? [...s.bombs, extra] : s.bombs;
  const n = bs.length;
  const tm: number[] = [];
  for (let j = 0; j < n; j++) {
    const b = bs[j];
    let f = b.f - 1;
    const ow = s.pl[b.o];
    if (wary && b.o !== me && ow && ow.alive && ow.trig && f > TRIG_GUESS) f = TRIG_GUESS;
    if (j === force) f = 0;
    tm.push(f);
  }
  const done = new Array<boolean>(n).fill(false);
  for (let it = 0; it < n; it++) {
    // Soonest bomb first, so a chain only ever pulls later bombs forward.
    let a = -1;
    for (let j = 0; j < n; j++) if (!done[j] && (a < 0 || tm[j] < tm[a])) a = j;
    done[a] = true;
    const b = bs[a];
    const t0 = tm[a], t1 = t0 + BLAST_T;
    mark(b.y * FW + b.x, t0, t1);
    for (let d = 0; d < 4; d++) {
      for (let k = 1; k <= b.r; k++) {
        const tx = b.x + DX[d] * k, ty = b.y + DY[d] * k;
        if (tx < 0 || ty < 0 || tx >= FW || ty >= FH) break;
        const i = ty * FW + tx;
        const c = s.grid[i];
        if (c === PILLAR || c === SLAB) break;
        if (c >= BURN) {
          if (c - BURN >= t0) break; // still burning when this blast arrives
        } else if (c === CRATE && cg[i] > t0) {
          if (t1 < cg[i]) cg[i] = t1;
          break;
        }
        mark(i, t0, t1);
        for (let j = 0; j < n; j++) if (!done[j] && bs[j].x === tx && bs[j].y === ty && tm[j] > t0 + CHAIN) tm[j] = t0 + CHAIN;
      }
    }
  }
  if (s.rt + SD_LOOK >= SD_START) {
    for (let k = s.sd; k < N; k++) {
      const tk = SD_START + k * SD_EVERY - s.rt;
      if (tk > SD_LOOK) break;
      mark(SPIRAL[k], tk > 4 ? tk - 4 : 0, INF);
    }
  }
  return { ds, de, cg };
}

/** Pixels from where a robot stands to the tile next door in each direction. */
function leads(p: Bot, cx: number, cy: number): number[] {
  const ox = p.x - cx * TS, oy = p.y - cy * TS;
  const ax = ox < 0 ? -ox : ox, ay = oy < 0 ? -oy : oy;
  return [TS + oy + ax, TS - ox + ay, TS - oy + ax, TS + ox + ay];
}

const SQUARE = [TS, TS, TS, TS];

/** Ticks to walk `d` pixels, rounded up. */
function walk(d: number, spd: number): number {
  return d <= 0 ? 0 : Math.floor((d * 16 + spd - 1) / spd);
}

/** Earliest tick a robot `d` pixels from a tile could start touching it. */
function touch(d: number, spd: number): number {
  return d <= 11 ? 0 : Math.floor(((d - 11) * 16) / spd);
}

/**
 * Breadth-first walk over the tiles a robot can reach.
 * mode 0: only through tiles that are calm by the time it gets there.
 * mode 1: also through tiles it can clear before they blow, with `slack` ticks to spare.
 * mode 2: through anything that is not actually on fire (last resort).
 */
function scan(wall: boolean[], dg: Danger, start: number, lead: number[], spd: number, mode: number, slack = 0): Scan {
  const dist = new Array<number>(N).fill(-1);
  const first = new Array<number>(N).fill(-1);
  const order = [start];
  dist[start] = 0;
  for (let h = 0; h < order.length; h++) {
    const cur = order[h];
    const x = cur % FW, y = (cur - x) / FW;
    for (let d = 0; d < 4; d++) {
      const nx = x + DX[d], ny = y + DY[d];
      if (nx < 0 || ny < 0 || nx >= FW || ny >= FH) continue;
      const i = ny * FW + nx;
      if (dist[i] >= 0 || wall[i]) continue;
      const far = cur === start ? lead[d] : dist[cur] + TS;
      if (mode === 1 && cur === start && dg.ds[start] <= walk(far - 4, spd) + BOT_M + slack) continue;
      const enter = touch(far, spd);
      if (dg.ds[i] < INF && dg.de[i] >= enter) {
        if (mode === 0) continue;
        if (mode === 1 && dg.ds[i] <= walk(far + 12, spd) + BOT_M + slack) continue;
        if (mode === 2 && dg.ds[i] <= enter) continue;
      }
      dist[i] = far;
      first[i] = cur === start ? d : first[cur];
      order.push(i);
    }
  }
  return { dist, first, order };
}

/** Nearest reached tile where a robot could stop and stay out of every blast, or -1. */
function refuge(sc: Scan, dg: Danger, spd: number): number {
  for (const i of sc.order) if (dg.ds[i] >= INF || dg.de[i] < touch(sc.dist[i], spd)) return i;
  return -1;
}

function centre(p: Bot): number {
  return ((p.y + 8) >> 4) * FW + ((p.x + 8) >> 4);
}

/** Button that walks a robot squarely onto the tile it is mostly on. */
function settle(p: Bot, cx: number, cy: number): number {
  const ox = cx * TS - p.x, oy = cy * TS - p.y;
  return ox > 0 ? BTN.RIGHT : ox < 0 ? BTN.LEFT : oy > 0 ? BTN.DOWN : oy < 0 ? BTN.UP : 0;
}

function ring(i: number): number {
  const x = i % FW, y = (i - x) / FW;
  return Math.min(x, y, FW - 1 - x, FH - 1 - y);
}

/** Tiles between `a` and the nearest of `foes`, counted along the grid. */
function gap(a: number, foes: number[]): number {
  const ax = a % FW, ay = (a - ax) / FW;
  let best = 99;
  for (const f of foes) {
    const fx = f % FW;
    const d = Math.abs(fx - ax) + Math.abs((f - fx) / FW - ay);
    if (d < best) best = d;
  }
  return best;
}

/** How much a bomb on tile `at` is worth: crates cracked and rivals caught in its lanes. */
function blastValue(s: S, cg: number[], foes: number[], at: number, r: number): number {
  const bx = at % FW, by = (at - bx) / FW;
  let v = 0;
  for (const f of foes) if (f === at) v += 6;
  for (let d = 0; d < 4; d++) {
    for (let k = 1; k <= r; k++) {
      const tx = bx + DX[d] * k, ty = by + DY[d] * k;
      if (tx < 0 || ty < 0 || tx >= FW || ty >= FH) break;
      const i = ty * FW + tx;
      const c = s.grid[i];
      if (c === PILLAR || c === SLAB || c >= BURN) break;
      if (c === CRATE) {
        if (cg[i] >= INF) v += 3; // not already about to burn
        break;
      }
      if (c !== FLOOR) v -= 2; // would torch a power-up
      for (const f of foes) if (f === i) v += k < 3 ? 6 : k === 3 ? 4 : 3;
    }
  }
  return v;
}

/** Could robot `slot` drop a bomb on tile `at` and still get away? Returns the danger map with that bomb in it. */
function escapable(s: S, slot: number, wall: boolean[], at: number, lead: number[]): Danger | null {
  const p = s.pl[slot];
  const x = at % FW;
  const dg = dangers(s, slot, { x, y: (at - x) / FW, o: slot, f: FUSE, r: p.pow }, -1, true);
  return refuge(scan(wall, dg, at, lead, speedOf(p), 1), dg, speedOf(p)) >= 0 ? dg : null;
}

function bot(s: S, slot: number): number {
  const p = s.pl[slot];
  if (!p || !p.alive || s.over || (s.phase !== 1 && s.phase !== 2)) return 0;
  const cx = (p.x + 8) >> 4, cy = (p.y + 8) >> 4;
  const here = cy * FW + cx;
  const spd = speedOf(p);
  const lead = leads(p, cx, cy);
  const wall = new Array<boolean>(N);
  for (let i = 0; i < N; i++) wall[i] = solid(s.grid[i]);
  for (const b of s.bombs) wall[b.y * FW + b.x] = true;
  const dg = dangers(s, slot, null, -1, true);
  const foes: number[] = [];
  for (let k = 0; k < s.pl.length; k++) if (k !== slot && s.pl[k].alive) foes.push(centre(s.pl[k]));
  let mine = 0, oldest = -1;
  for (let j = 0; j < s.bombs.length; j++) {
    if (s.bombs[j].o !== slot) continue;
    if (oldest < 0) oldest = j;
    mine++;
  }
  const spare = p.cap - mine;
  const canDrop = spare > 0 && !(p.prev & BTN.A) && !wall[here];
  let out = 0;

  // Remote trigger: fire the oldest bomb once we are clear of it and it would catch a rival or crack a crate.
  if (p.trig && oldest >= 0 && !(p.prev & BTN.B)) {
    const b = s.bombs[oldest];
    const age = FUSE - b.f;
    if (age >= 16) {
      const dz = dangers(s, slot, null, oldest, true);
      const t0 = (p.y >> 4) * FW + (p.x >> 4), t1 = ((p.y + 15) >> 4) * FW + ((p.x + 15) >> 4);
      if (dz.ds[t0] > 40 && dz.ds[t1] > 40) {
        const soon = 3 * CHAIN + 1;
        let hit = false, crates = false;
        for (const f of foes) if (dz.ds[f] <= soon) hit = true;
        for (let i = 0; i < N && !crates; i++) if (dz.cg[i] <= soon + BLAST_T) crates = true;
        if (hit || (age >= 24 && (crates || gap(b.y * FW + b.x, foes) > 5))) out |= BTN.B;
      }
    }
  }

  // A rival with nowhere to run: drop one on the spot.
  if (canDrop && gap(here, foes) <= 6) {
    const d2 = escapable(s, slot, wall, here, lead);
    if (d2) {
      const w2 = wall.slice();
      w2[here] = true;
      for (let k = 0; k < s.pl.length; k++) {
        const q = s.pl[k];
        if (k === slot || !q.alive) continue;
        const f = centre(q);
        if (d2.ds[f] >= INF) continue;
        const fx = f % FW, fy = (f - fx) / FW;
        if (refuge(scan(w2, d2, f, leads(q, fx, fy), speedOf(q), 1), d2, speedOf(q)) < 0) return out | BTN.A;
      }
    }
  }

  // Everywhere we can get to without being caught in a blast (crossing a lane is fine if there is time).
  const calmHere = dg.ds[here] >= INF;
  let sc = scan(wall, dg, here, lead, spd, 1, calmHere ? 6 : 0);
  const calm = (i: number) => dg.ds[i] >= INF || dg.de[i] < touch(sc.dist[i], spd);

  // Weigh up things to do: power-ups, good spots for a bomb, the middle once slabs are falling, or just cover.
  const hurry = s.rt > SD_START - 240;
  const cand: { i: number; v: number; bomb: boolean }[] = [];
  for (const i of sc.order) {
    const steps = sc.dist[i] >> 3;
    const c = s.grid[i];
    const ok = calm(i);
    if (ok) {
      let v = i === here ? 0 : calmHere ? -INF : -steps;
      if (c >= I_BOMB && c <= I_TRIG) v = 26 - steps;
      if (hurry && i !== here && ring(i) > ring(here)) v = Math.max(v, 8 + 5 * ring(i) - steps);
      if (v > -INF) cand.push({ i, v, bomb: false });
    }
    if (spare > 0 && (ok || i === here) && !wall[i]) {
      const g = gap(i, foes);
      let bv = blastValue(s, dg.cg, foes, i, p.pow);
      if (bv <= 0 && g <= 4) bv = 2; // crowd a rival
      if (bv > 0) cand.push({ i, v: 5 + bv - steps - (g >> 2), bomb: true });
    }
  }
  cand.sort((a, b) => b.v - a.v || a.i - b.i || (a.bomb ? 1 : 0) - (b.bomb ? 1 : 0));
  let checks = 0;
  for (const c of cand) {
    if (c.bomb) {
      if ((c.i === here && !canDrop) || checks++ >= 6) continue;
      if (!escapable(s, slot, wall, c.i, c.i === here ? lead : SQUARE)) continue;
      return out | (c.i === here ? BTN.A : DIR_BTN[sc.first[c.i]]);
    }
    if (c.i === here) break; // nothing beats staying put
    return out | DIR_BTN[sc.first[c.i]];
  }

  if (!calmHere) {
    // In a blast lane with no clean way out: take a chance.
    sc = scan(wall, dg, here, lead, spd, 2);
    let to = refuge(sc, dg, spd);
    if (to < 0) {
      // Nothing works if rivals fire their remotes now, so bank on the fuses instead.
      const dr = dangers(s, slot, null, -1, false);
      sc = scan(wall, dr, here, lead, spd, 1);
      to = refuge(sc, dr, spd);
      if (to < 0) {
        sc = scan(wall, dr, here, lead, spd, 2);
        to = refuge(sc, dr, spd);
      }
      if (to < 0) to = here;
    }
    return out | (to === here ? settle(p, cx, cy) : DIR_BTN[sc.first[to]]);
  }

  // Nothing to do: close in on the nearest rival.
  let to = here, best = gap(here, foes);
  for (const i of sc.order) {
    const g = gap(i, foes);
    if (g >= 1 && g < best && calm(i)) {
      best = g;
      to = i;
    }
  }
  return out | (to === here ? settle(p, cx, cy) : DIR_BTN[sc.first[to]]);
}

// ---------------------------------------------------------------- drawing

const FLOOR_A = '#3d5a55';
const FLOOR_B = '#44635d';
const SHADE = '#2f4743';
const ITEM_SPR: Record<number, string> = { [I_BOMB]: 'itBomb', [I_FIRE]: 'itFire', [I_SPEED]: 'itSpeed', [I_TRIG]: 'itTrig' };

function banner(g: Gfx, w: number, h: number, title: string, color: string, sub: string): void {
  const x = (256 - w) >> 1, y = 24 + ((FIELD_H - h) >> 1);
  g.rect(x - 2, y - 2, w + 4, h + 4, '#aab4c4');
  g.rect(x, y, w, h, '#0c0d14');
  g.text(title, 128, y + 7, color, { align: 'center', scale: 2 });
  if (sub) g.text(sub, 128, y + 27, '#aab4c4', { align: 'center' });
}

function draw(s: S, g: Gfx, viewer: number): void {
  g.clear('#0c0d14');
  g.rect(OX - 2, OY - 2, FIELD_W + 4, FIELD_H + 4, '#2a2d3f');
  g.rect(OX, OY, FIELD_W, FIELD_H, FLOOR_A);

  // Floor, with a little shadow under anything that stands on it.
  for (let ty = 0; ty < FH; ty++) {
    for (let tx = 0; tx < FW; tx++) {
      const c = s.grid[ty * FW + tx];
      if (solid(c)) continue;
      const x = OX + tx * TS, y = OY + ty * TS;
      if ((tx + ty) & 1) g.rect(x, y, TS, TS, FLOOR_B);
      if (ty > 0 && solid(s.grid[(ty - 1) * FW + tx])) g.rect(x, y, TS, 3, SHADE);
      if (ITEM_SPR[c]) g.spr(ITEM_SPR[c], x, y - ((s.t >> 4) & 1));
    }
  }
  const newest = s.sd > 0 && s.rt >= SD_START && (s.rt - SD_START) % SD_EVERY < 3 ? SPIRAL[s.sd - 1] : -1;
  for (let i = 0; i < N; i++) {
    const c = s.grid[i];
    if (!solid(c)) continue;
    const x = OX + (i % FW) * TS, y = OY + Math.floor(i / FW) * TS;
    if (c === PILLAR) g.spr('pillar', x, y);
    else if (c === CRATE) g.spr('crate', x, y);
    else if (c === SLAB) g.spr(i === newest ? 'slabHot' : 'slab', x, y);
    else g.spr(c - BURN <= 6 ? 'ash' : (s.t >> 2) & 1 ? 'burn1' : 'burn0', x, y);
  }

  for (const b of s.bombs) {
    const x = OX + b.x * TS, y = OY + b.y * TS;
    g.spr((b.f < 45 ? s.t >> 2 : s.t >> 3) & 1 ? 'bomb1' : 'bomb0', x, y);
    // Bombs wired to a remote trigger blink.
    if (s.pl[b.o]?.trig && (s.t >> 2) & 1) g.rect(x + 7, y + 11, 2, 2, '#ffffff');
  }

  for (const f of s.blasts) {
    const st = f.t > 15 ? 0 : f.t > 7 ? 1 : 2;
    const flick = (s.t >> 1) & 1;
    for (let d = 0; d < 4; d++) {
      for (let k = 1; k <= f.a[d]; k++) {
        const x = OX + (f.x + DX[d] * k) * TS, y = OY + (f.y + DY[d] * k) * TS;
        if (k === f.a[d]) g.spr(`fireE${st}`, x, y, { rot: (d + 3) & 3 });
        else g.spr(`fireH${st}`, x, y, { rot: (d & 1 ? 0 : 1) + flick * 2 });
      }
    }
    g.spr(`fireC${st}`, OX + f.x * TS, OY + f.y * TS);
  }

  // Robots: scrap heaps first, then the living from back to front.
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    if (p.alive || p.dead <= 0) continue;
    const swap = i === 0 ? undefined : `p${i}`;
    if (p.dead > DEAD_T - 12) g.spr('botD0', OX + p.x, OY + p.y, { swap: (s.t >> 1) & 1 ? 'flash' : 'soot' });
    else if (p.dead > 10 || (s.t >> 1) & 1) g.spr('scrap', OX + p.x, OY + p.y, { swap });
  }
  const order: number[] = [];
  for (let i = 0; i < s.pl.length; i++) if (s.pl[i].alive) order.push(i);
  order.sort((a, b) => s.pl[a].y - s.pl[b].y || a - b);
  for (const i of order) {
    const p = s.pl[i];
    const fr = p.mv ? 1 + (((p.x + p.y) >> 3) & 1) : 0;
    const spr = (p.d === 0 ? 'botU' : p.d === 2 ? 'botD' : 'botS') + fr;
    g.spr(spr, OX + p.x, OY + p.y, { flipX: p.d === 3, swap: i === 0 ? undefined : `p${i}` });
  }
  for (const f of s.fx) {
    const r = 12 - f.t;
    const x = OX + f.x + 7, y = OY + f.y + 7;
    g.rect(x - r, y, 2, 2, '#ffffff');
    g.rect(x + r, y, 2, 2, '#ffffff');
    g.rect(x, y - r, 2, 2, '#ffffff');
    g.rect(x, y + r, 2, 2, '#ffffff');
  }

  // Before the round: name tags, and brackets round your own robot.
  if (s.phase === 0 && !s.over) {
    for (let i = 0; i < s.pl.length; i++) {
      const p = s.pl[i];
      const x = OX + p.x, y = OY + p.y;
      g.text(`P${i + 1}`, x + 8, p.y < FIELD_H / 2 ? y + 18 : y - 9, PLAYER_COLORS[i], { align: 'center' });
      if (i !== viewer || (s.t >> 3) & 1) continue;
      const c = PLAYER_COLORS[i];
      for (const [bx, by] of [[-2, -2], [15, -2], [-2, 15], [15, 15]]) {
        g.rect(x + bx, y + by, 3, 3, c);
      }
    }
  }

  // HUD
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    const x = 8 + i * 62;
    g.text(`P${i + 1}`, x, 3, PLAYER_COLORS[i]);
    for (let k = 0; k < WIN_TARGET; k++) g.text('★', x + 16 + k * 7, 3, k < s.wins[i] ? '#f2c14e' : '#2a2d3f');
    if (i === viewer) g.rect(x, 11, 11, 1, PLAYER_COLORS[i]);
    if (!p.alive) {
      g.text('OUT', x, 13, '#6b7890');
      continue;
    }
    g.spr('hudBomb', x, 13);
    g.text(String(p.cap), x + 8, 13, '#aab4c4');
    g.spr('hudFire', x + 17, 13);
    g.text(String(p.pow), x + 25, 13, '#aab4c4');
    g.spr('hudBolt', x + 34, 13);
    g.text(String(p.spd), x + 42, 13, '#aab4c4');
    if (p.trig) g.spr('hudTrig', x + 51, 13);
  }
  g.text(s.name, OX, 233, '#6b7890');
  const left = SD_START - s.rt;
  if (left > 0) {
    const sec = Math.ceil(left / 60);
    g.text(`ROUND ${s.round}  ${Math.floor(sec / 60)}:${sec % 60 < 10 ? '0' : ''}${sec % 60}`, OX + FIELD_W, 233, left < 600 ? '#f2c14e' : '#aab4c4', { align: 'right' });
  } else if ((s.t >> 4) & 1) g.text('HURRY!', OX + FIELD_W, 233, '#e43b44', { align: 'right' });

  // Banners
  if (s.over) {
    const col = s.win >= 0 ? PLAYER_COLORS[s.win] : '#aab4c4';
    banner(g, 216, 56, s.win >= 0 ? `P${s.win + 1} WINS!` : 'ALL SQUARE', col, s.win >= 0 ? 'MATCH OVER' : 'NOBODY TAKES THE MATCH');
    const w = s.pl.length * 54 - 12;
    for (let i = 0; i < s.pl.length; i++) g.text(`P${i + 1} ${scoreOf(s, i)}`, 128 - (w >> 1) + i * 54, 138, PLAYER_COLORS[i]);
  } else if (s.phase === 0) {
    if (s.pt > 30) banner(g, 150, 42, `ROUND ${s.round}`, '#fff4d6', s.round === 1 ? `FIRST TO ${WIN_TARGET} WINS` : 'WIND UP...');
    else banner(g, 150, 42, 'READY?', '#f2c14e', '');
  } else if (s.phase === 3) {
    if (s.rw >= 0) banner(g, 150, 42, `P${s.rw + 1} WINS`, PLAYER_COLORS[s.rw], `ROUND ${s.round}`);
    else banner(g, 150, 42, 'DRAW!', '#aab4c4', 'NOBODY LEFT TICKING');
  } else if (s.rt < 40) {
    g.text('GO!', 128, OY + 96, (s.t >> 2) & 1 ? '#ffffff' : '#f2c14e', { align: 'center', scale: 2 });
  } else if (s.rt >= SD_START && s.rt < SD_START + 120 && (s.t >> 3) & 1) {
    g.text('HURRY!', 128, OY + 96, '#e43b44', { align: 'center', scale: 2 });
  }
}

/** A march for wind-up tin robots, played by a music box. F major. In sudden death it is wound up tighter. */
const MARCH_TUNE: Tune = {
  bpm: 132,
  key: 'F G A A# C D E',
  tracks: [
    {
      wave: 'box', env: 'bell', vol: 0.15,
      notes: `
        C5 - - C5 F5 - - - A5 - - A5 C6 - - - |
        A5 - F5 - C5 - F5 - A5 - - - . . . . |
        D5 - - D5 F5 - - - A#5 - - A#5 D6 - - - |
        C6 - A#5 - G5 - E5 - C5 - - - . . . . |
        C5 - - C5 F5 - - - A5 - - A5 C6 - - - |
        D6 - C6 - A5 - F5 - D5 - - - . . . . |
        G5 - A#5 - D6 - A#5 - G5 - E5 - C5 - E5 - |
        F5 - - - C5 - - - F5 - - - . . . .`,
    },
    {
      wave: 'square', env: 'pluck', vol: 0.03,
      set: { f: 'A4+C5', b: 'A#4+D5', c: 'A#4+E5', d: 'A4+D5', g: 'G4+A#4' },
      notes: [riff('. . . . 1 - . . . . . . 1 - . .', 'f', 'f', 'b', 'c', 'f', 'd'), '. . . . g - . . . . . . c - . .', riff('. . . . 1 - . . . . . . 1 - . .', 'f')].join(' | '),
    },
    {
      wave: 'bass', env: 'bass', vol: 0.17,
      notes: [riff('1 - . . . . . . 2 - . . . . . .', 'F2 C3', 'F2 C3', 'A#2 F2', 'C3 G2', 'F2 C3', 'D3 A2', 'G2 C3'), 'F2 - . . . . . . C3 - . . F2 - . .'].join(' | '),
    },
  ],
  drums: [
    ...new Array(3).fill('k . t . s . t . k . t . s . t .'), 'k . t . s . t . k . t . s . s s',
    ...new Array(3).fill('k . t . s . t . k . t . s . t .'), 'k . t . s . t . s . s s s . . .',
  ].join(' | '),
  drumVol: 0.8,
};

/** Music only: the march, and the same march faster once the slabs start to fall. */
const lasting = (s: S): Lasting[] => (s.over ? [] : [{ k: 'tune', tune: s.rt >= SD_START ? 'sudden' : 'march', a: 1 }]);

export const boom: GameDef<S> = {
  id: ID,
  name: 'Boom Room',
  tagline: 'Wind up. Light the fuse. Leg it.',
  genre: 'Bomb arena',
  howTo: [
    'D-PAD walk',
    'A drop a bomb, then get round a corner',
    'B set off your oldest bomb (needs the plunger power-up)',
    'Crack crates for power-ups: more bombs, longer blasts, speed',
    'Last robot ticking wins the round. First to 3 wins',
    'When the clock runs out, slabs close in from the walls',
  ],
  buttons: { a: { does: 'BOMB', icon: 'btnA' }, b: { does: 'SET OFF', icon: 'btnB' } },
  // A corner held early takes the next opening.
  ways: 'eight',
  minPlayers: 2,
  maxPlayers: 4,
  coop: false,
  view: { w: 256, h: 240 },
  palette: {
    k: '#14151f', K: '#2a2d3f', w: '#fff4d6', W: '#ffffff',
    y: '#f2c14e', o: '#c8862a', s: '#aab4c4', S: '#6b7890',
    e: '#e43b44', E: '#8f1d2c', f: '#ff8a2a', F: '#ffd84a',
    b: '#2f6fd0', B: '#6fb3ff', g: '#2e8b3d', G: '#63c74d',
    r: '#ff77a8', R: '#b0305c', n: '#a86a32', N: '#6e4220', m: '#e0aa6a',
    p: '#6f56b3', P: '#a58be0', q: '#43327a',
  },
  swaps: {
    p1: { y: '#63c74d', o: '#2e8b3d' },
    p2: { y: '#6fb3ff', o: '#2f6fd0' },
    p3: { y: '#ff77a8', o: '#b0305c' },
    flash: { y: '#ffffff', o: '#ffd84a', K: '#e43b44' },
    soot: { y: '#2a2d3f', o: '#14151f', w: '#6b7890' },
  },
  sprites: {
    btnA: buttonArt('bomb', 'w'),
    btnB: buttonArt('plunger', 'w'),
    botD0: BOT_D[0], botD1: BOT_D[1], botD2: BOT_D[2],
    botU0: BOT_U[0], botU1: BOT_U[1], botU2: BOT_U[2],
    botS0: BOT_S[0], botS1: BOT_S[1], botS2: BOT_S[2],
    scrap: SCRAP,
    bomb0: BOMB_A,
    bomb1: BOMB_B,
    fireC0: cross(FIRE_H), fireH0: FIRE_H, fireE0: FIRE_E,
    fireC1: mapRows(cross(FIRE_H), COOL), fireH1: mapRows(FIRE_H, COOL), fireE1: mapRows(FIRE_E, COOL),
    fireC2: cross(FIRE_H_THIN), fireH2: FIRE_H_THIN, fireE2: FIRE_E_THIN,
    pillar: PILLAR_SPR,
    crate: CRATE_SPR,
    maybe: MAYBE_SPR,
    burn0: mapRows(CRATE_SPR, { m: 'F', n: 'f', N: 'e' }),
    burn1: mapRows(CRATE_SPR, { m: 'f', n: 'e', N: 'E' }),
    ash: ASH_SPR,
    slab: SLAB_SPR,
    slabHot: mapRows(SLAB_SPR, { S: 's', s: 'W', K: 'S' }),
    itBomb: IT_BOMB,
    itFire: IT_FIRE,
    itSpeed: IT_SPEED,
    itTrig: IT_TRIG,
    hudBomb: HUD_BOMB,
    hudFire: HUD_FIRE,
    hudBolt: HUD_BOLT,
    hudTrig: HUD_TRIG,
    start1: BOT_D[0],
    start2: mapRows(BOT_D[0], { y: 'G', o: 'g' }),
    start3: mapRows(BOT_D[0], { y: 'B', o: 'b' }),
    start4: mapRows(BOT_D[0], { y: 'r', o: 'R' }),
  },
  icon: 'botD0',
  tiles: [
    { ch: '.', name: 'Floor', color: FLOOR_A },
    { ch: '#', name: 'Pillar', sprite: 'pillar', hint: 'Solid. Stops robots and blasts' },
    { ch: 'c', name: 'Crate', sprite: 'crate', hint: 'Always a crate. May hide a power-up' },
    { ch: '?', name: 'Maybe crate', sprite: 'maybe', hint: 'A crate on most rounds, bare floor on others' },
    { ch: '1', name: 'Start 1', sprite: 'start1', hint: 'Exactly one. Keep an L of clear floor next to it' },
    { ch: '2', name: 'Start 2', sprite: 'start2', hint: 'Exactly one. Put it far from start 1' },
    { ch: '3', name: 'Start 3', sprite: 'start3', hint: 'Exactly one' },
    { ch: '4', name: 'Start 4', sprite: 'start4', hint: 'Exactly one. Put it far from start 3' },
  ],
  levelSize: { w: FW, h: FH },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { march: MARCH_TUNE, sudden: { ...MARCH_TUNE, bpm: 160 } },
  status: (s) => ({
    over: s.over > 0 && s.overT <= 0,
    won: s.over > 0 && s.win >= 0,
    scores: s.wins.map((_, i) => scoreOf(s, i)),
    winner: s.win,
  }),
  bot,
};
