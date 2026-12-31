/**
 * Lift Agent — co-op vertical infiltration.
 * Drop onto the roof of the tower, ride the lifts down floor by floor, take the
 * data disc behind every vault door, then escape in the van parked in the garage.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, chance, sfxFor, sfxForAll, clamp, findTiles, level, mapRows, overlap, pressed, px, rndInt, tileRows } from '../core.ts';
import { pad } from '../font.ts';
import { AIR, FP, SOLID, moveBody, pxOf, type Body } from '../platform.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'lift';
const TS = 16;
const LW = 16;
const VIEW_W = 256;
const VIEW_H = 240;
/** Height of the score bar at the top and the info bar at the bottom. */
const HUD = 24;
const FOOT = 10;
const WIN_H = VIEW_H - HUD - FOOT;

// Agent body (pixels) and movement (sub-pixels per tick).
const PW = 8;
const PH = 22;
const WALK = 288;
const JUMP = 672;
const GRAV = 44;
const VMAX = 1280;
/** Falling further than this (pixels) costs a life. One floor is 64. */
const FALL_MAX = 44;
const DEAD_T = 70;
const SEARCH_T = 60;

// Lift cars. `y` of a car is the surface riders stand on.
const CAB = 26; // roof height above the car floor
const PLATE = 4; // thickness of the car floor
const CAR_SPD = 1;
/** A rider who gives no command for this long is taken along on the car's normal round. */
const IDLE_MAX = 150;
const MAX_SHAFTS = 12;

// Guards. Kinds: 1 sentry (aims high: duck), 2 marksman (kneels, aims low: jump), 3 bruiser (charges, two darts).
const G_OUT = 0, G_WALK = 1, G_AIM = 2, G_STAG = 3, G_KO = 4;
const G_SPEED = [0, 8, 7, 15]; // sixteenths of a pixel per tick
const G_POINTS = [0, 100, 150, 300];

const FX_SCORE = 0, FX_STARS = 1, FX_ALERT = 2;

interface Agent {
  /** Body top-left in sub-pixels. */
  x: number;
  y: number;
  vy: number;
  /** Facing: -1 left, 1 right. */
  f: number;
  /** 1 while standing on something. */
  g: number;
  /** Lift car this agent rides inside, or -1. */
  car: number;
  /** Lift car whose roof this agent stands on, or -1. */
  roof: number;
  duck: number;
  mv: number;
  cd: number;
  inv: number;
  dead: number;
  lives: number;
  /** Vault being searched (-1 none) and ticks left inside it. */
  vault: number;
  st: number;
  /** Last safe spot, used to respawn on the same floor. */
  sx: number;
  sy: number;
  /** Highest point since leaving the ground. */
  fall: number;
  /** Input mask of the previous tick. */
  pi: number;
  /** Camera top in world pixels. */
  cam: number;
  /** "Discs left" reminder timer. */
  ht: number;
}

interface Car { y: number; d: number; at: number; to: number; w: number; sd: number; idle: number; dy: number }
interface Guard { k: number; x: number; y: number; d: number; st: number; tm: number; cd: number; hp: number; car: number; ride: number; door: number }
interface Shot { x: number; y: number; vx: number; k: number; o: number; r: number }
interface Fx { x: number; y: number; k: number; v: number; ttl: number }

interface S extends BaseState {
  name: string;
  diff: number;
  ps: Agent[];
  cars: Car[];
  guards: Guard[];
  shots: Shot[];
  fx: Fx[];
  /** Per vault door: 1 once its disc is taken. */
  got: number[];
  discs: number;
  need: number;
  /** Ticks left before the alarm. */
  time: number;
  spawnCd: number;
  allT: number;
  scores: number[];
  over: number; // 0 playing, 1 lost, 2 won
  overT: number;
}

// ---------------------------------------------------------------- art

const rep = (row: string, n: number): string[] => new Array<string>(n).fill(row);

const AGENT_TOP = px(`
  ................
  ................
  .....kkkkkk.....
  ....kyyyyyyk....
  ...kyyyyyyyyk...
  ...kyyyyyyyyk...
  ...kkkkkkkkkkk..
  ...kffffffffk...
  ...kfkkkkkkkkk..
  ...kffkWkfkWk...
  ...kFfffffffk...
  ....kFffffFk....
  .....kkkkkk.....
  ....kyyyyyyk....
  ...kyyoyyyykk...
  ...kyyoyykkssss.
  ...kyyoyyyfkks..
  ...kyyoyyyyk....
  ....kkkkkkkk....
`);

const AGENT_A = [
  ...AGENT_TOP,
  ...px(`
    ....koykkoyk....
    ....koyk.kyk....
    ....koyk.kyk....
    ....koyk.kyk....
    ...kkkkk.kkkk...
  `),
];

const AGENT_B = [
  ...AGENT_TOP,
  ...px(`
    ...kooykkoyyk...
    ..kooyk..kyyk...
    ..kook....kyyk..
    .kkkk.....kyyk..
    .kkkk.....kkkkk.
  `),
];

const AGENT_D = [
  ...rep('................', 11),
  ...px(`
    .....kkkkkk.....
    ....kyyyyyyk....
    ...kyyyyyyyyk...
    ...kkkkkkkkkkk..
    ...kfkkkkkkkkk..
    ...kffkWkfkWk...
    ....kFffffFk....
    ...kkyyyyykkk...
    ..kyyoyyykssss..
    ..kyooyyyyfkk...
    ..kkooykkoyyk...
    ..koook..kyyk...
    .kkkkkk..kkkkk..
  `),
];

const GUARD_HEAD = px(`
  ................
  .....kkkkkk.....
  ....kppppppk....
  ...kppppppppk...
  ...kpPkkkkkkk...
  ...kpPkcccckk...
`);

const GUARD_BODY = px(`
  ...kpPkkkkkkk...
  ...kpPPPPPPPk...
  ....kPPPPPPk....
  .....kkkkkk.....
  ....kppppppk....
  ...kppPpppppk...
  ...kppPppppkk...
  ...kppPpkkSSSSSk
  ...kppPppskkkkk.
  ...kppPppppk....
  ...kppPppppk....
  ....kkkkkkkk....
`);

const GUARD_LEGS_A = px(`
  ....kPpkkPpk....
  ....kPpk.kpk....
  ....kPpk.kpk....
  ....kPpk.kpk....
  ....kPpk.kpk....
  ...kkkkk.kkkk...
`);

const GUARD_LEGS_B = px(`
  ...kPPpkkPppk...
  ..kPPpk..kppk...
  ..kPpk....kppk..
  ..kPpk....kppk..
  .kkkk.....kppk..
  .kkkk.....kkkkk.
`);

/** Rifle up at eye level: the tell that a high shot is coming. */
const GUARD_AIM = [
  ...GUARD_HEAD,
  ...px(`
    ...kpPkkkkkSSSSk
    ...kpPPPPPskkkk.
    ....kPPPPPPk....
    .....kkkkkk.....
    ....kppppppk....
    ...kppPppppkk...
    ...kppPpppkk....
    ...kppPppppk....
    ...kppPppppk....
    ...kppPppppk....
    ...kppPppppk....
    ....kkkkkkkk....
  `),
  ...GUARD_LEGS_A,
];

const GUARD_KNEEL = [
  ...rep('................', 8),
  ...px(`
    .....kkkkkk.....
    ....kppppppk....
    ...kppppppppk...
    ...kpPkkkkkkk...
    ...kpPkcccckk...
    ...kpPkkkkkkk...
    ....kPPPPPPk....
    ....kppppppkk...
    ...kppPppkkkk...
    ...kppPpkSSSSSSk
    ...kppPppskkkkk.
    ..kkPPkkkkkkk...
    ..kPPPk.kPppk...
    ..kPPk...kkpk...
    .kkPPk....kpk...
    .kkkkk...kkkkk..
  `),
];

/** Knocked out: arms down, visor dark. Drawn lying on its side. */
const GUARD_DOWN = [
  ...px(`
    ................
    .....kkkkkk.....
    ....kppppppk....
    ...kppppppppk...
    ...kpPkkkkkkk...
    ...kpPkPPPPkk...
    ...kpPkkkkkkk...
    ...kpPPPPPPPk...
    ....kPPPPPPk....
    .....kkkkkk.....
    ...kkppppppkk...
  `),
  ...rep('..kpkpPppppkpk..', 5),
  ...px(`
    ...kkpPppppkk...
    ....kkkkkkkk....
  `),
  ...rep('....kPpkkPpk....', 5),
  '...kkkkkkkkkk...',
];

const BRUTE_TOP = px(`
  ................
  ......kkkk......
  .....krrrrk.....
  .....krWkWk.....
  .....kRrrrk.....
  ..kkkkkRRkkkkk..
  .krrrrrrrrrrrrk.
  .krrRrrrrrrRrrk.
  .krrkRrrrrrkrrk.
  .krrkRrrrrrkrrk.
  .krrkRrrrrrkrrk.
  .kRrkRrrrrrkrRk.
  .kffkRrrrrrkffk.
  .kffkRRRRRRkffk.
  ..kkkkkkkkkkkk..
`);

const BRUTE_A = [
  ...BRUTE_TOP,
  ...px(`
    ....kRrrrrrk....
    ....kRrkkrrk....
    ....kRrk.krk....
    ....kRrk.krk....
    ....kRrk.krk....
    ....kRrk.krk....
    ....kRrk.krk....
    ...kkkkk.kkkk...
    ...kkkkk.kkkk...
  `),
];

const BRUTE_B = [
  ...BRUTE_TOP,
  ...px(`
    ....kRrrrrrk....
    ...kRRrkkrrrk...
    ..kRRrk..krrk...
    ..kRrk....krrk..
    ..kRrk....krrk..
    ..kRrk....krrk..
    ..kRrk....krrk..
    .kkkkk....krrk..
    .kkkkk....kkkkk.
  `),
];

// Doors are one tile wide and two tall; the level marks their lower tile.
const DOOR = [
  ...rep('................', 3),
  '.kkkkkkkkkkkkkk.',
  '.kSSSSSSSSSSSSk.',
  '.kSkkkkkkkkkkSk.',
  '.kSkmmmmmmmmkSk.',
  '.kSkmMMMMMMmkSk.',
  ...rep('.kSkmMmmmmMmkSk.', 4),
  '.kSkmMMMMMMmkSk.',
  ...rep('.kSkmmmmmmmmkSk.', 2),
  ...rep('.kSkmmmmmmyykSk.', 2),
  ...rep('.kSkmmmmmmmmkSk.', 2),
  '.kSkmMMMMMMmkSk.',
  ...rep('.kSkmMmmmmMmkSk.', 8),
  '.kSkmMMMMMMmkSk.',
  ...rep('.kSkmmmmmmmmkSk.', 3),
];

const vaultHead = (light: string): string[] => [
  '......kkkk......',
  `.....k${light.repeat(4)}k.....`,
  '.....kkkkkk.....',
  '.kkkkkkkkkkkkkk.',
  '.kssssssssssssk.',
  '.kskkkkkkkkkksk.',
];

const VAULT = [
  ...vaultHead('r'),
  ...px(`
    .kskSSSSSSSSksk.
    .kskSkSSSSkSksk.
    .kskSSSSSSSSksk.
    .kskSSSccSSSksk.
    .kskSSccccSSksk.
    .kskSccWcccSksk.
    .kskSccckccSksk.
    .kskSSccccSSksk.
    .kskSSSccSSSksk.
    .kskSSSSSSSSksk.
    .kskssssssssksk.
    .kskSSSSSSSSksk.
    .kskSSSrrSSSksk.
    .kskSSrSSrSSksk.
    .kskSrSrrSrSksk.
    .kskSrSrrSrSksk.
    .kskSSrSSrSSksk.
    .kskSSSrrSSSksk.
    .kskSSSSSSSSksk.
    .kskSkSSSSkSksk.
  `),
  ...rep('.kskSSSSSSSSksk.', 6),
];

