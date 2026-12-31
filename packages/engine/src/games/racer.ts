/**
 * Turbo Lane — top-down road race for one to four drivers.
 * Thread the traffic, top up the tank, hit the boost pads and be first over the line.
 *
 * The track is a tall strip of tiles that every driver climbs from the grid at
 * the bottom to the finish line at the top. A race of several laps joins the top
 * edge back onto the bottom edge, so the course is the map repeated end to end.
 * Only what moves lives in the state; tiles are read from the level every tick.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, clamp, feelFor, sfxFor, findTiles, level, mapRows, overlap, px, rnd32, rndInt, shiftRows, tileRows } from '../core.ts';
import { pad } from '../font.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, GameStatus, Gfx, InitOpts, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'racer';
const TS = 16;
const TW = 16; // track width in tiles
const FP = 256; // sub-pixels per pixel
const VIEW_W = 256;
const VIEW_H = 240;
const DASH_Y = 216; // top of the dashboard
const CAR_SY = 170; // where the viewer's car sits on screen
const CAR_W = 12;
const CAR_H = 16;

const COUNTDOWN = 180;
const GRACE = 20 * 60; // the race ends this long after the first finisher
const IDLE = 10 * 60; // no buttons for this long: the driver has walked away
const RESULTS = 240; // how long the final table is shown
const PLACE_PTS = [1000, 600, 400, 250];
const ORD = ['1ST', '2ND', '3RD', '4TH'];

// Speeds in sub-pixels per tick.
const V_ROAD = 576;
const V_NITRO = 768;
const V_BOOST = 832;
const V_GRASS = 232;
const V_SAND = 196;
const V_EMPTY = 256;
const ACC_LOW = 11;
const ACC_HIGH = 6;
const ACC_HOT = 16;
const COAST = 3;
const BRAKE = 14;
const DRAG = 5;
const DRAG_OFF = 16;
const STEER = 448;
const STEER_ACC = 64;
const FUEL_MAX = 3000;
const FUEL_CAN = 1200;
const CAN_BACK = 300; // ticks until a can a driver has emptied is full again for them
const NITRO_MAX = 360;
const NITRO_MIN = 60; // needed to light the burner
const BOOST_T = 80;
const SPIN_T = 54;
const SLIDE_T = 40;
const CRASH_DV = 180; // closing speed that turns a shunt into a spin

// Traffic kinds: 0 cruiser, 1 lane-changing pickup, 2 truck.
const TR_W = [12, 12, 16];
const TR_H = [16, 16, 24];
const TR_V = [280, 340, 215];
const TR_SPR = ['sedan', 'pickup', 'truck'];
const TR_SWAP = ['tA', 'tB', 'tC', 'tD'];
const TR_LAT = 150;
const SLOT = 48; // traffic is decided once per 48 px of course
const AHEAD = 200; // and appears this far in front of a driver, just off screen
const KEEP_AHEAD = 330;
const KEEP_BEHIND = 150;

// What a tile is to a car.
const ROAD = 0;
const GRASS = 1;
const SAND = 2;
const SOLID = 3;
const WATER = 4;
const KIND: Record<string, number> = {
  '.': ROAD, ',': ROAD, S: ROAD, F: ROAD, o: ROAD, b: ROAD, f: ROAD,
  g: GRASS, m: GRASS, s: SAND,
  t: SOLID, p: SOLID, r: SOLID, h: SOLID, x: SOLID, '#': SOLID, w: WATER,
};
const kindOf = (ch: string): number => KIND[ch] ?? GRASS;
const isRoad = (ch: string): boolean => KIND[ch] === ROAD;
/** Asphalt underfoot, whether or not something stands on it. */
const isPaved = (ch: string): boolean => KIND[ch] === ROAD || ch === 'x';
const isSoft = (ch: string): boolean => {
  const k = kindOf(ch);
  return k === GRASS || k === SAND;
};

/** Tile at column `tx` of course row `row`. Rows repeat every lap; beyond the sides is solid. */
function tileAt(lv: LevelData, tx: number, row: number): string {
  if (tx < 0 || tx >= lv.w) return '#';
  const r = ((row % lv.h) + lv.h) % lv.h;
  return lv.tiles[r]?.[tx] ?? 'g';
}

interface Car {
  /** Left and top of the 12x16 sprite, in sub-pixels of course space. */
  x: number;
  y: number;
  /** Forward and sideways speed, sub-pixels per tick. */
  v: number;
  vx: number;
  fuel: number;
  nitro: number;
  burn: number; // 1 while the nitro is lit
  boost: number; // ticks of boost pad left
  spin: number; // ticks of spin-out left
  res: number; // after the spin: 1 put back on the road, 2 the same but out of water
  inv: number; // ticks of ghosting after a crash
  slide: number; // ticks of oil slide left
  lap: number; // laps completed
  lt: number; // tick of the latest lap line
  place: number; // 0 racing, 1..4 finished
  fin: number; // race ticks at the finish
  st: number; // steering shown: -1, 0, 1
  pad: number; // course row of the latest boost pad
  idle: number;
  bump: number; // cooldown between bump sounds
  bon: number; // bonus points
}

interface Traf {
  k: number;
  x: number;
  y: number;
  v: number;
  bv: number; // cruising speed
  vx: number;
  tx: number; // lane it is steering for, pixels
  c: number; // colour
  sl: number; // slot it was spawned for
  cd: number;
  nm: number; // bit per driver: squeezed past closely
  dn: number; // bit per driver: near miss settled
  hit: number; // wobble ticks after a bump
}

interface Fx { k: number; x: number; y: number; t: number; p: number }

interface S extends BaseState {
  seed: number;
  laps: number;
  fy: number; // finish row
  sy: number; // start line, course pixels
  len: number; // start to finish, pixels
  diff: number;
  limit: number; // tick at which the race is called off
  cars: Car[];
  traf: Traf[];
  sl: number[]; // per driver: next traffic slot to decide
  got: number[]; // triples: fuel can cell, tick it returns, driver who took it
  fx: Fx[];
  scores: number[];
  placed: number;
  first: number; // tick of the first finish
  over: number;
  overT: number;
}

// ---------------------------------------------------------------- art

/** Lay `top` over `base` at (ox, oy); transparent pixels let the base show through. */
function over(base: string[], top: string[], ox = 0, oy = 0): string[] {
  return base.map((row, y) => {
    const t = top[y - oy];
    if (!t) return row;
    let out = '';
    for (let x = 0; x < row.length; x++) {
      const c = t[x - ox];
      out += c && c !== '.' ? c : row[x];
    }
    return out;
  });
}

/** Lean a car into a turn: the nose slides a pixel towards `dir`, the tail the other way. */
function lean(rows: string[], dir: number): string[] {
  return rows.map((r, i) => {
    const sh = i < 5 ? dir : i >= 11 ? -dir : 0;
    return sh < 0 ? r.slice(1) + '.' : sh > 0 ? '.' + r.slice(0, -1) : r;
  });
}

/** Scroll a sprite upwards by n rows, wrapping around. */
function rollRows(rows: string[], n: number): string[] {
  return [...rows.slice(n), ...rows.slice(0, n)];
}

const CAR = px(`
  ....kkkk....
  ...kYyyok...
  ..kYyyyyok..
  .kkyyWWyykk.
  .kkyyWWyykk.
  .kYyyWWyyok.
  .kYIIIIIIok.
  .kyIiiIIIok.
  .kyooooooyk.
  .kyooooooyk.
  .kkIIIIIIkk.
  .kkyyWWyykk.
  .kkyyWWyykk.
  .kYyyWWyyok.
  .kkkkkkkkkk.
  .krrkkkkrrk.
`);

const SEDAN = px(`
  ..kkkkkkkk..
  .kYyyyyyyok.
  .kYyyyyyyok.
  .kyyyyyyyok.
  .kkiiiiiikk.
  .kkIiiiiIkk.
  .kYyyyyyyok.
  .kYyyyyyyok.
  .kYyyyyyyok.
  .kyyyyyyyok.
  .kkIIIIIIkk.
  .kkiiiiiikk.
  .kYyyyyyyok.
  .kyyyyyyyok.
  .krryyyyrrk.
  ..kkkkkkkk..
`);

const PICKUP = px(`
  ..kkkkkkkk..
  .kYyyyyyyok.
  .kYyyyyyyok.
  .kkiiiiiikk.
  .kkIiiiiIkk.
  .kYyyyyyyok.
  .kYyyyyyyok.
  .kkkkkkkkkk.
  .kyMMMMMMok.
  .kyMmmmmMok.
  .kyMmuumMok.
  .kyMmuumMok.
  .kyMmmmmMok.
  .kyMMMMMMok.
  .krryyyyrrk.
  ..kkkkkkkk..
`);

const TRUCK = px(`
  ...kkkkkkkkkk...
  ..kYyyyyyyyyok..
  ..kYyyyyyyyyok..
  ..kkiiiiiiiikk..
  ..kkIiiiiiiIkk..
  ..kYyyyyyyyyok..
  ..kyyyyyyyyyok..
  .kkkkkkkkkkkkkk.
  .kmmmmmmmmmmmMk.
  .kmWWWWWWWWWmMk.
  .kmWWWWWWWWWmMk.
  .kmWWWWWWWWWmMk.
  .kmWWyyyyyWWmMk.
  .kmWWyyyyyWWmMk.
  .kmWWWWWWWWWmMk.
  .kmWWWWWWWWWmMk.
  .kmWWWWWWWWWmMk.
  .kmWWWWWWWWWmMk.
  .kmWWWWWWWWWmMk.
  .kmWWWWWWWWWmMk.
  .kmmmmmmmmmmmMk.
  .kMMMMMMMMMMMMk.
  .krrkkkkkkkkrrk.
  ..kk........kk..
`);

const ROAD_SPR = px(`
  aaaaaaaaaaaaaaaa
  aaaaaaaaaaAaaaaa
  aadaaaaaaaaaaaaa
  aaaaaaaaaaaaaaaa
  aaaaaaaAaaaaaaaa
  aaaaaaaaaaaaadaa
  aaaaaaaaaaaaaaaa
  aaaAaaaaaaaaaaaa
  aaaaaaaaaadaaaaa
  aaaaaaaaaaaaaaaa
  aaaaaadaaaaaaaAa
  aaaaaaaaaaaaaaaa
  aAaaaaaaaaaaaaaa
  aaaaaaaaaAaaaaaa
  aaaaaaaaaaaaadaa
  aaaaaaaaaaaaaaaa
`);

// A dashed line down the left edge: lanes are one tile wide.
const LANE_SPR = over(ROAD_SPR, px(`
  ll
  ll
  ll
  ll
  ll
  ll
  ll
  ll
`), 0, 4);

const GRID_SPR = over(ROAD_SPR, px(`
  WWWWWWWWWWWWWW
  WWWWWWWWWWWWWW
  WW..........WW
  WW..........WW
  WW..........WW
  WW..........WW
`), 1, 1);

const FINISH_SPR = tileRows(px(`
  WWWWkkkk
  WWWWkkkk
  WWWWkkkk
  WWWWkkkk
  kkkkWWWW
  kkkkWWWW
  kkkkWWWW
  kkkkWWWW
`), 2, 2);

const GRASS0 = px(`
  gggggggggggggggg
  ggggggggggggLggg
  ggGggggggggLgLgg
  gGgGgggggggggggg
  gggggggggggggggg
  ggggggggGggggggg
  gggggggGgGgggggg
  gggggggggggggggg
  gggLgggggggggggg
  ggLgLggggggggGgg
  ggggggggggggGgGg
  gggggggggggggggg
  gggggggLgggggggg
  gGggggLgLggggggg
  GgGggggggggggggg
  gggggggggggggggg
`);

const GRASS1 = px(`
  gggggggggggggggg
  gggggggggggggggg
  gggggGgggggggggg
  ggggGgGggggggggg
  ggggggggggggLggg
  gggggggggggLgLgg
  gggggggggggggggg
  gggggggggggggggg
  gGgggggggggggggg
  GgGggggggLgggggg
  ggggggggLgLggggg
  gggggggggggggggg
  gggggggggggggGgg
  ggggggggggggGgGg
  gggggggggggggggg
  gggggggggggggggg
`);

const FLOWER_SPR = px(`
  gggggggggggggggg
  gggpgggggggggggg
  ggpypggggggWgggg
  gggpggggggWyWggg
  gggGgggggggWgggg
  gggggggggggGgggg
  gggggggggggggggg
  ggggggWggggggggg
  gggggWyWgggggpgg
  ggggggWgggggpypg
  ggggggGggggggpgg
  gggggggggggggGgg
  ggLggggggggggggg
  gLgLgggggpgggggg
  ggggggggpypggggg
  gggggggggpgggggg
`);

