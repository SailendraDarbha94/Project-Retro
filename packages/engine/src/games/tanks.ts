/**
 * Brick Brigade — co-op tank defence.
 * Guard the radio tower while waves of enemy tanks roll in from the gates.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, chance, clamp, feelFor, sfxFor, sfxForAll, findTiles, flood, level, mapRows, overlap, px, rndInt, shiftRows, tileRows } from '../core.ts';
import { pad } from '../font.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'tanks';
const TS = 16;
const FW = 15;
const FH = 13;
const OX = 8;
const OY = 24;
const FIELD_W = FW * TS;
const FIELD_H = FH * TS;

/** Walls stand on a grid twice as fine as the tiles: every brick or steel tile is four pieces, shot away one by one. */
const QW = FW * 2;
const QH = FH * 2;

// What a grid cell holds, in its low four bits. FORT is the steel the tower's wall turns into for a while.
const EMPTY = 0, BRICK = 1, STEEL = 3, WATER = 4, BUSH = 5, HQ = 6, RUBBLE = 7, ICE = 8, FORT = 9;
/** A wall's cell also says, in the four bits above, which of its pieces still stand: 1 top left, 2 top right, 4 bottom left, 8 bottom right. */
const WHOLE = 15 << 4;
const CODE: Record<string, number> = { '.': EMPTY, B: BRICK | WHOLE, S: STEEL | WHOLE, W: WATER, G: BUSH, I: ICE, H: HQ, P: EMPTY, E: EMPTY };

// Directions: 0 up, 1 right, 2 down, 3 left.
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

// Enemy kinds: 1 grunt, 2 scout, 3 gunner (its shells fly fast), 4 heavy. Index 0 is the player.
const GUNNER = 3, HEAVY = 4;
const KINDS = 4;
const SPEED = [16, 9, 18, 11, 7]; // sixteenths of a pixel per tick
const HP = [1, 1, 1, 1, 3];
const POINTS = [0, 100, 200, 300, 400];
const KIND_SWAP = ['', 'grunt', 'scout', 'gunner', 'heavy'];

// Crates: Shield, Rank, Freeze, Bomb, extra life, Wall.
const PICK_LETTER = ['S', 'R', 'F', 'B', '+', 'W'];
/**
 * Every crate also raises the tank that takes it one rank, and the R crate, which does nothing else, two:
 * 1 faster shells, 2 two shells in flight, 3 shells that break steel. A hit takes it all away.
 */
const TOP_RANK = 3;
/** Ticks a tank keeps gliding on ice after its driver lets go. */
const SLIDE = 18;
/** Ticks a gate flashes before its tank rolls out. */
const WARN = 45;
/** Ticks the tower's wall stays steel after a W crate, and how long before the end it flickers. */
const FORT_T = 900;
const FORT_END = 180;
/** Ticks the closing count stays up before the match is handed back. */
const OVER_T = 300;

interface Tank {
  id: number;
  x: number;
  y: number;
  d: number;
  kind: number;
  hp: number;
  cd: number;
  acc: number;
  alive: boolean;
  moving: boolean;
  shield: number;
  rank: number;
  slide: number;
  respawn: number;
  lives: number;
  ai: number;
  carrier: boolean;
}

/** `st` is 1 for a shell that breaks steel. */
interface Bullet { x: number; y: number; d: number; owner: number; pl: number; spd: number; st: number }
/** A tank on its way: the gate at (x, y) flashes for `t` more ticks, then it rolls out. */
interface Arrival { x: number; y: number; kind: number; carrier: boolean; t: number }
interface Pickup { x: number; y: number; kind: number; ttl: number }
interface Fx { x: number; y: number; big: number; ttl: number }

interface S extends BaseState {
  name: string;
  grid: number[];
  players: Tank[];
  enemies: Tank[];
  bullets: Bullet[];
  pickups: Pickup[];
  fx: Fx[];
  pspawn: { x: number; y: number }[];
  espawn: { x: number; y: number }[];
  queue: number;
  arrivals: Arrival[];
  spawned: number;
  spawnCd: number;
  freeze: number;
  fort: number;
  diff: number;
  scores: number[];
  /** Enemy tanks each player destroyed, by kind: kills[slot][kind - 1]. */
  kills: number[][];
  over: number; // 0 playing, 1 lost, 2 won
  overT: number;
  nextId: number;
}

// ---------------------------------------------------------------- art

const TANK_A = px(`
  .......ww.......
  .......ww.......
  .ggg...ww...ggg.
  .kkg.yywwyy.gkk.
  .gggyyywwyyyggg.
  .kkgyyowwoyygkk.
  .gggyowwwwoyggg.
  .kkgyowwwwoygkk.
  .gggyowwwwoyggg.
  .kkgyyowwoyygkk.
  .gggyyyooyyyggg.
  .kkgyyyyyyyygkk.
  .gggyyyyyyyyggg.
  .kkg.yyyyyy.gkk.
  .ggg........ggg.
  ................
`);

/** Second tread frame: light and dark tread links trade places. */
function treadShift(rows: string[]): string[] {
  return rows.map((r) => {
    const l = r.slice(1, 4);
    if (l === 'kkg') return r[0] + 'ggg' + r.slice(4, 12) + 'ggg' + r[15];
    if (l === 'ggg') return r[0] + 'kkg' + r.slice(4, 12) + 'gkk' + r[15];
    return r;
  });
}

const BRICK_SPR = tileRows(
  px(`
    rrrrrrrmrrrrrrrm
    rrrrrrrmrrrrrrrm
    RRRRRRRmRRRRRRRm
    mmmmmmmmmmmmmmmm
    rrrmrrrrrrrmrrrr
    rrrmrrrrrrrmrrrr
    RRRmRRRRRRRmRRRR
    mmmmmmmmmmmmmmmm
  `),
  1,
  2,
);

// A white plate with a lit top and left edge and a grey lower lip.
const STEEL_SPR = tileRows(
  px(`
    WWWWWWsk
    WXXXXXsk
    WXXXXXsk
    WXXXXXsk
    WXXXXXsk
    WXXXXXsk
    ssssssSk
    kkkkkkkk
  `),
  2,
  2,
);

const WATER_A = tileRows(
  px(`
    bbbbbbbbbbbbbbbb
    bbBBbbbbbbbbBBbb
    bBbbBbbbbbbBbbBb
    bbbbbbbbbbbbbbbb
    bbbbbbBBbbbbbbbb
    bbbbbBbbBbbbbbbb
    bbbbbbbbbbbbbbbb
    bbbbbbbbbbbbbbbb
  `),
  1,
  2,
);

const BUSH_SPR = tileRows(
  px(`
    ..LL....GG..LL..
    .LGGL..GLLG.GGL.
    LGGGGLGGGGLGGGGL
    GGLGGGGLGGGGGLGG
    GGGGLGGGGGLGGGGG
    .GGGGGLGGGGGGLG.
    LGGLGGGGGLGGGGGL
    GGGGGGLGGGGGLGGG
  `),
  1,
  2,
);

const ICE_SPR = px(`
  YYYYYYYYYYYYYYYY
  YYYYYYYYYYYYYYYY
  YYWWWYYYYYYYYYYY
  YYYYYYYYYYZZYYYY
  YYYYYYYYYYYYZZYY
  YYYYYYYYYYYYYYYY
  YYYYYYWWYYYYYYYY
  YYZYYYYYYYYYYYYY
  YYYZZYYYYYYYWWWY
  YYYYYZYYYYYYYYYY
  YYYYYYYYYYYYYYYY
  YYYYYYYYYZYYYYYY
  YWWYYYYYYYZZYYYY
  YYYYYYYYYYYYYYYY
  YYYYYYYYYYYYWWYY
  YYYYYYYYYYYYYYYY
`);