const VAULT_OPEN = [...vaultHead('y'), ...rep('.kskddddddddksk.', 26)];

const VAULT_DONE = [
  ...vaultHead('L'),
  ...rep('.kskddddddddksk.', 8),
  ...px(`
    .kskddddddLdksk.
    .kskdddddLLdksk.
    .kskLdddLLddksk.
    .kskLLdLLdddksk.
    .kskdLLLddddksk.
    .kskddLdddddksk.
  `),
  ...rep('.kskddddddddksk.', 12),
];

// Lift car: pulley, roof, lit cabin and floor plate. The rider's floor is row 32.
const CAR = [
  ...px(`
    .......kk.......
    .......kk.......
    ......kSSk......
    .....kSssSk.....
    ....kSsSSsSk....
    ...kkkkkkkkkk...
    kkkkkkkkkkkkkkkk
    kssssssssssssssk
    kSkkkkkkkkkkkkSk
    kSkeeeeeeeeeekSk
  `),
  ...rep('kSkggggggggggkSk', 11),
  'kSkSSSSSSSSSSkSk',
  ...rep('kSkggggggggggkSk', 10),
  ...px(`
    kkkkkkkkkkkkkkkk
    kssssssssssssssk
    kSSSSSSSSSSSSSSk
    .kkkkkkkkkkkkkk.
  `),
];

/** Folding gate drawn over the cabin while the car is moving. */
const GATE = [
  ...rep('....S..S..S.....', 7),
  '...SSSSSSSSSS...',
  ...rep('....S..S..S.....', 8),
  '...SSSSSSSSSS...',
  ...rep('....S..S..S.....', 7),
];

const SHAFT = [
  ...rep('SkddddddddddddkS', 7),
  'SkdgddddddddgdkS',
  ...rep('SkddddddddddddkS', 7),
  'SkggggggggggggkS',
];

const ROOM = tileRows(
  px(`
    nnnnnnnnnnnnnnnn
    nnnnnnnnnnnnnnnn
    nnnNnnnnnnnNnnnn
    nnnnnnnnnnnnnnnn
    nnnnnnnnnnnnnnnn
    nnnnnnnnnnnnnnnn
    nnnnnnnNnnnnnnnN
    nnnnnnnnnnnnnnnn
  `),
  1,
  2,
);

const ROOM_LOW = [
  ...ROOM.slice(0, 9),
  'NNNNNNNNNNNNNNNN',
  ...rep('nnnnnnnNnnnnnnnN', 5),
  'NNNNNNNNNNNNNNNN',
];

const FLOOR = px(`
  ssssssssssssssss
  SSSSSSSSSSSSSSSS
  gggggggggggggggg
  gggggggggggggggg
  ggggggSggggggggg
  gggggggggggggggg
  gggggggggggggSgg
  gggggggggggggggg
  ggSggggggggggggg
  gggggggggggggggg
  gggggggggggggggg
  ggggggggggSggggg
  gggggggggggggggg
  kkkkkkkkkkkkkkkk
  dddddddddddddddd
  dddddddddddddddd
`);

const WALL = tileRows(
  px(`
    gggggggkgggggggk
    gggggggkgggggggk
    SggggggkSggggggk
    kkkkkkkkkkkkkkkk
    gggkgggggggkgggg
    gggkgggggggkgggg
    SggkSggggggkSggg
    kkkkkkkkkkkkkkkk
  `),
  1,
  2,
);

const WINDOW = px(`
  ................
  .ssssssssssssss.
  .suuuuussuuwuus.
  .suwuuussuuuuus.
  .suuuuussuuuuus.
  .suuuwussuwuuus.
  .ssssssssssssss.
  .suuuuussuuuuus.
  .suuuuussukkuus.
  .sukkuussukkuus.
  .sukkuusskkkkus.
  .skkkkusskkkkks.
  .skykkkssykkyks.
  .ssssssssssssss.
  ..SSSSSSSSSSSS..
  ................
`);

const LAMP = px(`
  .......kk.......
  .......kk.......
  .......kk.......
  ......kkkk......
  .....kyyyyk.....
  ....kyyyyyyk....
  ...kyyyyyyyyk...
  ...kkkkkkkkkk...
  ....eeeeeeee....
  .....eeeeee.....
  ................
  ................
  ................
  ................
  ................
  ................
`);

const PLANT = px(`
  .......L........
  ..L...LGL...L...
  ..GL..LGL..LG...
  ...GL.LGL.LG....
  ...GGLLGLLGG....
  ....GGLGLGG.....
  .....GGGGG......
  ......GGG.......
  .......G........
  ....kkkkkkkk....
  ....kMMMMMMk....
  ....kMmmmmMk....
  .....kmmmmk.....
  .....kmmmmk.....
  .....kmmmmk.....
  .....kkkkkk.....
`);

const SKY0 = [
  ...rep('uuuuuuuuuuuuuuuu', 5),
  'uuuuuuuuuuuSuuuu',
  ...rep('uuuuuuuuuuuuuuuu', 10),
];

const SKY1 = [
  ...rep('uuuuuuuuuuuuuuuu', 3),
  'uuuuwuuuuuuuuuuu',
  'uuuwwwuuuuuuuuuu',
  'uuuuwuuuuuuuuuuu',
  ...rep('uuuuuuuuuuuuuuuu', 5),
  'uuuuuuuuuuuuSuuu',
  ...rep('uuuuuuuuuuuuuuuu', 4),
];

const ROPE = tileRows(
  px(`
    .......Mm.......
    .......mM.......
  `),
  1,
  8,
);

const START = px(`
  .......Mm.......
  .......mM.......
  .......Mm.......
  .......mM.......
  .......Mm.......
  .......mM.......
  .......Mm.......
  ......kmMk......
  .....kssssk.....
  ....ksk..ksk....
  ....ksk..ksk....
  .....kssssk.....
  ......kkkk......
  ................
  ................
  ................
`);

const EXIT_SIGN = px(`
  ................
  .kkkkkkkkkkkkkk.
  .kGGGGGGGGGGGGk.
  .kGGGGGWWGGGGGk.
  .kGGGGGWWGGGGGk.
  .kGGGGGWWGGGGGk.
  .kGGGGGWWGGGGGk.
  .kGGWWWWWWWWGGk.
  .kGGGWWWWWWGGGk.
  .kGGGGWWWWGGGGk.
  .kGGGGGWWGGGGGk.
  .kGGGGGGGGGGGGk.
  .kkkkkkkkkkkkkk.
  ................
  ................
  ................
`);

const VAN = px(`
  ................................
  ....kkkkkkkkkkkkkkkkkkk.........
  ...kccccccccccccccccccck........
  ...kcccccccccccckBBBBBkck.......
  ...kcccccccccccckBBBBBBkck......
  ...kcccccccccccckBBBBBBBkckk....
  ...kccccccccccccckkkkkkkkccck...
  ...kcCCCCCCCCCCCCccccccccccyk...
  ...kcccccccccccccccckccccccyk...
  ...kcccccccccccccccccccccccck...
  ...kCCkkkkkCCCCCCCCCkkkkkCCCk...
  ...kkkkSSSkkkkkkkkkkkSSSkkkk....
  .....kSSkSSk.......kSSkSSk......
  .....kSkkkSk.......kSkkkSk......
  .....kSSkSSk.......kSSkSSk......
  ......kkkkk.........kkkkk.......
`);

const DISC = px(`
  ..kkkk..
  .kcccck.
  kcWcccck
  kccckcck
  kcckcCck
  kccccCck
  .kcCCck.
  ..kkkk..
`);

const STAR = px(`
  ...y....
  ...y....
  yyywyyy.
  .yywyy..
  ..yyy...
  .yy.yy..
  .y...y..
  ........
`);

// ---------------------------------------------------------------- level geometry

const tileAt = (lv: LevelData, x: number, y: number): string =>
  y < 0 || y >= lv.tiles.length || x < 0 || x >= lv.tiles[y].length ? '#' : lv.tiles[y][x];

const solid = (lv: LevelData, x: number, y: number): boolean => tileAt(lv, x, y) === '#';

/** A cell an agent can stand in: open, with a floor below and headroom above. */
function standable(lv: LevelData, x: number, y: number): boolean {
  const c = tileAt(lv, x, y);
  return c !== '#' && c !== '|' && solid(lv, x, y + 1) && !solid(lv, x, y - 1);
}

interface Shaft {
  /** Column. */
  x: number;
  top: number;
  bot: number;
  /** Rows where a floor touches the shaft; the car floor stops level with the bottom of that cell. */
  stops: number[];
}

/** Every vertical run of shaft tiles, with the floors it can stop at. */
function findShafts(lv: LevelData): Shaft[] {
  const out: Shaft[] = [];
  const h = lv.tiles.length;
  const w = h ? lv.tiles[0].length : 0;
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) {
      if (tileAt(lv, x, y) !== '|') continue;
      const top = y;
      while (y + 1 < h && tileAt(lv, x, y + 1) === '|') y++;
      const stops: number[] = [];
      for (let q = top; q <= y; q++) if (standable(lv, x - 1, q) || standable(lv, x + 1, q)) stops.push(q);
      out.push({ x, top, bot: y, stops });
    }
  }
  return out;
}

interface Pt { x: number; y: number }

/** Everything about a level that never changes during play. Derived once and remembered. */
interface Info {
  rows: string[];
  w: number;
  h: number;
  shafts: Shaft[];
  /** Per cell: index of the working shaft it belongs to, or -1. */
  shaftAt: Int8Array;
  /** Per cell: index of the shaft that stops there, or -1. */
  stopAt: Int8Array;
  vaults: Pt[];
  doors: Pt[];
  vaultAt: Map<number, number>;
  doorAt: Map<number, number>;
  start: Pt;
  exit: Pt;
  /** Route distances to a goal cell, filled in on demand for the computer player. */
  fields: Map<number, Int16Array>;
}

const INFO = new WeakMap<LevelData, Info>();

function getInfo(lv: LevelData): Info {
  const hit = INFO.get(lv);
  if (hit && hit.rows.length === lv.tiles.length) {
    let same = true;
    for (let y = 0; y < hit.rows.length; y++) {
      if (hit.rows[y] !== lv.tiles[y]) {
        same = false;
        break;
      }
    }
    if (same) return hit;
  }
  const h = lv.tiles.length;
  const w = h ? lv.tiles[0].length : 0;
  const shafts = findShafts(lv).filter((sh) => sh.stops.length >= 2).slice(0, MAX_SHAFTS);
  const shaftAt = new Int8Array(w * h).fill(-1);
  const stopAt = new Int8Array(w * h).fill(-1);
  shafts.forEach((sh, i) => {
    for (let y = sh.top; y <= sh.bot; y++) shaftAt[y * w + sh.x] = i;
    for (const q of sh.stops) stopAt[q * w + sh.x] = i;
  });
  const vaults = findTiles(lv, 'V');
  const doors = findTiles(lv, 'D');
  const info: Info = {
    rows: lv.tiles.slice(),
    w,
    h,
    shafts,
    shaftAt,
    stopAt,
    vaults,
    doors,
    vaultAt: new Map(vaults.map((p, i) => [p.y * w + p.x, i] as [number, number])),
    doorAt: new Map(doors.map((p, i) => [p.y * w + p.x, i] as [number, number])),
    start: findTiles(lv, 'S')[0] ?? { x: 1, y: 1 },
    exit: findTiles(lv, 'E')[0] ?? { x: 1, y: Math.max(0, h - 2) },
    fields: new Map(),
  };
  INFO.set(lv, info);
  return info;
}