const SAND_SPR = px(`
  ssssssssssssssss
  sssSssssssssssss
  sssssssssszsssss
  ssssssssssssssSs
  ssssszssssssssss
  ssssssssSsssssss
  sSssssssssssssss
  sssssssssssszsss
  ssssSsssssssssss
  ssssssssssssssss
  sssssssssSssssss
  szssssssssssssSs
  ssssssszssssssss
  ssssssssssssssss
  sssSsssssssSssss
  ssssssssssssssss
`);

const TREE_SPR = px(`
  gggggggggggggggg
  gggggTTTTTTggggg
  gggTTLLLLGGTTggg
  ggTLLLLLGGGGGTgg
  gTLLLLLGGGGGGGTg
  gTLLLLGGGGGGGGTg
  TLLLLGGGGGGGGTTT
  TLLLGGGGGGGGGTTT
  TLLGGGGGGGGGTTTT
  TLGGGGGGGGGTTTTT
  gTGGGGGGGGTTTTTg
  gTGGGGGGTTTTTTTg
  ggTTGGTTTTTTTTgg
  gggTTTTTTTTTTggg
  gggggGGGGGGggggg
  gggggggggggggggg
`);

const PALM_SPR = px(`
  ssssssssssssssss
  ssTGssssssssGTss
  sTGLGssssssGLGTs
  ssGLLGssssGLLGss
  sssGLLGssGLLGsss
  ssssGLLGGLLGssss
  sTGGGGLuuLGGGGTs
  TGLLLLuUUuLLLLGT
  sTGGGGLuuLGGGGTs
  ssssGLLGGLLGssss
  sssGLLGssGLLGsss
  ssGLLGssssGLLGss
  sTGLGssssssGLGTs
  ssTGssssssssGTss
  ssssssSSSSSSssss
  ssssssssssssssss
`);

const ROCK_SPR = px(`
  ssssssssssssssss
  ssssssssssssssss
  ssssssskkkksssss
  ssssskkmmmmkksss
  sssskmmWmmmMMkss
  ssskmmWmmmmMMMks
  sskmmmmmmmMMMMks
  sskmmmmmmMMMMMMk
  skmmmmmmMMMMMMMk
  skmmmmMMMMMMMMMk
  skMmMMMMMMMMMMks
  sskMMMMMMMMMMkSs
  ssskkkkkkkkkkSSs
  ssssSSSSSSSSSSss
  ssssssssssssssss
  ssssssssssssssss
`);

const HOUSE_SPR = px(`
  gggggggggggggggg
  gkkkkkkkkkkkkkkg
  gkrrrrrrrrrrrrkg
  gkrrrrrrrrrrrrkg
  gkrrrrrrrMMrrrkg
  gkrrrrrrrMMrrrkg
  gkRRRRRRRRRRRRkg
  gkrrrrrrrrrrrrkg
  gkrrrrrrrrrrrrkg
  gkrrrrrrrrrrrrkg
  gkRRRRRRRRRRRRkg
  gkwwwwwwwwwwwwkg
  gkwiiwwuuwwiiwkg
  gkwiiwwuuwwiiwkg
  gkkkkkkkkkkkkkkg
  gggggggggggggggg
`);

const WATER_SPR = px(`
  bbbbbbbbbbbbbbbb
  bbbBBbbbbbbbbbbb
  bbBbbBbbbbbBBbbb
  bbbbbbbbbbBbbBbb
  bbbbbbbbbbbbbbbb
  bbbbbbBBbbbbbbbb
  bbbbbBbbBbbbbbbb
  DDbbbbbbbbbbbDDb
  bbbbbbbbbbbbbbbb
  bBBbbbbbbBBbbbbb
  BbbBbbbbBbbBbbbb
  bbbbbbbbbbbbbbbb
  bbbbbbbDDbbbbbbb
  bbbbBBbbbbbbbbbb
  bbbBbbBbbbbbBBbb
  bbbbbbbbbbbbbbbb
`);

const BARRIER_SPR = px(`
  aaaaaaaaaaaaaaaa
  akkkkkkkkkkkkkka
  kWWrrrWWWrrrWWWk
  kWrrrWWWrrrWWWrk
  krrrWWWrrrWWWrrk
  krrWWWrrrWWWrrrk
  kmmmmmmmmmmmmmmk
  kMMMMMMMMMMMMMMk
  kkkkkkkkkkkkkkkk
  kWWrrrWWWrrrWWWk
  kWrrrWWWrrrWWWrk
  krrrWWWrrrWWWrrk
  krrWWWrrrWWWrrrk
  kmmmmmmmmmmmmmmk
  kMMMMMMMMMMMMMMk
  akkkkkkkkkkkkkka
`);

const OIL_SPR = over(ROAD_SPR, px(`
  ................
  ................
  .....qqqq.......
  ...qqqqqqqq.....
  ..qqqQQqqqqqq...
  ..qqQqqqqqqqqq..
  .qqqqqqqqqqqqq..
  .qqqqqqqqqQqqqq.
  .qqqqqqqqqqQqqq.
  ..qqqqqqqqqqqqq.
  ..qqqqqqqqqqqq..
  ...qqqqqqqqqq...
  ....qqqqqqqq....
  ......qqqq......
  ................
  ................
`));

const BOOST_SPR = px(`
  dddddddddddddddd
  ddddddyyyydddddd
  dddddyyooyyddddd
  ddddyyoddoyydddd
  dddyyoddddoyyddd
  ddyyoddddddoyydd
  dyyoddddddddoyyd
  dddddddddddddddd
  dddddddddddddddd
  ddddddyyyydddddd
  dddddyyooyyddddd
  ddddyyoddoyydddd
  dddyyoddddoyyddd
  ddyyoddddddoyydd
  dyyoddddddddoyyd
  dddddddddddddddd
`);

const CAN_SPR = px(`
  ................
  ................
  .....kkkk.......
  ....kmmmmk.kk...
  ...kkkkkkkkyyk..
  ...krrrrrrrkk...
  ...krRrrrrrrk...
  ...krrWWWWrrk...
  ...krrWrrrrrk...
  ...krrWWWrrrk...
  ...krrWrrrrrk...
  ...krrWrrrrrk...
  ...krrrrrrRrk...
  ...kRRRRRRRRk...
  ....kkkkkkkk....
  ................
`);

// Foam where water meets land.
const SHORE_V = px(`
  WB
  BB
  B.
  WB
  BB
  B.
  BB
  WB
`);

const SHORE_H = px(`
  WBBWBBBW
  B.BB.B.B
`);

// Road edging. Kerbs are drawn in half-tile pieces so corners can be cut on the diagonal.
const KERB_V = px(`
  Rrr
  Rrr
  Rrr
  Rrr
  mWW
  mWW
  mWW
  mWW
`);

const KERB_H = px(`
  RRRRmmmm
  rrrrWWWW
  rrrrWWWW
`);

/** Corner of a road tile handed back to the verge (top-left as drawn). */
const CUT_G = px(`
  gggggggW
  ggggggWr
  gggggWr.
  ggggWr..
  gggWr...
  ggWr....
  gWr.....
  Wr......
`);

/** Corner of a verge tile paved over (bottom-right as drawn). */
const FILL_SPR = px(`
  .......W
  ......Wr
  .....Wra
  ....Wraa
  ...Wraaa
  ..Wraaaa
  .Wraaaaa
  Wraaaaaa
`);

const SPARK0 = px(`
  ................
  ................
  ................
  ................
  .......ee.......
  ......eyye......
  .....eyWWye.....
  ....eyWWWWye....
  ....eyWWWWye....
  .....eyWWye.....
  ......eyye......
  .......ee.......
  ................
  ................
  ................
  ................
`);

const SPARK1 = px(`
  ................
  .......e........
  ..e....e....e...
  ...e..eye..e....
  ....eeyyyee.....
  ....eyyWyye.....
  ...eyyWWWyye....
  .eeyyWWWWWyyee..
  ...eyyWWWyye....
  ....eyyWyye.....
  ....eeyyyee.....
  ...e..eye..e....
  ..e....e....e...
  .......e........
  ................
  ................
`);

const SPARK2 = px(`
  ................
  ....m......m....
  ...m..m..m..m...
  ......mMMm......
  ..m.mM....Mm.m..
  ....M......M....
  ...mM......Mm...
  ...mM......Mm...
  ....M......M....
  ..m.mM....Mm.m..
  ......mMMm......
  ...m..m..m..m...
  ....m......m....
  ................
  ................
  ................
`);

const SPLASH0 = px(`
  ................
  ................
  ................
  ................
  ......BBBB......
  ....BBWWWWBB....
  ...BWWBBBBWWB...
  ...BWBbbbbBWB...
  ...BWBbbbbBWB...
  ...BWWBBBBWWB...
  ....BBWWWWBB....
  ......BBBB......
  ................
  ................
  ................
  ................
`);

const SPLASH1 = px(`
  ................
  .....B....B.....
  ..B....BB....B..
  .....BBWWBB.....
  ...BBWW..WWBB...
  ..BWW......WWB..
  ..BW........WB..
  .BW..........WB.
  .BW..........WB.
  ..BW........WB..
  ..BWW......WWB..
  ...BBWW..WWBB...
  .....BBWWBB.....
  ..B....BB....B..
  .....B....B.....
  ................
`);

const DUST_SPR = px(`
  ..zz....
  .zssz.z.
  zsSsszsz
  .zsszzsz
  ..zz.zz.
  ........
`);

const FLAME0 = px(`
  .eyye.
  eyWWye
  eyWWye
  .eyye.
  .eyye.
  ..ee..
  ..ee..
`);

const FLAME1 = px(`
  .eyye.
  eyWWye
  .eyye.
  ..ee..
  ..e...
  ......
  ......
`);

// ---------------------------------------------------------------- tracks

interface Spec {
  name: string;
  seed: number;
  diff: number;
  laps: number;
  /** 0 meadow, 1 coast, 2 desert, 3 forest, 4 lakes, 5 village. */
  theme: number;
  /** Stretches of road, start to finish: [rows, centre column, lanes]. */
  segs: number[][];
  /** Leave out oil, barriers, fuel and pads (the fallback track). */
  bare?: boolean;
}

const START_ROWS = 9;
const FINISH_ROWS = 10;
const FINISH_ROW = 6;
const HOME_L = 5;
const HOME_R = 11;
/** Rows between sideways steps of the road, by difficulty. */
const RATE = [4, 4, 3, 3, 2, 2];
const OIL_GAP = [0, 64, 48, 38, 30, 24];
const BAR_GAP = [0, 0, 84, 64, 50, 40];

/** A repeatable 32-bit value for a pair of numbers. */
function hash(a: number, b: number): number {
  const r = { rng: (a ^ Math.imul(b + 1, 0x9e3779b1)) | 0 };
  rnd32(r);
  return rnd32(r);
}

function scenery(theme: number, r: { rng: number }, dist: number, left: boolean, band: number): string {
  const v = rndInt(r, 100);
  switch (theme) {
    case 1: // coast: beach and sea to the left, farmland to the right
      if (left) return dist >= 3 ? 'w' : v < 12 ? 'p' : 's';
      return v < 14 ? 't' : v < 18 ? 'h' : v < 28 ? 'm' : 'g';
    case 2: // desert with the odd oasis
      if (band < 12 && dist >= 3) return 'w';
      return v < 11 ? 'r' : v < 18 ? 'p' : 's';
    case 3: // forest
      return v < (dist === 2 ? 40 : 72) ? 't' : v < (dist === 2 ? 52 : 80) ? 'm' : 'g';
    case 4: // lakes
      if (band < 45) return 'w';
      return v < 16 ? 't' : v < 24 ? 'm' : 'g';
    case 5: // village
      return v < 13 ? 'h' : v < 24 ? 't' : v < 40 ? 'm' : 'g';
    default: // meadow with ponds
      if (band < 14 && dist >= 3) return 'w';
      return v < 15 ? 't' : v < 26 ? 'm' : 'g';
  }
}