const HQ_SPR = px(`
  ................
  .......ee.......
  .......eee......
  .......eeee.....
  .......eee......
  .......ee.......
  .......s........
  .......s........
  ......sSs.......
  ......sSs.......
  .....ssSss......
  ....sssSsss.....
  ...ssssSssss....
  ..SSSSSSSSSSS...
  .kkkkkkkkkkkkk..
  ................
`);

const RUBBLE_SPR = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  .......k........
  ....k..kk..k....
  ...kk.kSk.kk....
  ..kSkkkSkkSkk...
  ..kSSkSSSkSSk...
  .kSSSSSSSSSSSk..
  .kSkSSkSSkSSkk..
  .kkkkkkkkkkkkk..
  ................
`);

const SHIELD_SPR = px(`
  ....cccccccc....
  ..cc........cc..
  .c............c.
  .c............c.
  c..............c
  c..............c
  c..............c
  c..............c
  c..............c
  c..............c
  c..............c
  c..............c
  .c............c.
  .c............c.
  ..cc........cc..
  ....cccccccc....
`);

// A gate about to open: brackets that close in on it.
const WARN0 = px(`
  ee............ee
  e..............e
  ................
  ................
  ................
  ................
  ................
  .......ee.......
  .......ee.......
  ................
  ................
  ................
  ................
  ................
  e..............e
  ee............ee
`);

const WARN1 = px(`
  ................
  ................
  ................
  ...ee......ee...
  ...e........e...
  ................
  ......eeee......
  ......eWWe......
  ......eWWe......
  ......eeee......
  ................
  ...e........e...
  ...ee......ee...
  ................
  ................
  ................
`);

// Painted over a tank that faces up. A player's rank is a row of studs on the rear deck.
const RANK1 = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  .......WW.......
  .......WW.......
  ................
  ................
  ................
`);

const RANK2 = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  .....WW..WW.....
  .....WW..WW.....
  ................
  ................
  ................
`);

const RANK3 = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ....WW.WW.WW....
  ....WW.WW.WW....
  ................
  ................
  ................
`);

// The hits a heavy tank has taken: chipped armour after the first, scorched after the second.
const DENT1 = px(`
  ................
  ................
  ................
  ................
  .....k..........
  ....kk..........
  ................
  ................
  ................
  ................
  .........kk.....
  ..........k.....
  ................
  ................
  ................
  ................
`);

const DENT2 = px(`
  ................
  ................
  ................
  .....k....k.....
  ....kk....kk....
  ....k......ko...
  ................
  ................
  ....o...........
  ....kk....k.....
  .....k...kk.....
  ......k..k......
  .....kk.........
  ................
  ................
  ................
`);

const BOOM0 = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ......ww........
  .....wyyw.......
  .....wyyw.......
  ......ww........
  ................
  ................
  ................
  ................
  ................
  ................
`);

const BOOM1 = px(`
  ................
  ................
  ................
  .....y..y.......
  ....yeyyey......
  ...yeywwyey.....
  ....ywwwwy......
  ...yywwwwyy.....
  ....ywwwwy......
  ...yeywwyey.....
  ....yeyyey......
  .....y..y.......
  ................
  ................
  ................
  ................
`);

const BOOM2 = px(`
  ................
  ...e...ee...e...
  ....e.eyye.e....
  .....eyyyye.....
  ..eeeyy..yyeee..
  ...eyy....yye...
  ..eyy......yye..
  ..eyy......yye..
  ...eyy....yye...
  ..eeeyy..yyeee..
  .....eyyyye.....
  ....e.eyye.e....
  ...e...ee...e...
  ................
  ................
  ................
`);

const PICK_SPR = px(`
  ................
  ..kkkkkkkkkkkk..
  .kWWWWWWWWWWWWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWeeeeeeeeeeWk.
  .kWWWWWWWWWWWWk.
  ..kkkkkkkkkkkk..
  ................