// Route graph shared by `validate` and the computer player. Nodes are cells: places to
// stand, and lift stops. Costs are rough travel times.
const C_WALK = 3, C_SIDE = 4, C_STEP = 6, C_RIDE = 8, C_ROW = 4;
const FAR = 30000;

/** Appends (cell, cost) pairs for every move out of `node`. */
function neighbours(info: Info, lv: LevelData, node: number, out: number[]): void {
  const w = info.w;
  const x = node % w;
  const y = (node - x) / w;
  const si = info.stopAt[node];
  if (si >= 0) {
    const stops = info.shafts[si].stops;
    const j = stops.indexOf(y);
    for (const dx of [-1, 1]) if (standable(lv, x + dx, y)) out.push(node + dx, C_SIDE);
    if (j > 0) out.push(stops[j - 1] * w + x, C_RIDE + (y - stops[j - 1]) * C_ROW);
    if (j >= 0 && j < stops.length - 1) out.push(stops[j + 1] * w + x, C_RIDE + (stops[j + 1] - y) * C_ROW);
    return;
  }
  for (const dx of [-1, 1]) {
    const nx = x + dx;
    if (nx < 0 || nx >= w) continue;
    if (standable(lv, nx, y)) out.push(node + dx, C_WALK);
    else if (info.stopAt[node + dx] >= 0) out.push(node + dx, C_SIDE);
    // One-tile steps can be hopped up and dropped down.
    if (standable(lv, nx, y - 1) && !solid(lv, x, y - 2)) out.push(node - w + dx, C_STEP);
    if (standable(lv, nx, y + 1) && !solid(lv, nx, y - 1)) out.push(node + w + dx, C_STEP);
  }
}

/** Travel cost from every cell to `goal` (FAR when there is no route). */
function fieldTo(info: Info, lv: LevelData, goal: number): Int16Array {
  const known = info.fields.get(goal);
  if (known) return known;
  const f = new Int16Array(info.w * info.h).fill(FAR);
  if (goal >= 0 && goal < f.length) {
    f[goal] = 0;
    const queue = [goal];
    const nb: number[] = [];
    for (let qi = 0; qi < queue.length; qi++) {
      const n = queue[qi];
      nb.length = 0;
      neighbours(info, lv, n, nb);
      for (let k = 0; k < nb.length; k += 2) {
        const c = f[n] + nb[k + 1];
        if (c < f[nb[k]]) {
          f[nb[k]] = c;
          queue.push(nb[k]);
        }
      }
    }
  }
  info.fields.set(goal, f);
  return f;
}

/** The neighbour of `node` on the cheapest route, or -1. */
function nextHop(info: Info, lv: LevelData, f: Int16Array, node: number): number {
  const nb: number[] = [];
  neighbours(info, lv, node, nb);
  let best = -1;
  let cost = FAR;
  for (let k = 0; k < nb.length; k += 2) {
    const c = f[nb[k]] + nb[k + 1];
    if (c < cost) {
      cost = c;
      best = nb[k];
    }
  }
  return best;
}

// ---------------------------------------------------------------- levels

/**
 * Build a tower from one 16-character plan per floor, top floor first. Each floor
 * becomes three rows of room and a floor slab. In a plan: '#' wall, '.' room,
 * '-' open sky (rooftop), '|' lift shaft, D door, V vault door, S start, E exit,
 * P plant, L lamp (hung from the ceiling), W window (middle row).
 */
function tower(name: string, plans: string[], props: LevelData['props']): LevelData {
  const rows: string[] = [];
  for (let f = 0; f < plans.length; f++) {
    const plan = plans[f];
    const air = plan.includes('-') ? '-' : '.';
    let top = '', mid = '', low = '', slab = '';
    for (let x = 0; x < plan.length; x++) {
      const c = plan[x];
      const hard = c === '#' || c === '|';
      top += c === '|' && air === '-' ? '-' : hard || c === 'L' ? c : air;
      mid += hard || c === 'W' ? c : air;
      low += c === 'L' || c === 'W' ? air : c;
      slab += c === '|' && f + 1 < plans.length && plans[f + 1][x] === '|' ? '|' : '#';
    }
    rows.push(top, mid, low, slab);
  }
  return level(ID, name, rows, props);
}

const LEVELS: LevelData[] = [
  tower('Branch Office', [
    '---S---|--------',
    '#.V.L..|..L.D.P#',
    '#P.D.L.|.L..V..#',
    '#..L.V.|.L..|.D#',
    '#D.L...W.L.V|.P#',
    '#.P|.L.D..L.|V.#',
    '#V.|L...D.L..WP#',
    '#..|.L.V..L|..D#',
    '#D.L..W..L.|.V.#',
    '#.L.|..D.L.|..P#',
    '#...|.L...D..V.#',
    '#.E.|.L...L....#',
  ], { difficulty: 1, time: 220 }),
  tower('Night Archive', [
    '---|----S-------',
    '#.L|.D...L.V..P#',
    '#V.|..L.|..D.L.#',
    '#.L|D...|.L..V.#',
    '#..|.L.V|..L|.D#',
    '#D.|L..P..V.|.L#',
    '#.L.V.D..L.W|.P#',
    '#P..L...D..V|L.#',
    '#.D.|.V...L.|..#',
    '#L..|..D.L..|.V#',
    '#.V.|.L...D.W.P#',
    '#...|L...L..E..#',
  ], { difficulty: 2, time: 240 }),
  tower('Split Wings', [
    '----S--|--------',
    '#.L.D..|..V.L.P#',
    '#..|.L.|.L..|.D#',
    '#V.|.D.#.L.V|..#',
    '#.L|..W#D...|.L#',
    '#D.|.V.#..L.|V.#',
    '#..|L.....L.|.P#',
    '#P.|.D.#.V.L|..#',
    '#.V|.L.#D..W|.L#',
    '#..|.L.D..L.|.V#',
    '#V.|.D.#L..D|..#',
    '#.L|...#.V.L|.P#',
    '#D.|.L..V.L.|..#',
    '#.E.L....P.L|..#',
  ], { difficulty: 3, time: 280 }),
  tower('Express Lane', [
    '-----S--|-------',
    '#V.|.L.#|#.L|.D#',
    '#.D|L..#|#.V|L.#',
    '#L.|.V.#|#D.|.P#',
    '#.P|D.L#|#L.|.V#',
    '#..|..L.|.L.|..#',
    '#.V|D..#|#L.|.D#',
    '#D.|.L.#|#.V|L.#',
    '#L.|..V#|#D.|..#',
    '#.D|.L.#|#.L|V.#',
    '#..|.L..|..L|..#',
    '#V.|.D.#|#.L|.V#',
    '#.L|D..#|#V.|L.#',
    '#D.|.LV#|#..|.D#',
    '#.P|.L.#|#L.|.P#',
    '#.E..L..|..L...#',
  ], { difficulty: 4, time: 320 }),
  tower('Mastermind HQ', [
    '--S----|--------',
    '#.L.V..|.D.L..P#',
    '#D.|.L.|..L.|.V#',
    '#.V|..D#.L.D|..#',
    '#L.|.V.#D..L|.P#',
    '#.D|.L..V.|.L.P#',
    '#V.L.D....|.D.L#',
    '#.|..L.V..|L..D#',
    '#D|.L..W..|..|.#',
    '#.|V.L.D#.L.V|.#',
    '#.|.D.|.#L.D.|.#',
    '#V.L..|...L.D|.#',
    '#.D.L.|..V.|.L.#',
    '#L..D.|.L..|P.D#',
    '#.V.L..D...|.L.#',
    '#..|.L.V..L|..D#',
    '#D.|L..W.D...V.#',
    '#..|.L.....L.E.#',
  ], { difficulty: 5, time: 360 }),
];

function validate(lv: LevelData): string[] {
  const errs: string[] = [];
  const starts = findTiles(lv, 'S');
  const exits = findTiles(lv, 'E');
  const vaults = findTiles(lv, 'V');
  const doors = findTiles(lv, 'D');
  if (starts.length !== 1) errs.push('Place exactly one start');
  if (exits.length !== 1) errs.push('Place exactly one getaway van (exit)');
  if (vaults.length < 1) errs.push('Place at least one vault door');
  if (vaults.length > 40) errs.push('At most 40 vault doors');
  if (doors.length > 60) errs.push('At most 60 guard doors');

  // Lift shafts: one tile wide, closed underneath, at least two floors, room for the cabin.
  const shafts = findShafts(lv);
  if (shafts.length > MAX_SHAFTS) errs.push(`At most ${MAX_SHAFTS} lift shafts`);
  let sideBySide = false;
  for (const sh of shafts) {
    const col = sh.x + 1;
    for (let y = sh.top; y <= sh.bot; y++) if (tileAt(lv, sh.x + 1, y) === '|') sideBySide = true;
    if (!solid(lv, sh.x, sh.bot + 1)) errs.push(`The lift shaft in column ${col} must end on a solid tile`);
    if (sh.stops.length < 2) errs.push(`The lift shaft in column ${col} needs at least two floors to stop at`);
    else if (sh.stops[0] === sh.top) errs.push(`The lift shaft in column ${col} needs one more shaft tile above its top floor`);
  }
  if (sideBySide) errs.push('Lift shafts must be one tile wide: keep a wall or room between two shafts');
  if (errs.length) return errs;

  const where = (p: Pt) => `column ${p.x + 1}, row ${p.y + 1}`;
  if (!standable(lv, starts[0].x, starts[0].y)) errs.push('The start needs a floor under it and open space above');
  if (!standable(lv, exits[0].x, exits[0].y)) errs.push('The getaway van needs a floor under it and open space above');
  for (const v of vaults) if (!standable(lv, v.x, v.y)) errs.push(`The vault door at ${where(v)} must stand on a floor`);
  for (const d of doors) if (!standable(lv, d.x, d.y)) errs.push(`The door at ${where(d)} must stand on a floor`);
  if (errs.length) return errs;

  // Everything that matters must be reachable on foot and by lift from the start.
  const info = getInfo(lv);
  const f = fieldTo(info, lv, starts[0].y * info.w + starts[0].x);
  for (const v of vaults) if (f[v.y * info.w + v.x] >= FAR) errs.push(`The vault door at ${where(v)} cannot be reached from the start (floors are joined by lifts)`);
  if (f[exits[0].y * info.w + exits[0].x] >= FAR) errs.push('The getaway van cannot be reached from the start (floors are joined by lifts)');
  return errs;
}