/** Turn a list of road stretches into a full track with scenery, pickups and hazards. */
function build(sp: Spec): LevelData {
  const r = { rng: sp.seed | 0 };
  const d = clamp(sp.diff, 1, 5);
  const rate = RATE[d];
  // Road edges per row, counted from the start line upwards.
  const Ls: number[] = [];
  const Rs: number[] = [];
  let L = HOME_L;
  let R = HOME_R;
  let since = 99;
  const run = (n: number, lt: number, rt: number) => {
    for (let i = 0; i < n; i++) {
      since++;
      if (since >= rate && (L !== lt || R !== rt)) {
        L += Math.sign(lt - L);
        R += Math.sign(rt - R);
        since = 0;
      }
      Ls.push(L);
      Rs.push(R);
    }
  };
  run(START_ROWS, HOME_L, HOME_R);
  for (const [n, c, w] of sp.segs) {
    const ww = clamp(w, 3, 12);
    const lt = clamp(c - (ww >> 1), 1, 15 - ww);
    run(n, lt, lt + ww - 1);
  }
  // Ease back to the home straight so the top of the map meets the bottom.
  run(Math.max(Math.abs(L - HOME_L), Math.abs(R - HOME_R)) * rate + 3, HOME_L, HOME_R);
  run(FINISH_ROWS, HOME_L, HOME_R);

  const h = Ls.length;
  const g: string[][] = [];
  for (let row = 0; row < h; row++) g.push(new Array<string>(TW).fill(' '));
  const put = (dd: number, x: number, ch: string) => {
    g[h - 1 - dd][x] = ch;
  };
  // Lane lines sit on even columns, so they run straight while the road edges wander.
  for (let dd = 0; dd < h; dd++) for (let x = Ls[dd]; x <= Rs[dd]; x++) put(dd, x, x > Ls[dd] && x % 2 === 0 ? ',' : '.');
  for (const x of [5, 7, 9, 11]) put(3, x, 'S');
  for (let x = HOME_L; x <= HOME_R; x++) g[FINISH_ROW][x] = 'F';

  if (!sp.bare) {
    let nFuel = 16 + rndInt(r, 8);
    let nBoost = 28 + rndInt(r, 16);
    let nOil = 22 + rndInt(r, 20);
    let nBar = 34 + rndInt(r, 20);
    let hold = 0;
    for (let dd = START_ROWS + 5; dd < h - FINISH_ROWS - 4; dd++) {
      nFuel--;
      nBoost--;
      nOil--;
      nBar--;
      if (hold > 0) {
        hold--;
        continue;
      }
      // Lanes shared by this row and the two after it.
      const lo = Math.max(Ls[dd], Ls[dd + 1], Ls[dd + 2]);
      const hi = Math.min(Rs[dd], Rs[dd + 1], Rs[dd + 2]);
      if (hi - lo < 2) continue;
      const col = () => lo + rndInt(r, hi - lo + 1);
      if (nFuel <= 0) {
        const a = col();
        let b = col();
        if (b === a) b = a < hi ? a + 1 : a - 1;
        put(dd, a, 'f');
        put(dd + 2, b, 'f');
        nFuel = 40 + rndInt(r, 14);
        hold = 5;
      } else if (nBoost <= 0) {
        const a = col();
        put(dd, a, 'b');
        put(dd + 1, a, 'b');
        nBoost = 44 + rndInt(r, 30);
        hold = 4;
      } else if (d >= 2 && nBar <= 0 && hi - lo >= 4 && Ls[dd - 2] === Ls[dd + 2] && Rs[dd - 2] === Rs[dd + 2]) {
        const wide = hi - lo + 1;
        const where = rndInt(r, wide >= 7 && d >= 3 ? 3 : 2);
        if (where === 2) put(dd, lo + (wide >> 1), 'x');
        else {
          const n = d >= 4 && wide >= 6 ? 2 : 1;
          for (let i = 0; i < n; i++) put(dd, where === 0 ? lo + i : hi - i, 'x');
        }
        nBar = BAR_GAP[d] + rndInt(r, 24);
        hold = 5;
      } else if (nOil <= 0) {
        const a = col();
        put(dd, a, 'o');
        if (d >= 4 && rndInt(r, 2) === 0) put(dd + 1, a < hi ? a + 1 : a - 1, 'o');
        nOil = OIL_GAP[d] + rndInt(r, 18);
        hold = 3;
      }
    }
  }

  // Scenery: a soft verge next to the road, then whatever the theme grows.
  for (let row = 0; row < h; row++) {
    const dd = h - 1 - row;
    for (let x = 0; x < TW; x++) {
      if (g[row][x] !== ' ') continue;
      let dist = 99;
      for (let k = -1; k <= 1; k++) {
        const e = dd + k;
        if (e < 0 || e >= h) continue;
        const dx = x < Ls[e] ? Ls[e] - x : x - Rs[e];
        if (dx < dist) dist = dx;
      }
      const left = x < Ls[dd];
      const ground = sp.theme === 2 || (sp.theme === 1 && left) ? 's' : 'g';
      const band = hash(sp.seed, Math.floor(row / 6) * 2 + (left ? 0 : 1)) % 100;
      g[row][x] = dist <= 1 ? ground : scenery(sp.theme, r, dist, left, band);
    }
  }
  return level(ID, sp.name, g.map((row) => row.join('')), { difficulty: d, laps: sp.laps });
}

const LEVELS: LevelData[] = [
  build({
    name: 'Meadow Mile', seed: 11, diff: 1, laps: 3, theme: 0,
    segs: [[16, 8, 7], [22, 6, 7], [20, 9, 8], [18, 11, 7], [24, 7, 7], [20, 5, 6], [22, 8, 8], [18, 10, 7], [20, 6, 7], [18, 10, 7], [20, 7, 8], [20, 8, 7]],
  }),
  build({
    name: 'Shoreline Drive', seed: 23, diff: 2, laps: 3, theme: 1,
    segs: [[14, 8, 7], [18, 10, 6], [16, 7, 6], [20, 11, 6], [14, 9, 5], [22, 6, 6], [16, 9, 7], [18, 12, 6], [20, 8, 5], [16, 6, 6], [18, 10, 6], [18, 12, 6], [16, 7, 6], [14, 8, 7]],
  }),
  build({
    name: 'Clocktower Lane', seed: 37, diff: 2, laps: 3, theme: 5,
    segs: [[12, 8, 6], [16, 5, 6], [10, 5, 5], [18, 9, 6], [14, 12, 5], [12, 12, 6], [20, 7, 6], [14, 4, 5], [16, 8, 7], [12, 11, 5], [18, 6, 6], [14, 9, 5], [16, 5, 6], [14, 10, 5], [16, 7, 6], [16, 8, 6]],
  }),
  build({
    name: 'Pinewood Pass', seed: 41, diff: 3, laps: 3, theme: 3,
    segs: [[12, 8, 6], [14, 5, 5], [16, 10, 6], [12, 7, 5], [18, 11, 5], [14, 6, 6], [16, 9, 4], [14, 4, 5], [18, 9, 6], [12, 12, 5], [16, 7, 5], [14, 10, 6], [14, 6, 5], [16, 11, 5], [14, 5, 6], [12, 9, 5], [12, 8, 6]],
  }),
  build({
    name: 'Mill Pond Run', seed: 59, diff: 4, laps: 3, theme: 4,
    segs: [[10, 8, 6], [14, 4, 5], [12, 9, 5], [14, 12, 4], [12, 7, 5], [16, 3, 4], [12, 8, 6], [14, 11, 5], [10, 6, 4], [14, 10, 5], [12, 5, 5], [16, 11, 4], [12, 8, 5], [14, 4, 4], [12, 9, 5], [14, 12, 5], [12, 6, 4], [14, 9, 6], [10, 8, 6]],
  }),
  build({
    name: 'Dust Devil Dash', seed: 73, diff: 5, laps: 3, theme: 2,
    segs: [[10, 8, 5], [10, 4, 4], [12, 10, 5], [8, 6, 4], [12, 12, 4], [10, 7, 5], [10, 3, 4], [12, 9, 5], [8, 5, 4], [12, 11, 5], [10, 6, 4], [8, 9, 4], [12, 4, 5], [10, 10, 4], [12, 13, 4], [10, 8, 5], [8, 5, 4], [10, 12, 4], [12, 6, 5], [10, 10, 4], [12, 7, 5], [12, 9, 5]],
  }),
];

/**
 * Flood over "anchors": pairs of road tiles side by side, (x, y) and (x + 1, y).
 * From an anchor a car can shuffle sideways or move one row on (dy -1 is up the
 * track), so whatever the flood reaches is joined by road at least two tiles wide.
 */
function sweep(lv: LevelData, starts: number[], dy: number): Uint8Array {
  const w = lv.w;
  const h = lv.h;
  const seen = new Uint8Array(w * h);
  const q: number[] = [];
  const add = (x: number, y: number) => {
    if (x < 0 || x + 1 >= w || y < 0 || y >= h) return;
    if (!isRoad(lv.tiles[y][x]) || !isRoad(lv.tiles[y][x + 1])) return;
    const i = y * w + x;
    if (seen[i]) return;
    seen[i] = 1;
    q.push(i);
  };
  for (const i of starts) add(i % w, Math.floor(i / w));
  while (q.length) {
    const i = q.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    add(x - 1, y);
    add(x + 1, y);
    add(x, y + dy);
  }
  return seen;
}

/** Both anchors a tile can belong to. */
function anchors(lv: LevelData, cells: { x: number; y: number }[]): number[] {
  const out: number[] = [];
  for (const c of cells) {
    out.push(c.y * lv.w + c.x);
    if (c.x > 0) out.push(c.y * lv.w + c.x - 1);
  }
  return out;
}

/** How the grid, the finish line and the road between them connect. */
function route(lv: LevelData): { some: boolean; every: boolean; loop: boolean } {
  const w = lv.w;
  const ss = findTiles(lv, 'S');
  const fs = findTiles(lv, 'F');
  if (!ss.length || !fs.length) return { some: false, every: false, loop: false };
  const within = (seen: Uint8Array) => (p: { x: number; y: number }) => seen[p.y * w + p.x] === 1 || (p.x > 0 && seen[p.y * w + p.x - 1] === 1);
  // Everything that can reach the finish line by driving up.
  const toFinish = within(sweep(lv, anchors(lv, fs), 1));
  // Laps: on past the line, off the top edge, in at the bottom edge and up to the grid.
  const past = sweep(lv, anchors(lv, fs), -1);
  const wrap: number[] = [];
  for (let x = 0; x < w; x++) if (past[x]) wrap.push((lv.h - 1) * w + x);
  const loop = wrap.length > 0 && ss.some(within(sweep(lv, wrap, -1)));
  return { some: ss.some(toFinish), every: ss.every(toFinish), loop };
}

/** Laps to race: the level's own number, or enough for a race of a minute and a half or so. */
function lapsFor(lv: LevelData): number {
  const want = Number(lv.props?.laps);
  if (want >= 1) return clamp(Math.floor(want), 1, 9);
  return route(lv).loop ? clamp(Math.round(660 / lv.h), 1, 9) : 1;
}

function validate(lv: LevelData): string[] {
  const errs: string[] = [];
  const ss = findTiles(lv, 'S');
  const fs = findTiles(lv, 'F');
  if (ss.length < 4) errs.push('Place at least four start cells (S), one for each driver');
  else if (ss.some((p) => p.y < lv.h - 16)) errs.push('Start cells must be in the bottom 16 rows');
  if (fs.length < 2) errs.push('Place a finish line (F) at least two tiles wide');
  else if (fs.some((p) => p.y !== fs[0].y)) errs.push('The finish line must be a single row');
  else if (fs[0].y > 15) errs.push('The finish line must be in the top 16 rows');
  const laps = lv.props?.laps;
  if (laps !== undefined && !(Number.isInteger(Number(laps)) && Number(laps) >= 1 && Number(laps) <= 9)) errs.push('Laps must be a whole number from 1 to 9');
  if (errs.length) return errs;
  const rt = route(lv);
  if (!rt.some) errs.push('The road must lead up from the start cells to the finish line and stay at least two tiles wide (grass, sand and scenery do not count)');
  else if (!rt.every) errs.push('Every start cell needs road at least two tiles wide leading up to the finish line');
  else if (Number(laps) > 1 && !rt.loop) errs.push('For more than one lap the road at the top edge must line up with the road at the bottom edge, and carry on from the finish line to the start cells');
  return errs;
}

const GEN_W = [0, 6, 5, 5, 4, 4]; // narrowest road by difficulty
const GEN_SPAN = [0, 3, 3, 2, 3, 2]; // how much wider it may get
const GEN_AMP = [0, 2, 3, 4, 5, 6]; // how far the centre may jump between stretches
const GEN_LEN = [0, 16, 13, 11, 9, 8]; // shortest stretch

