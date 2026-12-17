/**
 * Brick Brigade — co-op tank defence.
 * Guard the radio tower while waves of enemy tanks roll in from the gates.
 */
import { BTN, PLAYER_COLORS, chance, findTiles, flood, level, mapRows, overlap, px, rndInt, shiftRows, tileRows } from '../core.ts';
import { pad } from '../font.ts';
import type { BaseState, GameDef, Gfx, LevelData } from '../types.ts';

const ID = 'tanks';
const TS = 16;
const FW = 15;
const FH = 13;
const OX = 8;
const OY = 24;
const FIELD_W = FW * TS;
const FIELD_H = FH * TS;

const EMPTY = 0, BRICK = 1, CRACK = 2, STEEL = 3, WATER = 4, BUSH = 5, HQ = 6, RUBBLE = 7;
const CODE: Record<string, number> = { '.': EMPTY, B: BRICK, S: STEEL, W: WATER, G: BUSH, H: HQ, P: EMPTY, E: EMPTY };

// Directions: 0 up, 1 right, 2 down, 3 left.
const DX = [0, 1, 0, -1];
const DY = [-1, 0, 1, 0];

// Enemy kinds: 1 grunt, 2 scout, 3 heavy. Index 0 is the player.
const SPEED = [16, 9, 18, 7]; // sixteenths of a pixel per tick
const HP = [1, 1, 1, 3];
const POINTS = [0, 100, 200, 400];
const KIND_SWAP = ['', 'grunt', 'scout', 'heavy'];

const PICK_LETTER = ['S', 'R', 'F', 'B', '+', 'W'];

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
  rapid: number;
  respawn: number;
  lives: number;
  ai: number;
  carrier: boolean;
}

interface Bullet { x: number; y: number; d: number; owner: number; pl: number; spd: number }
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
  spawned: number;
  spawnCd: number;
  freeze: number;
  diff: number;
  scores: number[];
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

const CRACK_SPR = px(`
  rrrrkrrmrrrrrrrm
  rrrkkrrmrrrkrrrm
  RRRRkRRmRRkkRRRm
  mmmmmkmmmmkmmmmm
  rrrmrkkrrrrmrrrr
  rkrmrrkrrrrmrrkr
  RkkmRRRRRRRmRkkR
  mmkmmmmmmmmmmkmm
  rrrrrrrmrrkrrrrm
  rrrrrrrmrkkrrrrm
  RRRkRRRmRRkkRRRm
  mmkkmmmmmmmkmmmm
  rrkmrrrrrrrmrrrr
  rrrmrrrrkrrmrrrr
  RRRmRRRkkRRmRRRR
  mmmmmmmkmmmmmmmm
`);