function generate(seed: number, difficulty = 2): LevelData {
  const r = { rng: seed | 0 };
  const d = clamp(Math.round(difficulty) || 2, 1, 5);
  const name = `Tower ${(seed >>> 0) % 1000}`;
  for (let attempt = 0; attempt < 40; attempt++) {
    const floors = 8 + 2 * d + rndInt(r, 2);
    const g: string[][] = [];
    for (let f = 0; f < floors; f++) g.push((f === 0 ? '-'.repeat(LW) : '#' + '.'.repeat(LW - 2) + '#').split(''));

    // A chain of lifts from roof to garage: each one starts on the floor where the last one ended.
    const cols = [2 + rndInt(r, 3), 7 + rndInt(r, 2), 11 + rndInt(r, 3)];
    let ci = rndInt(r, 3);
    const maxSpan = d <= 2 ? 4 : d <= 4 ? 3 : 2;
    for (let a = 0; a < floors - 1; ) {
      const b = Math.min(floors - 1, a + 1 + rndInt(r, maxSpan));
      for (let f = a; f <= b; f++) g[f][cols[ci]] = '|';
      a = b;
      ci = (ci + 1) % 3;
    }

    /** Put `ch` on a free tile of floor `f`, at least `gap` tiles from any shaft. */
    const place = (f: number, ch: string, gap: number): boolean => {
      for (let tries = 0; tries < 24; tries++) {
        const x = 1 + rndInt(r, LW - 2);
        if (g[f][x] !== '.' && g[f][x] !== '-') continue;
        let ok = true;
        for (let dx = -gap; dx <= gap; dx++) if (g[f][x + dx] === '|') ok = false;
        if (!ok) continue;
        g[f][x] = ch;
        return true;
      }
      return false;
    };

    let fine = place(0, 'S', 2) && place(floors - 1, 'E', 3);
    const vaults = 5 + 2 * d + rndInt(r, 2);
    for (let v = 0; v < vaults; v++) {
      const f = 1 + ((v * 3 + rndInt(r, 3)) % (floors - 2));
      if (!place(f, 'V', 0)) fine = false;
    }
    for (let f = 1; f < floors; f++) {
      const n = f === floors - 1 ? 1 : 1 + (rndInt(r, 6) < d ? 1 : 0);
      for (let i = 0; i < n; i++) place(f, 'D', 1);
      place(f, 'L', 0);
      place(f, 'L', 0);
      if (chance(r, 1, 2)) place(f, 'W', 0);
      if (chance(r, 1, 2)) place(f, 'P', 1);
    }
    if (!fine) continue;
    const lv = tower(name, g.map((row) => row.join('')), { difficulty: d, time: 60 + floors * 14 });
    if (validate(lv).length === 0) return lv;
  }
  return { ...LEVELS[0], name };
}

// ---------------------------------------------------------------- rules

function init(o: { level: LevelData; players: number; seed: number }): S {
  const lv = o.level;
  const info = getInfo(lv);
  const num = (v: unknown, def: number): number => (Number.isFinite(Number(v)) ? Number(v) : def);
  const diff = clamp(Math.round(num(lv.props?.difficulty, 2)), 1, 5);
  const secs = clamp(Math.round(num(lv.props?.time, 60 + info.h * 3)), 30, 900);
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    name: lv.name, diff,
    ps: [], guards: [], shots: [], fx: [],
    cars: info.shafts.map((sh, i) => ({ y: (sh.stops[0] + 1) * TS, d: 0, at: 0, to: 0, w: 50 + (i % 3) * 30, sd: 1, idle: 0, dy: 0 })),
    got: new Array(info.vaults.length).fill(0),
    discs: 0, need: info.vaults.length,
    time: secs * 60,
    spawnCd: 240 - diff * 20,
    allT: 0,
    scores: new Array(o.players).fill(0),
    over: 0, overT: 0,
  };
  const st = info.start;
  const feet = (st.y + 1) * TS;
  for (let i = 0; i < o.players; i++) {
    // Fan the team out around the start where there is floor to stand on.
    const side = [0, -1, 1, -1][i % 4];
    const shift = side && standable(lv, st.x + side, st.y) ? side * (i === 3 ? 12 : 6) : 0;
    const x = (st.x * TS + (TS - PW) / 2 + shift) * FP;
    const y = (feet - PH) * FP;
    s.ps.push({
      x, y, vy: 0, f: 1, g: 1, car: -1, roof: -1, duck: 0, mv: 0, cd: 0, inv: 90, dead: 0, lives: 3,
      vault: -1, st: 0, sx: x, sy: y, fall: y, pi: 0,
      cam: clamp(feet - 104, 0, Math.max(0, info.h * TS - WIN_H)), ht: 0,
    });
  }
  return s;
}

const playing = (p: Agent): boolean => p.lives > 0 && p.dead === 0;
/** Can be seen, shot and touched (not hiding inside a vault). */
const exposed = (p: Agent): boolean => playing(p) && p.vault < 0;

function addFx(s: S, x: number, y: number, k: number, v: number, ttl: number): void {
  if (s.fx.length >= 10) s.fx.shift();
  s.fx.push({ x, y, k, v, ttl });
}

function die(s: S, p: Agent): void {
  if (p.dead > 0 || p.lives <= 0) return;
  p.lives--;
  p.dead = DEAD_T;
  p.car = -1;
  p.roof = -1;
  p.vy = 0;
  p.duck = 0;
  sfxFor(s, s.ps.indexOf(p), p.lives > 0 ? 'hurt' : 'die');
}

function win(s: S, slot: number): void {
  if (s.over) return;
  s.over = 2;
  s.overT = 180;
  s.scores[slot] += 500;
  const bonus = Math.floor(s.time / 60) * 5;
  for (let i = 0; i < s.ps.length; i++) if (s.ps[i].lives > 0) s.scores[i] += bonus;
  s.sfx.push('win');
}

/** Tuck a rider's body inside the car so nothing sticks out while it moves. */
function tuck(p: Agent, cx: number): void {
  p.x = clamp(p.x, (cx + 1) * FP, (cx + TS - 1 - PW) * FP);
}

/** Car `i` leaves its stop: whoever stands in it rides along, whoever is half in is nudged out. */
function depart(s: S, info: Info, i: number, go: number): void {
  const c = s.cars[i];
  const cx = info.shafts[i].x * TS;
  c.d = go;
  c.to = c.at + go;
  c.sd = go;
  for (const p of s.ps) {
    if (!playing(p) || p.roof === i) continue;
    if (p.car === i) {
      tuck(p, cx);
      continue;
    }
    const x = pxOf(p.x);
    if (!overlap(x, pxOf(p.y), PW, PH, cx, c.y - CAB, TS, CAB + PLATE)) continue;
    const mid = x + PW / 2;
    if (mid >= cx && mid < cx + TS) {
      p.car = i;
      p.roof = -1;
      p.vault = -1;
      p.y = (c.y - PH) * FP;
      p.vy = 0;
      p.g = 1;
      p.fall = p.y;
      tuck(p, cx);
    } else {
      p.x = (mid < cx ? cx - PW : cx + TS) * FP;
    }
  }
  for (const g of s.guards) {
    if (g.car >= 0 || g.y !== c.y || g.st === G_OUT || g.st === G_KO) continue;
    const mid = (g.x >> 4) + 8;
    if (mid >= cx && mid < cx + TS) {
      g.car = i;
      g.x = cx << 4;
      g.ride = 1;
      g.tm = 0;
    }
  }
}

function stepCars(s: S, inputs: number[], info: Info): void {
  for (let i = 0; i < s.cars.length; i++) {
    const c = s.cars[i];
    const sh = info.shafts[i];
    const n = sh.stops.length;
    let riders = 0;
    let cmd = 0;
    for (let j = 0; j < s.ps.length; j++) {
      const p = s.ps[j];
      if (p.car !== i || !playing(p)) continue;
      riders++;
      const inp = inputs[j] | 0;
      if (!cmd) cmd = inp & BTN.UP ? -1 : inp & BTN.DOWN ? 1 : 0;
    }
    c.dy = 0;

    // Agents waiting beside the shaft call the car.
    const waiting = (j: number): boolean => {
      const y = (sh.stops[j] + 1) * TS;
      for (const p of s.ps) {
        if (!exposed(p) || p.car >= 0 || !p.g || pxOf(p.y) + PH !== y) continue;
        if (Math.abs(pxOf(p.x) + PW / 2 - (sh.x * TS + 8)) <= 44) return true;
      }
      return false;
    };

    if (c.d === 0) {
      let go = 0;
      if (riders && cmd && c.at + cmd >= 0 && c.at + cmd < n) {
        go = cmd;
        c.idle = 0;
      } else if (riders && c.idle < IDLE_MAX) {
        c.idle = cmd ? 0 : c.idle + 1;
      } else {
        if (!riders) c.idle = 0;
        if (c.w > 0) c.w--;
        else {
          // Keep going the same way while someone is waiting ahead; turn back for callers behind.
          let ahead = false;
          let behind = false;
          for (let j = 0; j < n; j++) {
            if (j === c.at || !waiting(j)) continue;
            if ((j - c.at) * c.sd > 0) ahead = true;
            else behind = true;
          }
          if (!ahead && behind) c.sd = -c.sd;
          if (c.at + c.sd < 0 || c.at + c.sd >= n) c.sd = -c.sd;
          go = c.sd;
        }
      }
      if (go) depart(s, info, i, go);
    } else {
      if (riders && cmd === -c.d) {
        const back = c.at;
        c.at = c.to;
        c.to = back;
        c.d = -c.d;
      }
      c.y += c.d * CAR_SPD;
      c.dy = c.d * CAR_SPD;
      if (c.y === (sh.stops[c.to] + 1) * TS) {
        c.at = c.to;
        const nx = c.at + c.d;
        if (riders && cmd === c.d && nx >= 0 && nx < n) c.to = nx;
        else {
          c.d = 0;
          let elsewhere = false;
          for (let j = 0; j < n; j++) if (j !== c.at && waiting(j)) elsewhere = true;
          c.w = waiting(c.at) ? 80 : elsewhere ? 12 : 55;
          if (riders) s.sfx.push('tick');
        }
      }
    }
  }
}