function generate(seed: number, difficulty = 2): LevelData {
  const d = clamp(Math.round(Number(difficulty) || 2), 1, 5);
  const name = `Route ${(seed >>> 0) % 1000}`;
  for (let attempt = 0; attempt < 24; attempt++) {
    const r = { rng: (seed ^ Math.imul(attempt, 0x45d9f3b)) | 0 };
    rnd32(r);
    const segs: number[][] = [];
    const want = 205 + rndInt(r, 40);
    let rows = 0;
    let c = 8;
    while (rows < want) {
      const n = GEN_LEN[d] + rndInt(r, 12);
      const w = GEN_W[d] + rndInt(r, GEN_SPAN[d]);
      c = clamp(c + rndInt(r, GEN_AMP[d] * 2 + 1) - GEN_AMP[d], 3, 12);
      segs.push([n, c, w]);
      rows += n;
    }
    const lv = build({ name, seed: rnd32(r) | 0, diff: d, laps: 3, theme: rndInt(r, 6), segs });
    if (lv.h >= 60 && lv.h <= 400 && validate(lv).length === 0) return lv;
  }
  // A plain straight always validates.
  return build({ name, seed: 1, diff: d, laps: 3, theme: 0, segs: [[200, 8, 7]], bare: true });
}

// ---------------------------------------------------------------- rules

function init(o: InitOpts): S {
  const lv = o.level;
  const laps = lapsFor(lv);
  const fs = findTiles(lv, 'F');
  const fy = fs.length ? fs[0].y : 0;
  // Front row first, middle of the road first.
  const off = (p: { x: number }) => Math.abs(2 * p.x - lv.w + 1);
  const ss = findTiles(lv, 'S').sort((a, b) => a.y - b.y || off(a) - off(b) || a.x - b.x);
  const base = (laps - 1) * lv.h;
  const cars: Car[] = [];
  const sl: number[] = [];
  let sy = 0;
  for (let i = 0; i < o.players; i++) {
    const cell = ss.length ? ss[i % ss.length] : { x: 6 + (i % 4), y: lv.h - 2 };
    const y = (base + cell.y) * TS;
    if (y > sy) sy = y;
    cars.push({
      x: (cell.x * TS + 2) * FP, y: y * FP, v: 0, vx: 0,
      fuel: FUEL_MAX, nitro: NITRO_MAX >> 1, burn: 0, boost: 0,
      spin: 0, res: 0, inv: 0, slide: 0,
      lap: 0, lt: 0, place: 0, fin: 0,
      st: 0, pad: -9, idle: 0, bump: 0, bon: 0,
    });
    sl.push(Math.max(0, Math.ceil((y - AHEAD) / SLOT)));
  }
  const len = Math.max(TS, sy - (fy * TS + 8));
  return {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    seed: o.seed | 0, laps, fy, sy, len,
    diff: clamp(Math.round(Number(lv.props?.difficulty ?? 2)) || 2, 1, 5),
    // Twice a brisk drive plus a little, and never an endless wait.
    limit: COUNTDOWN + clamp(len + 20 * 60, 60 * 60, 300 * 60),
    cars, traf: [], sl, got: [], fx: [],
    scores: new Array(o.players).fill(0),
    placed: 0, first: 0, over: 0, overT: 0,
  };
}

function addFx(s: S, k: number, x: number, y: number, t: number, p: number): void {
  if (s.fx.length >= 14) s.fx.shift();
  s.fx.push({ k, x, y, t, p });
}

/** Has this driver already emptied the fuel can in this course cell? Each driver gets their own fill. */
function taken(s: S, cell: number, slot: number): boolean {
  for (let i = 0; i < s.got.length; i += 3) if (s.got[i] === cell && s.got[i + 2] === slot) return true;
  return false;
}

/** What the car's body would hit at sprite position (x, y) pixels: nothing, SOLID or WATER. */
function solidAt(lv: LevelData, x: number, y: number): number {
  const x0 = (x + 1) >> 4;
  const x1 = (x + 10) >> 4;
  const y0 = (y + 1) >> 4;
  const y1 = (y + 14) >> 4;
  let hit = 0;
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const k = kindOf(tileAt(lv, tx, ty));
      if (k === WATER) return WATER;
      if (k === SOLID) hit = SOLID;
    }
  }
  return hit;
}

/** The run of road tiles in a course row that holds pixel `x`, or the nearest run to it. */
function roadSpan(lv: LevelData, row: number, x: number): number[] | null {
  const cx = clamp(x >> 4, 0, lv.w - 1);
  let best = -1;
  let bd = 99;
  for (let tx = 0; tx < lv.w; tx++) {
    if (!isRoad(tileAt(lv, tx, row))) continue;
    const d = Math.abs(tx - cx);
    if (d < bd) {
      bd = d;
      best = tx;
    }
  }
  if (best < 0) return null;
  let a = best;
  let b = best;
  while (a > 0 && isRoad(tileAt(lv, a - 1, row))) a--;
  while (b < lv.w - 1 && isRoad(tileAt(lv, b + 1, row))) b++;
  return [a, b];
}

function crash(s: S, c: Car, wet: boolean, dx = 0, dy = 0): void {
  c.spin = SPIN_T;
  c.res = wet ? 2 : 1;
  c.v = 0;
  c.vx = 0;
  c.slide = 0;
  c.boost = 0;
  c.burn = 0;
  c.st = 0;
  s.sfx.push(wet ? 'splash' : 'boom');
  // Off the road or into the water: a jolt for whoever was driving.
  feelFor(s, s.cars.indexOf(c), 'hurt');
  addFx(s, wet ? 1 : 0, (c.x >> 8) - 2 + dx, (c.y >> 8) + dy, wet ? 30 : 18, -1);
}

/** After a wreck: back onto the nearest road, one row further on so nobody can get stuck. */
function rescue(lv: LevelData, c: Car): void {
  const cx = (c.x >> 8) + 6;
  let row = Math.max(0, ((c.y >> 8) >> 4) - 1);
  for (let tries = 0; tries < 12; tries++) {
    let best = -1;
    let bd = 1 << 20;
    for (let x = 0; x < lv.w; x++) {
      const ch = tileAt(lv, x, row);
      if (!isRoad(ch) || ch === 'o') continue;
      const d = Math.abs(x * TS + 8 - cx);
      if (d < bd) {
        bd = d;
        best = x;
      }
    }
    if (best >= 0) {
      c.x = (best * TS + 2) * FP;
      c.y = row * TS * FP;
      return;
    }
    if (row === 0) break;
    row--;
  }
  // No road anywhere near: any open ground in the row ahead will do.
  row = Math.max(0, ((c.y >> 8) >> 4) - 1);
  for (let x = 0; x < lv.w; x++) {
    if (kindOf(tileAt(lv, x, row)) < SOLID) {
      c.x = (x * TS + 2) * FP;
      c.y = row * TS * FP;
      return;
    }
  }
}

function moveCar(s: S, lv: LevelData, c: Car): void {
  if (c.vx !== 0) {
    const want = c.x + c.vx;
    const nx = clamp(want, 0, (lv.w * TS - CAR_W) * FP);
    const k = solidAt(lv, nx >> 8, c.y >> 8);
    if (k === WATER) return crash(s, c, true, c.vx > 0 ? 9 : -9, 0);
    if (k === SOLID) {
      // Scenery alongside is scraped, not wrecked into.
      c.vx = 0 - (c.vx >> 1);
      c.v -= c.v >> 3;
      if (c.bump === 0) {
        s.sfx.push('tink');
        c.bump = 10;
      }
    } else {
      c.x = nx;
      if (nx !== want) c.vx = 0;
    }
  }
  if (c.v > 0) {
    const ny = Math.max(0, c.y - c.v);
    const k = solidAt(lv, c.x >> 8, ny >> 8);
    if (k) return crash(s, c, k === WATER, 0, k === WATER ? -10 : -5);
    c.y = ny;
  }
}

function checkLine(s: S, lv: LevelData, c: Car): void {
  const line = ((s.laps - 1 - c.lap) * lv.h + s.fy) * TS + 8;
  if (c.y >> 8 > line) return;
  c.lap++;
  c.lt = s.t;
  if (c.lap < s.laps) {
    s.sfx.push('blip');
    return;
  }
  c.place = ++s.placed;
  c.fin = s.t - COUNTDOWN;
  c.burn = 0;
  c.boost = 0;
  c.st = 0;
  if (c.place === 1) s.first = s.t;
  s.sfx.push('win');
}

function driveCar(s: S, lv: LevelData, c: Car, i: number, inp: number): void {
  if (c.place > 0) {
    // Over the line: roll to a stop.
    c.v = Math.max(0, c.v - 12);
    c.y = Math.max(4 * FP, c.y - c.v);
    c.vx = 0;
    return;
  }
  c.idle = inp ? 0 : Math.min(IDLE, c.idle + 1);
  if (c.inv > 0) c.inv--;
  if (c.boost > 0) c.boost--;
  if (c.bump > 0) c.bump--;

  if (c.spin > 0) {
    c.spin--;
    c.v = Math.max(0, c.v - 6);
    c.vx -= clamp(c.vx, -8, 8);
    if (c.res === 0) moveCar(s, lv, c);
    if (c.spin === 0 && c.res) {
      rescue(lv, c);
      c.res = 0;
      c.v = 0;
      c.vx = 0;
      c.inv = 70;
    }
    checkLine(s, lv, c);
    return;
  }

  const steer = (inp & BTN.RIGHT ? 1 : 0) - (inp & BTN.LEFT ? 1 : 0);
  const gas = (inp & (BTN.A | BTN.UP)) !== 0;
  const brake = (inp & BTN.DOWN) !== 0;
  const ground = kindOf(tileAt(lv, ((c.x >> 8) + 6) >> 4, ((c.y >> 8) + 8) >> 4));

  const burning = (inp & BTN.B) !== 0 && !brake && c.fuel > 0 && (c.burn ? c.nitro > 0 : c.nitro >= NITRO_MIN);
  if (burning) {
    if (!c.burn) {
      // The nitro catching is the B button doing its work, also when it was held while the meter refilled.
      s.sfx.push('power');
      feelFor(s, i, 'shoot');
    }
    c.nitro = Math.max(0, c.nitro - 3);
  } else if (s.t % 3 === 0 && c.nitro < NITRO_MAX) c.nitro++;
  c.burn = burning ? 1 : 0;

  let vmax = V_ROAD;
  if (burning) vmax = V_NITRO;
  if (c.boost > 0) vmax = V_BOOST;
  if (c.fuel <= 0) vmax = V_EMPTY;
  if (ground === GRASS) vmax = Math.min(vmax, V_GRASS);
  else if (ground === SAND) vmax = Math.min(vmax, V_SAND);

  const push = (gas || burning || c.boost > 0) && !brake;
  if (push && c.v < vmax) c.v = Math.min(vmax, c.v + (burning || c.boost > 0 ? ACC_HOT : c.v < 256 ? ACC_LOW : ACC_HIGH));
  if ((gas || burning) && c.fuel > 0) c.fuel = Math.max(0, c.fuel - (burning ? 2 : 1));
  if (c.v > vmax) c.v = Math.max(vmax, c.v - (ground === ROAD ? DRAG : DRAG_OFF));
  else if (brake) c.v = Math.max(0, c.v - BRAKE);
  else if (!push) c.v = Math.max(0, c.v - COAST);

  if (c.slide > 0) {
    // On oil the wheel does nothing.
    c.slide--;
    c.st = (s.t >> 2) & 1 ? 1 : -1;
  } else {
    c.st = steer;
    const want = (steer * Math.min(STEER, (c.v * 3) >> 2)) | 0;
    if (c.vx < want) c.vx = Math.min(want, c.vx + STEER_ACC);
    else if (c.vx > want) c.vx = Math.max(want, c.vx - STEER_ACC);
  }

  moveCar(s, lv, c);
  if (c.spin > 0) return;

  // What the car is driving over.
  const px0 = c.x >> 8;
  const py0 = c.y >> 8;
  for (let ty = (py0 + 1) >> 4; ty <= (py0 + 14) >> 4; ty++) {
    for (let tx = (px0 + 1) >> 4; tx <= (px0 + 10) >> 4; tx++) {
      const ch = tileAt(lv, tx, ty);
      if (ch === 'f') {
        const cell = ty * lv.w + tx;
        if (taken(s, cell, i)) continue;
        s.got.push(cell, s.t + CAN_BACK, i);
        c.fuel = Math.min(FUEL_MAX, c.fuel + FUEL_CAN);
        c.bon += 10;
        s.sfx.push('pickup');
        addFx(s, 4, px0 + 6, py0 - 4, 40, i);
      } else if (ch === 'b') {
        c.boost = BOOST_T;
        if (Math.abs(ty - c.pad) > 2) {
          c.pad = ty;
          c.bon += 20;
          c.v = Math.min(V_BOOST, c.v + 96);
          s.sfx.push('zap');
          feelFor(s, i, 'bounce');
          addFx(s, 3, px0 + 6, py0 - 4, 40, i);
        }
      }
    }
  }
  const mx = (px0 + 6) >> 4;
  const my = (py0 + 8) >> 4;
  if (c.slide === 0 && c.v > 150 && tileAt(lv, mx, my) === 'o') {
    c.slide = SLIDE_T;
    c.vx = (c.vx > 0 || (c.vx === 0 && ((mx + my) & 1) === 1) ? 1 : -1) * 170;
    c.v -= c.v >> 3;
    sfxFor(s, i, 'hurt');
  }
  checkLine(s, lv, c);
}