const STEEL_SPR = tileRows(
  px(`
    ssssssSk
    sWWsssSk
    sWssssSk
    ssssssSk
    ssssssSk
    ssssssSk
    SSSSSSSk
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
    '.BB.BB.B.BB.BB.',
    '.BB.BB.B.BB.BB.',
    '.BB.BB.S.BB.BB.',
    '.BB.BB...BB.BB.',
    '......G.G......',
    'S.BB.GGGGG.BB.S',
    '......G.G......',
    '.BB.BB...BB.BB.',
    '.BB.BB.B.BB.BB.',
    '......BBB......',
    '..P.P.BHB.P.P..',
  ], { difficulty: 1, enemies: 10 }),
  level(ID, 'River Crossing', [
    'E......E......E',
    '...............',
    '.B.B.B.B.B.B.B.',
    '.B.B.B.B.B.B.B.',
    '...............',
    'WWWW..WWW..WWWW',
    'WWWW..WWW..WWWW',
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
        const c = v < 30 ? 'B' : v < 35 + d ? 'S' : v < 41 + d ? 'W' : v < 52 ? 'G' : '.';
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
    shield: 0, rapid: 0, respawn: 0, lives: 3, ai: 30, carrier: false,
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
    t: 0, rng: o.seed | 0, sfx: [],
    name: lv.name, grid,
    players: [], enemies: [], bullets: [], pickups: [], fx: [],
    pspawn, espawn,
    queue: Math.max(1, Math.min(60, Number(lv.props?.enemies ?? 8 + diff * 3))),
    spawned: 0, spawnCd: 60, freeze: 0, diff,
    scores: new Array(o.players).fill(0),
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

function solidAt(s: S, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= FW || ty >= FH) return true;
  const c = s.grid[ty * FW + tx];
  return c === BRICK || c === CRACK || c === STEEL || c === WATER || c === HQ || c === RUBBLE;
}

function tankFree(s: S, x: number, y: number, self: Tank | null): boolean {
  if (x < 0 || y < 0 || x + TS > FIELD_W || y + TS > FIELD_H) return false;
  const x0 = (x + 1) >> 4, x1 = (x + 14) >> 4, y0 = (y + 1) >> 4, y1 = (y + 14) >> 4;
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) if (solidAt(s, tx, ty)) return false;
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

function moveTank(s: S, tk: Tank, d: number, spd: number): boolean {
  if (tk.d !== d) {
    if ((d & 1) !== (tk.d & 1)) {
      // Changing axis: line up with the half-tile grid so corridors are easy to enter.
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

function bulletsOf(s: S, id: number): number {
  let n = 0;
  for (const b of s.bullets) if (b.owner === id) n++;
  return n;
}

function fire(s: S, tk: Tank): void {
  const pl = tk.kind === 0 ? 1 : 0;
  s.bullets.push({ x: tk.x + 8 + DX[tk.d] * 8, y: tk.y + 8 + DY[tk.d] * 8, d: tk.d, owner: tk.id, pl, spd: pl ? 4 : 3 });
  if (pl) s.sfx.push('shoot');
}

function boom(s: S, x: number, y: number, big: number): void {
  s.fx.push({ x, y, big, ttl: big ? 18 : 10 });
}

function spawnPickup(s: S): void {
  for (let i = 0; i < 30; i++) {
    const tx = rndInt(s, FW);
    const ty = 1 + rndInt(s, FH - 3);
    if (s.grid[ty * FW + tx] !== EMPTY) continue;
    s.pickups.push({ x: tx * TS, y: ty * TS, kind: rndInt(s, PICK_LETTER.length), ttl: 720 });
    return;
  }
}

function killEnemy(s: S, e: Tank, slot: number): void {
  e.alive = false;
  if (slot >= 0 && slot < s.scores.length) s.scores[slot] += POINTS[e.kind];
  boom(s, e.x, e.y, 1);
  s.sfx.push('boom');
  if (e.carrier) spawnPickup(s);
}

function killPlayer(s: S, p: Tank): void {
  p.alive = false;
  p.lives--;
  p.respawn = p.lives > 0 ? 90 : 0;
  p.rapid = 0;
  boom(s, p.x, p.y, 1);
  s.sfx.push('die');
}

function lose(s: S): void {
  if (s.over) return;
  s.over = 1;
  s.overT = 150;
  s.sfx.push('lose');
}

/** A bullet touches tile (tx, ty). Returns true if the bullet stops there. */
function hitTile(s: S, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= FW || ty >= FH) return false;
  const i = ty * FW + tx;
  const c = s.grid[i];
  if (c === BRICK) {
    s.grid[i] = CRACK;
    s.sfx.push('hit');
    return true;
  }
  if (c === CRACK) {
    s.grid[i] = EMPTY;
    s.sfx.push('hit');
    return true;
  }
  if (c === STEEL) {
    s.sfx.push('tink');
    return true;
  }
  if (c === HQ) {
    s.grid[i] = RUBBLE;
    boom(s, tx * TS, ty * TS, 1);
    s.sfx.push('bigboom');
    lose(s);
    return true;
  }
  return false;
}

function applyPickup(s: S, p: Tank, kind: number): void {
  s.scores[p.id] += 50;
  s.sfx.push('power');
  if (kind === 0) p.shield = 420;
  else if (kind === 1) p.rapid = 720;
  else if (kind === 2) s.freeze = 480;
  else if (kind === 3) {
    for (const e of s.enemies) if (e.alive) killEnemy(s, e, p.id);
  } else if (kind === 4) p.lives = Math.min(9, p.lives + 1);
  else {
    // Repair: mend cracked bricks and rebuild the wall around the HQ.
    for (let i = 0; i < s.grid.length; i++) if (s.grid[i] === CRACK) s.grid[i] = BRICK;
    const h = s.grid.indexOf(HQ);
    if (h >= 0) {
      const hx = h % FW;
      const hy = (h - hx) / FW;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const tx = hx + dx, ty = hy + dy;
          if ((dx === 0 && dy === 0) || tx < 0 || ty < 0 || tx >= FW || ty >= FH) continue;
          const i = ty * FW + tx;
          if (s.grid[i] !== EMPTY) continue;
          const busy = (t: Tank) => t.alive && overlap(tx * TS, ty * TS, TS, TS, t.x + 1, t.y + 1, 14, 14);
          if (s.players.some(busy) || s.enemies.some(busy)) continue;
          s.grid[i] = BRICK;
        }
      }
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
    e.d = rndInt(s, 4);
  } else {
    const ax = Math.abs(tx - e.x), ay = Math.abs(ty - e.y);
    const horiz = ax > ay ? chance(s, 2, 3) : chance(s, 1, 3);
    e.d = horiz ? (tx > e.x ? 1 : 3) : ty > e.y ? 2 : 0;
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
    if (p.rapid > 0) p.rapid--;
    if (p.cd > 0) p.cd--;
    const d = inp & BTN.UP ? 0 : inp & BTN.DOWN ? 2 : inp & BTN.LEFT ? 3 : inp & BTN.RIGHT ? 1 : -1;
    if (d >= 0) moveTank(s, p, d, SPEED[0]);
    if (inp & BTN.A && p.cd === 0 && bulletsOf(s, p.id) < (p.rapid > 0 ? 3 : 1)) {
      fire(s, p);
      p.cd = p.rapid > 0 ? 8 : 14;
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

  // Enemy gates
  if (s.queue > 0) {
    if (s.spawnCd > 0) s.spawnCd--;
    else if (s.enemies.length < 3 + s.players.length && s.espawn.length > 0) {
      const sp = s.espawn[s.spawned % s.espawn.length];
      const x = sp.x * TS, y = sp.y * TS;
      const busy = (t: Tank) => t.alive && overlap(x, y, TS, TS, t.x, t.y, TS, TS);
      if (s.players.some(busy) || s.enemies.some(busy)) {
        s.spawnCd = 20;
        s.spawned++; // try the next gate
        if (s.spawned % s.espawn.length === 0) s.spawnCd = 40;
      } else {
        const r = rndInt(s, 100);
        const kind = r < 6 + s.diff * 6 ? 3 : r < 28 + s.diff * 9 ? 2 : 1;
        const e = newTank(s.nextId++, x, y, kind);
        e.carrier = (s.queue & 3) === 2;
        s.enemies.push(e);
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
      // A shell is wide enough to chew both tiles when it runs along a seam.
      let stop: boolean;
      if (b.d & 1) {
        const a = hitTile(s, b.x >> 4, (b.y - 2) >> 4);
        const c = ((b.y - 2) >> 4) !== ((b.y + 1) >> 4) ? hitTile(s, b.x >> 4, (b.y + 1) >> 4) : false;
        stop = a || c;
      } else {
        const a = hitTile(s, (b.x - 2) >> 4, b.y >> 4);
        const c = ((b.x - 2) >> 4) !== ((b.x + 1) >> 4) ? hitTile(s, (b.x + 1) >> 4, b.y >> 4) : false;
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
          if (p.shield > 0) s.sfx.push('tink');
          else killPlayer(s, p);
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

  // Outcome
  if (!s.over) {
    if (s.players.every((p) => !p.alive && p.lives <= 0)) lose(s);
    else if (s.queue === 0 && s.enemies.length === 0) {
      s.over = 2;
      s.overT = 150;
      s.sfx.push('win');
    }
  }
}

// ---------------------------------------------------------------- drawing

const TILE_SPR: Record<number, string> = { [BRICK]: 'brick', [CRACK]: 'crack', [STEEL]: 'steel', [HQ]: 'hq', [RUBBLE]: 'rubble' };

function drawTank(g: Gfx, s: S, tk: Tank, swap: string | undefined): void {
  const frame = tk.moving && (s.t >> 2) & 1 ? 'tankB' : 'tankA';
  g.spr(frame, OX + tk.x, OY + tk.y, { rot: tk.d, swap });
}

function draw(s: S, g: Gfx): void {
  g.clear('#0c0d14');
  g.rect(OX, OY, FIELD_W, FIELD_H, '#1b1d2a');
  for (let ty = 0; ty < FH; ty++) {
    for (let tx = 0; tx < FW; tx++) {
      const c = s.grid[ty * FW + tx];
      if (c === WATER) g.spr((s.t >> 5) & 1 ? 'water1' : 'water0', OX + tx * TS, OY + ty * TS);
      else if (TILE_SPR[c]) g.spr(TILE_SPR[c], OX + tx * TS, OY + ty * TS);
    }
  }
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
  for (const b of s.bullets) g.rect(OX + b.x - 2, OY + b.y - 2, 4, 4, b.pl ? '#fff4d6' : '#ff9a8a');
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
  }
  g.text(s.name, OX, 233, '#6b7890');
  g.text(`FOES ${s.queue + s.enemies.length}`, OX + FIELD_W, 233, '#aab4c4', { align: 'right' });
  if (s.freeze > 0) g.text('FROZEN', 128, 13, '#6fb3ff', { align: 'center' });

  if (s.over) {
    g.rect(48, 100, 160, 40, '#0c0d14');
    g.text(s.over === 2 ? 'SECTOR CLEAR' : 'TOWER LOST', 128, 108, s.over === 2 ? '#63c74d' : '#e43b44', { align: 'center', scale: 2 });
  }
}

export const tanks: GameDef<S> = {
  id: ID,
  name: 'Brick Brigade',
  tagline: 'Hold the tower. Break the bricks.',
  genre: 'Tank defence',
  howTo: ['D-PAD drive', 'A fire', 'Grab crates dropped by flashing tanks'],
  minPlayers: 1,
  maxPlayers: 4,
  coop: true,
  view: { w: 256, h: 240 },
  palette: {
    k: '#14151f', g: '#5d6b82', y: '#f2c14e', o: '#c8862a', w: '#fff4d6',
    r: '#b4502e', R: '#7a2f1e', m: '#d9a066', s: '#aab4c4', S: '#6b7890',
    b: '#2f6fd0', B: '#6fb3ff', G: '#2e8b3d', L: '#63c74d', e: '#e43b44',
    c: '#3ad6c6', W: '#ffffff',
  },
  swaps: {
    p1: { y: '#63c74d', o: '#2e8b3d' },
    p2: { y: '#6fb3ff', o: '#2f6fd0' },
    p3: { y: '#ff77a8', o: '#b0305c' },
    grunt: { y: '#aab4c4', o: '#6b7890' },
    scout: { y: '#3ad6c6', o: '#1b8c84' },
    heavy: { y: '#e43b44', o: '#8f1d2c' },
    flash: { y: '#ffffff', o: '#ffc0c0' },
  },
  sprites: {
    tankA: TANK_A,
    tankB: treadShift(TANK_A),
    foe: mapRows([...TANK_A].reverse(), { y: 'e', o: 'R' }),
    brick: BRICK_SPR,
    crack: CRACK_SPR,
    steel: STEEL_SPR,
    water0: WATER_A,
    water1: shiftRows(WATER_A, 4),
    bush: BUSH_SPR,
    hq: HQ_SPR,
    rubble: RUBBLE_SPR,
    shield: SHIELD_SPR,
    boom0: BOOM0,
    boom1: BOOM1,
    boom2: BOOM2,
    pick: PICK_SPR,
  },
  icon: 'tankA',
  tiles: [
    { ch: '.', name: 'Ground', color: '#1b1d2a' },
    { ch: 'B', name: 'Brick', sprite: 'brick', hint: 'Breaks after two hits' },
    { ch: 'S', name: 'Steel', sprite: 'steel', hint: 'Cannot be destroyed' },
    { ch: 'W', name: 'Water', sprite: 'water0', hint: 'Stops tanks, not shells' },
    { ch: 'G', name: 'Bush', sprite: 'bush', hint: 'Hides tanks' },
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
  status: (s) => ({ over: s.over > 0 && s.overT <= 0, won: s.over === 2, scores: s.scores }),
};