function stepAgent(s: S, i: number, inp: number, info: Info, lv: LevelData): void {
  const p = s.ps[i];
  const prev = p.pi;
  p.pi = inp;
  if (p.dead > 0) {
    if (--p.dead === 0 && p.lives > 0) {
      p.x = p.sx;
      p.y = p.sy;
      p.vy = 0;
      p.g = 1;
      p.fall = p.y;
      p.inv = 150;
    }
    return;
  }
  if (p.lives <= 0) return;
  if (p.inv > 0) p.inv--;
  if (p.cd > 0) p.cd--;
  if (p.ht > 0) p.ht--;

  if (p.vault >= 0) {
    // Hidden inside a vault, lifting the disc.
    if (--p.st <= 0) {
      const v = info.vaults[p.vault];
      s.got[p.vault] = 1;
      s.discs++;
      s.scores[i] += 200;
      s.sfx.push('pickup');
      addFx(s, v.x * TS + 8, v.y * TS - 24, FX_SCORE, 200, 50);
      p.vault = -1;
      if (p.inv < 20) p.inv = 20;
      if (s.discs >= s.need) {
        s.allT = 200;
        sfxForAll(s, 'power');
      }
    }
    return;
  }

  const kind = (tx: number, ty: number): number => (solid(lv, tx, ty) ? SOLID : AIR);
  const dir = inp & BTN.LEFT ? -1 : inp & BTN.RIGHT ? 1 : 0;
  if (dir) p.f = dir;
  p.mv = 0;
  p.duck = 0;
  const b: Body = { x: p.x, y: p.y, vx: 0, vy: 0, w: PW, h: PH, ground: false };
  const wasG = p.g;

  if (p.car >= 0) {
    // Riding inside a car: it carries the agent; walking out is only possible at a stop.
    const c = s.cars[p.car];
    const cx = info.shafts[p.car].x * TS;
    b.y = (c.y - PH) * FP;
    if (dir) {
      b.vx = dir * WALK;
      moveBody(b, kind);
      p.mv = 1;
    }
    if (c.d !== 0) b.x = clamp(b.x, (cx + 1) * FP, (cx + TS - 1 - PW) * FP);
    const mid = pxOf(b.x) + PW / 2;
    if (c.d === 0 && (mid < cx || mid >= cx + TS)) p.car = -1;
    p.x = b.x;
    p.y = b.y;
    p.vy = 0;
    p.g = 1;
    p.fall = b.y;
  } else {
    let vy = p.vy;
    let onRoof = p.roof >= 0;
    if (onRoof) {
      // Standing on a car roof: carried with it, and held in the shaft while it moves.
      const c = s.cars[p.roof];
      const cx = info.shafts[p.roof].x * TS;
      b.y = (c.y - CAB - PH) * FP;
      if (c.d !== 0) b.x = clamp(b.x, cx * FP, (cx + TS - PW) * FP);
      vy = 0;
    }
    const grounded = p.g === 1 || onRoof;
    if (grounded && inp & BTN.DOWN) p.duck = 1;
    else if (dir && !(onRoof && s.cars[p.roof].d !== 0)) {
      b.vx = dir * WALK;
      p.mv = 1;
    }
    if (grounded && !p.duck && pressed(inp, prev, BTN.B)) {
      vy = -JUMP;
      onRoof = false;
      s.sfx.push('jump');
    }
    if (b.vx) moveBody(b, kind); // sideways first
    b.vx = 0;
    const x0 = pxOf(b.x);
    if (onRoof) {
      const cx = info.shafts[p.roof].x * TS;
      if (x0 + PW <= cx || x0 >= cx + TS) onRoof = false;
    }
    if (onRoof) {
      b.ground = true;
      // Carried up into the top of the shaft.
      if (solid(lv, info.shafts[p.roof].x, pxOf(b.y) >> 4)) {
        p.x = b.x;
        p.y = b.y;
        die(s, p);
        return;
      }
    } else {
      p.roof = -1;
      const feet0 = b.y + PH * FP;
      b.vy = Math.min(vy + GRAV, VMAX);
      const falling = b.vy > 0;
      moveBody(b, kind);
      if (falling) {
        // Car roofs and the floors of waiting cars can be landed on.
        for (let j = 0; j < s.cars.length; j++) {
          const c = s.cars[j];
          const cx = info.shafts[j].x * TS;
          if (x0 + PW <= cx || x0 >= cx + TS) continue;
          const feet = b.y + PH * FP;
          const roofY = (c.y - CAB) * FP;
          const floorY = c.y * FP;
          const centred = x0 + PW / 2 >= cx && x0 + PW / 2 < cx + TS;
          if (centred && feet0 <= roofY - c.dy * FP + FP && feet >= roofY) {
            b.y = roofY - PH * FP;
            b.vy = 0;
            b.ground = true;
            p.roof = j;
          } else if (c.d === 0 && feet0 <= floorY && feet >= floorY) {
            b.y = floorY - PH * FP;
            b.vy = 0;
            b.ground = true;
          }
        }
      }
    }
    p.x = b.x;
    p.y = b.y;
    p.vy = b.vy;
    if (b.ground) {
      p.g = 1;
      if (!wasG && pxOf(b.y) - pxOf(p.fall) > FALL_MAX) {
        die(s, p);
        return;
      }
      p.fall = b.y;
    } else {
      p.g = 0;
      if (b.y < p.fall) p.fall = b.y;
    }

    // Step into a waiting car; a moving car shoves aside or crushes whoever is in its way.
    const top = pxOf(p.y);
    const mid = pxOf(p.x) + PW / 2;
    for (let j = 0; j < s.cars.length; j++) {
      const c = s.cars[j];
      const cx = info.shafts[j].x * TS;
      const inCol = mid >= cx && mid < cx + TS;
      if (c.d === 0) {
        if (p.g && p.roof < 0 && inCol && top + PH === c.y) {
          p.car = j;
          break;
        }
      } else if (p.roof !== j && overlap(pxOf(p.x), top, PW, PH, cx, c.y - CAB, TS, CAB + PLATE)) {
        if (inCol) {
          die(s, p);
          return;
        }
        p.x = (mid < cx ? cx - PW : cx + TS) * FP;
      }
    }
  }

  const left = pxOf(p.x);
  const feet = pxOf(p.y) + PH;
  const tx = (left + PW / 2) >> 4;
  const ty = (feet - 1) >> 4;

  // Stun dart
  if (inp & BTN.A && p.cd === 0) {
    let mine = 0;
    for (const sh of s.shots) if (sh.k === 0 && sh.o === i) mine++;
    if (mine < 2) {
      s.shots.push({ x: p.f > 0 ? left + PW : left - 6, y: feet - (p.duck ? 6 : 9), vx: p.f * 4, k: 0, o: i, r: 0 });
      p.cd = 18;
      sfxFor(s, i, 'shoot');
    }
  }

  if (p.g && p.car < 0 && p.roof < 0) {
    const cell = ty * info.w + tx;
    const ch = tileAt(lv, tx, ty);
    const lx = left >> 4;
    const rx = (left + PW - 1) >> 4;
    if (tileAt(lv, lx, ty) !== '|' && tileAt(lv, rx, ty) !== '|' && solid(lv, lx, ty + 1) && solid(lv, rx, ty + 1)) {
      p.sx = p.x;
      p.sy = p.y;
    }
    if (ch === 'V' && inp & BTN.UP && !p.duck) {
      const vi = info.vaultAt.get(cell);
      if (vi !== undefined && !s.got[vi] && !s.ps.some((q) => q.vault === vi)) {
        p.vault = vi;
        p.st = SEARCH_T;
        p.vy = 0;
        p.x = (tx * TS + (TS - PW) / 2) * FP;
        s.sfx.push('door');
      }
    } else if (ch === 'E') {
      if (s.discs >= s.need) win(s, i);
      else if (p.ht === 0) {
        p.ht = 110;
        s.sfx.push('blip');
      }
    }
  }

  // Camera: follow with a dead zone so hops do not shake the view.
  let want = p.cam;
  if (feet - want > 124) want = feet - 124;
  if (feet - want < 84) want = feet - 84;
  want = clamp(want, 0, Math.max(0, info.h * TS - WIN_H));
  p.cam += clamp(want - p.cam, -6, 6);
}

/** No wall between two points on the same row? */
function clearLine(lv: LevelData, x0: number, x1: number, y: number): boolean {
  const ty = y >> 4;
  for (let tx = Math.min(x0, x1) >> 4; tx <= Math.max(x0, x1) >> 4; tx++) if (solid(lv, tx, ty)) return false;
  return true;
}

function guardFire(s: S, g: Guard): void {
  const gc = (g.x >> 4) + 8;
  s.shots.push({ x: g.d > 0 ? gc + 7 : gc - 11, y: g.y - (g.k === 2 ? 7 : 17), vx: g.d * (s.diff >= 4 ? 3 : 2), k: 1, o: -1, r: 0 });
  s.sfx.push('zap');
}

function hitGuard(s: S, g: Guard, slot: number): void {
  if (--g.hp > 0) {
    g.st = G_STAG;
    g.tm = 40;
    g.ride = 0;
    s.sfx.push('tink');
    return;
  }
  g.st = G_KO;
  g.tm = 50;
  g.car = -1;
  g.door = -1;
  if (slot >= 0 && slot < s.scores.length) s.scores[slot] += G_POINTS[g.k];
  s.sfx.push('hit');
  addFx(s, (g.x >> 4) + 8, g.y - 34, FX_SCORE, G_POINTS[g.k], 40);
}

/** One walking step. Returns false when a wall, a drop or an empty lift shaft is in the way. */
function guardWalk(s: S, g: Guard, info: Info, lv: LevelData, spd: number): boolean {
  const nx = g.x + g.d * spd;
  const left = nx >> 4;
  const tx = (g.d > 0 ? left + 12 : left + 3) >> 4;
  const ty = (g.y >> 4) - 1;
  if (solid(lv, tx, ty) || solid(lv, tx, ty - 1)) return false;
  if (tileAt(lv, tx, ty) === '|') {
    // Only step into a shaft when a car is waiting there.
    const si = info.shaftAt[ty * info.w + tx];
    if (si < 0 || s.cars[si].d !== 0 || s.cars[si].y !== g.y) return false;
  } else if (!solid(lv, tx, ty + 1)) return false;
  const before = (g.x >> 4) + 8;
  g.x = nx;
  const mid = left + 8;
  const mi = info.shaftAt[ty * info.w + (mid >> 4)];
  if (mi >= 0) {
    // Passing the middle of a waiting car: some guards stay in for the ride.
    const centre = info.shafts[mi].x * TS + 8;
    if (before !== centre && (before - centre) * (mid - centre) <= 0 && chance(s, g.k === 3 ? 2 : 1, 3)) {
      g.ride = 1;
      g.tm = 0;
    }
  }
  return true;
}