/** Drivers rubbing against each other: shoved apart sideways, or checked from behind. */
function bumpCars(s: S, lv: LevelData): void {
  const maxX = (lv.w * TS - CAR_W) * FP;
  const maxY = (s.laps * lv.h * TS - CAR_H) * FP;
  const shove = (c: Car, dx: number) => {
    const nx = clamp(c.x + dx, 0, maxX);
    if (!solidAt(lv, nx >> 8, c.y >> 8)) c.x = nx;
  };
  for (let i = 0; i < s.cars.length; i++) {
    const a = s.cars[i];
    if (a.place > 0 || a.spin > 0 || a.inv > 0) continue;
    for (let j = i + 1; j < s.cars.length; j++) {
      const b = s.cars[j];
      if (b.place > 0 || b.spin > 0 || b.inv > 0) continue;
      const ax = a.x >> 8, ay = a.y >> 8, bx = b.x >> 8, by = b.y >> 8;
      const ox = Math.min(ax, bx) + 10 - Math.max(ax, bx);
      const oy = Math.min(ay, by) + 14 - Math.max(ay, by);
      if (ox <= 0 || oy <= 0) continue;
      if (oy >= ox) {
        const dir = ax <= bx ? -1 : 1;
        const half = ((ox + 1) >> 1) * FP;
        shove(a, dir * half);
        shove(b, -dir * half);
        a.vx = dir * 140;
        b.vx = -dir * 140;
        a.v -= a.v >> 5;
        b.v -= b.v >> 5;
      } else {
        const rear = ay > by ? a : b;
        const front = ay > by ? b : a;
        const slow = Math.min(rear.v, front.v);
        rear.v = Math.max(0, slow - 16);
        front.v += 16;
        rear.y = Math.min(maxY, rear.y + oy * FP);
      }
      if (a.bump === 0) {
        s.sfx.push('bounce');
        feelFor(s, i, 'bounce');
        feelFor(s, j, 'bounce');
        a.bump = 12;
      }
    }
  }
}

/** Decide traffic slot k: a pure function of the seed, so every driver meets the same cars. */
function trySpawn(s: S, lv: LevelData, k: number, who: number): void {
  const y = k * SLOT;
  const row = y >> 4;
  if (row < s.fy + 14 || y > s.sy - 12 * TS) return; // the grid and the finish straight stay clear
  if (s.traf.length >= 6 + 4 * s.cars.length) return;
  const r = { rng: (s.seed ^ Math.imul(k + 1, 0x9e3779b1)) | 0 };
  rnd32(r);
  if (rndInt(r, 100) >= 22 + s.diff * 6) return;
  for (const t of s.traf) if (t.sl === k) return;
  const plain = (tx: number, ty: number) => {
    const ch = tileAt(lv, tx, ty);
    return ch === '.' || ch === ',';
  };
  let width = 0;
  for (let x = 0; x < lv.w; x++) if (isRoad(tileAt(lv, x, row))) width++;
  const v = rndInt(r, 100);
  // Trucks keep to roads with room to spare.
  const kind = v < 6 + s.diff * 3 ? (width >= 5 ? 2 : 0) : v < 30 + s.diff * 6 ? 1 : 0;
  const w = TR_W[kind];
  const hh = TR_H[kind];
  const lanes: number[] = [];
  for (let x = 0; x < lv.w; x++) if (plain(x, row) && (kind !== 2 || plain(x, row + 1))) lanes.push(x);
  if (!lanes.length) return;
  const lane = lanes[rndInt(r, lanes.length)];
  const x = lane * TS + ((TS - w) >> 1);
  // Always leave a way past: traffic close by may fill all but two lanes of the road.
  let used = 0;
  for (const t of s.traf) if (Math.abs((t.y >> 8) - y) < 110) used |= 1 << clamp((t.tx + (TR_W[t.k] >> 1)) >> 4, 0, 30);
  if (!(used & (1 << lane))) {
    let n = 1;
    for (let b = used; b; b &= b - 1) n++;
    if (n > Math.max(1, width - 2)) return;
  }
  // Never pop up on someone else's screen, or on top of another car.
  for (let i = 0; i < s.cars.length; i++) {
    const c = s.cars[i];
    if (i === who || c.place > 0) continue;
    const cy = c.y >> 8;
    if (y > cy - AHEAD + 8 && y < cy + 64) return;
  }
  for (const t of s.traf) if (overlap(x - 4, y - 10, w + 8, hh + 20, t.x >> 8, t.y >> 8, TR_W[t.k], TR_H[t.k])) return;
  const bv = TR_V[kind] + rndInt(r, 41) - 20;
  s.traf.push({
    k: kind, x: x * FP, y: y * FP, v: bv, bv, vx: 0, tx: x,
    c: rndInt(r, TR_SWAP.length), sl: k, cd: kind === 1 ? 50 + rndInt(r, 90) : 0, nm: 0, dn: 0, hit: 0,
  });
}

function stepTraffic(s: S, lv: LevelData): void {
  for (let i = 0; i < s.cars.length; i++) {
    const c = s.cars[i];
    if (c.place > 0) continue;
    const edge = (c.y >> 8) - AHEAD;
    while (s.sl[i] > 0 && (s.sl[i] - 1) * SLOT >= edge) {
      s.sl[i]--;
      trySpawn(s, lv, s.sl[i], i);
    }
  }

  for (let ti = 0; ti < s.traf.length; ti++) {
    const t = s.traf[ti];
    const w = TR_W[t.k];
    const hh = TR_H[t.k];
    const xp = t.x >> 8;
    const yp = t.y >> 8;
    // Keep the chosen lane on the asphalt for the next few rows.
    let lo = 0;
    let hi = 999;
    for (let j = 0; j < 4; j++) {
      const span = roadSpan(lv, (yp - 4 - j * TS) >> 4, xp + (w >> 1));
      if (!span) continue;
      lo = Math.max(lo, span[0] * TS + 2);
      hi = Math.min(hi, (span[1] + 1) * TS - w - 2);
    }
    if (t.k === 1 && --t.cd <= 0) {
      t.cd = 80 + rndInt(s, 140);
      if (hi !== 999 && hi - lo >= TS) {
        // A new lane, unless someone is already there.
        const nx = lo + rndInt(s, ((hi - lo) >> 4) + 1) * TS;
        let free = true;
        for (const o of s.traf) if (o !== t && o.k >= 0 && Math.abs(o.y - t.y) < 48 * FP && nx < o.tx + TR_W[o.k] + 3 && nx + w + 3 > o.tx) free = false;
        if (free) t.tx = nx;
      }
    }
    if (hi !== 999) t.tx = lo <= hi ? clamp(t.tx, lo, hi) : (lo + hi) >> 1;

    // Ease off behind anything slower in the lane.
    let lim = t.bv;
    let blocked = false;
    let stuck = false;
    for (let oi = 0; oi < s.traf.length; oi++) {
      const o = s.traf[oi];
      if (oi === ti || o.k < 0) continue;
      const gap = (t.y - o.y) >> 8; // how far its nose is ahead of this one's
      if (gap < 0 || (gap === 0 && oi > ti)) continue;
      const room = gap - TR_H[o.k];
      // Only for a car really in the way: one in the next lane is free to be overtaken.
      if (room < 30 && xp < (o.x >> 8) + TR_W[o.k] - 2 && xp + w - 2 > o.x >> 8) {
        // Too close (lanes merged): drop right back to open a gap.
        lim = Math.min(lim, room < 5 ? Math.max(0, o.v - 90) : o.v);
        blocked = true;
      }
    }
    for (const c of s.cars) {
      const gap = (t.y - c.y) >> 8;
      if (c.place > 0) {
        // A finisher parked past the line: pull out early and drive round, never stop.
        const cx = c.x >> 8;
        if (gap > 0 && gap < 120 && hi !== 999 && t.tx < cx + CAR_W + 3 && t.tx + w + 3 > cx) {
          const left = cx - w - 4;
          const right = cx + CAR_W + 4;
          if (left >= lo && (right > hi || t.tx + (w >> 1) < cx + 6)) t.tx = left;
          else if (right <= hi) t.tx = right;
        }
        continue;
      }
      if (c.inv > 0 || c.spin > 0) continue;
      if (gap > 0 && gap - CAR_H < 26 && xp < (c.x >> 8) + 11 && xp + w > (c.x >> 8) + 1) {
        lim = Math.min(lim, c.v);
        blocked = true;
        if (c.v < 48) stuck = true;
      }
    }
    if (t.v > lim) t.v = Math.max(lim, t.v - 14);
    else if (t.v < lim) t.v = Math.min(lim, t.v + 3);
    if (t.k === 1) {
      if (blocked && t.cd > 15) t.cd = 15;
    } else if (!stuck) t.cd = 0;
    else if (++t.cd > 40) {
      // Parked car in the way: go round it.
      t.cd = 0;
      t.tx += rndInt(s, 2) ? TS : -TS;
    }

    let mv = clamp(t.tx * FP - t.x, -TR_LAT, TR_LAT);
    if (t.v < 64) mv = (mv * t.v) >> 6;
    if (mv !== 0) {
      // Never slide into a car that is alongside. The one behind eases off and
      // tucks in; the one in front just holds its line, so the pair always untangles.
      const nx = (t.x + mv) >> 8;
      for (let oi = 0; oi < s.traf.length; oi++) {
        const o = s.traf[oi];
        if (oi === ti || o.k < 0) continue;
        const ox = o.x >> 8;
        const oy = o.y >> 8;
        const ow = TR_W[o.k];
        if (yp >= oy + TR_H[o.k] + 6 || yp + hh + 6 <= oy) continue;
        if (nx < ox + ow + 2 && nx + w + 2 > ox && !(xp < ox + ow + 2 && xp + w + 2 > ox)) {
          mv = 0;
          if (t.y > o.y || (t.y === o.y && ti > oi)) t.v = Math.max(0, t.v - 20);
          break;
        }
      }
    }
    t.x = clamp(t.x + mv + t.vx, 0, (lv.w * TS - w) * FP);
    t.vx -= clamp(t.vx, -10, 10);
    t.y -= t.v;
    if (t.hit > 0) t.hit--;
    // Shunted into the scenery: gone.
    if (kindOf(tileAt(lv, ((t.x >> 8) + (w >> 1)) >> 4, ((t.y >> 8) + (hh >> 1)) >> 4)) >= SOLID) {
      addFx(s, 0, (t.x >> 8) + (w >> 1) - 8, (t.y >> 8) + (hh >> 1) - 8, 18, -1);
      s.sfx.push('boom');
      t.k = -1;
    }
  }
}

/** Two traffic cars pushed into the same spot: the one behind drops back, or both edge apart. */
function partTraffic(s: S, lv: LevelData): void {
  for (let i = 0; i < s.traf.length; i++) {
    const a = s.traf[i];
    if (a.k < 0) continue;
    for (let j = i + 1; j < s.traf.length; j++) {
      const b = s.traf[j];
      if (b.k < 0) continue;
      const ax = a.x >> 8, ay = a.y >> 8, bx = b.x >> 8, by = b.y >> 8;
      const ox = Math.min(ax + TR_W[a.k], bx + TR_W[b.k]) - Math.max(ax, bx);
      const oy = Math.min(ay + TR_H[a.k], by + TR_H[b.k]) - Math.max(ay, by);
      if (ox <= 0 || oy <= 0) continue;
      if (oy <= ox || ox > 6) {
        const rear = ay > by || (ay === by && i > j) ? a : b;
        const front = rear === a ? b : a;
        rear.y += Math.min(oy, 3) * FP;
        rear.v = Math.max(0, Math.min(rear.v, front.v) - 20);
      } else {
        const dir = ax < bx ? -1 : 1;
        const half = ((ox + 1) >> 1) * FP;
        a.x = clamp(a.x + dir * half, 0, (lv.w * TS - TR_W[a.k]) * FP);
        b.x = clamp(b.x - dir * half, 0, (lv.w * TS - TR_W[b.k]) * FP);
      }
    }
  }
}