`);

// ---------------------------------------------------------------- levels

const LEVELS: LevelData[] = [
  level(ID, 'Boot Camp', [
    'E......E......E',
    '...............',
    '.BBB...B...BBB.',
    '.B.....B.....B.',
    '.B..S.....S..B.',
    '......GGG......',
    'BB...GGGGG...BB',
    '......GGG......',
    '..B..B...B..B..',
    '..BB.B...B.BB..',
    '...............',
    '......BBB......',
    '..P.P.BHB.P.P..',
  ], { difficulty: 1, enemies: 10 }),
  level(ID, 'River Crossing', [
    'E......E......E',
    '...............',
    '.B.B.B.B.B.B.B.',
    '.B.B.B.B.B.B.B.',
    '...............',
    'WWWWIIWWWIIWWWW',
    'WWWWIIWWWIIWWWW',
    '...............',
    '.BBB.S...S.BBB.',
    '.B...........B.',
    '.B.BB.....BB.B.',
    '......BBB......',
    '..P.P.BHB.P.P..',
  ], { difficulty: 2, enemies: 12 }),
  level(ID, 'Steel Garden', [
    'E......E......E',
    '.G.G.G...G.G.G.',
    '.S.B.S.B.S.B.S.',
    '.G.B.G.B.G.B.G.',
    '...B...B...B...',
    'BB...BB.BB...BB',
    '...S.......S...',
    '.GGG.BB.BB.GGG.',
    '.GGG.B...B.GGG.',
    '.....B.S.B.....',
    '.BB.........BB.',
    '......BBB......',
    '..P.P.BHB.P.P..',
  ], { difficulty: 3, enemies: 14 }),
  level(ID, 'Fortress', [
    'E......E......E',
    '...............',
    '.SS.BBBBBBB.SS.',
    '.S...........S.',
    '...BB.WWW.BB...',
    '.B.B..WWW..B.B.',
    '.B.B.GGGGG.B.B.',
    '.B...G.S.G...B.',
    '.BBB.G...G.BBB.',
    '.....S.B.S.....',
    '.BB..BBBBB..BB.',
    '......BBB......',
    '..P.P.BHB.P.P..',
  ], { difficulty: 4, enemies: 16 }),
  level(ID, 'Last Stand', [
    'E..E...E...E..E',
    '...............',
    'B.B.B.S.S.B.B.B',
    '...............',
    '.WW.BBB.BBB.WW.',
    '.WW.B.....B.WW.',
    '....B.GGG.B....',
    '.SS...GGG...SS.',
    '....B.GGG.B....',
    '.BB.BBB.BBB.BB.',
    '.B...........B.',
    '......BSB......',
    '..P.P.BHB.P.P..',
  ], { difficulty: 5, enemies: 20 }),
];

function validate(lv: LevelData): string[] {
  const errs: string[] = [];
  const hq = findTiles(lv, 'H');
  const ps = findTiles(lv, 'P');
  const es = findTiles(lv, 'E');
  if (hq.length !== 1) errs.push('Place exactly one HQ');
  if (ps.length < 1) errs.push('Place at least one player start');
  if (ps.length > 4) errs.push('At most four player starts');
  if (es.length < 1) errs.push('Place at least one enemy gate');
  if (es.length > 6) errs.push('At most six enemy gates');
  if (errs.length) return errs;
  // Bricks can be shot through, steel and water cannot.
  const open = (c: string) => c !== 'S' && c !== 'W';
  const fromHq = flood(lv, hq, open);
  if (es.some((e) => !fromHq[e.y * lv.w + e.x])) errs.push('Every enemy gate needs a route to the HQ (steel and water block tanks)');
  if (ps.some((p) => !fromHq[p.y * lv.w + p.x])) errs.push('Every player start needs a route to the HQ');
  return errs;
}

function generate(seed: number, difficulty = 2): LevelData {
  const r = { rng: seed | 0 };
  const d = Math.max(1, Math.min(5, Math.round(difficulty)));
  for (let attempt = 0; attempt < 40; attempt++) {
    const g: string[][] = Array.from({ length: FH }, () => new Array(FW).fill('.'));
    for (let y = 2; y <= 10; y++) {
      for (let x = 0; x <= 7; x++) {
        const v = rndInt(r, 100);
        const c = v < 30 ? 'B' : v < 35 + d ? 'S' : v < 41 + d ? 'W' : v < 52 ? 'G' : v < 56 ? 'I' : '.';
        g[y][x] = c;
        g[y][FW - 1 - x] = c;
      }
    }
    g[0][0] = 'E';
    g[0][7] = 'E';
    g[0][FW - 1] = 'E';
    const tiles = g.map((row) => row.join(''));
    tiles[11] = '......BBB......';
    tiles[12] = '..P.P.BHB.P.P..';
    const lv = level(ID, `Sector ${(seed >>> 0) % 1000}`, tiles, { difficulty: d, enemies: 8 + d * 3 });
    if (validate(lv).length === 0) return lv;
  }
  return { ...LEVELS[0], name: `Sector ${(seed >>> 0) % 1000}` };
}

// ---------------------------------------------------------------- rules

function newTank(id: number, x: number, y: number, kind: number): Tank {
  return {
    id, x, y, d: kind === 0 ? 0 : 2, kind, hp: HP[kind], cd: 0, acc: 0, alive: true, moving: false,
    shield: 0, rank: 0, slide: 0, respawn: 0, lives: 3, ai: 30, carrier: false,
  };
}

function init(o: { level: LevelData; players: number; seed: number }): S {
  const lv = o.level;
  const grid: number[] = [];
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) grid.push(CODE[lv.tiles[y][x]] ?? EMPTY);
  const hq = findTiles(lv, 'H')[0] ?? { x: 7, y: 12 };
  const dist = (p: { x: number; y: number }) => Math.abs(p.x - hq.x) + Math.abs(p.y - hq.y);
  const pspawn = findTiles(lv, 'P').sort((a, b) => dist(a) - dist(b) || a.x - b.x);
  const espawn = findTiles(lv, 'E');
  const diff = Math.max(1, Math.min(5, Number(lv.props?.difficulty ?? 2)));
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    name: lv.name, grid,
    players: [], enemies: [], bullets: [], pickups: [], fx: [],
    pspawn, espawn,
    queue: Math.max(1, Math.min(60, Number(lv.props?.enemies ?? 8 + diff * 3))),
    arrivals: [],
    spawned: 0, spawnCd: 60 - WARN, freeze: 0, fort: 0, diff,
    scores: new Array(o.players).fill(0),
    kills: Array.from({ length: o.players }, () => new Array(KINDS).fill(0)),
    over: 0, overT: 0, nextId: 10,
  };
  for (let i = 0; i < o.players; i++) {
    const sp = pspawn[i % pspawn.length];
    const tk = newTank(i, sp.x * TS, sp.y * TS, 0);
    tk.shield = 120;
    s.players.push(tk);
  }
  return s;
}

/** What stands in piece (qx, qy) of the fine grid: the kind of its tile, or EMPTY where that piece of a wall has been shot away. */
function pieceAt(s: S, qx: number, qy: number): number {
  const c = s.grid[(qy >> 1) * FW + (qx >> 1)];
  const kind = c & 15;
  if (kind !== BRICK && kind !== STEEL && kind !== FORT) return kind;
  return c & (16 << ((qy & 1) * 2 + (qx & 1))) ? kind : EMPTY;
}

function solidAt(s: S, qx: number, qy: number): boolean {
  if (qx < 0 || qy < 0 || qx >= QW || qy >= QH) return true;
  const c = pieceAt(s, qx, qy);
  return c !== EMPTY && c !== BUSH && c !== ICE;
}

function tankFree(s: S, x: number, y: number, self: Tank | null): boolean {
  if (x < 0 || y < 0 || x + TS > FIELD_W || y + TS > FIELD_H) return false;
  const x0 = (x + 1) >> 3, x1 = (x + 14) >> 3, y0 = (y + 1) >> 3, y1 = (y + 14) >> 3;
  for (let qy = y0; qy <= y1; qy++) for (let qx = x0; qx <= x1; qx++) if (solidAt(s, qx, qy)) return false;
  const hit = (o: Tank) => {
    if (o === self || !o.alive) return false;
    if (!overlap(x + 1, y + 1, 14, 14, o.x + 1, o.y + 1, 14, 14)) return false;
    // Tanks that already overlap (e.g. fresh spawn) may drive apart.
    return !(self && overlap(self.x + 1, self.y + 1, 14, 14, o.x + 1, o.y + 1, 14, 14));
  };
  for (const p of s.players) if (hit(p)) return false;
  for (const e of s.enemies) if (hit(e)) return false;
  return true;
}

/**
 * Turn a tank to face `d`. A change of axis lines it up with the half-tile grid, so corridors are easy to
 * enter and its shells fly along the seams between wall pieces, opening a gap as wide as the tank.
 */
function face(s: S, tk: Tank, d: number): void {
  if (tk.d === d) return;
  if ((d & 1) !== (tk.d & 1)) {
    if (d & 1) {
      const ny = Math.round(tk.y / 8) * 8;
      if (tankFree(s, tk.x, ny, tk)) tk.y = ny;
    } else {
      const nx = Math.round(tk.x / 8) * 8;
      if (tankFree(s, nx, tk.y, tk)) tk.x = nx;
    }
  }
  tk.d = d;
}

function moveTank(s: S, tk: Tank, d: number, spd: number): boolean {
  face(s, tk, d);
  tk.acc += spd;
  while (tk.acc >= 16) {
    tk.acc -= 16;
    const nx = tk.x + DX[d];
    const ny = tk.y + DY[d];
    if (!tankFree(s, nx, ny, tk)) {
      tk.acc = 0;
      return false;
    }
    tk.x = nx;
    tk.y = ny;
    tk.moving = true;
  }
  return true;
}

/** Is the middle of the tank on ice? */
function onIce(s: S, tk: Tank): boolean {
  return (s.grid[((tk.y + 8) >> 4) * FW + ((tk.x + 8) >> 4)] & 15) === ICE;
}

function bulletsOf(s: S, id: number): number {
  let n = 0;
  for (const b of s.bullets) if (b.owner === id) n++;
  return n;
}

/** Shells a player's tank may have in flight at once. */
function shellsOf(p: Tank): number {
  return p.rank >= 2 ? 2 : 1;
}

function fire(s: S, tk: Tank): void {
  const pl = tk.kind === 0 ? 1 : 0;
  const spd = pl ? (tk.rank >= 1 ? 6 : 4) : tk.kind === GUNNER ? 5 : 3;
  s.bullets.push({ x: tk.x + 8 + DX[tk.d] * 8, y: tk.y + 8 + DY[tk.d] * 8, d: tk.d, owner: tk.id, pl, spd, st: pl && tk.rank >= TOP_RANK ? 1 : 0 });
  if (pl) sfxFor(s, tk.id, 'shoot');
}

function boom(s: S, x: number, y: number, big: number): void {
  s.fx.push({ x, y, big, ttl: big ? 18 : 10 });
}

function spawnPickup(s: S): void {
  for (let i = 0; i < 30; i++) {
    const tx = rndInt(s, FW);
    const ty = 1 + rndInt(s, FH - 3);
    const c = s.grid[ty * FW + tx];
    if (c !== EMPTY && c !== ICE) continue;
    s.pickups.push({ x: tx * TS, y: ty * TS, kind: rndInt(s, PICK_LETTER.length), ttl: 720 });
    return;
  }
}

function killEnemy(s: S, e: Tank, slot: number): void {
  e.alive = false;
  if (slot >= 0 && slot < s.scores.length) {
    s.scores[slot] += POINTS[e.kind];
    s.kills[slot][e.kind - 1]++;
  }
  boom(s, e.x, e.y, 1);
  sfxFor(s, slot, 'boom');
  if (e.carrier) spawnPickup(s);
}

function killPlayer(s: S, p: Tank): void {
  p.alive = false;
  p.lives--;
  p.respawn = p.lives > 0 ? 90 : 0;
  p.rank = 0;
  p.slide = 0;
  boom(s, p.x, p.y, 1);
  sfxFor(s, p.id, 'die');
}

function lose(s: S): void {
  if (s.over) return;
  s.over = 1;
  s.overT = OVER_T;
  s.sfx.push('lose');
}

/** A shell touches piece (qx, qy) of the fine grid. Returns true if the shell stops there. `st` shells break steel too. */
function hitPiece(s: S, qx: number, qy: number, st: number): boolean {
  if (qx < 0 || qy < 0 || qx >= QW || qy >= QH) return false;
  const i = (qy >> 1) * FW + (qx >> 1);
  const c = pieceAt(s, qx, qy);
  if (c === BRICK || ((c === STEEL || c === FORT) && st)) {
    // Only this piece goes. The cell is plain ground once its last piece has.
    const left = s.grid[i] & ~(16 << ((qy & 1) * 2 + (qx & 1)));
    s.grid[i] = left & WHOLE ? left : EMPTY;
    s.sfx.push('hit');
    return true;
  }
  if (c === STEEL || c === FORT) {
    s.sfx.push('tink');
    return true;
  }
  if (c === HQ) {
    s.grid[i] = RUBBLE;
    boom(s, (qx >> 1) * TS, (qy >> 1) * TS, 1);
    sfxForAll(s, 'bigboom');
    lose(s);
    return true;
  }
  return false;
}

/** Is a tank standing on any part of grid cell `i`? A wall must not grow back under it. */
function crowded(s: S, i: number): boolean {
  const tx = i % FW, ty = (i - tx) / FW;
  const on = (t: Tank) => t.alive && overlap(tx * TS, ty * TS, TS, TS, t.x + 1, t.y + 1, 14, 14);
  return s.players.some(on) || s.enemies.some(on);
}

function applyPickup(s: S, p: Tank, kind: number): void {
  s.scores[p.id] += 50;
  sfxFor(s, p.id, 'power');
  p.rank = Math.min(TOP_RANK, p.rank + (kind === 1 ? 2 : 1));
  if (kind === 0) p.shield = 420;
  else if (kind === 2) s.freeze = 480;
  else if (kind === 3) {
    for (const e of s.enemies) if (e.alive) killEnemy(s, e, p.id);
  } else if (kind === 4) p.lives = Math.min(9, p.lives + 1);
  else {
    // Wall: the bricks around the tower, and the gaps shot into them, turn to steel for a while.
    const h = s.grid.indexOf(HQ);
    if (h >= 0) {
      const hx = h % FW;
      const hy = (h - hx) / FW;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tx = hx + dx, ty = hy + dy;
          if ((dx === 0 && dy === 0) || tx < 0 || ty < 0 || tx >= FW || ty >= FH) continue;
          const i = ty * FW + tx;
          const c = s.grid[i] & 15;
          if ((c !== EMPTY && c !== BRICK && c !== FORT) || crowded(s, i)) continue;
          s.grid[i] = FORT | WHOLE;
        }
      }
      s.fort = FORT_T;
    }
  }
}

function enemyTurn(s: S, e: Tank): void {
  const r = rndInt(s, 100);
  let tx = -1, ty = -1;
  if (r < 45) {
    const h = s.grid.indexOf(HQ);
    if (h >= 0) {
      tx = (h % FW) * TS;
      ty = Math.floor(h / FW) * TS;
    }
  } else if (r < 65) {
    let best = 1e9;
    for (const p of s.players) {
      if (!p.alive) continue;
      const dd = Math.abs(p.x - e.x) + Math.abs(p.y - e.y);
      if (dd < best) {
        best = dd;
        tx = p.x;
        ty = p.y;
      }
    }
  }
  if (tx < 0) {
    face(s, e, rndInt(s, 4));
  } else {
    const ax = Math.abs(tx - e.x), ay = Math.abs(ty - e.y);
    const horiz = ax > ay ? chance(s, 2, 3) : chance(s, 1, 3);
    face(s, e, horiz ? (tx > e.x ? 1 : 3) : ty > e.y ? 2 : 0);
  }
  e.ai = 25 + rndInt(s, 90);
}

function step(s: S, inputs: number[]): void {
  // Effects always animate, even after the match is decided.
  for (const f of s.fx) f.ttl--;
  s.fx = s.fx.filter((f) => f.ttl > 0);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }

  // Players
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[i];
    const inp = inputs[i] | 0;
    p.moving = false;
    if (!p.alive) {
      if (p.respawn > 0 && --p.respawn === 0) {
        const sp = s.pspawn[i % s.pspawn.length];
        p.x = sp.x * TS;
        p.y = sp.y * TS;
        p.d = 0;
        p.acc = 0;
        p.alive = true;
        p.shield = 180;
      }
      continue;
    }
    if (p.shield > 0) p.shield--;
    if (p.cd > 0) p.cd--;
    const d = inp & BTN.UP ? 0 : inp & BTN.DOWN ? 2 : inp & BTN.LEFT ? 3 : inp & BTN.RIGHT ? 1 : -1;
    if (d >= 0) {
      moveTank(s, p, d, SPEED[0]);
      p.slide = onIce(s, p) ? SLIDE : 0;
    } else if (p.slide > 0) {
      // Nobody is steering: on ice the tank glides on a little way.
      p.slide = onIce(s, p) && moveTank(s, p, p.d, SPEED[0]) ? p.slide - 1 : 0;
    }
    if (inp & BTN.A && p.cd === 0 && bulletsOf(s, p.id) < shellsOf(p)) {
      fire(s, p);
      p.cd = p.rank >= 2 ? 8 : 14;
    }
  }

  // Enemies
  if (s.freeze > 0) s.freeze--;
  else {
    for (const e of s.enemies) {
      e.moving = false;
      e.ai--;
      const moved = moveTank(s, e, e.d, SPEED[e.kind]);
      if (!moved && chance(s, 1, 6)) enemyTurn(s, e);
      else if (e.ai <= 0) enemyTurn(s, e);
      if (e.cd > 0) e.cd--;
      else if (chance(s, 1, 24) && bulletsOf(s, e.id) === 0) {
        fire(s, e);
        e.cd = 40 + rndInt(s, 50);
      }
    }
  }

  // Enemy gates: a gate flashes for a moment, then its tank rolls out.
  for (const a of s.arrivals) {
    if (--a.t > 0) continue;
    const e = newTank(s.nextId++, a.x, a.y, a.kind);
    e.carrier = a.carrier;
    s.enemies.push(e);
  }
  s.arrivals = s.arrivals.filter((a) => a.t > 0);
  if (s.queue > 0) {
    if (s.spawnCd > 0) s.spawnCd--;
    else if (s.enemies.length + s.arrivals.length < 3 + s.players.length && s.espawn.length > 0) {
      const sp = s.espawn[s.spawned % s.espawn.length];
      const x = sp.x * TS, y = sp.y * TS;
      const busy = (t: Tank) => t.alive && overlap(x, y, TS, TS, t.x, t.y, TS, TS);
      if (s.players.some(busy) || s.enemies.some(busy) || s.arrivals.some((a) => a.x === x && a.y === y)) {
        s.spawnCd = 20;
        s.spawned++; // try the next gate
        if (s.spawned % s.espawn.length === 0) s.spawnCd = 40;
      } else {
        const r = rndInt(s, 100);
        const heavy = 4 + s.diff * 5, gunner = heavy + 3 + s.diff * 4, scout = gunner + 18 + s.diff * 2;
        const kind = r < heavy ? HEAVY : r < gunner ? GUNNER : r < scout ? 2 : 1;
        s.arrivals.push({ x, y, kind, carrier: (s.queue & 3) === 2, t: WARN });
        s.queue--;
        s.spawned++;
        s.spawnCd = Math.max(50, 160 - s.diff * 18);
      }
    }
  }

  // Bullets
  for (const b of s.bullets) {
    let left = b.spd;
    while (left > 0 && b.spd > 0) {
      const mv = left >= 2 ? 2 : left;
      left -= mv;
      b.x += DX[b.d] * mv;
      b.y += DY[b.d] * mv;
      if (b.x < 0 || b.y < 0 || b.x >= FIELD_W || b.y >= FIELD_H) {
        b.spd = 0;
        break;
      }
      // A shell is wide enough to chew both pieces when it runs along the seam between them.
      let stop: boolean;
      if (b.d & 1) {
        const a = hitPiece(s, b.x >> 3, (b.y - 2) >> 3, b.st);
        const c = ((b.y - 2) >> 3) !== ((b.y + 1) >> 3) ? hitPiece(s, b.x >> 3, (b.y + 1) >> 3, b.st) : false;
        stop = a || c;
      } else {
        const a = hitPiece(s, (b.x - 2) >> 3, b.y >> 3, b.st);
        const c = ((b.x - 2) >> 3) !== ((b.x + 1) >> 3) ? hitPiece(s, (b.x + 1) >> 3, b.y >> 3, b.st) : false;
        stop = a || c;
      }
      if (stop) {
        boom(s, b.x - 8, b.y - 8, 0);
        b.spd = 0;
        break;
      }
      if (b.pl) {
        for (const e of s.enemies) {
          if (!e.alive || !overlap(b.x - 2, b.y - 2, 4, 4, e.x + 1, e.y + 1, 14, 14)) continue;
          b.spd = 0;
          if (--e.hp <= 0) killEnemy(s, e, b.owner);
          else {
            boom(s, b.x - 8, b.y - 8, 0);
            s.sfx.push('tink');
          }
          break;
        }
      } else {
        for (const p of s.players) {
          if (!p.alive || !overlap(b.x - 2, b.y - 2, 4, 4, p.x + 1, p.y + 1, 14, 14)) continue;
          b.spd = 0;
          if (p.shield > 0) {
            s.sfx.push('tink');
            feelFor(s, p.id, 'bounce');
          } else killPlayer(s, p);
          break;
        }
      }
    }
  }
  // Shells from opposite sides cancel out.
  for (const a of s.bullets) {
    if (!a.pl || a.spd === 0) continue;
    for (const b of s.bullets) {
      if (b.pl || b.spd === 0) continue;
      if (overlap(a.x - 3, a.y - 3, 6, 6, b.x - 3, b.y - 3, 6, 6)) {
        a.spd = 0;
        b.spd = 0;
        break;
      }
    }
  }
  s.bullets = s.bullets.filter((b) => b.spd > 0);
  s.enemies = s.enemies.filter((e) => e.alive);

  // Pickups
  for (const k of s.pickups) {
    k.ttl--;
    for (const p of s.players) {
      if (k.ttl > 0 && p.alive && overlap(k.x + 2, k.y + 2, 12, 12, p.x + 1, p.y + 1, 14, 14)) {
        k.ttl = 0;
        applyPickup(s, p, k.kind);
      }
    }
  }
  s.pickups = s.pickups.filter((k) => k.ttl > 0);
  s.enemies = s.enemies.filter((e) => e.alive);

  // The steel around the tower wears off, and leaves the wall mended: whole bricks again.
  if (s.fort > 0 && --s.fort === 0) {
    for (let i = 0; i < s.grid.length; i++) {
      if ((s.grid[i] & 15) === FORT) s.grid[i] = BRICK | (crowded(s, i) ? s.grid[i] & WHOLE : WHOLE);
    }
  }

  // Outcome
  if (!s.over) {
    if (s.players.every((p) => !p.alive && p.lives <= 0)) lose(s);
    else if (s.queue === 0 && s.enemies.length === 0 && s.arrivals.length === 0) {
      s.over = 2;
      s.overT = OVER_T;
      s.sfx.push('win');
    }
  }
}

// ---------------------------------------------------------------- computer player

/** The computer player plans on a half-tile lattice, which is what moveTank lines a turning tank up with. */
const NW = FW * 2 - 1;
const NH = FH * 2 - 1;
const FAR = 1 << 20;
const DIR_BTN = [BTN.UP, BTN.RIGHT, BTN.DOWN, BTN.LEFT];
/** Scratch for the computer player, written afresh on every call: where a tank can stand, where a team-mate stands, the cost of getting there, and the first way to drive. */
const botGround = new Int16Array(NW * NH);
const botCrowd = new Uint8Array(NW * NH);
const botCost = new Int32Array(NW * NH);
const botDir = new Int8Array(NW * NH);
const botHeap = new Int32Array(NW * NH * 4);

/**
 * What a shell would do if a tank at (x, y) fired it facing `d`: how many pixels it flies before a wall stops
 * it, and whether the tower stands anywhere along that line with nothing but bricks in front of it. To a
 * `pierce` shell, the kind a top-rank tank fires, steel is no more than bricks.
 */
function lane(s: S, x: number, y: number, d: number, pierce: boolean): { reach: number; hq: boolean } {
  const horiz = (d & 1) === 1;
  const dir = horiz ? DX[d] : DY[d];
  const from = (horiz ? x : y) + 8 + dir * 8;
  const side = (horiz ? y : x) + 8;
  // A shell on the seam between two wall pieces touches both, as in step().
  const a = (side - 2) >> 3, b = (side + 1) >> 3;
  const end = horiz ? QW : QH;
  let reach = -1;
  for (let k = (from + dir * 2) >> 3; k >= 0 && k < end; k += dir) {
    let wall = false, steel = false;
    for (let j = Math.max(0, a); j <= b && j < (horiz ? QH : QW); j++) {
      const c = horiz ? pieceAt(s, k, j) : pieceAt(s, j, k);
      if (c === HQ) return { reach: reach < 0 ? 0 : reach, hq: true };
      if (c === STEEL || c === FORT) steel = true;
      if (c === STEEL || c === FORT || c === BRICK) wall = true;
    }
    if (wall && reach < 0) reach = Math.max(0, dir > 0 ? k * 8 - from : from - (k * 8 + 7));
    if (steel && !pierce) break;
  }
  return { reach: reach < 0 ? FAR : reach, hq: false };
}

/**
 * The quick half of lane(): is the tower, at grid index `h`, in the line of a shell fired from (x, y) facing
 * `d`, with no steel in front of it (or any, for a `pierce` shell)?
 */
function towerAhead(s: S, x: number, y: number, d: number, h: number, pierce: boolean): boolean {
  const horiz = (d & 1) === 1;
  // In wall pieces: the tower's first row or column along the shell's way, and its first across it.
  const hk = (horiz ? h % FW : Math.floor(h / FW)) * 2;
  const hj = (horiz ? Math.floor(h / FW) : h % FW) * 2;
  const side = (horiz ? y : x) + 8;
  const a = (side - 2) >> 3, b = (side + 1) >> 3;
  if (b < hj || a > hj + 1) return false;
  const dir = horiz ? DX[d] : DY[d];
  const k0 = ((horiz ? x : y) + 8 + dir * 10) >> 3;
  const near = dir > 0 ? hk : hk + 1;
  if ((near - k0) * dir < 0) return false;
  if (pierce) return true;
  for (let k = k0; k !== near; k += dir) {
    for (let j = Math.max(0, a); j <= b && j < (horiz ? QH : QW); j++) {
      const c = horiz ? pieceAt(s, k, j) : pieceAt(s, j, k);
      if (c === STEEL || c === FORT) return false;
    }
  }
  return true;
}

/** Would a shell fired now from a tank at (x, y) facing `d` meet an enemy before a wall `reach` pixels away, going by where each one is driving? */
function meets(s: S, x: number, y: number, d: number, reach: number): boolean {
  const horiz = (d & 1) === 1;
  const dir = horiz ? DX[d] : DY[d];
  for (const e of s.enemies) {
    if (!e.alive) continue;
    // Pixels from the muzzle to the middle of the enemy, and how far off the line it is.
    const ahead = (horiz ? e.x - x : e.y - y) * dir - 8;
    if (ahead < 0 || ahead - 7 >= reach) continue;
    let off = (horiz ? e.y - y : e.x - x) * 16;
    if ((e.d & 1) !== (d & 1) && s.freeze === 0 && tankFree(s, e.x + DX[e.d], e.y + DY[e.d], e)) {
      // It is crossing the line: aim at where it will be when the shell gets there.
      off += (horiz ? DY[e.d] : DX[e.d]) * SPEED[e.kind] * (Math.max(0, ahead - 7) >> 2);
    }
    if (Math.abs(off) <= 7 * 16) return true;
  }
  return false;
}

/** Put a place on the heap of places still to look at. The heap holds cost and place in one number. */
function heapPush(size: number, key: number): number {
  let i = size;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (botHeap[up] <= key) break;
    botHeap[i] = botHeap[up];
    i = up;
  }
  botHeap[i] = key;
  return size + 1;
}

/**
 * The cheapest way for tank `p` from where it is to every place on the lattice, in ticks of driving and of
 * shooting bricks away. Fills botCost and botDir. `h` is the tower's place in the grid.
 */
function routes(s: S, p: Tank, h: number): void {
  const pierce = p.rank >= TOP_RANK;
  // Where a tank can stand: -1 for never, else what it costs to shoot away the brick pieces under it. A tank on the lattice covers four.
  for (let ny = 0; ny < NH; ny++) {
    for (let nx = 0; nx < NW; nx++) {
      let cost = 0;
      for (let qy = ny; qy <= ny + 1 && cost >= 0; qy++) {
        for (let qx = nx; qx <= nx + 1; qx++) {
          const c = pieceAt(s, qx, qy);
          if (c === BRICK) cost += 11;
          else if (c !== EMPTY && c !== BUSH && c !== ICE) {
            cost = -1;
            break;
          }
        }
      }
      botGround[ny * NW + nx] = cost;
    }
  }
  // Team-mates are in the way too, unless they are already on top of this tank and can drive apart.
  botCrowd.fill(0);
  for (const q of s.players) {
    if (q === p || !q.alive || overlap(p.x + 1, p.y + 1, 14, 14, q.x + 1, q.y + 1, 14, 14)) continue;
    for (let ny = Math.max(0, (q.y - 6) >> 3); ny < NH && ny * 8 < q.y + 14; ny++) {
      for (let nx = Math.max(0, (q.x - 6) >> 3); nx < NW && nx * 8 < q.x + 14; nx++) botCrowd[ny * NW + nx] = 1;
    }
  }

  botCost.fill(FAR);
  let size = 0;
  // Between two places of the lattice, the search starts from both, each a few pixels away.
  const nx = Math.min(NW - 1, p.x >> 3), ny = Math.min(NH - 1, p.y >> 3);
  const sx = p.x % 8, sy = sx ? 0 : p.y % 8;
  const row = sx ? Math.min(NH - 1, Math.round(p.y / 8)) : ny;
  for (let k = 0; k < (sx || sy ? 2 : 1); k++) {
    const n = sx ? row * NW + nx + k : (ny + k) * NW + nx;
    if ((sx ? nx : ny) + k >= (sx ? NW : NH) || botGround[n] < 0) continue;
    botCost[n] = k ? 8 - (sx || sy) : sx || sy;
    botDir[n] = sx ? (k ? 1 : 3) : sy ? (k ? 2 : 0) : -1;
    size = heapPush(size, botCost[n] * 1024 + n);
  }
  while (size > 0) {
    const top = botHeap[0];
    const last = botHeap[--size];
    for (let i = 0; ;) {
      let c = i * 2 + 1;
      if (c < size - 1 && botHeap[c + 1] < botHeap[c]) c++;
      if (c >= size || botHeap[c] >= last) {
        botHeap[i] = last;
        break;
      }
      botHeap[i] = botHeap[c];
      i = c;
    }
    const u = top & 1023;
    if (top >> 10 > botCost[u]) continue;
    const ux = u % NW, uy = (u - ux) / NW;
    for (let d = 0; d < 4; d++) {
      const vx = ux + DX[d], vy = uy + DY[d];
      if (vx < 0 || vy < 0 || vx >= NW || vy >= NH) continue;
      const v = vy * NW + vx;
      const ground = botGround[v];
      if (ground < 0) continue;
      const cost = botCost[u] + 8 + ground + botCrowd[v] * 400;
      if (cost >= botCost[v] || size === botHeap.length) continue;
      // Bricks are shot away from the spot before them, and that must not be a shot towards the tower.
      if (ground > 0 && towerAhead(s, ux * 8, uy * 8, d, h, pierce)) continue;
      botCost[v] = cost;
      botDir[v] = botDir[u] >= 0 ? botDir[u] : d;
      size = heapPush(size, cost * 1024 + v);
    }
  }
}

function bot(s: S, slot: number): number {
  const p = s.players[slot];
  const h = s.grid.indexOf(HQ);
  if (!p || !p.alive || s.over || h < 0) return 0;
  const hqx = (h % FW) * TS, hqy = Math.floor(h / FW) * TS;
  const canFire = p.cd <= 1 && bulletsOf(s, p.id) < shellsOf(p);
  const pierce = p.rank >= TOP_RANK;
  /** Where the tank stands once it faces `d`: a change of axis lines it up, exactly as moveTank does. */
  const turned = (d: number): { x: number; y: number } => {
    if ((d & 1) === (p.d & 1)) return p;
    const x = d & 1 ? p.x : Math.round(p.x / 8) * 8;
    const y = d & 1 ? Math.round(p.y / 8) * 8 : p.y;
    return tankFree(s, x, y, p) ? { x, y } : p;
  };

  // A shell is coming: shoot it down if that is not a shot towards the tower, else step out of its line.
  if (p.shield < 10) {
    for (const b of s.bullets) {
      if (b.pl) continue;
      const horiz = (b.d & 1) === 1;
      const gap = horiz ? (p.x + 8 - b.x) * DX[b.d] : (p.y + 8 - b.y) * DY[b.d];
      const off = horiz ? b.y - (p.y + 8) : b.x - (p.x + 8);
      if (gap < 0 || gap > 72 || Math.abs(off) > 9) continue;
      if (lane(s, b.x - 8 - DX[b.d] * 8, b.y - 8 - DY[b.d] * 8, b.d, false).reach < gap - 8) continue;
      const back = (b.d + 2) & 3;
      const at = turned(back);
      const line = horiz ? b.y - (at.y + 8) : b.x - (at.x + 8);
      if (canFire && Math.abs(line) < 5 && !lane(s, at.x, at.y, back, pierce).hq) return DIR_BTN[back] | BTN.A;
      for (const sign of off >= 0 ? [-1, 1] : [1, -1]) {
        const d = horiz ? (sign < 0 ? 0 : 2) : sign < 0 ? 3 : 1;
        const to = turned(d);
        if (tankFree(s, to.x + DX[d], to.y + DY[d], p)) return DIR_BTN[d];
      }
    }
  }

  // An enemy is in line, or will be when the shell arrives: fire, turning first if need be. Never towards the tower.
  if (canFire) {
    for (const d of [p.d, (p.d + 1) & 3, (p.d + 3) & 3, (p.d + 2) & 3]) {
      const at = turned(d);
      const l = lane(s, at.x, at.y, d, pierce);
      if (!l.hq && meets(s, at.x, at.y, d, l.reach)) return (d === p.d ? 0 : DIR_BTN[d]) | BTN.A;
    }
  }

  // Between two places of the lattice there is nothing to decide: drive on to the next one.
  if ((p.d & 1 ? p.x : p.y) % 8 !== 0 && (p.d & 1 ? p.y : p.x) % 8 === 0 && tankFree(s, p.x + DX[p.d], p.y + DY[p.d], p)) return DIR_BTN[p.d];

  const rx = Math.round(p.x / 8), ry = Math.round(p.y / 8);
  routes(s, p, h);

  const far = (a: { x: number; y: number }, x: number, y: number) => Math.abs(a.x - x) + Math.abs(a.y - y);
  /** A team-mate is nearer to this spot, so it is theirs. Equally near, the lower seat takes it. */
  const theirs = (x: number, y: number) => s.players.some((q, j) => j !== slot && q.alive && (far(q, x, y) < far(p, x, y) || (far(q, x, y) === far(p, x, y) && j < slot)));
  let goal = -1;
  let best = FAR;
  // Hunt an enemy. One near the tower comes before a nearer one elsewhere, and each player takes a different one while there are enough.
  for (const e of s.enemies) {
    if (!e.alive) continue;
    const n = Math.round(e.y / 8) * NW + Math.round(e.x / 8);
    const c = botCost[n] + far(e, hqx, hqy) * 2 + (theirs(e.x, e.y) ? 160 : 0);
    if (c < best) {
      best = c;
      goal = n;
    }
  }
  // A crate nearby is worth a detour for whoever is nearest to it.
  for (const k of s.pickups) {
    const n = (k.y >> 3) * NW + (k.x >> 3);
    const c = botCost[n] * 3;
    if (c < best && !theirs(k.x, k.y)) {
      best = c;
      goal = n;
    }
  }
  if (goal < 0) {
    // Nothing to chase: wait between the tower and the gates, but never on a gate, where it would keep enemies from arriving.
    const wx = clamp(hqx + [-2, 2, -4, 4][slot & 3] * TS, 0, FIELD_W - TS);
    const wy = clamp(hqy - 3 * TS, 0, FIELD_H - TS);
    for (let n = 0; n < NW * NH; n++) {
      if (botCost[n] >= FAR || botGround[n] !== 0) continue;
      const x = (n % NW) * 8, y = Math.floor(n / NW) * 8;
      if (s.espawn.some((g) => overlap(x, y, TS, TS, g.x * TS, g.y * TS, TS, TS))) continue;
      const c = far({ x, y }, wx, wy) * 4 + botCost[n];
      if (c < best) {
        best = c;
        goal = n;
      }
    }
  }
  if (goal < 0 || botCost[goal] >= FAR) return 0;
  const d = botDir[goal];
  if (d < 0) return 0;
  // Bricks in the way are shot through; the plan only goes that way where the shot is safe.
  const next = (ry + DY[d]) * NW + rx + DX[d];
  const dig = p.x % 8 === 0 && p.y % 8 === 0 && botGround[next] > 0;
  return DIR_BTN[d] | (dig && canFire ? BTN.A : 0);
}

// ---------------------------------------------------------------- drawing

const TILE_SPR: Record<number, string> = { [BRICK]: 'brick', [STEEL]: 'steel', [HQ]: 'hq', [RUBBLE]: 'rubble', [ICE]: 'ice' };
const GROUND = '#1b1d2a';

function drawTank(g: Gfx, s: S, tk: Tank, swap: string | undefined): void {
  const frame = tk.moving && (s.t >> 2) & 1 ? 'tankB' : 'tankA';
  g.spr(frame, OX + tk.x, OY + tk.y, { rot: tk.d, swap });
  // What a tank has been through is painted on it: a player's rank, the hits a heavy has taken.
  const mark = tk.kind === 0 ? tk.rank && `rank${tk.rank}` : tk.hp < HP[tk.kind] && `dent${HP[tk.kind] - tk.hp}`;
  if (mark) g.spr(mark, OX + tk.x, OY + tk.y, { rot: tk.d });
}

/** The player's own tank: its engine ticks over while it stands, and its tracks clatter while it rolls. */
function lasting(s: S, viewer: number): Lasting[] {
  if (s.over) return [];
  const out: Lasting[] = [{ k: 'tune', tune: 'drill', a: 1 }];
  const p = s.players[viewer];
  if (p?.alive) out.push({ k: 'tank', a: 1, v: p.moving ? 1 : 0 });
  return out;
}

function draw(s: S, g: Gfx): void {
  g.clear('#0c0d14');
  g.rect(OX, OY, FIELD_W, FIELD_H, '#1b1d2a');
  for (let ty = 0; ty < FH; ty++) {
    for (let tx = 0; tx < FW; tx++) {
      const c = s.grid[ty * FW + tx];
      const kind = c & 15;
      const x = OX + tx * TS, y = OY + ty * TS;
      if (kind === WATER) g.spr((s.t >> 5) & 1 ? 'water1' : 'water0', x, y);
      // The steel around the tower flickers back to brick as it wears off.
      else if (kind === FORT) g.spr(s.fort < FORT_END && (s.t >> 3) & 1 ? 'brick' : 'steel', x, y);
      else if (TILE_SPR[kind]) g.spr(TILE_SPR[kind], x, y);
      // Where a piece of a wall has been shot away, the ground shows again.
      const pieces = c >> 4;
      if (pieces && pieces !== 15) {
        for (let q = 0; q < 4; q++) if (!(pieces & (1 << q))) g.rect(x + (q & 1) * 8, y + (q >> 1) * 8, 8, 8, GROUND);
      }
    }
  }
  for (const a of s.arrivals) g.spr((a.t >> 2) & 1 ? 'warn1' : 'warn0', OX + a.x, OY + a.y);
  for (const k of s.pickups) {
    if (k.ttl < 150 && (s.t >> 3) & 1) continue;
    g.spr('pick', OX + k.x, OY + k.y);
    g.text(PICK_LETTER[k.kind], OX + k.x + 6, OY + k.y + 5, '#ffffff');
  }
  for (const p of s.players) {
    if (!p.alive) continue;
    drawTank(g, s, p, p.id === 0 ? undefined : `p${p.id}`);
    if (p.shield > 0 && (s.t >> 1) & 1) g.spr('shield', OX + p.x, OY + p.y);
  }
  for (const e of s.enemies) {
    const flash = e.carrier && (s.t >> 3) & 1;
    drawTank(g, s, e, flash ? 'flash' : KIND_SWAP[e.kind]);
  }
  for (const b of s.bullets) g.rect(OX + b.x - 2, OY + b.y - 2, 4, 4, b.st ? '#ffffff' : b.pl ? '#fff4d6' : '#ff9a8a');
  for (let ty = 0; ty < FH; ty++) {
    for (let tx = 0; tx < FW; tx++) if (s.grid[ty * FW + tx] === BUSH) g.spr('bush', OX + tx * TS, OY + ty * TS);
  }
  for (const f of s.fx) {
    const spr = f.big ? (f.ttl > 12 ? 'boom0' : f.ttl > 6 ? 'boom1' : 'boom2') : f.ttl > 5 ? 'boom0' : 'boom1';
    g.spr(spr, OX + f.x, OY + f.y);
  }

  // HUD
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[i];
    const x = 8 + i * 62;
    g.text(`P${i + 1} ${pad(s.scores[i], 5)}`, x, 3, PLAYER_COLORS[i]);
    g.text(p.lives > 0 ? `♥${p.lives}` : 'OUT', x, 13, p.lives > 0 ? '#e43b44' : '#6b7890');
    // Rank: one stud for each step, as on the tank's rear deck.
    for (let r = 0; r < p.rank; r++) g.rect(x + 16 + r * 5, 15, 3, 3, '#ffffff');
  }
  // Enemies still to come or on the field: a marker each, and a number for those the row has no room for.
  const foes = s.queue + s.arrivals.length + s.enemies.length;
  const shown = Math.min(foes, 20);
  for (let i = 0; i < shown; i++) g.rect(OX + FIELD_W - 3 - i * 4, 234, 3, 5, '#e43b44');
  if (foes > shown) g.text(`+${foes - shown}`, OX + FIELD_W - shown * 4 - 2, 233, '#aab4c4', { align: 'right' });
  // The level's name gives way to the word FROZEN while a freeze lasts; four players leave no room for it above.
  if (s.freeze > 0) g.text('FROZEN', OX, 233, '#6fb3ff');
  else g.text(s.name.slice(0, Math.floor((FIELD_W - shown * 4 - (foes > shown ? 22 : 4)) / 6)), OX, 233, '#6b7890');

  if (s.over) {
    // The closing count: who destroyed how many of each kind of enemy. The numbers run up while it is shown.
    const n = s.players.length;
    const run = (OVER_T - s.overT) >> 2;
    g.rect(24, 62, 208, 52 + n * 12, '#0c0d14');
    g.text(s.over === 2 ? 'SECTOR CLEAR' : 'TOWER LOST', 128, 68, s.over === 2 ? '#63c74d' : '#e43b44', { align: 'center', scale: 2 });
    for (let k = 1; k <= KINDS; k++) g.spr('tankA', 44 + k * 32, 88, { rot: 2, swap: KIND_SWAP[k] });
    g.text('PTS', 226, 96, '#6b7890', { align: 'right' });
    for (let i = 0; i < n; i++) {
      const y = 110 + i * 12;
      g.text(`P${i + 1}`, 32, y, PLAYER_COLORS[i]);
      for (let k = 1; k <= KINDS; k++) g.text(String(Math.min(s.kills[i][k - 1], run)), 52 + k * 32, y, '#ffffff', { align: 'center' });
      g.text(String(s.scores[i]), 226, y, PLAYER_COLORS[i], { align: 'right' });
    }
  }
}

/**
 * A drum call more than a tune: a parade-ground snare, a bugle that keeps to the three notes a bugle
 * has, and long gaps, so the engines and the guns are what you hear. A minor.
 */
const DRILL_TUNE: Tune = {
  bpm: 108,
  key: 'A B C D E F G G#',
  tracks: [
    {
      wave: 'pulse25', env: 'lead', vol: 0.07,
      notes: `
        A4 - - A4 A4 - C5 - E5 - - - . . . . |
        E5 - - C5 C5 - A4 - E4 - - - . . . . |
        F4 - - A4 A4 - C5 - F5 - - - . . . . |
        G4 - - B4 B4 - D5 - G5 - - - . . D5 - |
        E5 - - E5 E5 - C5 - A4 - - - C5 - E5 - |
        A5 - - - E5 - - - C5 - - - A4 - - - |
        D5 - - F5 F5 - A5 - G#5 - - E5 E5 - B4 - |
        A4 - - - - - - - . . . . . . . .`,
    },
    {
      wave: 'bass', env: 'bass', vol: 0.15,
      notes: [riff('1 - . . 2 - . . 1 - . . 2 - . .', 'A2 E2', 'A2 E2', 'F2 C3', 'G2 D3', 'A2 E2', 'A2 E2'), 'D3 - . . A2 - . . E2 - . . E3 - . .', 'A2 - . . E2 - . . A2 - - - . . . .'].join(' | '),
    },
  ],
  drums: [...new Array(7).fill('k . . s s . s . k . . s s s s .'), 'k . s s k . s s k s s s s . . .'].join(' | '),
  drumVol: 0.8,
};

export const tanks: GameDef<S> = {
  id: ID,
  name: 'Brick Brigade',
  tagline: 'Hold the tower. Break the bricks.',
  genre: 'Tank defence',
  howTo: ['D-PAD drive', 'A fire', 'Crates from flashing tanks raise your rank'],
  buttons: { a: { does: 'FIRE', icon: 'btnA' } },
  // A tank drives one way at a time.
  ways: 'four',
  minPlayers: 1,
  maxPlayers: 4,
  coop: true,
  view: { w: 256, h: 240 },
  palette: {
    k: '#14151f', g: '#5d6b82', y: '#f2c14e', o: '#c8862a', w: '#fff4d6',
    r: '#b4502e', R: '#7a2f1e', m: '#d9a066', s: '#aab4c4', S: '#6b7890',
    b: '#2f6fd0', B: '#6fb3ff', G: '#2e8b3d', L: '#63c74d', e: '#e43b44',
    c: '#3ad6c6', W: '#ffffff',
    // Added after levels could carry colours of their own, which the editor letters from "a" on: X steel, Y and Z ice.
    X: '#e3e8ef', Y: '#9fd0df', Z: '#6aa3bd',
  },
  swaps: {
    p1: { y: '#63c74d', o: '#2e8b3d' },
    p2: { y: '#6fb3ff', o: '#2f6fd0' },
    p3: { y: '#ff77a8', o: '#b0305c' },
    grunt: { y: '#aab4c4', o: '#6b7890' },
    scout: { y: '#3ad6c6', o: '#1b8c84' },
    gunner: { y: '#b08cff', o: '#6a47c2' },
    heavy: { y: '#e43b44', o: '#8f1d2c' },
    flash: { y: '#ffffff', o: '#ffc0c0' },
  },
  sprites: {
    btnA: buttonArt('shell', 'w'),
    tankA: TANK_A,
    tankB: treadShift(TANK_A),
    foe: mapRows([...TANK_A].reverse(), { y: 'e', o: 'R' }),
    brick: BRICK_SPR,
    steel: STEEL_SPR,
    water0: WATER_A,
    water1: shiftRows(WATER_A, 4),
    bush: BUSH_SPR,
    ice: ICE_SPR,
    hq: HQ_SPR,
    rubble: RUBBLE_SPR,
    shield: SHIELD_SPR,
    boom0: BOOM0,
    boom1: BOOM1,
    boom2: BOOM2,
    pick: PICK_SPR,
    warn0: WARN0,
    warn1: WARN1,
    rank1: RANK1,
    rank2: RANK2,
    rank3: RANK3,
    dent1: DENT1,
    dent2: DENT2,
  },
  // The cracked brick went when walls began to go piece by piece.
  retired: { crack: BRICK_SPR },
  icon: 'tankA',
  tiles: [
    { ch: '.', name: 'Ground', color: '#1b1d2a' },
    { ch: 'B', name: 'Brick', sprite: 'brick', hint: 'Shells chip it away, a piece at a time' },
    { ch: 'S', name: 'Steel', sprite: 'steel', hint: 'Only a top-rank tank can break it' },
    { ch: 'W', name: 'Water', sprite: 'water0', hint: 'Stops tanks, not shells' },
    { ch: 'G', name: 'Bush', sprite: 'bush', hint: 'Hides tanks' },
    { ch: 'I', name: 'Ice', sprite: 'ice', hint: 'Tanks slide on when they let go' },
    { ch: 'H', name: 'HQ tower', sprite: 'hq', hint: 'Exactly one. Lose it and the match is over' },
    { ch: 'P', name: 'Player start', sprite: 'tankA', hint: 'One to four' },
    { ch: 'E', name: 'Enemy gate', sprite: 'foe', hint: 'Where enemy tanks arrive' },
  ],
  levelSize: { w: FW, h: FH },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { drill: DRILL_TUNE },
  status: (s) => ({ over: s.over > 0 && s.overT <= 0, won: s.over === 2, scores: s.scores }),
  bot,
};