function stepGuards(s: S, info: Info, lv: LevelData): void {
  // New arrivals step out of doors near the team.
  if (s.spawnCd > 0) s.spawnCd--;
  else {
    s.spawnCd = 45;
    let live = 0;
    for (const g of s.guards) if (g.st !== G_KO) live++;
    const cap = 2 + (s.diff >> 1) + (s.ps.length >> 1) + (s.time === 0 ? 1 : 0);
    const perFloor = s.ps.length >= 3 ? 3 : 2;
    if (live < cap) {
      const cands: number[] = [];
      for (let j = 0; j < info.doors.length; j++) {
        const fy = (info.doors[j].y + 1) * TS;
        const dx = info.doors[j].x * TS + 8;
        let near = false;
        let close = false;
        for (const p of s.ps) {
          if (!playing(p)) continue;
          const dy = Math.abs(pxOf(p.y) + PH - fy);
          if (dy <= 72) near = true;
          if (dy <= 24 && Math.abs(pxOf(p.x) + PW / 2 - dx) < 52) close = true;
        }
        if (!near || close || s.guards.some((g) => g.door === j)) continue;
        let crowd = 0;
        for (const g of s.guards) if (g.st !== G_KO && Math.abs(g.y - fy) < 8) crowd++;
        if (crowd < perFloor) cands.push(j);
      }
      if (cands.length) {
        const j = cands[rndInt(s, cands.length)];
        const r = rndInt(s, 100);
        const brute = (s.diff - 2) * 9;
        const k = r < brute ? 3 : r < brute + (s.diff - 1) * 11 ? 2 : 1;
        s.guards.push({
          k, x: (info.doors[j].x * TS) << 4, y: (info.doors[j].y + 1) * TS, d: chance(s, 1, 2) ? 1 : -1,
          st: G_OUT, tm: 36, cd: 30 + rndInt(s, 40), hp: k === 3 ? 2 : 1, car: -1, ride: 0, door: j,
        });
        s.sfx.push('door');
        s.spawnCd = Math.max(70, 330 - s.diff * 45 - s.ps.length * 10) >> (s.time === 0 ? 1 : 0);
      }
    }
  }

  const anyone = s.ps.some(playing);
  for (const g of s.guards) {
    if (g.st === G_KO) {
      if (--g.tm <= 0) g.st = -1;
      continue;
    }
    if (g.st === G_OUT) {
      if (--g.tm <= 0) {
        g.st = G_WALK;
        g.door = -1;
      }
      continue;
    }
    // Guards left far behind give up.
    if (anyone && !s.ps.some((p) => playing(p) && Math.abs(pxOf(p.y) + PH - g.y) <= 170)) {
      g.st = -1;
      continue;
    }
    if (g.cd > 0) g.cd--;
    if (g.st === G_STAG && --g.tm <= 0) g.st = G_WALK;
    const gc = (g.x >> 4) + 8;

    // Nearest agent on this floor.
    let dx = 0;
    let seen = false;
    for (const p of s.ps) {
      if (!exposed(p)) continue;
      const feet = pxOf(p.y) + PH;
      if (feet > g.y + 4 || feet < g.y - (p.g ? 4 : 26)) continue;
      const d = pxOf(p.x) + PW / 2 - gc;
      if (!seen || Math.abs(d) < Math.abs(dx)) dx = d;
      seen = true;
    }
    const dirTo = dx > 0 ? 1 : -1;

    if (g.car >= 0) {
      // Riding a lift: get off where the agents are, or now and then at random.
      const c = s.cars[g.car];
      const sh = info.shafts[g.car];
      g.y = c.y;
      if (c.d !== 0) {
        g.ride = 1;
        g.tm = 0;
        continue;
      }
      const row = sh.stops[c.at];
      const l = standable(lv, sh.x - 1, row);
      const r = standable(lv, sh.x + 1, row);
      let off = false;
      if (g.ride) {
        g.ride = 0;
        off = seen || chance(s, 1, 2);
      } else if (++g.tm > 90) off = true;
      if (off && (l || r)) {
        g.car = -1;
        g.tm = 0;
        g.d = seen && (dirTo < 0 ? l : r) ? dirTo : l && r ? (chance(s, 1, 2) ? 1 : -1) : l ? -1 : 1;
        if (g.st !== G_STAG) g.st = G_WALK;
      }
      continue;
    }
    if (g.st === G_STAG) continue;

    if (g.st === G_AIM) {
      if (--g.tm <= 0) {
        guardFire(s, g);
        const again = g.k === 2 && seen && dirTo === g.d && Math.abs(dx) <= 170 && clearLine(lv, gc, gc + dx, g.y - 7);
        if (again) g.tm = Math.max(34, 70 - s.diff * 6) + rndInt(s, 20);
        else {
          g.st = G_WALK;
          g.cd = Math.max(40, 100 - s.diff * 10) + rndInt(s, 40);
        }
      }
      continue;
    }

    let spd = G_SPEED[g.k] + (g.k === 3 ? s.diff : 0);
    if (seen) {
      if (g.d !== dirTo) {
        if (g.k === 3 || chance(s, 1, Math.max(6, 46 - s.diff * 8))) g.d = dirTo;
      } else if (g.k !== 3) {
        const shotY = g.y - (g.k === 2 ? 7 : 17);
        if (g.cd === 0 && Math.abs(dx) <= 150 && clearLine(lv, gc, gc + dx, shotY)) {
          g.st = G_AIM;
          g.tm = g.k === 2 ? 26 : Math.max(18, 38 - s.diff * 4);
          g.ride = 0;
          addFx(s, gc, g.y - 34, FX_ALERT, 0, 24);
          s.sfx.push('blip');
          continue;
        }
        if (Math.abs(dx) < 40) spd = 0; // shooters keep their distance
      }
    } else if (chance(s, 1, 400)) g.d = -g.d;

    if (g.ride) {
      // Standing in a waiting car until it leaves.
      if (++g.tm > 240) g.ride = 0;
      continue;
    }
    if (spd && !guardWalk(s, g, info, lv, spd) && !(seen && g.d === dirTo)) g.d = -g.d;
  }
  s.guards = s.guards.filter((g) => g.st >= 0);

  // A guard's touch costs a life.
  for (const g of s.guards) {
    if (g.st !== G_WALK && g.st !== G_AIM) continue;
    const gx = (g.x >> 4) + 3;
    for (const p of s.ps) {
      if (!exposed(p) || p.inv > 0) continue;
      const duck = p.duck ? 10 : 0;
      if (overlap(gx, g.y - 22, 10, 22, pxOf(p.x), pxOf(p.y) + duck, PW, PH - duck)) die(s, p);
    }
  }
}

function stepShots(s: S, lv: LevelData): void {
  for (const b of s.shots) {
    b.x += b.vx;
    b.r += Math.abs(b.vx);
    const lead = b.vx > 0 ? b.x + (b.k === 0 ? 5 : 3) : b.x;
    if (b.r > 220 || solid(lv, lead >> 4, b.y >> 4)) {
      b.k = -1;
      continue;
    }
    if (b.k === 0) {
      for (const g of s.guards) {
        if (g.st !== G_WALK && g.st !== G_AIM && g.st !== G_STAG) continue;
        const h = g.k === 2 && g.st === G_AIM ? 15 : 22;
        if (!overlap(b.x, b.y, 6, 2, (g.x >> 4) + 3, g.y - h, 10, h)) continue;
        hitGuard(s, g, b.o);
        b.k = -1;
        break;
      }
    } else {
      for (const p of s.ps) {
        if (!exposed(p) || p.inv > 0) continue;
        const duck = p.duck ? 10 : 0;
        if (!overlap(b.x, b.y, 4, 2, pxOf(p.x), pxOf(p.y) + duck, PW, PH - duck)) continue;
        die(s, p);
        b.k = -1;
        break;
      }
    }
  }
  s.shots = s.shots.filter((b) => b.k >= 0);
}

function step(s: S, inputs: number[], lv: LevelData): void {
  for (const f of s.fx) {
    f.ttl--;
    if (f.k === FX_SCORE && f.ttl & 1) f.y--;
  }
  s.fx = s.fx.filter((f) => f.ttl > 0);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }
  const info = getInfo(lv);
  if (s.time > 0 && --s.time === 0) sfxForAll(s, 'bounce');
  if (s.allT > 0) s.allT--;

  stepCars(s, inputs, info);
  for (let i = 0; i < s.ps.length; i++) stepAgent(s, i, inputs[i] | 0, info, lv);
  if (s.over) return;
  stepGuards(s, info, lv);
  stepShots(s, lv);

  if (s.ps.every((p) => p.lives <= 0 && p.dead === 0)) {
    s.over = 1;
    s.overT = 150;
    s.sfx.push('lose');
  }
}

// ---------------------------------------------------------------- computer player

/** Buttons that move agent `p` one step along the cheapest route to its next goal. */
function botRoute(s: S, p: Agent, info: Info, lv: LevelData): number {
  const w = info.w;
  const left = pxOf(p.x);
  const tx = (left + PW / 2) >> 4;
  const ty = (pxOf(p.y) + PH - 1) >> 4;
  const inCar = p.car >= 0;
  const canHop = p.g === 1 && !inCar && (p.pi & BTN.B) === 0;
  const L = BTN.LEFT, R = BTN.RIGHT;

  if (p.roof >= 0) {
    // On a car roof: step off when it is level with a floor.
    const c = s.cars[p.roof];
    const sh = info.shafts[p.roof];
    if (c.d !== 0) return 0;
    return standable(lv, sh.x - 1, sh.stops[c.at]) ? L : R;
  }

  // Where am I on the route graph?
  let node = -1;
  let row = ty;
  if (inCar) node = info.shafts[p.car].stops[s.cars[p.car].at] * w + info.shafts[p.car].x;
  else {
    for (let r = ty; r <= ty + 2 && node < 0; r++) {
      if (standable(lv, tx, r) || (r < info.h && info.stopAt[r * w + tx] >= 0)) {
        node = r * w + tx;
        row = r;
      }
    }
  }
  if (node < 0) return 0;

  // Where to: the nearest unsearched vault, then the van.
  const goals: number[] = [];
  for (let i = 0; i < info.vaults.length; i++) if (!s.got[i]) goals.push(info.vaults[i].y * w + info.vaults[i].x);
  if (s.discs >= s.need) goals.push(info.exit.y * w + info.exit.x);
  /** Cheapest goal from `from`, plus `extra` already owed to get there. */
  const nearest = (from: number, extra: number): { cost: number; field: Int16Array | null } => {
    let cost = FAR;
    let field: Int16Array | null = null;
    for (const goal of goals) {
      const fl = fieldTo(info, lv, goal);
      if (fl[from] + extra < cost) {
        cost = fl[from] + extra;
        field = fl;
      }
    }
    return { cost, field };
  };

  if (inCar && s.cars[p.car].d !== 0) {
    // Moving: compare carrying on with turning back, and hold the button only to pass through the next stop.
    const c = s.cars[p.car];
    const sh = info.shafts[p.car];
    const to = sh.stops[c.to] * w + sh.x;
    const on = nearest(to, Math.abs((sh.stops[c.to] + 1) * TS - c.y) >> 2);
    const back = nearest(node, Math.abs((sh.stops[c.at] + 1) * TS - c.y) >> 2);
    if (back.cost + 2 < on.cost) return c.d < 0 ? BTN.DOWN : BTN.UP;
    if (!on.field) return 0;
    const hop = nextHop(info, lv, on.field, to);
    return hop >= 0 && hop % w === sh.x && (hop - to) * c.d > 0 ? (c.d < 0 ? BTN.UP : BTN.DOWN) : 0;
  }

  const pick = nearest(node, 0);
  if (!pick.field) return 0;
  const field: Int16Array = pick.field;
  const best = pick.cost;

  if (inCar) {
    const sh = info.shafts[p.car];
    const hop = nextHop(info, lv, field, node);
    if (hop < 0) return 0;
    if (hop % w === sh.x) return hop < node ? BTN.UP : BTN.DOWN;
    return hop % w < sh.x ? L : R;
  }

  if (best === 0) return p.g ? BTN.UP : 0; // at the vault door
  const hop = nextHop(info, lv, field, node);
  if (hop < 0) return 0;
  const hx = hop % w;
  const hy = (hop - hx) / w;
  const surface = (row + 1) * TS;

  if (info.stopAt[node] >= 0) {
    // On foot in a shaft column (crossing it, or the car has gone): never linger.
    const out = hx !== tx ? hx < tx : standable(lv, tx - 1, row);
    return out ? L : R;
  }
  const dir = hx < tx ? -1 : 1;
  const go = dir < 0 ? L : R;
  const edge = dir > 0 ? hx * TS - (left + PW) : left - (hx + 1) * TS;
  if (info.stopAt[hop] < 0) return go | (hy < row && canHop && edge <= 2 ? BTN.B : 0); // floor, maybe a step up

  // The next cell is a lift stop: ride it, or get across the shaft.
  const c = s.cars[info.stopAt[hop]];
  const after = nextHop(info, lv, field, hop);
  if (c.d === 0 && c.y === surface) return go; // the car is here: walk in
  if (after >= 0 && after % w === hx) return edge > 6 ? go : 0; // wait for the car, back from the edge
  if (solid(lv, hx, row + 1)) return c.y <= surface - 58 || edge > 4 ? go : 0; // foot of the shaft: mind the car
  const safe = c.y >= surface + 62 || c.y <= surface - 84;
  if (!p.g) return edge < 0 || p.vy < -200 ? go : 0;
  if (edge > 2) return safe || edge > 8 ? go : 0;
  return safe ? go | (canHop ? BTN.B : 0) : 0; // running jump over the open shaft
}