function hitTraffic(s: S, lv: LevelData): void {
  const maxX = (lv.w * TS - CAR_W) * FP;
  for (let i = 0; i < s.cars.length; i++) {
    const c = s.cars[i];
    if (c.place > 0) continue;
    const bit = 1 << i;
    for (const t of s.traf) {
      if (t.k < 0) continue;
      const cx = c.x >> 8;
      const cy = c.y >> 8;
      const tx = t.x >> 8;
      const ty = t.y >> 8;
      const w = TR_W[t.k];
      const hh = TR_H[t.k];
      if (cy + CAR_H < ty) {
        // Clear ahead of it: pay out a close pass.
        if (t.nm & bit && !(t.dn & bit)) {
          t.dn |= bit;
          c.bon += 15;
          c.nitro = Math.min(NITRO_MAX, c.nitro + 60);
          s.sfx.push('coin');
          addFx(s, 2, cx + 6, cy - 4, 45, i);
        }
        continue;
      }
      if (c.inv > 0 || c.spin > 0) continue;
      const oy = Math.min(cy + 15, ty + hh - 1) - Math.max(cy + 1, ty + 1);
      if (oy <= 0) continue;
      const ox = Math.min(cx + 11, tx + w - 1) - Math.max(cx + 1, tx + 1);
      if (ox <= 0) {
        if (ox > -5 && c.v - t.v > 120) t.nm |= bit;
        continue;
      }
      t.dn |= bit;
      const behind = cy + 8 > ty + (hh >> 1);
      const left = cx + 6 < tx + (w >> 1);
      if (oy <= 7 && ox >= 3 && behind) {
        // Into the back of it.
        const dv = c.v - t.v;
        c.y = (ty + hh - 1) * FP;
        if (dv > CRASH_DV) {
          c.spin = SPIN_T - 6;
          c.res = 0;
          c.inv = SPIN_T + 40;
          c.v = t.v >> 1;
          c.vx = left ? -90 : 90;
          c.slide = 0;
          c.boost = 0;
          c.burn = 0;
          c.st = 0;
          t.v += 90;
          t.vx = left ? 40 : -40;
          t.hit = 24;
          s.sfx.push('boom');
          feelFor(s, i, 'hurt');
          addFx(s, 0, cx - 2, cy - 8, 18, -1);
        } else {
          c.v = Math.max(0, t.v - 24);
          t.v += 24;
          t.hit = 8;
          if (c.bump === 0) {
            sfxFor(s, i, 'bounce');
            c.bump = 12;
          }
        }
      } else if (oy <= 7 && !behind) {
        // It ran into the back of the player.
        t.v = Math.max(0, Math.min(t.v, c.v) - 16);
        t.y = (cy + 15) * FP;
        c.v += 12;
      } else {
        // Door to door: both are shoved aside.
        const dir = left ? -1 : 1;
        const nx = clamp(c.x + dir * (ox + 1) * FP, 0, maxX);
        if (!solidAt(lv, nx >> 8, cy)) c.x = nx;
        c.vx = dir * 160;
        c.v -= c.v >> 4;
        t.vx = -dir * 110;
        t.hit = 14;
        if (c.bump === 0) {
          sfxFor(s, i, 'bounce');
          c.bump = 12;
        }
      }
    }
  }
}

function tally(s: S): void {
  for (let i = 0; i < s.cars.length; i++) {
    const c = s.cars[i];
    if (c.place > 0) s.scores[i] = c.bon + PLACE_PTS[c.place - 1] + Math.max(0, Math.floor((s.limit - COUNTDOWN - c.fin) / 6));
    else s.scores[i] = c.bon + Math.floor((200 * clamp(s.sy - (c.y >> 8), 0, s.len)) / s.len);
  }
}

function step(s: S, inputs: number[], lv: LevelData): void {
  for (const f of s.fx) f.t--;
  s.fx = s.fx.filter((f) => f.t > 0);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }
  if (s.t < COUNTDOWN) {
    if (s.t % 60 === 0) s.sfx.push('tick');
    return;
  }
  if (s.t === COUNTDOWN) s.sfx.push('start', 'engine');

  for (let i = 0; i < s.cars.length; i++) driveCar(s, lv, s.cars[i], i, inputs[i] | 0);
  bumpCars(s, lv);
  stepTraffic(s, lv);
  partTraffic(s, lv);
  hitTraffic(s, lv);

  // Traffic lives only around the drivers.
  s.traf = s.traf.filter((t) => {
    if (t.k < 0 || t.y < -160 * FP) return false; // off the far end of the course, out of everyone's sight
    for (const c of s.cars) if (t.y > c.y - KEEP_AHEAD * FP && t.y < c.y + KEEP_BEHIND * FP) return true;
    return false;
  });
  // Fuel cans come back after a while.
  for (let i = s.got.length - 3; i >= 0; i -= 3) if (s.got[i + 1] <= s.t) s.got.splice(i, 3);

  let racing = 0;
  let live = 0;
  for (const c of s.cars) {
    if (c.place > 0) continue;
    racing++;
    if (c.idle < IDLE) live++;
  }
  if (racing === 0 || s.t >= s.limit || (s.first > 0 && (live === 0 || s.t - s.first >= GRACE))) {
    s.over = 1;
    s.overT = RESULTS;
    if (s.placed === 0) s.sfx.push('lose');
  }
  tally(s);
}

/** Slots in race order: finishers by place, then whoever is furthest up the road. */
function standings(s: S): number[] {
  const order = s.cars.map((_, i) => i);
  order.sort((a, b) => {
    const ca = s.cars[a];
    const cb = s.cars[b];
    if (ca.place || cb.place) return (ca.place || 9) - (cb.place || 9);
    return ca.y - cb.y || a - b;
  });
  return order;
}

/** How far off, in pixels of road, another driver's engine can still be heard. */
/** Flat out in E minor. On the last lap the same tune is played faster. */
const RACE_TUNE: Tune = {
  bpm: 152,
  key: 'E F# G A B C D D#',
  tracks: [
    {
      wave: 'pulse25', env: 'lead', vol: 0.085,
      notes: `
        E5 - . E5 G5 - A5 - B5 - - - A5 - G5 - |
        E5 - - - . . D5 E5 G5 - E5 - D5 - B4 - |
        C5 - . C5 E5 - G5 - A5 - - - G5 - E5 - |
        D5 - - - F#5 - A5 - B5 - A5 - F#5 - D5 - |
        E5 - . E5 G5 - A5 - B5 - - - D6 - B5 - |
        E6 - - - D6 - B5 - A5 - G5 - E5 - . . |
        G5 - E5 - C5 - E5 - G5 - C6 - B5 - G5 - |
        A5 - F#5 - D5 - F#5 - B5 - - - D#5 - F#5 -`,
    },
    {
      wave: 'square', env: 'pluck', vol: 0.03,
      notes: [
        riff('1 2 3 2 1 2 3 2 1 2 3 2 1 2 3 2', 'E4 G4 B4', 'E4 G4 B4', 'C4 E4 G4', 'D4 F#4 A4', 'E4 G4 B4', 'E4 G4 B4', 'C4 E4 G4'),
        'D4 F#4 A4 F#4 D4 F#4 A4 F#4 B3 D#4 F#4 D#4 B3 D#4 F#4 D#4',
      ].join(' | '),
    },
    {
      wave: 'bass', env: 'bass', vol: 0.16,
      notes: [
        riff('1 . 1 . 2 . 1 . 1 . 2 . 1 . 2 .', 'E2 E3', 'E2 E3', 'C2 C3', 'D2 D3', 'E2 E3', 'E2 E3', 'C2 C3'),
        'D2 . D2 . D3 . D2 . B1 . B1 . B2 . B2 .',
      ].join(' | '),
    },
  ],
  drums: [
    ...new Array(3).fill('k . h . s . h . k . h k s . h .'), 'k . h . s . h . k . h k s . h h',
    ...new Array(3).fill('k . h . s . h . k . h k s . h .'), 'k . h . s . h . k . s . s s s s',
  ].join(' | '),
};

const EARSHOT = 200;

/**
 * Engines. The driver's own follows their speed: 1 is flat out on the road, grass holds it near 0.4 and
 * the burner and the boost pads take it past 1. The two nearest other cars are heard more faintly the
 * further off they are.
 */
function lasting(s: S, viewer: number): Lasting[] {
  if (s.over) return [];
  const vi = s.cars[viewer] ? viewer : standings(s)[0];
  const me = s.cars[vi];
  const lastLap = s.laps > 1 && me.place === 0 && me.lap === s.laps - 1;
  const out: Lasting[] = [{ k: 'tune', tune: lastLap ? 'last' : 'race', a: 1 }, { k: 'car', id: vi, a: 1, v: me.v / V_ROAD }];
  const near: [gap: number, seat: number][] = [];
  for (let i = 0; i < s.cars.length; i++) {
    const gap = Math.abs(s.cars[i].y - me.y) >> 8;
    if (i !== vi && gap < EARSHOT) near.push([gap, i]);
  }
  near.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  for (const [gap, i] of near.slice(0, 2)) out.push({ k: 'car', id: i, a: 0.5 * (1 - gap / EARSHOT), v: s.cars[i].v / V_ROAD });
  return out;
}

function status(s: S): GameStatus {
  let winner = -1;
  for (let i = 0; i < s.cars.length; i++) if (s.cars[i].place === 1) winner = i;
  if (winner < 0 && s.over) {
    // Nobody made it: the driver who got furthest takes it, if anyone moved at all.
    const order = standings(s);
    const lead = s.cars[order[0]];
    const next = order.length > 1 ? s.cars[order[1]] : null;
    if (s.sy - (lead.y >> 8) > TS && (!next || next.y !== lead.y)) winner = order[0];
  }
  return { over: s.over > 0 && s.overT <= 0, won: winner >= 0, scores: s.scores, winner };
}

// ---------------------------------------------------------------- computer driver

function tileCost(s: S, lv: LevelData, slot: number, tx: number, row: number, thirst: number): number {
  const ch = tileAt(lv, tx, row);
  const k = kindOf(ch);
  if (k >= SOLID) return 1500;
  if (k !== ROAD) return 250; // the verge is slower than any traffic: better to queue than to leave the road
  if (ch === 'o') return 45;
  if (ch === 'b') return -14;
  if (ch === 'f') return taken(s, row * lv.w + tx, slot) ? 0 : -thirst;
  return 0;
}

/**
 * Picks the cheapest line a few tiles ahead: near the middle of the road, clear
 * of scenery, oil and traffic, through fuel when the tank is low. Brakes only
 * when boxed in and lights the nitro on a clear straight.
 */
function bot(s: S, slot: number, lv: LevelData): number {
  const c = s.cars[slot];
  if (!c || s.over || c.place > 0 || s.t < COUNTDOWN) return 0;
  if (c.spin > 0) return BTN.A;
  const x0 = c.x >> 8;
  const y0 = c.y >> 8;
  const row0 = (y0 + 8) >> 4;
  const fwd = Math.max(c.v, 240);
  // Sideways pixels the car can cover per tile of travel at this speed.
  const side = clamp(Math.floor((Math.min(STEER, (fwd * 3) >> 2) * TS) / fwd) - 1, 4, 12);
  const thirst = c.fuel < FUEL_MAX / 3 ? 150 : c.fuel < (FUEL_MAX * 3) / 5 ? 60 : 6;
  const near = roadSpan(lv, row0 - 3, x0 + 6);
  // Each driver likes its own line a little to one side of the middle.
  const mid = near ? clamp((near[0] + near[1] + 1) * 8 - 6 + (slot * 2 - 3) * 7, near[0] * TS + 2, (near[1] + 1) * TS - 14) : x0;

  let best = x0;
  let bestCost = 1 << 30;
  let openCost = 1 << 30;
  let boxV = -1; // speed of a car alongside that walls off the line the driver would rather take
  for (let X = 2; X <= lv.w * TS - CAR_W - 2; X += 4) {
    let cost = Math.abs(X - x0) + 2 * Math.abs(X - mid);
    let wall = 0;
    let wallV = -1;
    for (let j = 0; j <= 8; j++) {
      const reach = side * j + 2;
      const xj = x0 + clamp(X - x0, -reach, reach);
      cost += 2 * (tileCost(s, lv, slot, (xj + 1) >> 4, row0 - j, thirst) + tileCost(s, lv, slot, (xj + 10) >> 4, row0 - j, thirst));
    }
    for (const t of s.traf) {
      const ty = t.y >> 8;
      const gap = y0 - (ty + TR_H[t.k]); // nose to its tail; negative when alongside
      if (gap > 150 || y0 + CAR_H + 6 < ty) continue;
      const closing = c.v - t.v;
      if (closing <= 0 && gap > 12) continue;
      const tl = Math.min(t.x >> 8, t.tx) - 4;
      const tr = Math.max(t.x >> 8, t.tx) + TR_W[t.k] + 4;
      if (gap < -2) {
        // Alongside: a wall. Any line into it or across it is out.
        const ml = (t.x >> 8) - 2;
        const mr = (t.x >> 8) + TR_W[t.k] + 2;
        if (x0 + 6 < (ml + mr) >> 1 ? X + 11 > ml : X + 1 < mr) {
          wall = 3000;
          if (wallV < 0 || t.v < wallV) wallV = t.v;
        }
        continue;
      }
      // Sitting on its tail at matched speed there is all the time in the world to pull out.
      const travel = closing <= 40 ? 400 : Math.floor((gap * fwd) / Math.max(closing, 80));
      const reach = Math.floor((side * travel) / TS) + 2;
      const xa = x0 + clamp(X - x0, -reach, reach);
      if (xa + 11 > tl && xa + 1 < tr) cost += gap < 30 ? 5000 : gap < 80 ? 2500 : 1000;
    }
    for (let i = 0; i < s.cars.length; i++) {
      const o = s.cars[i];
      if (i === slot || o.place > 0 || o.inv > 0) continue;
      const oy = o.y >> 8;
      const gap = y0 - (oy + CAR_H);
      if (gap > 60 || y0 + CAR_H < oy) continue;
      if (c.v - o.v <= 20 && gap > 4) continue;
      const reach = side * Math.max(0, gap >> 3) + 2;
      const xa = x0 + clamp(X - x0, -reach, reach);
      if (xa + 13 > o.x >> 8 && xa - 1 < (o.x >> 8) + CAR_W) cost += 300;
    }
    if (cost < openCost) {
      openCost = cost;
      boxV = wallV;
    }
    cost += wall;
    if (cost < bestCost) {
      bestCost = cost;
      best = X;
    }
  }

  let out = 0;
  const soon = x0 + ((c.vx * 3) >> 8);
  if (best > soon + 2) out |= BTN.RIGHT;
  else if (best < soon - 2) out |= BTN.LEFT;

  // Computer drivers hold a little in reserve, and take turns at being the quick one.
  let cruise = V_ROAD - 22 - (((s.t >> 8) + slot * 3) & 3) * 10;
  let clear = true;
  let queued = false;
  for (const t of s.traf) {
    const tx = t.x >> 8;
    const tw = TR_W[t.k];
    const gap = y0 - ((t.y >> 8) + TR_H[t.k]);
    if (gap < -4 || gap > 130) continue;
    if (x0 + 16 <= tx || x0 - 4 >= tx + tw) continue;
    clear = false;
    // Stuck behind it: close up gently and sit on its tail until a lane opens.
    // Anything crawling gets a nudge instead, which also shifts a stalled car.
    if (gap < 44 && x0 + 12 > tx && x0 < tx + tw) {
      cruise = Math.min(cruise, Math.max(t.v, 130) + (gap - 8) * 8);
      queued = true;
    }
  }
  const onRoad = kindOf(tileAt(lv, (x0 + 1) >> 4, row0)) === ROAD && kindOf(tileAt(lv, (x0 + 10) >> 4, row0)) === ROAD;
  // Boxed in beside a car that is not pulling away: drop back behind it and go round the other side.
  const boxed = boxV >= 0 && boxV <= c.v + 30 && (queued || !onRoad);
  if (boxed) cruise = Math.min(cruise, Math.max(60, boxV - 70));
  const held = queued || boxed;
  const brake = held && c.v > cruise + 70;
  if (brake) out |= BTN.DOWN;
  else if (c.v < cruise || (!held && (c.boost > 0 || c.burn))) out |= BTN.A;

  const far = roadSpan(lv, row0 - 9, x0 + 6);
  const straight = !!near && !!far && Math.abs(near[0] - far[0]) + Math.abs(near[1] - far[1]) <= 1;
  const ready = c.burn ? c.nitro > 0 : c.nitro >= NITRO_MAX - 40 - slot * 30;
  if (!brake && clear && straight && onRoad && c.slide === 0 && Math.abs(best - x0) <= 8 && c.fuel > FUEL_MAX / 5 && ready) out |= BTN.B;
  return out;
}

// ---------------------------------------------------------------- drawing

const FLIP_X = { flipX: true };
const FLIP_Y = { flipY: true };
const FLIP_XY = { flipX: true, flipY: true };
const TILE_SPR: Record<string, string> = {
  '.': 'road', ',': 'lane', S: 'grid', F: 'finish', o: 'oil', f: 'road',
  m: 'flower', s: 'sand', t: 'tree', p: 'palm', r: 'rock', h: 'house', x: 'barrier',
};
const POPUP = ['', '', 'CLOSE! +15', 'BOOST +20', 'FUEL'];
const POPUP_COL = ['', '', '#ffe08a', '#ff9a3c', '#74c259'];

const cutOf = (ch: string): string => (kindOf(ch) === SAND ? 'cutS' : 'cutG');

/** Kerbs along the open sides of a road tile, with corners trimmed where the road steps sideways. */
function drawEdges(g: Gfx, lv: LevelData, x: number, row: number, sx: number, sy: number): void {
  const L = tileAt(lv, x - 1, row);
  const R = tileAt(lv, x + 1, row);
  const U = tileAt(lv, x, row - 1);
  const D = tileAt(lv, x, row + 1);
  const ul = isPaved(tileAt(lv, x - 1, row - 1));
  const ur = isPaved(tileAt(lv, x + 1, row - 1));
  const dl = isPaved(tileAt(lv, x - 1, row + 1));
  const dr = isPaved(tileAt(lv, x + 1, row + 1));
  const sl = isSoft(L), sr = isSoft(R), su = isSoft(U), sd = isSoft(D);
  if (!isPaved(L)) {
    if (!(sl && ul)) g.spr('kerbV', sx, sy);
    if (!(sl && dl)) g.spr('kerbV', sx, sy + 8);
  }
  if (!isPaved(R)) {
    if (!(sr && ur)) g.spr('kerbV', sx + 13, sy, FLIP_X);
    if (!(sr && dr)) g.spr('kerbV', sx + 13, sy + 8, FLIP_X);
  }
  if (!isPaved(U)) {
    if (!(su && ul)) g.spr('kerbH', sx, sy);
    if (!(su && ur)) g.spr('kerbH', sx + 8, sy);
  }
  if (!isPaved(D)) {
    if (!(sd && dl)) g.spr('kerbH', sx, sy + 13, FLIP_Y);
    if (!(sd && dr)) g.spr('kerbH', sx + 8, sy + 13, FLIP_Y);
  }
  if (sl && su) g.spr(cutOf(L), sx, sy);
  if (sr && su) g.spr(cutOf(R), sx + 8, sy, FLIP_X);
  if (sl && sd) g.spr(cutOf(L), sx, sy + 8, FLIP_Y);
  if (sr && sd) g.spr(cutOf(R), sx + 8, sy + 8, FLIP_XY);
}

/** Verge tiles tucked into a step of the road get their inner corner paved. */
function drawFills(g: Gfx, lv: LevelData, x: number, row: number, sx: number, sy: number): void {
  const pl = isPaved(tileAt(lv, x - 1, row));
  const pr = isPaved(tileAt(lv, x + 1, row));
  const pu = isPaved(tileAt(lv, x, row - 1));
  const pd = isPaved(tileAt(lv, x, row + 1));
  if (pd && pr) g.spr('fill', sx + 8, sy + 8);
  if (pd && pl) g.spr('fill', sx, sy + 8, FLIP_X);
  if (pu && pr) g.spr('fill', sx + 8, sy, FLIP_Y);
  if (pu && pl) g.spr('fill', sx, sy, FLIP_XY);
}

/** A line of foam along every side of a water tile that touches land. */
function drawShore(g: Gfx, lv: LevelData, x: number, row: number, sx: number, sy: number): void {
  const dry = (tx: number, ty: number) => tx >= 0 && tx < lv.w && tileAt(lv, tx, ty) !== 'w';
  if (dry(x - 1, row)) {
    g.spr('shoreV', sx, sy);
    g.spr('shoreV', sx, sy + 8);
  }
  if (dry(x + 1, row)) {
    g.spr('shoreV', sx + 14, sy, FLIP_X);
    g.spr('shoreV', sx + 14, sy + 8, FLIP_X);
  }
  if (dry(x, row - 1)) {
    g.spr('shoreH', sx, sy);
    g.spr('shoreH', sx + 8, sy);
  }
  if (dry(x, row + 1)) {
    g.spr('shoreH', sx, sy + 14, FLIP_Y);
    g.spr('shoreH', sx + 8, sy + 14, FLIP_Y);
  }
}

function clock(ticks: number): string {
  const t = Math.max(0, ticks);
  const sec = Math.floor(t / 60);
  return `${Math.floor(sec / 60)}:${pad(sec % 60, 2)}.${Math.floor((t % 60) / 6)}`;
}

function shadowText(g: Gfx, str: string, x: number, y: number, color: string, scale: number): void {
  g.text(str, x + scale, y + scale, '#14151f', { align: 'center', scale });
  g.text(str, x, y, color, { align: 'center', scale });
}

function gauge(g: Gfx, x: number, y: number, w: number, v: number, max: number, color: string): void {
  g.rect(x, y, w, 7, '#2b2e3d');
  const n = clamp(Math.floor((v * (w - 2)) / max), 0, w - 2);
  if (n > 0) g.rect(x + 1, y + 1, n, 5, color);
}

function drawCar(g: Gfx, s: S, lv: LevelData, c: Car, slot: number, cam: number): void {
  const sx = c.x >> 8;
  const sy = (c.y >> 8) - cam;
  if (sy < -24 || sy > DASH_Y) return;
  const swap = slot === 0 ? undefined : `p${slot}`;
  if (c.spin > 0) {
    if (c.res === 2) return; // under water
    const rot = (c.spin >> 2) & 3;
    g.spr('car', rot & 1 ? sx - 2 : sx, rot & 1 ? sy + 2 : sy, { rot, swap });
    return;
  }
  if (c.inv > 0 && (s.t >> 2) & 1) return;
  if (c.place === 0) {
    if (c.burn || c.boost > 0) g.spr((s.t >> 1) & 1 ? 'flame1' : 'flame0', sx + 3, sy + 15);
    else if (c.v > 120 && isSoft(tileAt(lv, (sx + 6) >> 4, ((c.y >> 8) + 8) >> 4))) g.spr('dust', sx + 2, sy + 13, (s.t >> 2) & 1 ? FLIP_X : undefined);
  }
  g.spr(c.st < 0 ? 'carL' : c.st > 0 ? 'carR' : 'car', sx, sy, { swap });
}