function bot(s: S, slot: number, lv: LevelData): number {
  const p = s.ps[slot];
  if (!p || s.over || !playing(p) || p.vault >= 0) return 0;
  const info = getInfo(lv);
  const left = pxOf(p.x);
  const mid = left + PW / 2;
  const feet = pxOf(p.y) + PH;
  const inCar = p.car >= 0;
  const L = BTN.LEFT, R = BTN.RIGHT;
  let nav = botRoute(s, p, info, lv);

  // Incoming shots: duck under high ones, hop over low ones. A shot stays a
  // threat until it has passed right through.
  let high = false;
  let low = false;
  let lowGap = 99;
  let chased = false;
  for (const b of s.shots) {
    if (b.k !== 1) continue;
    const gap = b.vx > 0 ? left - (b.x + 4) : b.x - (left + PW);
    if (gap < -(PW + 6)) continue;
    if (gap < 80 && Math.abs(b.y - feet + 11) < 45) chased = true;
    if (b.y < feet - PH - 1 || b.y > feet || gap > 36) continue;
    if (feet - b.y > 12) high = true;
    else {
      low = true;
      lowGap = Math.min(lowGap, gap);
    }
  }

  // Nearest guard in the line of fire.
  let foe = 0;
  for (const g of s.guards) {
    if (g.st !== G_WALK && g.st !== G_AIM && g.st !== G_STAG) continue;
    if (Math.abs(g.y - feet) > 6) continue;
    const dx = (g.x >> 4) + 8 - mid;
    if (Math.abs(dx) > 150 || (foe && Math.abs(dx) >= Math.abs(foe))) continue;
    if (clearLine(lv, mid, mid + dx, feet - 9)) foe = dx || 1;
  }
  const foeDir = foe > 0 ? 1 : -1;
  const facing = foe !== 0 && p.f === foeDir;
  const fire = facing && p.cd === 0 ? BTN.A : 0;
  const face = foeDir > 0 ? R : L;

  if (inCar) {
    const c = s.cars[p.car];
    const n = info.shafts[p.car].stops.length;
    if (c.d === 0) {
      // No ducking or jumping in a lift: ride out from under the shot instead.
      if (high && c.at < n - 1) return BTN.DOWN | fire;
      if (low && c.at > 0) return BTN.UP | fire;
      if (foe) {
        // Do not walk out into a guard; turn and shoot from the doorway.
        if (nav & face && Math.abs(foe) < 110) nav = 0;
        if (!facing && !(nav & (L | R))) nav |= face;
      }
    } else if (chased && nav & (c.d < 0 ? BTN.DOWN : BTN.UP)) nav = 0; // do not ride back into a shot
    return nav | fire;
  }

  if (high && p.g) return BTN.DOWN | (foe && !facing ? face : 0) | fire;
  let out = 0;
  if (low && lowGap <= 22 && p.g === 1 && (p.pi & BTN.B) === 0) out |= BTN.B;
  if (foe && Math.abs(foe) < 110) {
    // Stand and fight. Ducking turns on the spot.
    if (!facing) out |= face | (p.g ? BTN.DOWN : 0);
    return out | fire;
  }
  return out | nav | fire;
}

// ---------------------------------------------------------------- drawing

const TINTS: (string | undefined)[] = [undefined, 'warm', 'cool'];

function isSky(lv: LevelData, x: number, y: number): boolean {
  const c = tileAt(lv, x, y);
  return c === '-' || (c !== '.' && (tileAt(lv, x - 1, y) === '-' || tileAt(lv, x + 1, y) === '-'));
}

function banner(g: Gfx, txt: string, y: number, color: string): void {
  const wd = txt.length * 6 + 9;
  g.rect(128 - (wd >> 1), y - 3, wd, 13, '#0c0d14');
  g.text(txt, 128, y, color, { align: 'center' });
}

/**
 * The tune that plays inside every lift: bright, bland and far too pleased with itself, from a small
 * speaker in the ceiling. Eight bars in C major.
 */
const LIFT_TUNE: Tune = {
  bpm: 100,
  key: 'C D E F G A B',
  through: 'ceiling',
  tracks: [
    {
      wave: 'triangle', env: 'soft', vol: 0.08,
      notes: `
        E5 - - G5 - - E5 - D5 - - - . . C5 D5 |
        E5 - - - - - C5 - A4 - - - . . . . |
        F5 - - A5 - - F5 - E5 - - - . . D5 E5 |
        F5 - - - - - D5 - B4 - - - . . G4 B4 |
        C5 - - E5 - - G5 - B5 - - - A5 - G5 - |
        A5 - - - - - G5 - E5 - - - . . . . |
        F5 - - D5 - - F5 - A5 - - G5 - - F5 - |
        E5 - - - - - - - . . G5 - E5 - C5 -`,
    },
    {
      wave: 'square', env: 'pluck', vol: 0.022,
      set: { a: 'E4+G4+B4', b: 'E4+G4+C5', c: 'F4+A4+C5', d: 'F4+G4+B4', e: 'E4+G4+A4' },
      notes: `
        a . . a . . a . . . a . . a . . |
        b . . b . . b . . . b . . b . . |
        c . . c . . c . . . c . . c . . |
        d . . d . . d . . . d . . d . . |
        a . . a . . a . . . a . . a . . |
        b . . b . . b . . . b . . b . . |
        c . . c . . c . . . d . . d . . |
        e . . e . . e . . . e - - - . .`,
    },
    {
      wave: 'bass', env: 'bass', vol: 0.15,
      notes: `
        C3 - - - . . G2 - C3 - - - . . G2 - |
        A2 - - - . . E2 - A2 - - - . . E2 - |
        D3 - - - . . A2 - D3 - - - . . A2 - |
        G2 - - - . . D3 - G2 - - - . . D3 - |
        C3 - - - . . G2 - C3 - - - . . G2 - |
        A2 - - - . . E2 - A2 - - - . . E2 - |
        D3 - - - . . A2 - G2 - - - . . D3 - |
        C3 - - - . . G2 - C3 - - - - - . .`,
    },
  ],
  drums: new Array(8).fill('h . h h h . h h h . h h h . h h').join(' | '),
  drumVol: 0.45,
};

/** Sneaking down the tower: mostly gaps, a line that looks over its shoulder. D minor with a raised sixth. */
const SNEAK_TUNE: Tune = {
  bpm: 112,
  key: 'D E F G A A# B C C#',
  tracks: [
    {
      wave: 'pulse12', env: 'pluck', vol: 0.17,
      notes: `
        . . . . A4 . D5 . . . F5 - E5 . D5 . |
        . . . . B4 . D5 . . . E5 - - - . . |
        . . . . A4 . D5 . . . F5 - G5 . F5 . |
        E5 - - - C#5 - - - A4 - - - . . . . |
        . . . . A4 . D5 . . . F5 - E5 . D5 . |
        . . . . B4 . D5 . . . A5 - - - . . |
        G5 . F5 . D5 . A#4 . G4 - - - . . . . |
        A4 . C#5 . E5 . G5 . A5 - - - . . . .`,
    },
    {
      wave: 'bass', env: 'bass', vol: 0.17,
      notes: `
        D2 - . . F2 - . . A2 - . . C3 - . . |
        B2 - . . A2 - . . F2 - . . E2 - . . |
        A#1 - . . D2 - . . F2 - . . A2 - . . |
        A1 - . . C#2 - . . E2 - . . G2 - . . |
        D2 - . . F2 - . . A2 - . . C3 - . . |
        B2 - . . A2 - . . F2 - . . E2 - . . |
        G1 - . . A#1 - . . D2 - . . F2 - . . |
        A1 - . . A1 - . . A2 - G2 - E2 - C#2 -`,
    },
  ],
  drums: [
    'h . . . t . h . h . . . t . h h', 'h . . . t . h . h . . . t . h .', 'h . . . t . h . h . . . t . h h', 'h . . . t . h . h . . . t . . .',
    'h . . . t . h . h . . . t . h h', 'h . . . t . h . h . . . t . h .', 'h . . . t . h . h . . . t . h h', 'h . . . t . h . t . . . t . t t',
  ].join(' | '),
  drumVol: 1.5,
};

/**
 * The sneaking tune everywhere but inside a lift, where the lift's own tune takes over. An agent inside
 * a car also hears its motor; on a car's roof the motor more faintly. The motor is `v` 1 while the car
 * moves and 0 while it stands, which is when it chimes.
 */
function lasting(s: S, viewer: number): Lasting[] {
  if (s.over) return [];
  const p = s.ps[viewer];
  const here = p && playing(p) ? p : undefined;
  const inside = here && s.cars[here.car];
  const car = inside ?? (here && s.cars[here.roof]);
  const out: Lasting[] = [{ k: 'tune', tune: inside ? 'lift' : 'sneak', a: 1 }];
  if (car) out.push({ k: 'lift', a: inside ? 1 : 0.6, v: car.d ? 1 : 0 });
  return out;
}