function draw(s: S, g: Gfx, viewer: number, lv: LevelData): void {
  const order = standings(s);
  const vi = s.cars[viewer] ? viewer : order[0];
  const me = s.cars[vi];
  const rows = s.laps * lv.h;
  const cam = clamp((me.y >> 8) - CAR_SY, 0, Math.max(0, rows * TS - DASH_Y));
  g.clear('#14151f');

  // Track
  const r0 = cam >> 4;
  const oy = -(cam & 15);
  const water = (s.t >> 4) & 1 ? 'water1' : 'water0';
  const boost = (s.t >> 2) & 1 ? 'boost1' : 'boost0';
  for (let j = 0; oy + j * TS < DASH_Y; j++) {
    const row = r0 + j;
    if (row >= rows) break;
    const sy = oy + j * TS;
    const tr = row % lv.h;
    for (let x = 0; x < lv.w; x++) {
      const ch = tileAt(lv, x, row);
      const sx = x * TS;
      if (ch === 'w') g.spr(water, sx, sy);
      else if (ch === 'b') g.spr(boost, sx, sy);
      else if (TILE_SPR[ch]) g.spr(TILE_SPR[ch], sx, sy, (ch === 't' || ch === 'p' || ch === 'r') && (x + tr) & 1 ? FLIP_X : undefined);
      else g.spr((x * 5 + tr * 3) % 7 < 3 ? 'grass1' : 'grass0', sx, sy);
      if (isPaved(ch)) drawEdges(g, lv, x, row, sx, sy);
      else if (isSoft(ch)) drawFills(g, lv, x, row, sx, sy);
      else if (ch === 'w') drawShore(g, lv, x, row, sx, sy);
      if (ch === 'f') {
        const cell = row * lv.w + x;
        if (!taken(s, cell, vi)) g.spr('can', sx, sy - ((s.t >> 4) & 1));
      }
    }
  }

  // Progress strip: every driver's place along the whole course
  g.rect(249, 6, 5, 204, '#14151f');
  g.rect(251, 8, 1, 200, '#6b7890');
  for (let l = 0; l < s.laps; l++) {
    const at = s.sy - (((s.laps - 1 - l) * lv.h + s.fy) * TS + 8);
    g.rect(250, 208 - Math.floor((200 * clamp(at, 0, s.len)) / s.len), 3, 1, '#fff4d6');
  }
  const dot = (i: number) => {
    const at = clamp(s.sy - (s.cars[i].y >> 8), 0, s.len);
    g.rect(249, 207 - Math.floor((200 * at) / s.len), 5, 3, PLAYER_COLORS[i]);
  };
  for (let i = 0; i < s.cars.length; i++) if (i !== vi) dot(i);
  dot(vi);

  // Traffic and drivers
  for (const t of s.traf) {
    const sx = t.x >> 8;
    const sy = (t.y >> 8) - cam;
    if (sy < -24 || sy > DASH_Y) continue;
    const wob = t.hit > 0 ? ((s.t >> 1) & 1 ? 1 : -1) : 0;
    g.spr(TR_SPR[t.k], sx + wob, sy, { swap: TR_SWAP[t.c] });
    if (t.k === 1 && Math.abs(t.tx - sx) > 3 && (s.t >> 3) & 1) g.rect(t.tx > sx ? sx + 9 : sx + 1, sy + 14, 2, 2, '#ff9a3c');
  }
  for (let i = 0; i < s.cars.length; i++) if (i !== vi) drawCar(g, s, lv, s.cars[i], i, cam);
  drawCar(g, s, lv, me, vi, cam);

  for (const f of s.fx) {
    const fy = f.y - cam;
    if (fy < -16 || fy > DASH_Y) continue;
    if (f.k === 0) g.spr(f.t > 12 ? 'spark0' : f.t > 6 ? 'spark1' : 'spark2', f.x, fy);
    else if (f.k === 1) g.spr(f.t > 20 ? 'splash0' : 'splash1', f.x, fy);
    else if (f.p === vi) shadowText(g, POPUP[f.k], clamp(f.x, 34, VIEW_W - 34), fy - ((45 - f.t) >> 2), POPUP_COL[f.k], 1);
  }

  // Who is who while the grid forms up
  if (s.t < COUNTDOWN + 90) {
    for (let i = 0; i < s.cars.length; i++) {
      const c = s.cars[i];
      shadowText(g, `P${i + 1}`, (c.x >> 8) + 6, (c.y >> 8) - cam - 10, PLAYER_COLORS[i], 1);
    }
  }

  // Dashboard
  const col = PLAYER_COLORS[vi];
  const low = me.fuel < FUEL_MAX / 5;
  g.rect(0, DASH_Y, VIEW_W, VIEW_H - DASH_Y, '#14151f');
  g.rect(0, DASH_Y, VIEW_W, 1, '#6b7890');
  g.text(ORD[order.indexOf(vi)], 5, DASH_Y + 6, col, { scale: 2 });
  g.text(`LAP ${Math.min(me.lap + 1, s.laps)}/${s.laps}`, 48, DASH_Y + 4, '#fff4d6');
  g.text(clock(me.place > 0 ? me.fin : s.t - COUNTDOWN), 48, DASH_Y + 14, '#aab4c4');
  g.text('FUEL', 100, DASH_Y + 4, low && (s.t >> 3) & 1 ? '#e43b44' : '#aab4c4');
  gauge(g, 134, DASH_Y + 4, 64, me.fuel, FUEL_MAX, low ? '#e43b44' : '#74c259');
  g.text('NITRO', 100, DASH_Y + 14, '#aab4c4');
  gauge(g, 134, DASH_Y + 14, 64, me.nitro, NITRO_MAX, me.burn ? '#ffe08a' : me.nitro >= NITRO_MIN ? '#3ad6c6' : '#6b7890');
  g.text(pad(s.scores[vi], 5), 251, DASH_Y + 4, '#fff4d6', { align: 'right' });
  g.text(`${Math.floor((me.v * 80) / FP)} KMH`, 251, DASH_Y + 14, '#aab4c4', { align: 'right' });

  // Messages
  if (s.t < COUNTDOWN + 50) {
    const go = s.t >= COUNTDOWN;
    g.rect(101, 26, 54, 20, '#14151f');
    g.rect(102, 27, 52, 18, '#2b2e3d');
    for (let i = 0; i < 3; i++) g.rect(107 + i * 16, 31, 10, 10, go ? '#74c259' : s.t >= i * 60 ? '#e43b44' : '#14151f');
    if (go) shadowText(g, 'GO!', 128, 54, '#74c259', 3);
    else shadowText(g, String(3 - Math.floor(s.t / 60)), 128, 54, '#fff4d6', 3);
  } else if (s.over || me.place > 0) {
    // The results sit clear of the viewer's own car (and of the finish line once parked beyond it).
    const ph = 30 + order.length * 11;
    const py = (me.y >> 8) - cam < 118 ? 122 : 46;
    g.rect(38, py, 180, ph, '#6b7890');
    g.rect(39, py + 1, 178, ph - 2, '#14151f');
    g.text(s.over ? 'RACE OVER' : 'FINISHED!', 128, py + 6, '#f2c14e', { align: 'center', scale: 2 });
    order.forEach((slot, n) => {
      const c = s.cars[slot];
      const y = py + 25 + n * 11;
      g.text(ORD[n], 46, y, '#fff4d6');
      g.text(`P${slot + 1}`, 72, y, PLAYER_COLORS[slot]);
      g.text(c.place > 0 ? clock(c.fin) : s.over ? 'DNF' : '...', 94, y, '#aab4c4');
      g.text(pad(s.scores[slot], 5), 210, y, '#fff4d6', { align: 'right' });
    });
    if (!s.over && s.first > 0) shadowText(g, `RACE ENDS IN ${Math.max(0, Math.ceil((s.first + GRACE - s.t) / 60))}`, 128, py > 100 ? 8 : py + ph + 6, '#fff4d6', 1);
  } else {
    if (me.lap > 0 && s.t - me.lt < 100) shadowText(g, me.lap === s.laps - 1 ? 'FINAL LAP' : `LAP ${me.lap + 1}`, 128, 40, '#f2c14e', 2);
    if (me.fuel <= 0) {
      if ((s.t >> 3) & 1) shadowText(g, 'OUT OF FUEL', 128, 64, '#e43b44', 2);
    } else if (low && (s.t >> 4) & 1) shadowText(g, 'LOW FUEL', 128, 64, '#e43b44', 1);
    if (s.first > 0) shadowText(g, `RACE ENDS IN ${Math.max(0, Math.ceil((s.first + GRACE - s.t) / 60))}`, 128, 8, '#fff4d6', 1);
  }
}

export const racer: GameDef<S> = {
  id: ID,
  name: 'Turbo Lane',
  tagline: 'Dodge the traffic. Feed the tank. First to the flag.',
  genre: 'Road race',
  howTo: [
    'LEFT/RIGHT steer',
    'A or UP gas, DOWN brake',
    'B nitro burst (meter refills)',
    'Grab fuel cans, hit boost pads',
    'Dodge traffic, oil and scenery',
  ],
  buttons: { a: { does: 'GAS', icon: 'btnA' }, b: { does: 'NITRO', icon: 'btnB' } },
  // Down is the brake.
  ways: 'sides',
  minPlayers: 1,
  maxPlayers: 4,
  coop: false,
  view: { w: VIEW_W, h: VIEW_H },
  palette: {
    k: '#14151f', a: '#4b4f60', A: '#5a5e70', d: '#3e4151', l: '#b3b9c9',
    W: '#ffffff', w: '#fff4d6', g: '#4f9d45', G: '#3c8039', L: '#74c259',
    T: '#235f38', u: '#7a4a2a', U: '#a56a3a', s: '#e3c98a', S: '#cbaa68',
    z: '#f3e2b3', b: '#2f6fd0', B: '#6fb3ff', D: '#2558ad', r: '#e43b44',
    R: '#9e2835', y: '#f2c14e', Y: '#ffe08a', o: '#c8862a', m: '#aab4c4',
    M: '#6b7890', i: '#bfe8ff', I: '#4f7ea8', q: '#1e1b2a', Q: '#4a3f66',
    p: '#ff77a8', e: '#ff9a3c',
  },
  swaps: {
    p1: { y: '#63c74d', Y: '#a8e890', o: '#2e8b3d' },
    p2: { y: '#6fb3ff', Y: '#b9dcff', o: '#2f6fd0' },
    p3: { y: '#ff77a8', Y: '#ffb5cf', o: '#b0305c' },
    tA: { y: '#e6e9f0', Y: '#ffffff', o: '#9aa3b5' },
    tB: { y: '#b97a4a', Y: '#d9a066', o: '#7a4a2a' },
    tC: { y: '#3aa6a0', Y: '#7fd6cf', o: '#1b6f6c' },
    tD: { y: '#8f6fd8', Y: '#b9a3f0', o: '#5a3fa0' },
  },
  sprites: {
    btnA: buttonArt('gas', 'w'),
    btnB: buttonArt('flame', 'w'),
    car: CAR,
    carL: lean(CAR, -1),
    carR: lean(CAR, 1),
    sedan: SEDAN,
    pickup: PICKUP,
    truck: TRUCK,
    road: ROAD_SPR,
    lane: LANE_SPR,
    grid: GRID_SPR,
    finish: FINISH_SPR,
    grass0: GRASS0,
    grass1: GRASS1,
    flower: FLOWER_SPR,
    sand: SAND_SPR,
    tree: TREE_SPR,
    palm: PALM_SPR,
    rock: ROCK_SPR,
    house: HOUSE_SPR,
    water0: WATER_SPR,
    water1: shiftRows(WATER_SPR, 5),
    barrier: BARRIER_SPR,
    oil: OIL_SPR,
    boost0: BOOST_SPR,
    boost1: rollRows(BOOST_SPR, 4),
    can: CAN_SPR,
    fuel: over(ROAD_SPR, CAN_SPR),
    shoreV: SHORE_V,
    shoreH: SHORE_H,
    kerbV: KERB_V,
    kerbH: KERB_H,
    cutG: CUT_G,
    cutS: mapRows(CUT_G, { g: 's' }),
    fill: FILL_SPR,
    spark0: SPARK0,
    spark1: SPARK1,
    spark2: SPARK2,
    splash0: SPLASH0,
    splash1: SPLASH1,
    dust: DUST_SPR,
    flame0: FLAME0,
    flame1: FLAME1,
    icon: over(over(ROAD_SPR, LANE_SPR.map((r) => r.slice(0, 2)), 7, 0), CAR, 2, 0),
  },
  icon: 'icon',
  tiles: [
    { ch: '.', name: 'Road', sprite: 'road', hint: 'Fast' },
    { ch: ',', name: 'Lane line', sprite: 'lane', hint: 'Road with a dashed line on its left edge' },
    { ch: 'g', name: 'Grass', sprite: 'grass0', hint: 'Slows cars a lot' },
    { ch: 's', name: 'Sand', sprite: 'sand', hint: 'Slows cars even more' },
    { ch: 'm', name: 'Flowers', sprite: 'flower', hint: 'Grass with flowers' },
    { ch: 't', name: 'Tree', sprite: 'tree', hint: 'Solid: a crash' },
    { ch: 'p', name: 'Palm', sprite: 'palm', hint: 'Solid: a crash' },
    { ch: 'r', name: 'Rock', sprite: 'rock', hint: 'Solid: a crash' },
    { ch: 'h', name: 'House', sprite: 'house', hint: 'Solid: a crash' },
    { ch: 'w', name: 'Water', sprite: 'water0', hint: 'A splash and a spin' },
    { ch: 'x', name: 'Barrier', sprite: 'barrier', hint: 'Solid block on the road' },
    { ch: 'o', name: 'Oil slick', sprite: 'oil', hint: 'Cars slide sideways' },
    { ch: 'b', name: 'Boost pad', sprite: 'boost0', hint: 'A burst of speed' },
    { ch: 'f', name: 'Fuel can', sprite: 'fuel', hint: 'Tops up the tank, once per driver every few seconds' },
    { ch: 'S', name: 'Start cell', sprite: 'grid', hint: 'At least four, in the bottom 16 rows' },
    { ch: 'F', name: 'Finish line', sprite: 'finish', hint: 'One row across the road, in the top 16 rows' },
  ],
  levelSize: { w: TW, h: 200, minH: 60, maxH: 400 },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { race: RACE_TUNE, last: { ...RACE_TUNE, bpm: 168 } },
  status,
  bot,
};