function draw(s: S, g: Gfx, viewer: number, lv: LevelData): void {
  const info = getInfo(lv);
  const w = info.w;
  const own = s.ps[viewer] ?? s.ps[0];
  let eye = own;
  if (eye.lives <= 0 && eye.dead === 0) eye = s.ps.find((p) => p.lives > 0) ?? eye;
  const cam = eye.cam;
  const oy = HUD - cam;
  g.clear('#0c0d14');

  // Building
  const r0 = Math.max(0, cam >> 4);
  const r1 = Math.min(info.h - 1, (cam + WIN_H - 1) >> 4);
  for (let ty = r0; ty <= r1; ty++) {
    const row = lv.tiles[ty];
    for (let tx = 0; tx < w; tx++) {
      const ch = row[tx];
      const X = tx * TS;
      const Y = ty * TS + oy;
      if (ch === '#') g.spr(ty > 0 && solid(lv, tx, ty - 1) ? 'wall' : 'floor', X, Y);
      else if (ch === '|') g.spr('shaft', X, Y);
      else if (isSky(lv, tx, ty)) g.spr((tx * 7 + ty * 5) % 9 < 2 ? 'sky1' : 'sky0', X, Y);
      else {
        let fy = ty;
        while (fy < info.h && !solid(lv, tx, fy)) fy++;
        const tint = TINTS[(fy >> 2) % 3];
        g.spr(fy === ty + 1 ? 'roomLow' : 'room', X, Y, tint ? { swap: tint } : undefined);
      }
    }
  }

  // Doors and furniture (doors reach one tile up, so look one row further down)
  for (let ty = r0; ty <= Math.min(info.h - 1, r1 + 1); ty++) {
    const row = lv.tiles[ty];
    for (let tx = 0; tx < w; tx++) {
      const ch = row[tx];
      if (ch === '#' || ch === '.' || ch === '|' || ch === '-') continue;
      const X = tx * TS;
      const Y = ty * TS + oy;
      if (ch === 'D') {
        const di = info.doorAt.get(ty * w + tx);
        g.spr(s.guards.some((gd) => gd.st === G_OUT && gd.door === di) ? 'doorOpen' : 'door', X, Y - 16);
      } else if (ch === 'V') {
        const vi = info.vaultAt.get(ty * w + tx) ?? -1;
        const busy = s.ps.find((p) => p.vault === vi);
        g.spr(busy ? 'vaultOpen' : s.got[vi] ? 'vaultDone' : 'vault', X, Y - 16);
        if (busy) {
          // Search progress, inside the open doorway
          g.rect(X + 4, Y - 2, 8, 4, '#454d6b');
          g.rect(X + 4, Y - 2, Math.floor((8 * (SEARCH_T - busy.st)) / SEARCH_T), 4, '#f2c14e');
        }
        else if (!s.got[vi] && (s.t >> 4) & 1) g.rect(X + 6, Y - 15, 4, 1, '#ffb0a8');
      } else if (ch === 'L') g.spr('lamp', X, Y);
      else if (ch === 'P') g.spr('plant', X, Y);
      else if (ch === 'W') g.spr('window', X, Y);
      else if (ch === 'S') {
        for (let yy = ty - 1; yy >= r0 && !solid(lv, tx, yy); yy--) g.spr('rope', X, yy * TS + oy);
        g.spr('startT', X, Y);
      } else if (ch === 'E') {
        const vx = clamp(X - 8, Math.min(TS, X), Math.max(X, (w - 1) * TS - 32));
        g.spr('van', vx, Y);
        if (s.discs >= s.need && (s.t >> 3) & 1) g.text('EXIT', vx + 16, Y - 10, '#63c74d', { align: 'center' });
      }
    }
  }

  // Lift cars and their cables
  for (let i = 0; i < s.cars.length; i++) {
    const X = info.shafts[i].x * TS;
    const head = Math.max(info.shafts[i].top * TS + oy, HUD);
    const top = s.cars[i].y - 32 + oy;
    if (top > head) g.rect(X + 7, head, 2, top - head, '#6b7890');
    if (top > -40 && top < VIEW_H) g.spr('car', X, top);
  }

  // Guards
  for (const gd of s.guards) {
    const X = gd.x >> 4;
    const Y = gd.y - 24 + oy;
    if (Y < -30 || Y > VIEW_H) continue;
    const swap = gd.k === 2 ? 'kneel' : gd.k === 3 && gd.st === G_STAG && (s.t >> 2) & 1 ? 'hurt' : undefined;
    const flipX = gd.d < 0;
    const walk = gd.st === G_WALK && (s.t >> 3) & 1;
    if (gd.st === G_OUT) {
      if (gd.tm < 24) g.spr(gd.k === 3 ? 'bruteA' : 'guardA', X, Y, { flipX, swap });
    } else if (gd.st === G_KO) {
      g.spr(gd.k === 3 ? 'bruteA' : 'guardDown', X - 4, Y + 8, { rot: flipX ? 3 : 1, swap });
      g.spr('star', X + ((s.t >> 2) % 3) * 4, Y + ((s.t >> 3) & 1) * 2);
    } else if (gd.k === 3) g.spr(walk ? 'bruteB' : 'bruteA', X, Y, { flipX, swap });
    else if (gd.st === G_AIM) g.spr(gd.k === 2 ? 'guardK' : 'guardAim', X, Y, { flipX, swap });
    else g.spr(walk ? 'guardB' : 'guardA', X, Y, { flipX, swap });
  }

  // Agents
  for (let i = 0; i < s.ps.length; i++) {
    const p = s.ps[i];
    if ((p.lives <= 0 && p.dead === 0) || p.vault >= 0) continue;
    const swap = i ? `p${i}` : undefined;
    const X = pxOf(p.x) - 4;
    const Y = pxOf(p.y) - 2 + oy;
    if (p.dead > 0) {
      const t = DEAD_T - p.dead;
      g.spr('agentB', X, Y + Math.floor((t * t) / 12) - 3 * t, { flipY: true, swap });
      continue;
    }
    if (p.inv > 0 && (s.t >> 1) & 1) continue;
    const spr = p.duck ? 'agentD' : !p.g ? 'agentB' : p.mv && (s.t >> 3) & 1 ? 'agentB' : 'agentA';
    g.spr(spr, X, Y, { flipX: p.f < 0, swap });
    if (i === viewer && s.t < 150 && (s.t >> 3) & 1) g.text('YOU', X + 8, Y - 9, PLAYER_COLORS[i], { align: 'center' });
  }

  // Gates close on moving cars
  for (let i = 0; i < s.cars.length; i++) {
    if (s.cars[i].d !== 0) g.spr('gate', info.shafts[i].x * TS, s.cars[i].y - 24 + oy);
  }

  for (const b of s.shots) {
    if (b.k === 0) {
      g.rect(b.x, b.y + oy, 6, 2, '#fff4d6');
      g.rect(b.vx > 0 ? b.x : b.x + 4, b.y + oy, 2, 2, PLAYER_COLORS[b.o] ?? '#ffffff');
    } else {
      g.rect(b.x, b.y + oy, 4, 2, '#ff6a5a');
      g.rect(b.vx > 0 ? b.x + 3 : b.x, b.y + oy, 1, 2, '#fff4d6');
    }
  }
  for (const f of s.fx) {
    if (f.k === FX_SCORE) g.text(`+${f.v}`, f.x, f.y + oy, '#fff4d6', { align: 'center' });
    else if (f.k === FX_ALERT) g.text('!', f.x, f.y + oy, '#ff6a5a', { align: 'center' });
    else g.spr('star', f.x - 4, f.y + oy);
  }

  // HUD
  g.rect(0, 0, VIEW_W, HUD, '#0c0d14');
  g.rect(0, VIEW_H - FOOT, VIEW_W, FOOT, '#0c0d14');
  for (let i = 0; i < s.ps.length; i++) {
    const x = 8 + i * 62;
    g.text(`P${i + 1} ${pad(s.scores[i], 5)}`, x, 3, PLAYER_COLORS[i]);
    g.text(s.ps[i].lives > 0 ? `♥${s.ps[i].lives}` : 'OUT', x, 13, s.ps[i].lives > 0 ? '#e43b44' : '#6b7890');
  }
  g.text(s.name.slice(0, 16), 8, 232, '#6b7890');
  if (s.time > 0) {
    const secs = Math.ceil(s.time / 60);
    g.text(`${Math.floor(secs / 60)}:${pad(secs % 60, 2)}`, 128, 232, secs <= 20 ? '#ff6a5a' : '#aab4c4', { align: 'center' });
  } else g.text('ALARM', 128, 232, (s.t >> 4) & 1 ? '#ff6a5a' : '#fff4d6', { align: 'center' });
  const all = s.discs >= s.need;
  g.text(`${s.discs}/${s.need}`, 248, 232, all ? '#63c74d' : '#aab4c4', { align: 'right' });
  g.spr('disc', 248 - `${s.discs}/${s.need}`.length * 6 - 10, 231);

  if (s.over) {
    g.rect(24, 98, 208, 44, '#0c0d14');
    g.text(s.over === 2 ? 'MISSION COMPLETE' : 'AGENTS DOWN', 128, 106, s.over === 2 ? '#63c74d' : '#e43b44', { align: 'center', scale: 2 });
    g.text(s.over === 2 ? 'THE VAN IS AWAY WITH EVERY DISC' : 'THE TOWER KEEPS ITS SECRETS', 128, 128, '#aab4c4', { align: 'center' });
  } else if (own.lives <= 0 && own.dead === 0) banner(g, 'YOU ARE OUT - WATCHING THE TEAM', HUD + 8, '#aab4c4');
  else if (own.ht > 0) banner(g, `DISCS LEFT ${s.need - s.discs}`, HUD + 24, '#ff9a8a');
  else if (s.allT > 0) {
    if ((s.t >> 3) & 1) banner(g, 'ALL DISCS! GET TO THE VAN', HUD + 24, '#63c74d');
  } else if (s.t < 150) {
    banner(g, s.name.slice(0, 30), HUD + 96, '#fff4d6');
    banner(g, `TAKE ${s.need} DISCS, THEN FIND THE VAN`, HUD + 110, '#aab4c4');
  }
}

export const lift: GameDef<S> = {
  id: ID,
  name: 'Lift Agent',
  tagline: 'Ride down. Grab every disc. Get out.',
  genre: 'Co-op infiltration',
  howTo: [
    'LEFT/RIGHT walk',
    'UP search a vault door, or ride a lift up',
    'DOWN duck, or ride a lift down',
    'A stun dart',
    'B jump',
    'Duck under high shots, hop over low ones',
    'Take every disc, then reach the van',
  ],
  buttons: { a: { does: 'DART', icon: 'btnA' }, b: { does: 'JUMP', icon: 'btnB' } },
  // Down ducks and stops a walk, up and down send a lift: none of it by accident.
  ways: 'sides',
  minPlayers: 1,
  maxPlayers: 4,
  coop: true,
  view: { w: VIEW_W, h: VIEW_H },
  palette: {
    k: '#14151f', d: '#1b1d2a', n: '#262b44', N: '#303858', g: '#454d6b', S: '#6b7890', s: '#aab4c4',
    W: '#ffffff', w: '#fff4d6', y: '#f2c14e', o: '#c8862a', f: '#f0b890', F: '#c98a66',
    r: '#e43b44', R: '#8f1d2c', b: '#2f6fd0', B: '#6fb3ff', c: '#3ad6c6', C: '#1b8c84',
    G: '#2e8b3d', L: '#63c74d', m: '#7a5236', M: '#a87b4f', p: '#9a6fe0', P: '#5b3a9e',
    e: '#ffe9a0', u: '#141a3c',
  },
  swaps: {
    p1: { y: '#63c74d', o: '#2e8b3d' },
    p2: { y: '#6fb3ff', o: '#2f6fd0' },
    p3: { y: '#ff77a8', o: '#b0305c' },
    kneel: { p: '#d4dbe6', P: '#8a94aa' },
    hurt: { r: '#ffffff', R: '#ffc0c0' },
    warm: { n: '#33263f', N: '#44314f' },
    cool: { n: '#1f3338', N: '#2a444a' },
  },
  sprites: {
    btnA: buttonArt('dart', 'w'),
    btnB: buttonArt('jump', 'w'),
    agentA: AGENT_A,
    agentB: AGENT_B,
    agentD: AGENT_D,
    guardA: [...GUARD_HEAD, ...GUARD_BODY, ...GUARD_LEGS_A],
    guardB: [...GUARD_HEAD, ...GUARD_BODY, ...GUARD_LEGS_B],
    guardAim: GUARD_AIM,
    guardK: GUARD_KNEEL,
    guardDown: GUARD_DOWN,
    bruteA: BRUTE_A,
    bruteB: BRUTE_B,
    door: DOOR,
    doorOpen: mapRows(DOOR, { m: 'd', M: 'd', y: 'd' }),
    vault: VAULT,
    vaultOpen: VAULT_OPEN,
    vaultDone: VAULT_DONE,
    car: CAR,
    gate: GATE,
    floor: FLOOR,
    wall: WALL,
    shaft: SHAFT,
    room: ROOM,
    roomLow: ROOM_LOW,
    sky0: SKY0,
    sky1: SKY1,
    lamp: LAMP,
    plant: PLANT,
    window: WINDOW,
    rope: ROPE,
    startT: START,
    exitT: EXIT_SIGN,
    doorT: DOOR.slice(3, 19),
    vaultT: VAULT.slice(3, 19),
    van: VAN,
    disc: DISC,
    star: STAR,
  },
  icon: 'agentA',
  tiles: [
    { ch: '.', name: 'Room', color: '#262b44', hint: 'Open space inside the building' },
    { ch: '#', name: 'Floor / wall', sprite: 'floor', hint: 'Solid. A row of these is a floor to walk on' },
    { ch: '|', name: 'Lift shaft', sprite: 'shaft', hint: 'One tile wide. The lift stops wherever a floor touches the shaft' },
    { ch: 'D', name: 'Door', sprite: 'doorT', hint: 'Guards step out here. Stands on a floor' },
    { ch: 'V', name: 'Vault door', sprite: 'vaultT', hint: 'Hides a data disc. Stands on a floor' },
    { ch: 'S', name: 'Start', sprite: 'startT', hint: 'Exactly one. The team drops in here' },
    { ch: 'E', name: 'Getaway van', sprite: 'exitT', hint: 'Exactly one. The way out once every disc is taken' },
    { ch: '-', name: 'Night sky', sprite: 'sky1', hint: 'Open air, for rooftops' },
    { ch: 'L', name: 'Lamp', sprite: 'lamp', hint: 'Decoration' },
    { ch: 'P', name: 'Plant', sprite: 'plant', hint: 'Decoration' },
    { ch: 'W', name: 'Window', sprite: 'window', hint: 'Decoration' },
  ],
  levelSize: { w: LW, h: 40, minH: 20, maxH: 120 },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { sneak: SNEAK_TUNE, lift: LIFT_TUNE },
  status: (s) => ({ over: s.over > 0 && s.overT <= 0, won: s.over === 2, scores: s.scores }),
  bot,
};
