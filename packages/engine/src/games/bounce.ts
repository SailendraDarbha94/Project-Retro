/**
 * Bounce Heist — co-op multi-floor chase.
 * The Ringtail Crew (raccoons in jumpsuits) raids a science museum at night:
 * grab every gem on display, then climb the rope out through the skylight.
 *
 * Movement model. Bodies walk along floors; a gap in a floor is a shaft. In a
 * shaft a body is locked to its column: it falls onto the pad at the bottom and
 * is thrown back up, and holding LEFT/RIGHT steps it off at the next floor edge
 * it passes. A short hop (A) clears a one-tile gap or a guard.
 *
 * Pump pads. Every bounce pumps a pad one notch (yellow, orange, red) and throws
 * one floor higher than the last. Landing on a red pad bursts it: it lies flat
 * for four seconds and is plain floor meanwhile. Pads cool a notch every two
 * seconds. Guards pump them too, and a guard that comes down on a burst pad
 * crashes and is dazed, so a hot pad is both a hazard and a trap to lure them into.
 *
 * Guards. Rovers patrol floors and wander down shafts. Hunters sleep until the
 * alarm rings, then chase. Spotters fly along a corridor; their beam rings the
 * alarm. Taking the last gem rings it for good. Only a body on the ground can be
 * caught: nobody is ever caught in the air.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, chance, sfxFor, clamp, level, mapRows, overlap, pressed, px, rndInt } from '../core.ts';
import { FONT, pad } from '../font.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'bounce';
const TS = 16;
/** Sub-units per pixel. Positions and speeds are whole sub-units. */
const Q = 32;
const TQ = TS * Q;
const HUD = 16;
const VW = 256;
const ROWS = 14;

const GRAV = 5;
const VMAX = 7 * Q;
/** Launch speed per pad notch: clears one, two and three 48px floors with a few pixels to spare. */
const LAUNCH = [0, 134, 183, 221];
/** Rows a fully pumped pad can lift a body. */
const REACH = 9;
const COOL = 120;
const POP_T = 240;
const POPPED = 4;

const WALK = 44;
const HOP_T = 22;
const HOP_H = 14;
const HOP_CD = 18;
const INV_T = 150;
const DEAD_T = 70;
const ALARM_T = 540;
const WAKE_T = 45;
const CRASH_T = 120;
const GL_START = 2;
const GL_MAX = 3;
const THROW_CD = 30;
const SHOT_RANGE = 44;
const CLOUD_T = 44;

const MAX_GEMS = 64;
const MAX_PADS = 40;
const MAX_GUARDS = 12;
const MAX_JARS = 12;

const OPEN = 0, SOLID = 1, PAD = 2;
const ROVER = 0, HUNT = 1, SPOT = 2;
const FX_CLOUD = 0, FX_SPARK = 1, FX_POP = 2, FX_TUFT = 3, FX_ALERT = 4;

interface Mover {
  /** Left edge of the 16px sprite box, in sub-units. */
  x: number;
  /** Top edge, in sub-units. A grounded body sits exactly on a row. */
  y: number;
  vy: number;
  /** 1 while falling or bouncing in a shaft. */
  air: number;
  d: number;
}

interface Pl extends Mover {
  hop: number;
  hcd: number;
  lives: number;
  inv: number;
  dead: number;
  /** Glitter bombs held. */
  gl: number;
  cd: number;
  prev: number;
  /** Switch the player is standing on, or -1. */
  sw: number;
  mv: number;
}

interface Gd extends Mover {
  k: number;
  /** Stun ticks left. */
  st: number;
  /** Hunters: 1 while the alarm keeps them awake. */
  aw: number;
  /** Hunters: wake-up delay. */
  n: number;
}

interface Shot { x: number; y: number; d: number; t: number; o: number }
interface Fx { k: number; x: number; y: number; t: number; o: number }

interface S extends BaseState {
  name: string;
  pl: Pl[];
  gd: Gd[];
  /** Per gem (reading order): 1 once taken. */
  got: number[];
  jar: number[];
  /** Per pad: pump notch 0..3, or POPPED. */
  pc: number[];
  /** Per pad: ticks until it cools a notch or re-inflates. */
  pt: number[];
  shots: Shot[];
  fx: Fx[];
  left: number;
  /** 0: red lasers on. 1: blue lasers on. */
  flip: number;
  alarm: number;
  scores: number[];
  diff: number;
  par: number;
  bonus: number;
  over: number; // 0 playing, 1 lost, 2 won
  overT: number;
}

// ---------------------------------------------------------------- art

const HEAD = px(`
  ................
  ...ff.....ff....
  ..fkkf...fkkf...
  ..fffffffffff...
  .fffffffffffff..
  .ffkkkfffkkkff..
  .fkkwkfffkwkkf..
  .ffkkfwwwfkkff..
  ..fffwwkwwfff...
  ...ffwwwwwff....
`);

const HEAD_HURT = px(`
  ................
  ...ff.....ff....
  ..fkkf...fkkf...
  ..fffffffffff...
  .fffffffffffff..
  .ffkfkfffkfkff..
  .fffkfffffkfff..
  .ffkfkfwfkfkff..
  ..fffwwkwwfff...
  ...ffwkkkwff....
`);

const RAC0 = [...HEAD, ...px(`
  fk..pppppppp....
  kf.fppppqpppf...
  fk..pppqpppp....
  .fk.ppp..ppp....
  ..f.pp....pp....
  ....FF....FF....
`)];

const RAC1 = [...HEAD, ...px(`
  fk..pppppppp....
  kf..fpppqppf....
  fk..pppqpppp....
  .fk..pppppp.....
  ..f...pp.pp.....
  ......FF.FF.....
`)];

const RAC_UP = [...HEAD, ...px(`
  .f.fppppppppf...
  fk..pppppppp....
  kf..pppqpppp....
  .k...pp..pp.....
  .....pp..pp.....
  .....FF..FF.....
`)];

const RAC_DN = [...HEAD, ...px(`
  f..fppppppppf...
  kf.fpppppppp.f..
  fk..pppqpppp....
  kf..ppp..ppp....
  ...pp......pp...
  ...FF......FF...
`)];

const RAC_HURT = [...HEAD_HURT, ...px(`
  ...fppppppppf...
  ..f.pppppppp.f..
  fk..pppqpppp....
  kfk.ppp..ppp....
  .fk.pp....pp....
  ...FF......FF...
`)];

const ROVER0 = px(`
  ................
  ............r...
  ............d...
  ...dddddddddd...
  ..dssssssssssd..
  ..dssssskkkksd..
  ..dsssskyyyksd..
  ..dsssskywyksd..
  ..dssssskkkksd..
  ..dSSSSSSSSSSd..
  ..dScccccccSSd..
  ..dSSSSSSSSSSd..
  .kkkkkkkkkkkkkk.
  kdSdkdSdkdSdkdSk
  kdddkdddkdddkddk
  .kkkkkkkkkkkkkk.
`);

const ROVER1 = [...ROVER0.slice(0, 13), ...px(`
  kSdkdSdkdSdkdSdk
  kddkdddkdddkdddk
  .kkkkkkkkkkkkkk.
`)];

const HUNT0 = px(`
  ................
  ................
  ................
  ....EEEEEEEE....
  ...EeeeeeeeeE...
  ..EeeeeeeeeeeE..
  ..EekkkkkkkkeE..
  ..EekrrkkrrkeE..
  ..EekkkkkkkkeE..
  ..EEeeeeeeeeEE..
  ...EEEEEEEEEE...
  ..S.SEEEEEES.S..
  .S..S......S..S.
  .S.S........S.S.
  S..S........S..S
  S..S........S..S
`);

const HUNT1 = [...HUNT0.slice(0, 11), ...px(`
  ..S..SEEEES..S..
  ..S.S......S.S..
  .S..S......S..S.
  .S.S........S.S.
  .S.S........S.S.
`)];

const HUNT_Z = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ....EEEEEEEE....
  ...EeeeeeeeeE...
  ..EeeeeeeeeeeE..
  ..EekkkkkkkkeE..
  ..EekEEkkEEkeE..
  ..EekkkkkkkkeE..
  ..EEeeeeeeeeEE..
  .S.EEEEEEEEEE.S.
  .SS..........SS.
  ..S..........S..
`);

const SPOT0 = px(`
  ................
  ssssss....ssssss
  ..ddSd....dSdd..
  .....d....d.....
  ...dddddddddd...
  ..dSSSSSSSSSSd..
  ..dSsssssssSSd..
  ..dSscsssscSSd..
  ..dSSSSSSSSSSd..
  ...dddddddddd...
  .....dkkkkd.....
  .....kyyyyk.....
  ......kyyk......
  ................
  ................
  ................
`);

const SPOT1 = [SPOT0[0], '..ssss....ssss..', ...SPOT0.slice(2)];

const BEAM0 = px(`
  ....l.l.l.l.....
  .....l.l.l.l....
  ....l.l.l.l.....
  .....l.l.l.l....
  ....l.l.l.l.....
  .....l.l.l.l....
  ....l.l.l.l.....
  .....l.l.l.l....
  ....l.l.l.l.....
  .....l.l.l.l....
  ....l.l.l.l.....
  .....l.l.l.l....
  ....l.l.l.l.....
  .....l.l.l.l....
  ....l.l.l.l.....
  .....l.l.l.l....
`);

const FLOOR = px(`
  mmmmmmmmmmmmmmmm
  mmmmmmmmmmmmmmmm
  MMMMMMMMMMMMMMMM
  MMMMMMMmMMMMMMMM
  uuuuuuuuuuuuuuuu
  uuuuuuuuuuuuuuuu
  UUUUUUUUUUUUUUUU
  UUUUUUUUUUUUUUUU
  UUUUUUUUUUUUUUUU
  UUUvUUUUUUUvUUUU
  UUUUUUUUUUUUUUUU
  UUUUUUUUUUUUUUUU
  UUUUUUUUUUUUUUUU
  UUUUUUUvUUUUUUUv
  UUUUUUUUUUUUUUUU
  UUUUUUUUUUUUUUUU
`);

const WALL = px(`
  VVVVVVVUVVVVVVVU
  vvvvvvvUvvvvvvvU
  vvvvvvvUvvvvvvvU
  UUUUUUUUUUUUUUUU
  VVVUVVVVVVVUVVVV
  vvvUvvvvvvvUvvvv
  vvvUvvvvvvvUvvvv
  UUUUUUUUUUUUUUUU
  VVVVVVVUVVVVVVVU
  vvvvvvvUvvvvvvvU
  vvvvvvvUvvvvvvvU
  UUUUUUUUUUUUUUUU
  VVVUVVVVVVVUVVVV
  vvvUvvvvvvvUvvvv
  vvvUvvvvvvvUvvvv
  UUUUUUUUUUUUUUUU
`);

const PAD_BASE = px(`
  dddddddddddddddd
  dSSSSSSSSSSSSSSd
  dSddddddddddddSd
  dSdUUUUUUUUUUdSd
  dSdUUUUUUUUUUdSd
  dSdUUUUUUUUUUdSd
  dSdUUUUUUUUUUdSd
  dSddddddddddddSd
  dSSSSSSSSSSSSSSd
  dddddddddddddddd
`);

const PAD0 = [...px(`
  tttttttttttttttt
  tttttttttttttttt
  TTTTTTTTTTTTTTTT
  kkkkkkkkkkkkkkkk
  .d.s.d....d.s.d.
  .s.d.s....s.d.s.
`), ...PAD_BASE];

const PAD1 = [...px(`
  tt............tt
  tttt........tttt
  TTtttt....ttttTT
  kkTTttttttttTTkk
  ..kkTTTTTTTTkk..
  .s.dkkkkkkkkd.s.
`), ...PAD_BASE];

const PADX = [...px(`
  ................
  ................
  s..............s
  Ssss..sSs...sssS
  kSSssss.k.sssSSk
  .d.s.d....d.s.d.
`), ...PAD_BASE];

const GEM = px(`
  ................
  ................
  ................
  .....kkkkkk.....
  ....kxwwxxXk....
  ...kxwxxxxxXk...
  ..kxxxxxxxxxXk..
  ..kXXXXXXXXXXk..
  ...kXxxxxxXXk...
  ....kXxxxXXk....
  .....kXxXXk.....
  ......kXXk......
  .......kk.......
  ................
  ................
  ................
`);

const JAR = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ......nnnn......
  .....sNNNNs.....
  ....sk....ks....
  ...s.y..h...s...
  ...s...c..y.s...
  ...sh.y...c.s...
  ...s.c..h.y.s...
  ...sy..c.h..s...
  ...s.h.y..c.s...
  ....ssssssss....
`);

const SW0 = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ...aa...........
  ...aa...........
  ....ss..........
  .....ss.........
  ......ss........
  ....dddddddd....
  ...dSSSSSSSSd...
  ...dddddddddd...
`);

const SW1 = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ...........ii...
  ...........ii...
  ..........ss....
  .........ss.....
  ........ss......
  ....dddddddd....
  ...dSSSSSSSSd...
  ...dddddddddd...
`);

const LAS0 = px(`
  .......aa.......
  ......AaaA......
  .......aa.......
  .......aa.......
  ......AaaA......
  .......aa.......
  .......aa.......
  ......AaaA......
  .......aa.......
  .......aa.......
  ......AaaA......
  .......aa.......
  .......aa.......
  ......AaaA......
  .......aa.......
  .......aa.......
`);

const LAS1 = [LAS0[15], ...LAS0.slice(0, 15)];

const LAS_OFF = px(`
  ................
  ................
  .......A........
  ................
  ................
  ................
  .......A........
  ................
  ................
  ................
  .......A........
  ................
  ................
  ................
  .......A........
  ................
`);

const LAS_BASE = px(`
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
  ................
  ......dSSd......
  .....dSaaSd.....
  ....dSSSSSSd....
  ....dddddddd....
`);

const LAS_TOP = [...LAS_BASE].reverse();

/** Editor icon: emitters and beam in one tile. */
const GATE = LAS0.map((r, i) => (i < 4 ? LAS_TOP[i] : i >= 12 ? LAS_BASE[i] : r));

const BLUE = { a: 'i', A: 'I' };

const ROPE = px(`
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
`);

const EXIT1 = px(`
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
  .......nN.......
  .......Nn.......
  .......nN.......
  ......nNNn......
  .....nN..Nn.....
  .....n....n.....
  .....n....n.....
  .....nN..Nn.....
  ......nnnn......
  ................
  ................
  ................
`);

const SKY0 = px(`
  VVVVVVVVVVVVVVVV
  VddddddddddddddV
  VdBBBBBBdBBBBBdV
  VdBBBBBBdBBBBBdV
  VdBBBBBBdBBBBBdV
  VdBBBBBBdBBBBBdV
  VdBBBBBBdBBBBBdV
  VddddddddddddddV
  VdBBBBBBdBBBBBdV
  VdBBBBBBdBBBBBdV
  VdBBBBBBdBBBBBdV
  VdBBBBBBdBBBBBdV
  VdBBBBBBdBBBBBdV
  VddddddddddddddV
  VVVVVVVVVVVVVVVV
  UUUUUUUUUUUUUUUU
`);

const SKY1 = px(`
  VVVVVVVVVVVVVVVV
  VBBBBBBBBBBBBBBV
  VBBwBBBBBBByyBBV
  VBBBBBBBBByyyyBV
  VBBBBBBBBByyyyBV
  VBBBBwBBBBByyBBV
  VBBBBBBBBBBBBBBV
  VBwBBBBBBBBBBBBV
  VBBBBBBBBBBwBBBV
  VBBBBBBnNBBBBBBV
  VBBBwBBNnBBBBBBV
  VBBBBBBnNBBBBwBV
  VBBBBBBNnBBBBBBV
  VBBBBBBnNBBBBBBV
  VVVVVVVNnVVVVVVV
  UUUUUUUnNUUUUUUU
`);

const WINDOW = px(`
  ................
  .....vvvvvv.....
  ...vvBBBBBBvv...
  ..vBBBBwBBBBBv..
  ..vBBBBBBBBbBv..
  ..vBBBBBBBbbbv..
  ..vBwBBBBBBbBv..
  ..vvvvvvvvvvvv..
  ..vBBBBBvBBBBv..
  ..vBBwBBvBBBBv..
  ..vBBBBBvBBwBv..
  ..vBBBBBvBBBBv..
  ..vBBBBBvBBBBv..
  ..vvvvvvvvvvvv..
  ................
  ................
`);

const FRAME = px(`
  ................
  ................
  ..NNNNNNNNNNNN..
  ..NBBBBBBBBwBN..
  ..NBBBBYYBBBBN..
  ..NBBBYyyYBBBN..
  ..NBhhyyyyhhBN..
  ..NBBBYyyYBBBN..
  ..NBwBBYYBBBBN..
  ..NBBBBBBBBBBN..
  ..NNNNNNNNNNNN..
  ................
  ................
  ................
  ................
  ................
`);

const FOSSIL = px(`
  ................
  ................
  ..NNNNNNNNNNNN..
  ..NUUUUUUUUUUN..
  ..NUUMMMMUUUUN..
  ..NUMUUUUMUUUN..
  ..NUMUMMUMUUUN..
  ..NUMUMUUMUMUN..
  ..NUUMMMMUUMUN..
  ..NUUUUUUUUUUN..
  ..NNNNNNNNNNNN..
  ................
  ................
  ................
  ................
  ................
`);

const GLIT0 = px(`
  ....y.......h...
  .c.....w........
  ........y...c...
  ..h.........w...
  ......c.........
  .y........h.....
  ....w......y....
  ............c...
  ..c....h........
  .........w...y..
  .h..y...........
  .......c....h...
  ...w........c...
  .........y......
  .c....h.......w.
  ............y...
`);

const GLIT1 = [...GLIT0].reverse().map((r) => r.slice(5) + r.slice(0, 5));

const DAZE0 = px(`
  ..y.....w....y..
  .yyy...www..yyy.
  ..y.....w....y..
`);

const DAZE1 = px(`
  .....y.....w....
  w...yyy...www..y
  .....y.....w....
`);

const SPARK = px(`
  ...w....
  ...w....
  .wwyww..
  ...w....
  ...w....
  ........
  ......w.
  ........
`);

const POP = px(`
  ..s..........s..
  ...s...ss...s...
  ....s......s....
  .ss..........ss.
  ....s......s....
  ...s...ss...s...
  ..s..........s..
`);

const TUFT = px(`
  .f....F.
  ff...FF.
  .....F..
  ...f....
  ..ff..f.
  ......ff
`);

const BOMB = px(`
  ..hh..
  .hyyh.
  hywyyh
  hyyyyh
  .hyyh.
  ..hh..
`);

// ---------------------------------------------------------------- level geometry

interface Pt { x: number; y: number }

/** One way of moving between standing spots; used by `validate` and the bot. */
interface Edge {
  to: number;
  /** A_WALK, A_HOP, A_AIR, A_DROP or A_FLIP. */
  a: number;
  /** Shaft column for air moves. */
  c: number;
  /** Row stepped off at (or landed on). */
  r: number;
  /** Side stepped off to: -1, 1, or 0 for a landing. */
  d: number;
  /** Walking direction that starts the move. */
  f: number;
  w: number;
}

const A_WALK = 0, A_HOP = 1, A_AIR = 2, A_DROP = 3, A_FLIP = 4;

interface Graph {
  n: number;
  ok: Uint8Array;
  adj: Edge[][];
  /** Cells a body covers just by being in a state (its cell, the hop above it, a pad's column). */
  near: number[][];
  /** Cells passed while dropping down a hole next to the state. */
  far: number[][];
  rev: { from: number; w: number }[][] | null;
  memoKey: string;
  memo: Int32Array | null;
}

/** Everything about a level that never changes during a match. Derived from the tiles, cached per level. */
interface Geo {
  rows: string[];
  w: number;
  h: number;
  kind: Uint8Array;
  padAt: Int16Array;
  /** 0 none, 1 red laser 'L', 2 blue laser 'l'. */
  gate: Uint8Array;
  swAt: Int16Array;
  shaft: Uint8Array;
  deco: Uint8Array;
  pads: Pt[];
  gems: Pt[];
  jars: Pt[];
  gates: Pt[];
  switches: Pt[];
  rovers: Pt[];
  hunters: Pt[];
  spotters: Pt[];
  starts: Pt[];
  exits: Pt[];
  graph: Graph | null;
}

const geoCache: Geo[] = [];

function geoOf(lv: LevelData): Geo {
  const rows = lv.tiles;
  for (let k = 0; k < geoCache.length; k++) {
    const g = geoCache[k];
    if (g.w !== lv.w || g.rows.length !== rows.length) continue;
    let same = true;
    for (let y = 0; y < rows.length; y++) {
      if (g.rows[y] !== rows[y]) {
        same = false;
        break;
      }
    }
    if (!same) continue;
    if (k > 0) {
      geoCache.splice(k, 1);
      geoCache.unshift(g);
    }
    return g;
  }
  const g = parse(lv);
  geoCache.unshift(g);
  if (geoCache.length > 6) geoCache.pop();
  return g;
}

function parse(lv: LevelData): Geo {
  const rows = lv.tiles.slice();
  const h = rows.length;
  const w = lv.w;
  const n = w * h;
  const geo: Geo = {
    rows, w, h,
    kind: new Uint8Array(n), padAt: new Int16Array(n).fill(-1), gate: new Uint8Array(n), swAt: new Int16Array(n).fill(-1),
    shaft: new Uint8Array(n), deco: new Uint8Array(n),
    pads: [], gems: [], jars: [], gates: [], switches: [], rovers: [], hunters: [], spotters: [], starts: [], exits: [],
    graph: null,
  };
  for (let y = 0; y < h; y++) {
    const row = String(rows[y] ?? '');
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      switch (row[x]) {
        case '#': case '=': geo.kind[i] = SOLID; break;
        case 'T': geo.kind[i] = PAD; geo.padAt[i] = geo.pads.length; geo.pads.push({ x, y }); break;
        case 'o': geo.gems.push({ x, y }); break;
        case 'J': geo.jars.push({ x, y }); break;
        case 'L': geo.gate[i] = 1; geo.gates.push({ x, y }); break;
        case 'l': geo.gate[i] = 2; geo.gates.push({ x, y }); break;
        case 'S': geo.swAt[i] = geo.switches.length; geo.switches.push({ x, y }); break;
        case 'R': geo.rovers.push({ x, y }); break;
        case 'H': geo.hunters.push({ x, y }); break;
        case 'C': geo.spotters.push({ x, y }); break;
        case 'P': geo.starts.push({ x, y }); break;
        case 'X': geo.exits.push({ x, y }); break;
      }
    }
  }
  // The column above each pad is drawn as a dark shaft.
  for (const p of geo.pads) {
    for (let r = p.y - 1; r >= 0 && r >= p.y - 1 - REACH; r--) {
      if (geo.kind[r * w + p.x] !== OPEN) break;
      geo.shaft[r * w + p.x] = 1;
    }
  }
  // Wall decorations in the head-room above walkways, always in the same places.
  for (let y = 0; y + 2 < h; y++) {
    const row = String(rows[y] ?? '');
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (row[x] !== '.' || geo.shaft[i] || geo.kind[i + w] !== OPEN || geo.shaft[i + w] || geo.kind[i + 2 * w] !== SOLID) continue;
      const v = (x * 7 + y * 5 + ((x * y) >> 1)) % 13;
      geo.deco[i] = v === 0 ? 1 : v === 6 ? 2 : v === 10 ? 3 : 0;
    }
  }
  return geo;
}

/** What a body standing above cell (c, r) rests on: OPEN (nothing), SOLID or PAD. */
function supAt(geo: Geo, c: number, r: number): number {
  if (c < 0 || c >= geo.w || r >= geo.h) return SOLID;
  if (r < 0) return OPEN;
  return geo.kind[r * geo.w + c];
}

function gateOn(geo: Geo, flip: number, i: number): boolean {
  const g = geo.gate[i];
  return g !== 0 && (g === 1) === (flip === 0);
}

/** A walker cannot enter cell (c, r). */
function blocked(geo: Geo, flip: number, c: number, r: number): boolean {
  if (c < 0 || c >= geo.w || r >= geo.h) return true;
  if (r < 0) return false;
  const i = r * geo.w + c;
  return geo.kind[i] !== OPEN || gateOn(geo, flip, i);
}

/** State reached by arriving on foot at cell (c, r): stepping onto a switch swaps the lasers. */
function arrive(geo: Geo, c: number, r: number, flip: number): number {
  const j = r * geo.w + c;
  const f = geo.swAt[j] >= 0 && supAt(geo, c, r + 1) === SOLID ? 1 - flip : flip;
  return j * 2 + f;
}

const BOUNCE_W = [3, 5, 5, 5, 10, 10, 10, 16, 16, 16];

/**
 * The movement model as a graph. A state is (cell stood on, laser flip). Standing
 * on a pad means bouncing in that shaft: from there every floor edge the pad can
 * reach is one step away.
 */
function graphOf(geo: Geo): Graph {
  if (geo.graph) return geo.graph;
  const { w, h } = geo;
  const n = w * h * 2;
  const gr: Graph = { n, ok: new Uint8Array(n), adj: new Array(n), near: new Array(n), far: new Array(n), rev: null, memoKey: '', memo: null };
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      if (geo.kind[i] !== OPEN) continue;
      const below = supAt(geo, c, r + 1);
      if (below === OPEN) continue;
      for (let flip = 0; flip < 2; flip++) {
        const id = i * 2 + flip;
        const out: Edge[] = [];
        const near: number[] = [i];
        const far: number[] = [];
        const ledge = (c2: number, r2: number) => !blocked(geo, flip, c2, r2) && supAt(geo, c2, r2 + 1) === SOLID;
        if (below === SOLID) {
          if (r > 0 && geo.kind[i - w] === OPEN) near.push(i - w);
          if (geo.swAt[i] >= 0) out.push({ to: i * 2 + (1 - flip), a: A_FLIP, c, r, d: 0, f: 0, w: 3 });
          for (const d of [-1, 1]) {
            const c1 = c + d;
            if (blocked(geo, flip, c1, r)) continue;
            if (supAt(geo, c1, r + 1) !== OPEN) out.push({ to: arrive(geo, c1, r, flip), a: A_WALK, c: c1, r, d, f: d, w: 1 });
            else {
              // Walk into a hole: fall, stepping off at any floor edge on the way or landing at the bottom.
              for (let rr = r + 1; ; rr++) {
                far.push(rr * w + c1);
                const cost = 2 + ((rr - r) >> 1);
                for (const sd of [-1, 1]) {
                  if (ledge(c1 + sd, rr)) out.push({ to: arrive(geo, c1 + sd, rr, flip), a: A_DROP, c: c1, r: rr, d: sd, f: d, w: cost });
                }
                if (supAt(geo, c1, rr + 1) !== OPEN) {
                  out.push({ to: arrive(geo, c1, rr, flip), a: A_DROP, c: c1, r: rr, d: 0, f: d, w: cost });
                  break;
                }
              }
            }
            const c2 = c + 2 * d;
            if (!blocked(geo, flip, c2, r) && supAt(geo, c2, r + 1) !== OPEN) out.push({ to: arrive(geo, c2, r, flip), a: A_HOP, c: c2, r, d, f: d, w: 3 });
          }
        } else {
          for (let rr = r; rr >= 0 && rr >= r - REACH; rr--) {
            if (rr < r) {
              if (geo.kind[rr * w + c] !== OPEN) break;
              near.push(rr * w + c);
            }
            for (const sd of [-1, 1]) {
              if (ledge(c + sd, rr)) out.push({ to: arrive(geo, c + sd, rr, flip), a: A_AIR, c, r: rr, d: sd, f: 0, w: BOUNCE_W[r - rr] });
            }
          }
        }
        gr.ok[id] = 1;
        gr.adj[id] = out;
        gr.near[id] = near;
        gr.far[id] = far;
      }
    }
  }
  geo.graph = gr;
  return gr;
}

function validate(lv: LevelData): string[] {
  if (!lv || !Array.isArray(lv.tiles) || lv.tiles.length === 0) return ['Level has no tiles'];
  if (lv.tiles.some((r) => typeof r !== 'string' || r.length !== lv.w)) return ['Every row must be the same width'];
  const geo = geoOf(lv);
  const { w } = geo;
  const errs: string[] = [];
  if (geo.starts.length !== 1) errs.push('Place exactly one start');
  if (geo.exits.length !== 1) errs.push('Place exactly one exit rope');
  if (geo.gems.length < 1) errs.push('Place at least one gem');
  if (geo.gems.length > MAX_GEMS) errs.push(`At most ${MAX_GEMS} gems`);
  if (geo.pads.length < 1) errs.push('Place at least one bounce pad');
  if (geo.pads.length > MAX_PADS) errs.push(`At most ${MAX_PADS} bounce pads`);
  if (geo.jars.length > MAX_JARS) errs.push(`At most ${MAX_JARS} glitter jars`);
  if (geo.rovers.length + geo.hunters.length + geo.spotters.length > MAX_GUARDS) errs.push(`At most ${MAX_GUARDS} guards`);
  if (errs.length) return errs;
  const st = geo.starts[0];
  if (supAt(geo, st.x, st.y + 1) !== SOLID) return ['Put the start on a floor or wall tile'];

  // Everywhere a player can get to from the start, and every cell touched on the way.
  const gr = graphOf(geo);
  const start = (st.y * w + st.x) * 2;
  const seen = new Uint8Array(gr.n);
  const touched = new Uint8Array(w * geo.h);
  const order: number[] = [start];
  seen[start] = 1;
  for (let k = 0; k < order.length; k++) {
    const id = order[k];
    for (const c of gr.near[id]) touched[c] = 1;
    for (const c of gr.far[id]) touched[c] = 1;
    for (const e of gr.adj[id]) {
      if (!seen[e.to]) {
        seen[e.to] = 1;
        order.push(e.to);
      }
    }
  }
  let missed = 0;
  for (const p of geo.gems) {
    if (touched[p.y * w + p.x]) continue;
    if (missed++ < 3) errs.push(`The gem at column ${p.x + 1}, row ${p.y + 1} cannot be reached from the start`);
  }
  if (missed > 3) errs.push(`${missed - 3} more gems cannot be reached`);
  const ex = geo.exits[0];
  if (!touched[ex.y * w + ex.x]) errs.push('The exit rope cannot be reached from the start');
  if (errs.length) return errs;

  // No traps: from every such place there must be a way back to the start.
  const back = new Uint8Array(gr.n);
  const rev: number[][] = [];
  for (const id of order) {
    for (const e of gr.adj[id]) (rev[e.to] ??= []).push(id);
  }
  const stack: number[] = [start];
  back[start] = 1;
  while (stack.length) {
    const id = stack.pop()!;
    for (const from of rev[id] ?? []) {
      if (!back[from]) {
        back[from] = 1;
        stack.push(from);
      }
    }
  }
  for (const id of order) {
    if (back[id]) continue;
    const cell = id >> 1;
    errs.push(`A player can get stuck at column ${(cell % w) + 1}, row ${Math.floor(cell / w) + 1}: add a pad or a way back to the start`);
    break;
  }
  return errs;
}

// ---------------------------------------------------------------- levels

const LEVELS: LevelData[] = [
  level(ID, 'Gem Hall', [
    '################',
    '#..............#',
    '#..............#',
    '#.o..X....o.Ro.#',
    '#===.=====.====#',
    '#..............#',
    '#..o.....o..J..#',
    '#===.=====.====#',
    '#.........o....#',
    '#.o..........o.#',
    '#===.=====.====#',
    '#............o.#',
    '#.P....o.o.....#',
    '#===T=====T====#',
  ], { difficulty: 1 }),
  level(ID, 'Fossil Wing', [
    '########################',
    '#......................#',
    '#......................#',
    '#.o......o.......o..X..#',
    '#====.============.====#',
    '#......................#',
    '#..o...o.....J..o...o..#',
    '#====.======.=====.====#',
    '#......................#',
    '#.o....R......o......o.#',
    '#====.======.=====T====#',
    '#......................#',
    '#.P...o....o....R...H..#',
    '#====T======T==========#',
  ], { difficulty: 2 }),
  level(ID, 'Star Dome', [
    '################################',
    '#..............................#',
    '#..............................#',
    '#.o....o.....o.......o.....L.X.#',
    '#===.=============.======.=====#',
    '#.............C................#',
    '#.o.....o......o......o......o.#',
    '#===.======.======.======.=====#',
    '#....................o.........#',
    '#.o....o......S.J....R.......o.#',
    '#===.======.======T======.=====#',
    '#..............................#',
    '#.P....o.......o...R.o.......H.#',
    '#===T======T=============T=====#',
  ], { difficulty: 3 }),
  level(ID, 'Laser Lab', [
    '########################################',
    '#......................................#',
    '#......................................#',
    '#.o......o.......o.....o......L.o..o.X.#',
    '#====.=======.=============.===========#',
    '#....o................C................#',
    '#.o.....S.......o.......o......o.....J.#',
    '#====.=======.======.======.======.====#',
    '#.........o................o...........#',
    '#..o............Ro......l.....o.R....o.#',
    '#====.=======T======.======.======.====#',
    '#............................o.........#',
    '#.P.....o..J....o.......R......o....S.H#',
    '#====T==============T======T======T====#',
  ], { difficulty: 4 }),
  level(ID, 'Crown Vault', [
    '################################################',
    '#...................................#..........#',
    '#...................................#..........#',
    '#.o....oR....L.o.oX.o.L....o......o.#........J.#',
    '#===.======.============.======.===========.===#',
    '#...................C...o......................#',
    '#.o.....o.....o......H......lo....o.....R....S.#',
    '#===.======.=====.======.======.=====.=====.===#',
    '#.....o....................................o...#',
    '#.S.....l.....J.....o......R.....o......o....o.#',
    '#===.======T=====.======.======T=====.=====.===#',
    '#..................o..........C................#',
    '#.P....o.....o.......o............J.....o.....H#',
    '#===T============T======T============T=====T===#',
  ], { difficulty: 5 }),
];

const FLOOR_ROWS = [4, 7, 10, 13];

function generate(seed: number, difficulty = 2): LevelData {
  const r = { rng: seed | 0 };
  const d = clamp(Math.round(Number(difficulty)) || 2, 1, 5);
  const name = `Gallery ${(seed >>> 0) % 1000}`;
  for (let attempt = 0; attempt < 30; attempt++) {
    const w = 16 + (d - 1) * 8;
    const g: string[][] = [];
    for (let y = 0; y < ROWS; y++) {
      const row: string[] = [];
      for (let x = 0; x < w; x++) row.push(y === 0 || x === 0 || x === w - 1 ? '#' : FLOOR_ROWS.includes(y) ? '=' : '.');
      g.push(row);
    }
    // Shafts every few columns. The first always runs the full height so every floor is served.
    const air: Pt[] = [];
    let first = true;
    for (let x = 3 + rndInt(r, 3); x <= w - 4; x += 4 + rndInt(r, 4)) {
      const kind = first ? 0 : rndInt(r, 5);
      first = false;
      if (kind === 2) {
        // Lower shaft: stops under the top floor.
        g[7][x] = g[10][x] = '.';
        g[13][x] = 'T';
        for (const y of [5, 8, 11]) air.push({ x, y });
      } else if (kind === 3) {
        // Upper shaft: its pad sits on the first floor.
        g[4][x] = g[7][x] = '.';
        g[10][x] = 'T';
        for (const y of [2, 5, 8]) air.push({ x, y });
      } else {
        g[4][x] = g[7][x] = g[10][x] = '.';
        g[13][x] = 'T';
        for (const y of [5, 8, 11]) air.push({ x, y });
      }
    }
    // Free walkway cells, in a shuffled order.
    const spots: Pt[] = [];
    for (const y of [3, 6, 9, 12]) {
      for (let x = 1; x <= w - 2; x++) if (g[y + 1][x] === '=') spots.push({ x, y });
    }
    for (let i = spots.length - 1; i > 0; i--) {
      const j = rndInt(r, i + 1);
      const t = spots[i];
      spots[i] = spots[j];
      spots[j] = t;
    }
    const take = (ok: (p: Pt) => boolean): Pt | null => {
      const i = spots.findIndex((p) => g[p.y][p.x] === '.' && ok(p));
      return i < 0 ? null : spots.splice(i, 1)[0];
    };
    const put = (p: Pt | null, ch: string): boolean => {
      if (!p) return false;
      g[p.y][p.x] = ch;
      return true;
    };
    const sx = 1 + rndInt(r, 2);
    g[12][sx] = 'P';
    g[3][w - 2 - rndInt(r, 2)] = 'X';
    const far = (p: Pt) => Math.abs(p.x - sx) >= 5 || p.y !== 12;

    const gems = 7 + 2 * d + (w >> 3);
    for (let i = 0; i < gems; i++) {
      const roll = rndInt(r, 10);
      if (roll >= 8 && air.length) {
        // A gem hanging in a shaft: caught mid-bounce.
        const p = air.splice(rndInt(r, air.length), 1)[0];
        g[p.y][p.x] = 'o';
      } else if (roll >= 6) {
        // A gem up in the head-room: hop for it.
        const p = take(far);
        if (p && g[p.y - 1][p.x] === '.') g[p.y - 1][p.x] = 'o';
        else put(p, 'o');
      } else put(take(far), 'o');
    }
    for (let i = 0; i < 1 + (d >> 1); i++) put(take((p) => p.y !== 12 && Math.abs(p.x - sx) >= 4), 'R');
    for (let i = 0; i < (d - 1) >> 1; i++) put(take((p) => p.x >= w >> 1), 'H');
    for (let i = 0; i < (d >= 4 ? 2 : 1); i++) put(take(far), 'J');
    for (let i = 0; i < (d >= 5 ? 2 : d >= 3 ? 1 : 0); i++) {
      const y = i === 0 ? 5 : 8;
      const x = 2 + rndInt(r, w - 4);
      if (g[y][x] === '.') g[y][x] = 'C';
    }
    let lasers: Pt[] = [];
    if (d >= 4) {
      const a = take((p) => p.y !== 12 && g[p.y][p.x - 1] === '.' && g[p.y][p.x + 1] === '.');
      const b = take((p) => !!a && p.y !== a.y);
      if (a && b) {
        g[a.y][a.x] = 'L';
        g[b.y][b.x] = 'S';
        lasers = [a, b];
        if (d >= 5) {
          const c = take((p) => p.y !== 12 && p.y !== a.y && g[p.y][p.x - 1] === '.' && g[p.y][p.x + 1] === '.');
          if (c) {
            g[c.y][c.x] = 'l';
            lasers.push(c);
          }
        }
      }
    }
    const build = () => level(ID, name, g.map((row) => row.join('')), { difficulty: d });
    let lv = build();
    if (validate(lv).length === 0) return lv;
    // Lasers are the only thing that can cut a layout in two: try again without them.
    for (const p of lasers) g[p.y][p.x] = '.';
    lv = build();
    if (validate(lv).length === 0) return lv;
  }
  return { ...LEVELS[0], name };
}

// ---------------------------------------------------------------- rules

function init(o: { level: LevelData; players: number; seed: number }): S {
  const lv = o.level;
  const geo = geoOf(lv);
  const st = geo.starts[0] ?? { x: 1, y: geo.h - 2 };
  const diff = clamp(Math.round(Number(lv.props?.difficulty ?? 2)) || 2, 1, 5);
  const par = clamp(Math.round(Number(lv.props?.par ?? 0)) || 40 + geo.gems.length * 8 + geo.w, 20, 999);
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    name: lv.name,
    pl: [], gd: [],
    got: geo.gems.map(() => 0),
    jar: geo.jars.map(() => 0),
    pc: geo.pads.map(() => 0),
    pt: geo.pads.map(() => 0),
    shots: [], fx: [],
    left: geo.gems.length,
    flip: 0, alarm: 0,
    scores: new Array(o.players).fill(0),
    diff, par, bonus: 0,
    over: 0, overT: 0,
  };
  // The crew lines up around the start when there is floor either side of it.
  const roomy = [-1, 1].every((d) => !blocked(geo, 0, st.x + d, st.y) && supAt(geo, st.x + d, st.y + 1) === SOLID);
  for (let i = 0; i < o.players; i++) {
    s.pl.push({
      x: st.x * TQ + (roomy ? (i * 6 - (o.players - 1) * 3) * Q : 0), y: st.y * TQ, vy: 0, air: 0, d: 1,
      hop: 0, hcd: 0, lives: 3, inv: 90, dead: 0, gl: GL_START, cd: 0, prev: 0, sw: -1, mv: 0,
    });
  }
  const guard = (p: Pt, k: number, d: number): Gd => ({ k, x: p.x * TQ, y: p.y * TQ, vy: 0, air: 0, d, st: 0, aw: 0, n: 0 });
  geo.rovers.forEach((p, i) => s.gd.push(guard(p, ROVER, i & 1 ? -1 : 1)));
  geo.hunters.forEach((p, i) => s.gd.push(guard(p, HUNT, i & 1 ? 1 : -1)));
  geo.spotters.forEach((p, i) => s.gd.push(guard(p, SPOT, i & 1 ? -1 : 1)));
  s.gd.length = Math.min(s.gd.length, MAX_GUARDS + 4);
  return s;
}

/** A solid tile, or a burst pad: something to stand on that does not bounce. */
function plain(geo: Geo, s: S, c: number, r: number): boolean {
  const k = supAt(geo, c, r);
  return k === SOLID || (k === PAD && s.pc[geo.padAt[r * geo.w + c]] === POPPED);
}

/** Walk sideways along a floor. Returns true when a wall or laser stopped the body. */
function walkX(geo: Geo, flip: number, m: Mover, dx: number): boolean {
  const row = Math.floor(m.y / TQ);
  const nx = m.x + dx;
  const p = Math.floor(nx / Q);
  if (dx > 0) {
    const c = (p + 12) >> 4;
    if (blocked(geo, flip, c, row)) {
      m.x = Math.min(m.x, (c * TS - 13) * Q);
      return true;
    }
  } else {
    const c = (p + 3) >> 4;
    if (blocked(geo, flip, c, row)) {
      m.x = Math.max(m.x, ((c + 1) * TS - 3) * Q);
      return true;
    }
  }
  m.x = nx;
  return false;
}

/** What is under a grounded body: -1 firm footing, -2 nothing (it falls), otherwise the pad it bounces on. */
function footing(geo: Geo, s: S, m: Mover): number {
  const p = Math.floor(m.x / Q);
  const row = Math.floor(m.y / TQ) + 1;
  if (plain(geo, s, (p + 3) >> 4, row) || plain(geo, s, (p + 12) >> 4, row)) return -1;
  const cc = (p + 8) >> 4;
  return supAt(geo, cc, row) === PAD ? geo.padAt[row * geo.w + cc] : -2;
}

function addFx(s: S, k: number, x: number, y: number, t: number, o = 0): void {
  if (s.fx.length >= 16) s.fx.shift();
  s.fx.push({ k, x, y, t, o });
}

/** A body touches pad `i`. Returns true when it is thrown up, false when the pad bursts under it. */
function padHit(geo: Geo, s: S, m: Mover, i: number): boolean {
  // A raccoon feels its own bounces; a guard on a pad is only heard.
  const slot = s.pl.indexOf(m as Pl);
  if (s.pc[i] >= 3) {
    s.pc[i] = POPPED;
    s.pt[i] = POP_T;
    m.air = 0;
    m.vy = 0;
    sfxFor(s, slot, 'boom');
    addFx(s, FX_POP, geo.pads[i].x * TS, geo.pads[i].y * TS - 4, 14);
    return false;
  }
  s.pc[i]++;
  s.pt[i] = COOL;
  m.air = 1;
  m.vy = -LAUNCH[s.pc[i]];
  sfxFor(s, slot, 'bounce');
  return true;
}

/** Leave firm ground: fall into the gap or bounce off the pad underfoot. Returns true when that pad burst. */
function leaveFloor(geo: Geo, s: S, m: Mover, f: number): boolean {
  if (f === -2) {
    m.air = 1;
    m.vy = 0;
  } else if (f >= 0) return !padHit(geo, s, m, f);
  return false;
}

/** Is the body standing on a burst pad? */
function onFlatPad(geo: Geo, s: S, m: Mover): boolean {
  const c = clamp((Math.floor(m.x / Q) + 8) >> 4, 0, geo.w - 1);
  const r = Math.floor(m.y / TQ) + 1;
  return supAt(geo, c, r) === PAD && s.pc[geo.padAt[r * geo.w + c]] === POPPED;
}

type Pick = (row: number, left: boolean, right: boolean) => number;
const NO_PICK: Pick = () => 0;

/**
 * One tick in a shaft. The body is pulled to the middle of its column and moves
 * only up and down. Each time its feet pass a floor level, `pick` may choose a
 * side to step off to. Returns 1 stepped off, 2 landed, 3 bounced, 0 otherwise.
 */
function airMove(geo: Geo, s: S, m: Mover, pick: Pick): number {
  const c = (Math.floor(m.x / Q) + 8) >> 4;
  const tx = c * TQ;
  if (m.x < tx) m.x = Math.min(tx, m.x + Q);
  else if (m.x > tx) m.x = Math.max(tx, m.x - Q);
  m.vy = Math.min(m.vy + GRAV, VMAX);
  const y0 = m.y;
  let y1 = y0 + m.vy;
  const ledge = (c2: number, r: number) => !blocked(geo, s.flip, c2, r) && plain(geo, s, c2, r + 1);
  const stepOff = (r: number): boolean => {
    const side = pick(r, ledge(c - 1, r), ledge(c + 1, r));
    if (!side) return false;
    m.x = (c * TS + 4 * side) * Q;
    m.y = r * TQ;
    m.vy = 0;
    m.air = 0;
    m.d = side;
    return true;
  };
  if (m.vy < 0) {
    const ly = (Math.ceil(y0 / TQ) - 1) * TQ;
    if (y1 <= ly && stepOff(ly / TQ)) return 1;
    const top = Math.floor(y1 / TQ);
    if (top < Math.floor(y0 / TQ) && (top < 0 || geo.kind[top * geo.w + c] !== OPEN)) {
      y1 = (top + 1) * TQ;
      m.vy = 0;
    }
  } else if (m.vy > 0) {
    const ly = (Math.floor(y0 / TQ) + 1) * TQ;
    if (y1 >= ly) {
      const r = ly / TQ;
      if (stepOff(r)) return 1;
      const k = supAt(geo, c, r + 1);
      if (k !== OPEN) {
        m.y = ly;
        if (k === PAD && s.pc[geo.padAt[(r + 1) * geo.w + c]] !== POPPED) return padHit(geo, s, m, geo.padAt[(r + 1) * geo.w + c]) ? 3 : 2;
        m.air = 0;
        m.vy = 0;
        return 2;
      }
    }
  }
  m.y = y1;
  return 0;
}

function hopOff(hop: number): number {
  if (hop <= 0) return 0;
  const t = HOP_T - hop;
  return Math.floor((4 * HOP_H * t * (HOP_T - t)) / (HOP_T * HOP_T));
}

const active = (p: Pl) => p.lives > 0 && p.dead === 0;
const dangerous = (g: Gd) => g.k !== SPOT && g.st === 0 && g.air === 0 && (g.k === ROVER || (g.aw === 1 && g.n === 0));

/** The player a hunter goes for: the closest one still in play. */
function prey(s: S, g: Gd): Pl | null {
  let best: Pl | null = null;
  let bd = 1e9;
  for (const p of s.pl) {
    if (!active(p)) continue;
    const dist = Math.abs(p.x - g.x) + 3 * Math.abs(p.y - g.y);
    if (dist < bd) {
      bd = dist;
      best = p;
    }
  }
  return best;
}

function stepGuard(geo: Geo, s: S, g: Gd): void {
  const hot = s.alarm > 0 || s.left === 0;
  const w = geo.w;
  if (g.k === SPOT) {
    if (g.st > 0) {
      g.st--;
      return;
    }
    const nx = g.x + g.d * (12 + s.diff);
    const c = (Math.floor(nx / Q) + (g.d > 0 ? 14 : 1)) >> 4;
    const row = Math.floor(g.y / TQ);
    if (c < 0 || c >= w || geo.kind[row * w + c] !== OPEN) g.d = -g.d;
    else g.x = nx;
    return;
  }
  if (g.k === HUNT) {
    if (hot && !g.aw) {
      g.aw = 1;
      g.n = WAKE_T;
      addFx(s, FX_ALERT, Math.floor(g.x / Q), Math.floor(g.y / Q), WAKE_T);
    } else if (!hot) g.aw = 0;
    if (g.n > 0) g.n--;
  }
  if (g.st > 0) g.st--;
  const awake = g.st === 0 && (g.k === ROVER || (g.aw === 1 && g.n === 0));

  if (g.air) {
    let pick = NO_PICK;
    if (awake && g.k === ROVER) {
      pick = (_r, l, rt) => {
        if ((!l && !rt) || !chance(s, 1, 2)) return 0;
        return l && rt ? (chance(s, 1, 2) ? -1 : 1) : l ? -1 : 1;
      };
    } else if (awake) {
      pick = (r, l, rt) => {
        const t = prey(s, g);
        if (!t || r !== Math.round(t.y / TQ)) return 0;
        const side = t.x >= g.x ? 1 : -1;
        if (side < 0 ? l : rt) return side;
        return side < 0 ? (rt ? 1 : 0) : l ? -1 : 0;
      };
    }
    // A guard that comes down on a burst pad crashes and is dazed for a moment.
    if (airMove(geo, s, g, pick) === 2 && onFlatPad(geo, s, g)) g.st = Math.max(g.st, CRASH_T);
    return;
  }

  // A pad may have re-inflated underfoot.
  const f0 = footing(geo, s, g);
  if (f0 !== -1) {
    if (leaveFloor(geo, s, g, f0)) g.st = Math.max(g.st, CRASH_T);
    return;
  }
  if (!awake) return;

  if (g.k === ROVER) {
    const spd = (hot ? 30 : 24) + 2 * s.diff;
    const ox = g.x;
    if (walkX(geo, s.flip, g, g.d * spd)) {
      g.d = -g.d;
      return;
    }
    const f = footing(geo, s, g);
    if (f === -1) return;
    // At the lip of a shaft: drop in, or turn back.
    if (chance(s, 45, 100)) {
      if (leaveFloor(geo, s, g, f)) g.st = CRASH_T;
    } else {
      g.x = ox;
      g.d = -g.d;
    }
    return;
  }

  const t = prey(s, g);
  if (!t) return;
  const row = Math.floor(g.y / TQ);
  const gc = (Math.floor(g.x / Q) + 8) >> 4;
  const tc = (Math.floor(t.x / Q) + 8) >> 4;
  const trow = Math.round(t.y / TQ);
  let dir = 0;
  if (!t.air && trow === row) dir = Math.abs(t.x - g.x) < 2 * Q ? 0 : t.x > g.x ? 1 : -1;
  else {
    // Head for the nearest shaft on this floor that leads towards the prey.
    let best = -1;
    let bc = 1e9;
    for (const sd of [-1, 1]) {
      for (let c = gc + sd; !blocked(geo, s.flip, c, row); c += sd) {
        const k = supAt(geo, c, row + 1);
        if (k === SOLID || (k === PAD && s.pc[geo.padAt[(row + 1) * w + c]] === POPPED)) continue;
        if (k === OPEN || trow < row) {
          const cost = Math.abs(c - gc) + Math.abs(c - tc);
          if (cost < bc) {
            bc = cost;
            best = c;
          }
        }
        break;
      }
    }
    dir = best >= 0 ? (best > gc ? 1 : -1) : t.x > g.x ? 1 : t.x < g.x ? -1 : 0;
  }
  if (!dir) return;
  g.d = dir;
  walkX(geo, s.flip, g, dir * (44 + s.diff));
  if (leaveFloor(geo, s, g, footing(geo, s, g))) g.st = CRASH_T;
}

function hurt(s: S, p: Pl): void {
  p.lives--;
  p.dead = DEAD_T;
  p.air = 0;
  p.vy = 0;
  p.hop = 0;
  p.sw = -1;
  sfxFor(s, s.pl.indexOf(p), p.lives > 0 ? 'hurt' : 'die');
  addFx(s, FX_TUFT, Math.floor(p.x / Q), Math.floor(p.y / Q), 24);
}

function step(s: S, inputs: number[], lv: LevelData): void {
  const geo = geoOf(lv);
  const w = geo.w;
  for (const f of s.fx) f.t--;
  if (s.fx.some((f) => f.t <= 0)) s.fx = s.fx.filter((f) => f.t > 0);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }
  if (s.t === 0) s.sfx.push('start');

  // Pads cool down and re-inflate.
  for (let i = 0; i < s.pc.length; i++) {
    if (s.pc[i] === 0 || --s.pt[i] > 0) continue;
    if (s.pc[i] === POPPED) {
      s.pc[i] = 0;
      s.pt[i] = 0;
      s.sfx.push('blip');
    } else {
      s.pc[i]--;
      s.pt[i] = s.pc[i] > 0 ? COOL : 0;
    }
  }

  // Players
  const st = geo.starts[0] ?? { x: 1, y: geo.h - 2 };
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    const inp = inputs[i] | 0;
    p.mv = 0;
    if (p.dead > 0) {
      if (--p.dead === 0 && p.lives > 0) {
        p.x = st.x * TQ;
        p.y = st.y * TQ;
        p.d = 1;
        p.inv = INV_T;
        p.gl = Math.max(p.gl, 1);
      }
      p.prev = inp;
      continue;
    }
    if (p.lives <= 0) {
      p.prev = inp;
      continue;
    }
    if (p.inv > 0) p.inv--;
    if (p.cd > 0) p.cd--;
    const want = inp & BTN.LEFT ? (inp & BTN.RIGHT ? 0 : -1) : inp & BTN.RIGHT ? 1 : 0;
    if (p.air) {
      p.sw = -1;
      if (want) p.d = want;
      // Hold DOWN to dive.
      if (inp & BTN.DOWN && p.vy > -Q) p.vy = Math.min(p.vy + 2 * GRAV, VMAX);
      const ev = airMove(geo, s, p, (_r, l, rt) => (want < 0 && l ? -1 : want > 0 && rt ? 1 : 0));
      if (ev === 1 || ev === 2) s.sfx.push('step');
    } else {
      if (want) {
        p.d = want;
        p.mv = 1;
        walkX(geo, s.flip, p, want * WALK);
      }
      if (p.hop > 0) {
        if (--p.hop === 0) p.hcd = HOP_CD;
      } else {
        if (p.hcd > 0) p.hcd--;
        if (pressed(inp, p.prev, BTN.A) && p.hcd === 0) {
          p.hop = HOP_T;
          s.sfx.push('jump');
        } else leaveFloor(geo, s, p, footing(geo, s, p));
      }
      // Floor switches: stepping (or landing) on one swaps the lasers.
      let sw = -1;
      if (!p.air && p.hop === 0) sw = geo.swAt[Math.floor(p.y / TQ) * w + clamp((Math.floor(p.x / Q) + 8) >> 4, 0, w - 1)];
      if (sw >= 0 && sw !== p.sw) {
        s.flip ^= 1;
        s.sfx.push('blip');
      }
      p.sw = sw;
    }
    if (pressed(inp, p.prev, BTN.B) && p.gl > 0 && p.cd === 0) {
      p.gl--;
      p.cd = THROW_CD;
      s.shots.push({ x: Math.floor(p.x / Q) + 8 + p.d * 6, y: Math.floor(p.y / Q) + 7 - hopOff(p.hop), d: p.d, t: SHOT_RANGE, o: i });
      sfxFor(s, i, 'shoot');
    }
    p.prev = inp;
  }

  // Guards
  for (const g of s.gd) stepGuard(geo, s, g);

  // Glitter bombs fly level and burst on a wall, a guard, or at the end of their range.
  for (const sh of s.shots) {
    for (let k = 0; k < 3 && sh.t > 0; k++) {
      sh.x += sh.d;
      sh.t--;
      const c = sh.x >> 4, r = sh.y >> 4;
      let hit = sh.t === 0 || c < 0 || c >= w || r < 0 || r >= geo.h || geo.kind[r * w + c] !== OPEN;
      for (const g of s.gd) {
        if (hit) break;
        if (g.st === 0 && overlap(sh.x - 2, sh.y - 2, 4, 4, Math.floor(g.x / Q) + 2, Math.floor(g.y / Q) + 2, 12, 12)) hit = true;
      }
      if (hit) {
        sh.t = 0;
        addFx(s, FX_CLOUD, sh.x - sh.d, sh.y, CLOUD_T, sh.o);
        s.sfx.push('hit');
      }
    }
  }
  if (s.shots.some((sh) => sh.t <= 0)) s.shots = s.shots.filter((sh) => sh.t > 0);

  // Glitter clouds dazzle every guard that touches them.
  for (const f of s.fx) {
    if (f.k !== FX_CLOUD || f.t < 10) continue;
    for (const g of s.gd) {
      if (g.st > 0 || (g.k === HUNT && !g.aw)) continue;
      if (!overlap(f.x - 22, f.y - 15, 44, 30, Math.floor(g.x / Q) + 2, Math.floor(g.y / Q) + 2, 12, 12)) continue;
      g.st = 260 - 20 * s.diff;
      if (f.o >= 0 && f.o < s.scores.length) s.scores[f.o] += 50;
      s.sfx.push('tink');
    }
  }

  // Guards catch grounded players. Nobody can be caught in the air.
  let spotted = false;
  for (const g of s.gd) {
    if (g.k === SPOT) {
      if (g.st > 0) continue;
      const gx = Math.floor(g.x / Q), gy = Math.floor(g.y / Q);
      const bh = beamLen(geo, g);
      for (const p of s.pl) {
        if (!active(p) || p.inv > 0) continue;
        if (overlap(gx + 4, gy + 10, 8, bh, Math.floor(p.x / Q) + 3, Math.floor(p.y / Q) - hopOff(p.hop), 10, 16)) spotted = true;
      }
      continue;
    }
    if (!dangerous(g)) continue;
    for (const p of s.pl) {
      if (!active(p) || p.air || p.hop > 0 || p.inv > 0 || p.y !== g.y || Math.abs(p.x - g.x) >= 10 * Q) continue;
      hurt(s, p);
    }
  }
  if (spotted) {
    if (s.alarm === 0 && s.left > 0) s.sfx.push('zap');
    s.alarm = ALARM_T;
  } else if (s.alarm > 0) s.alarm--;
  if ((s.alarm > 0 || s.left === 0) && s.t % 45 === 0) s.sfx.push('tick');

  // Loot and the way out
  const ex = geo.exits[0];
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    if (!active(p)) continue;
    const bx = Math.floor(p.x / Q) + 3, by = Math.floor(p.y / Q) - hopOff(p.hop);
    for (let k = 0; k < geo.gems.length; k++) {
      if (s.got[k] || !overlap(bx, by, 10, 16, geo.gems[k].x * TS + 3, geo.gems[k].y * TS + 3, 10, 10)) continue;
      s.got[k] = 1;
      s.left--;
      s.scores[i] += 100;
      s.sfx.push('coin');
      addFx(s, FX_SPARK, geo.gems[k].x * TS + 4, geo.gems[k].y * TS + 4, 16);
      if (s.left === 0) s.sfx.push('door');
    }
    for (let k = 0; k < geo.jars.length; k++) {
      if (s.jar[k] || p.gl >= GL_MAX || !overlap(bx, by, 10, 16, geo.jars[k].x * TS + 3, geo.jars[k].y * TS + 6, 10, 10)) continue;
      s.jar[k] = 1;
      p.gl++;
      s.scores[i] += 20;
      sfxFor(s, i, 'power');
    }
    if (s.left === 0 && ex && !s.over && overlap(bx, by, 10, 16, ex.x * TS + 2, ex.y * TS, 12, 16)) {
      s.over = 2;
      s.overT = 180;
      s.bonus = Math.max(0, s.par - Math.floor(s.t / 60)) * 10;
      s.scores[i] += 250;
      for (let k = 0; k < s.pl.length; k++) if (s.pl[k].lives > 0) s.scores[k] += s.bonus;
      s.sfx.push('win');
    }
  }

  if (!s.over && s.pl.every((p) => p.lives <= 0)) {
    s.over = 1;
    s.overT = 150;
    s.sfx.push('lose');
  }
}

/** Height in pixels of a spotter's beam, measured from 10px below its top. */
function beamLen(geo: Geo, g: Gd): number {
  const c = clamp((Math.floor(g.x / Q) + 8) >> 4, 0, geo.w - 1);
  const row = Math.floor(g.y / TQ);
  let r = row + 1;
  while (r < geo.h && r <= row + 3 && geo.kind[r * geo.w + c] === OPEN) r++;
  return (r - row) * TS - 10;
}

// ---------------------------------------------------------------- computer player

const BIG = 1 << 28;

/** Cost from every standing state to the nearest thing worth going to: a gem, or the rope once it is down. */
function botDist(geo: Geo, s: S): Int32Array {
  const gr = graphOf(geo);
  const key = s.got.join('');
  if (gr.memo && gr.memoKey === key) return gr.memo;
  if (!gr.rev) {
    gr.rev = [];
    for (let id = 0; id < gr.n; id++) {
      if (!gr.ok[id]) continue;
      for (const e of gr.adj[id]) (gr.rev[e.to] ??= []).push({ from: id, w: e.w });
    }
  }
  const want = wanted(geo, s);
  const dist = new Int32Array(gr.n).fill(BIG);
  const buckets: number[][] = [[]];
  for (let id = 0; id < gr.n; id++) {
    if (gr.ok[id] && gr.near[id].some((c) => want[c])) {
      dist[id] = 0;
      buckets[0].push(id);
    }
  }
  for (let dcur = 0; dcur < buckets.length; dcur++) {
    const b = buckets[dcur];
    if (!b) continue;
    for (let k = 0; k < b.length; k++) {
      const id = b[k];
      if (dist[id] !== dcur) continue;
      const into: { from: number; w: number }[] = gr.rev[id] ?? [];
      for (const e of into) {
        const nd: number = dcur + e.w;
        if (nd < dist[e.from]) {
          dist[e.from] = nd;
          (buckets[nd] ??= []).push(e.from);
        }
      }
    }
  }
  gr.memoKey = key;
  gr.memo = dist;
  return dist;
}

function wanted(geo: Geo, s: S): Uint8Array {
  const want = new Uint8Array(geo.w * geo.h);
  if (s.left > 0) geo.gems.forEach((p, i) => (want[p.y * geo.w + p.x] = s.got[i] ? 0 : 1));
  else if (geo.exits[0]) want[geo.exits[0].y * geo.w + geo.exits[0].x] = 1;
  return want;
}

function bot(s: S, slot: number, lv: LevelData): number {
  const p = s.pl[slot];
  if (!p || !active(p) || s.over) return 0;
  const geo = geoOf(lv);
  const gr = graphOf(geo);
  const dist = botDist(geo, s);
  const w = geo.w;
  const pxl = Math.floor(p.x / Q);
  const cc = clamp((pxl + 8) >> 4, 0, w - 1);
  const btn = (d: number) => (d < 0 ? BTN.LEFT : d > 0 ? BTN.RIGHT : 0);
  const menace = (g: Gd) => g.k !== SPOT && g.st === 0 && g.air === 0 && (g.k === ROVER || g.aw === 1);
  const threat = (row: number, x: number, reach: number) =>
    s.gd.some((g) => menace(g) && Math.floor(g.y / TQ) === row && Math.abs(Math.floor(g.x / Q) - x) < reach);

  if (p.air) {
    // Where does this column end, and which floor edge on the way is the best place to get off?
    let rl = Math.max(0, Math.ceil(p.y / TQ));
    while (supAt(geo, cc, rl + 1) === OPEN) rl++;
    const id = (rl * w + cc) * 2 + s.flip;
    const live = supAt(geo, cc, rl + 1) === PAD && s.pc[geo.padAt[(rl + 1) * w + cc]] !== POPPED;
    // Bouncing in place is only worth it when the loot hangs in this very shaft.
    let cost = !gr.ok[id] ? BIG : live ? (dist[id] === 0 ? 0 : BIG) : dist[id];
    let row = -1, side = 0;
    if (live && gr.ok[id]) {
      for (const e of gr.adj[id]) {
        if (e.a !== A_AIR || e.w + dist[e.to] >= cost) continue;
        cost = e.w + dist[e.to];
        row = e.r;
        side = e.d;
      }
    } else {
      for (let rr = Math.max(0, Math.ceil(p.y / TQ)); rr <= rl; rr++) {
        for (const sd of [-1, 1]) {
          if (blocked(geo, s.flip, cc + sd, rr) || !plain(geo, s, cc + sd, rr + 1)) continue;
          const to = arrive(geo, cc + sd, rr, s.flip);
          if (!gr.ok[to] || 1 + dist[to] >= cost) continue;
          cost = 1 + dist[to];
          row = rr;
          side = sd;
        }
      }
    }
    if (!side || Math.abs(p.y - row * TQ) >= TQ) return 0;
    // Do not step off into a guard's arms.
    if (threat(row, (cc + side) * TS, 30)) return 0;
    return btn(side);
  }

  const row = Math.floor(p.y / TQ);
  let c = cc;
  if (!gr.ok[(row * w + c) * 2]) c = clamp((pxl + 3) >> 4, 0, w - 1);
  if (!gr.ok[(row * w + c) * 2]) c = clamp((pxl + 12) >> 4, 0, w - 1);
  const id = (row * w + c) * 2 + s.flip;
  if (!gr.ok[id]) return 0;
  const tapA = p.hop === 0 && p.hcd === 0 && !(p.prev & BTN.A) ? BTN.A : 0;
  const want = wanted(geo, s);

  let dir = 0;
  let out = 0;
  const padUnder = (c2: number, r2: number) => (supAt(geo, c2, r2 + 1) === PAD ? geo.padAt[(r2 + 1) * w + c2] : -1);
  const cheapest = (from: number, sameRow: number): Edge | null => {
    let best: Edge | null = null;
    let bc = BIG;
    for (const e of gr.adj[from]) {
      if ((sameRow < 0 || e.r === sameRow) && e.w + dist[e.to] < bc) {
        bc = e.w + dist[e.to];
        best = e;
      }
    }
    return best;
  };
  const padI = padUnder(c, row);
  if (padI >= 0 && s.pc[padI] !== POPPED) {
    // On the lip of a live pad: step fully onto it. In the middle of a hop, carry on over it.
    dir = p.hop > 0 ? p.d : Math.sign(c * TS - pxl) || p.d;
  } else if (padI >= 0) {
    // On a burst pad, which is plain floor for now: walk off it.
    dir = cheapest(id, row)?.d ?? 0;
  } else if (dist[id] === 0) {
    // Standing where the loot is: walk onto it, hop for it, or wait for the pad underfoot.
    if (want[row * w + c]) dir = Math.sign(c * TS - pxl);
    else if (row > 0 && want[(row - 1) * w + c]) {
      dir = Math.abs(c * TS - pxl) > 2 ? Math.sign(c * TS - pxl) : 0;
      if (!dir) out |= tapA;
    }
    if (p.hop > 0) dir = 0;
  } else {
    const best = cheapest(id, -1);
    if (!best) return 0;
    if (best.a === A_WALK || best.a === A_DROP) {
      dir = best.f;
      // If the next move needs a bounce, wait for a burst pad to re-inflate or a red one to cool.
      const k = best.d === 0 || best.a === A_WALK ? padUnder(best.c, best.r) : -1;
      if (k >= 0 && s.pc[k] >= 3) {
        const next = cheapest(best.to, -1);
        if (next && next.r < best.r) dir = 0;
      }
    } else if (best.a === A_HOP) {
      dir = best.f;
      // Take off from the last few pixels of this tile.
      const ready = dir > 0 ? pxl >= (c + 1) * TS - 14 : pxl <= c * TS - 2;
      if (ready) {
        if (tapA) out |= tapA;
        else if (p.hop === 0) dir = 0;
      }
    } else if (best.a === A_FLIP) out |= tapA;
    else if (best.r === row) dir = best.d; // on a burst pad: walk off it
    if (p.hop > 0) dir = best.a === A_FLIP ? 0 : p.d;
  }

  // Guards on this floor: dazzle them, hop over them, or hang back.
  let near: Gd | null = null;
  let nd = 1e9;
  for (const g of s.gd) {
    if (!menace(g) || g.y !== p.y) continue;
    const ad = Math.abs(g.x - p.x);
    if (ad < nd) {
      nd = ad;
      near = g;
    }
  }
  if (near && p.hop === 0) {
    const ad = nd / Q;
    const side = near.x > p.x ? 1 : -1;
    const coming = near.k === HUNT || near.d === -side;
    const ahead = dir === side;
    const outrun = near.k === ROVER && dir === -side;
    if (ad < 52 && (coming || ahead) && !outrun) {
      if (p.gl > 0 && p.cd === 0 && ad > 14) return p.d !== side ? btn(side) : p.prev & BTN.B ? 0 : BTN.B;
      if (ad < 30 && coming) return tapA ? btn(side) | tapA : btn(-side);
      if (ad < 28 && ahead) return 0;
    }
  }
  return out | btn(dir);
}

// ---------------------------------------------------------------- drawing

const BG = '#1c1e31';
const SHAFT_BG = '#12131f';
const GEM_SWAP = ['', 'gem1', 'gem2', 'gem3', 'gem4'];
const PAD_SWAP = ['', 'pad1', 'pad2', 'pad3'];
const DECO = ['', 'window', 'frame', 'fossil'];
const PAD_LAMP = ['', '#ffe37a', '#ff9a4a', '#ff5a6a'];

const clean = (t: string) => t.toUpperCase().split('').map((c) => (c in FONT ? c : ' ')).join('');

function draw(s: S, g: Gfx, viewer: number, lv: LevelData): void {
  const geo = geoOf(lv);
  const { w, h } = geo;
  const me = s.pl[viewer] ?? s.pl[0];
  const focus = me && me.lives > 0 ? me : (s.pl.find((p) => p.lives > 0) ?? me);
  const cam = focus ? clamp(Math.floor(focus.x / Q) + 8 - VW / 2, 0, Math.max(0, w * TS - VW)) : 0;
  const c0 = Math.max(0, cam >> 4);
  const c1 = Math.min(w - 1, (cam + VW - 1) >> 4);
  const hot = s.alarm > 0 || s.left === 0;

  g.clear(BG);
  // Shafts and wall decorations
  for (let c = c0; c <= c1; c++) {
    for (let r = 0; r < h; r++) {
      const i = r * w + c;
      if (geo.shaft[i]) {
        let r2 = r;
        while (r2 + 1 < h && geo.shaft[(r2 + 1) * w + c]) r2++;
        g.rect(c * TS - cam, HUD + r * TS, TS, (r2 - r + 1) * TS, SHAFT_BG);
        r = r2;
      } else if (geo.deco[i]) g.spr(DECO[geo.deco[i]], c * TS - cam, HUD + r * TS);
    }
  }

  // Tiles
  for (let r = 0; r < h; r++) {
    const row = geo.rows[r];
    for (let c = c0; c <= c1; c++) {
      const x = c * TS - cam, y = HUD + r * TS;
      const i = r * w + c;
      const ch = row[c];
      if (ch === '=') g.spr('floor', x, y);
      else if (ch === '#') g.spr('wall', x, y);
      else if (ch === 'T') {
        const k = geo.padAt[i];
        const pc = s.pc[k] ?? 0;
        if (pc === POPPED) {
          // Blink back to life just before re-inflating.
          g.spr(s.pt[k] < 40 && (s.t >> 2) & 1 ? 'pad' : 'padx', x, y);
        } else g.spr(pc > 0 && s.pt[k] > COOL - 7 ? 'padSquash' : 'pad', x, y, PAD_SWAP[pc] ? { swap: PAD_SWAP[pc] } : undefined);
        // Three lamps on the base show how far the pad is pumped.
        for (let j = 0; j < 3; j++) g.rect(x + 4 + j * 3, y + 11, 2, 2, pc !== POPPED && j < pc ? PAD_LAMP[pc] : '#14151f');
      } else if (ch === 'S') g.spr(s.flip ? 'sw1' : 'sw0', x, y);
      else if (ch === 'L' || ch === 'l') {
        const blue = ch === 'l';
        const on = gateOn(geo, s.flip, i);
        let top = r;
        while (top > 0 && geo.kind[(top - 1) * w + c] === OPEN) top--;
        const beam = on ? ((s.t >> 2) & 1 ? 'las1' : 'las0') : 'lasOff';
        for (let rr = top; rr <= r; rr++) g.spr(blue ? `${beam}B` : beam, x, HUD + rr * TS);
        g.spr(blue ? 'lasTopB' : 'lasTop', x, HUD + top * TS);
        g.spr(blue ? 'lasBaseB' : 'lasBase', x, y);
      } else if (ch === 'X') {
        let top = r;
        while (top > 0 && geo.kind[(top - 1) * w + c] === OPEN) top--;
        if (top > 0) g.spr(s.left === 0 ? 'sky1' : 'sky0', x, HUD + (top - 1) * TS);
        if (s.left === 0) {
          for (let rr = top; rr < r; rr++) g.spr('rope', x, HUD + rr * TS);
          g.spr('exit1', x, y);
          if ((s.t >> 4) & 1) g.text('EXIT', x + 8, y - 9, '#63c74d', { align: 'center' });
        } else g.spr('exit0', x, y);
      }
    }
  }

  // Loot
  for (let k = 0; k < geo.gems.length; k++) {
    if (s.got[k]) continue;
    const p = geo.gems[k];
    if (p.x < c0 || p.x > c1) continue;
    const bob = ((s.t >> 4) + p.x) & 1;
    const sw = GEM_SWAP[(p.x + p.y * 2) % 5];
    g.spr('gem', p.x * TS - cam, HUD + p.y * TS - bob, sw ? { swap: sw } : undefined);
    if (((s.t >> 3) + p.x * 3 + p.y) % 9 === 0) g.spr('spark', p.x * TS - cam + 7, HUD + p.y * TS);
  }
  for (let k = 0; k < geo.jars.length; k++) {
    if (!s.jar[k] && geo.jars[k].x >= c0 && geo.jars[k].x <= c1) g.spr('jar', geo.jars[k].x * TS - cam, HUD + geo.jars[k].y * TS);
  }

  // Guards
  for (const gd of s.gd) {
    const x = Math.floor(gd.x / Q) - cam, y = HUD + Math.floor(gd.y / Q);
    if (x < -TS || x > VW) continue;
    const flipX = gd.d < 0;
    const swap = gd.st > 0 ? 'stun' : hot && gd.k === ROVER ? 'hot' : undefined;
    if (gd.k === SPOT) {
      const bobY = y + (((s.t >> 4) & 1) ? 1 : 0);
      if (gd.st === 0) {
        const len = beamLen(geo, gd);
        for (let yy = 10; yy < 10 + len; yy += TS) g.spr((s.t >> 2) & 1 ? 'beam1' : 'beam0', x, y + yy);
      }
      g.spr((s.t >> 1) & 1 && gd.st === 0 ? 'spot1' : 'spot0', x, bobY, { flipX, swap });
    } else if (gd.k === ROVER) {
      g.spr(gd.st === 0 && (s.t >> 3) & 1 ? 'rover1' : 'rover0', x, y, { flipX, swap });
    } else if (!gd.aw && !gd.air) {
      g.spr('huntZ', x, y, { flipX, swap });
      if (gd.st === 0) g.text('Z', x + 11 + ((s.t >> 5) & 1), y - 2 - ((s.t >> 4) & 3), '#6b7890');
    } else {
      g.spr(gd.st === 0 && gd.n === 0 && (s.t >> 2) & 1 ? 'hunt1' : 'hunt0', x, y, { flipX, swap });
    }
    if (gd.st > 0 && (gd.st > 50 || (s.t >> 2) & 1)) g.spr((s.t >> 3) & 1 ? 'daze1' : 'daze0', x, y - 3);
  }

  // The crew: the viewer's raccoon is drawn last, on top.
  for (let k = 0; k <= s.pl.length; k++) {
    const i = k === s.pl.length ? viewer : k;
    if (k < s.pl.length && k === viewer) continue;
    const p = s.pl[i];
    if (!p) continue;
    const x = Math.floor(p.x / Q) - cam;
    let y = HUD + Math.floor(p.y / Q);
    if (x < -TS || x > VW) continue;
    const o = { flipX: p.d < 0, swap: i === 0 ? undefined : `p${i}` };
    if (p.dead > 0) {
      if ((s.t >> 1) & 1) g.spr('racHurt', x, y - ((DEAD_T - p.dead) >> 3), o);
      continue;
    }
    if (p.lives <= 0 || (p.inv > 0 && (s.t >> 1) & 1)) continue;
    let id = 'rac0';
    if (p.air) id = p.vy < 0 ? 'racUp' : 'racDn';
    else if (p.hop > 0) {
      y -= hopOff(p.hop);
      id = p.hop > HOP_T >> 1 ? 'racUp' : 'racDn';
    } else if (p.mv && (s.t >> 3) & 1) id = 'rac1';
    g.spr(id, x, y, o);
    if (s.t < 150 && s.pl.length > 1 && i === viewer) g.text('YOU', x + 8, y - 9, PLAYER_COLORS[i], { align: 'center' });
  }

  // Bombs and effects
  for (const sh of s.shots) g.spr('bomb', sh.x - 3 - cam, HUD + sh.y - 3);
  for (const f of s.fx) {
    const x = f.x - cam, y = HUD + f.y;
    if (f.k === FX_CLOUD) {
      const thin = f.t < 12;
      for (let j = 0; j < 6; j++) {
        if (thin && (j + f.t) & 1) continue;
        g.spr(((s.t >> 2) + j) & 1 ? 'glit1' : 'glit0', x - 24 + (j % 3) * TS, y - 16 + (j > 2 ? TS : 0));
      }
    } else if (f.k === FX_SPARK) g.spr('spark', x + ((16 - f.t) >> 2), y - ((16 - f.t) >> 1));
    else if (f.k === FX_POP) g.spr('pop', x, y - ((14 - f.t) >> 1));
    else if (f.k === FX_TUFT) {
      g.spr('tuft', x - 2 - ((24 - f.t) >> 2), y + 2 - ((24 - f.t) >> 2));
      g.spr('tuft', x + 10 + ((24 - f.t) >> 2), y + 4 - ((24 - f.t) >> 3));
    } else if (f.k === FX_ALERT && (f.t >> 2) & 1) g.text('!', x + 6, y - 9, '#e43b44');
  }

  // HUD
  if (hot && (s.t >> 3) & 1 && !s.over) {
    g.rect(0, HUD, VW, 1, '#e43b44');
    g.rect(0, 239, VW, 1, '#e43b44');
  }
  g.rect(0, 0, VW, HUD, '#0b0c14');
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    g.text(`♥${Math.max(0, p.lives)} ${pad(s.scores[i], 5)}`, 4 + i * 63, 1, p.lives > 0 ? PLAYER_COLORS[i] : '#565d73');
  }
  const total = geo.gems.length;
  g.text(`GEMS ${pad(total - s.left, 2)}/${pad(total, 2)}`, 4, 9, s.left === 0 ? '#63c74d' : '#3ad6c6');
  if (s.over) {
    // The end banner says it all.
  } else if (s.left === 0) g.text((s.t >> 4) & 1 ? 'TO THE ROPE!' : 'ALARM!', 128, 9, (s.t >> 4) & 1 ? '#63c74d' : '#e43b44', { align: 'center' });
  else if (s.alarm > 0 && (s.t >> 3) & 1) g.text('ALARM!', 128, 9, '#e43b44', { align: 'center' });
  if (me) {
    // Glitter left to throw, beside the drawing the B button wears.
    g.spr('btnB', 221, 7, { swap: 'label' });
    g.text('★★★', 234, 9, '#33384d');
    if (me.gl > 0) g.text('★'.repeat(Math.min(GL_MAX, me.gl)), 234, 9, '#ffe37a');
  }

  if (s.t < 100 && !s.over) {
    const name = clean(s.name).slice(0, 30);
    g.rect(128 - name.length * 3 - 6, 108, name.length * 6 + 11, 13, '#0b0c14');
    g.text(name, 128, 111, '#f4f1e6', { align: 'center' });
  }
  if (s.over) {
    g.rect(40, 96, 176, 48, '#0b0c14');
    g.text(s.over === 2 ? 'GOT AWAY!' : 'NABBED!', 128, 103, s.over === 2 ? '#63c74d' : '#e43b44', { align: 'center', scale: 2 });
    g.text(s.over === 2 ? `TIME BONUS ${pad(s.bonus, 4)}` : 'THE GEMS STAY PUT', 128, 127, '#aab4c4', { align: 'center' });
  }
}

/** On tiptoe through a museum at night: single plucked notes with room between them. G minor. */
const TIPTOE_TUNE: Tune = {
  bpm: 104,
  key: 'G A A# C D D# F F#',
  tracks: [
    {
      wave: 'pulse12', env: 'pluck', vol: 0.2,
      notes: `
        G4 . . . A#4 . . . D5 . . . A#4 . G4 . |
        D5 . . . . . C5 . A#4 . . . . . . . |
        C5 . . . D#5 . . . G5 . . . D#5 . C5 . |
        D5 . . . . . F#5 . A5 . . . . . . . |
        G5 . . . D5 . . . A#4 . . . D5 . G5 . |
        G5 . . . . . D#5 . A#4 . . . . . . . |
        C5 . . . D#5 . . . D5 . . . F#4 . A4 . |
        G4 . . . . . . . . . D4 . G4 . . .`,
    },
    {
      wave: 'bass', env: 'bass', vol: 0.15,
      notes: [riff('1 - . . . . . . 2 - . . . . . .', 'G2 D3', 'G2 D3', 'C3 G2', 'D3 A2', 'G2 D3', 'D#3 A#2', 'C3 D3'), 'G2 - . . . . . . . . D3 - G2 - . .'].join(' | '),
    },
  ],
  drums: new Array(8).fill('. . . . t . . . . . . . t . t .').join(' | '),
  drumVol: 1.2,
};

/** The alarm is ringing: the same key at a run, four bars that keep coming round. */
const CHASE_TUNE: Tune = {
  bpm: 150,
  key: 'G A A# C D D# F F#',
  tracks: [
    {
      wave: 'pulse25', env: 'lead', vol: 0.08,
      notes: `
        G5 - D5 - G5 - A#5 - A5 - G5 - D5 - A#4 - |
        G5 - D#5 - G5 - A#5 - G5 - D#5 - A#4 - D#5 - |
        G5 - D#5 - C5 - D#5 - G5 - C6 - A#5 - G5 - |
        A5 - F#5 - D5 - F#5 - A5 - D6 - C6 - A5 -`,
    },
    {
      wave: 'square', env: 'pluck', vol: 0.03,
      notes: riff('1 2 3 2 1 2 3 2 1 2 3 2 1 2 3 2', 'G3 A#3 D4', 'D#3 G3 A#3', 'C4 D#4 G4', 'D4 F#4 A4'),
    },
    {
      wave: 'bass', env: 'bass', vol: 0.16,
      notes: riff('1 . 1 . 2 . 1 . 1 . 2 . 1 . 2 .', 'G2 G3', 'D#2 D#3', 'C2 C3', 'D2 D3'),
    },
  ],
  drums: new Array(4).fill('k . h . s . h . k . h k s . h .').join(' | '),
};

/** Music only: on tiptoe, and at a run while the alarm rings or the last gem is taken. */
const lasting = (s: S): Lasting[] => (s.over ? [] : [{ k: 'tune', tune: s.alarm > 0 || s.left === 0 ? 'chase' : 'tiptoe', a: 1 }]);

export const bounce: GameDef<S> = {
  id: ID,
  name: 'Bounce Heist',
  tagline: 'Pump the pads. Pinch the gems. Vanish.',
  genre: 'Multi-floor chase',
  howTo: [
    'LEFT/RIGHT walk; in a shaft, hold to step off',
    'A hop over a gap or a guard',
    'DOWN in a shaft: dive',
    'B throw glitter to dazzle guards',
    'Each bounce goes a floor higher. Red pads burst!',
    'Guards that land on a burst pad are dazed',
    'Take every gem, then grab the rope',
  ],
  buttons: { a: { does: 'HOP', icon: 'btnA' }, b: { does: 'GLITTER', icon: 'btnB' } },
  // Down is a dive.
  ways: 'sides',
  minPlayers: 1,
  maxPlayers: 4,
  coop: true,
  view: { w: VW, h: 240 },
  palette: {
    k: '#0b0c14', f: '#a2a8bd', F: '#6f7590', w: '#f4f1e6',
    p: '#f2c14e', q: '#b8862a',
    m: '#d8cdb8', M: '#a3957f', u: '#5a5068', U: '#2b2840', v: '#3d3f5e', V: '#5b5e86',
    s: '#aab4c4', S: '#6b7890', d: '#3a4055',
    r: '#e43b44', y: '#ffe37a', Y: '#e8a628', c: '#3ad6c6', h: '#ff77a8',
    e: '#c77dff', E: '#6b3fa0',
    t: '#3ad6c6', T: '#1b8c84',
    x: '#ff5a6a', X: '#a01d38',
    a: '#ff5a6a', A: '#a01d38', i: '#6fb3ff', I: '#2f55c0',
    l: '#fff3a0', b: '#fff4d6', B: '#1a2a5c',
    n: '#c9a36a', N: '#8a6a3a',
  },
  swaps: {
    p1: { p: '#63c74d', q: '#2e8b3d' },
    p2: { p: '#6fb3ff', q: '#2f6fd0' },
    p3: { p: '#ff77a8', q: '#b0305c' },
    label: { w: '#6b7890' },
    pad1: { t: '#ffe37a', T: '#e8a628' },
    pad2: { t: '#ff9a4a', T: '#c8562a' },
    pad3: { t: '#ff5a6a', T: '#a01d38' },
    gem1: { x: '#63e06a', X: '#1f8a3a' },
    gem2: { x: '#6fb3ff', X: '#2f55c0' },
    gem3: { x: '#ffd84a', X: '#c8862a' },
    gem4: { x: '#c77dff', X: '#6b3fa0' },
    stun: { y: '#6b7890', r: '#6b7890', c: '#6b7890' },
    hot: { y: '#ff5a6a', c: '#e43b44' },
  },
  sprites: {
    btnA: buttonArt('jump', 'w'),
    btnB: buttonArt('sparkle', 'w'),
    rac0: RAC0,
    rac1: RAC1,
    racUp: RAC_UP,
    racDn: RAC_DN,
    racHurt: RAC_HURT,
    rover0: ROVER0,
    rover1: ROVER1,
    hunt0: HUNT0,
    hunt1: HUNT1,
    huntZ: HUNT_Z,
    spot0: SPOT0,
    spot1: SPOT1,
    beam0: BEAM0,
    beam1: [BEAM0[1], ...BEAM0.slice(0, 15)],
    floor: FLOOR,
    wall: WALL,
    pad: PAD0,
    padSquash: PAD1,
    padx: PADX,
    gem: GEM,
    jar: JAR,
    sw0: SW0,
    sw1: SW1,
    las0: LAS0,
    las1: LAS1,
    lasOff: LAS_OFF,
    lasBase: LAS_BASE,
    lasTop: LAS_TOP,
    las0B: mapRows(LAS0, BLUE),
    las1B: mapRows(LAS1, BLUE),
    lasOffB: mapRows(LAS_OFF, BLUE),
    lasBaseB: mapRows(LAS_BASE, BLUE),
    lasTopB: mapRows(LAS_TOP, BLUE),
    gateR: GATE,
    gateB: mapRows(GATE, BLUE),
    rope: ROPE,
    exit0: mapRows(EXIT1, { n: 'S', N: 'd' }),
    exit1: EXIT1,
    sky0: SKY0,
    sky1: SKY1,
    window: WINDOW,
    frame: FRAME,
    fossil: FOSSIL,
    glit0: GLIT0,
    glit1: GLIT1,
    daze0: DAZE0,
    daze1: DAZE1,
    spark: SPARK,
    pop: POP,
    tuft: TUFT,
    bomb: BOMB,
  },
  icon: 'rac0',
  tiles: [
    { ch: '.', name: 'Air', color: BG },
    { ch: '=', name: 'Floor', sprite: 'floor', hint: 'Walkway. Leave a one-tile gap for a shaft' },
    { ch: '#', name: 'Wall', sprite: 'wall' },
    { ch: 'T', name: 'Bounce pad', sprite: 'pad', hint: 'Bottom of a shaft. Each bounce climbs a floor higher; the fourth bursts it' },
    { ch: 'o', name: 'Gem', sprite: 'gem', hint: 'Take them all to drop the exit rope' },
    { ch: 'J', name: 'Glitter jar', sprite: 'jar', hint: 'One more glitter bomb' },
    { ch: 'R', name: 'Rover', sprite: 'rover0', hint: 'Patrol bot. Wanders the floors and shafts' },
    { ch: 'H', name: 'Hunter', sprite: 'hunt0', hint: 'Sleeps until the alarm, then gives chase' },
    { ch: 'C', name: 'Spotter', sprite: 'spot0', hint: 'Flying camera. Its beam sets off the alarm' },
    { ch: 'S', name: 'Switch', sprite: 'sw0', hint: 'Step on it to swap red and blue lasers' },
    { ch: 'L', name: 'Red laser', sprite: 'gateR', hint: 'Blocks the walkway until a switch is pressed' },
    { ch: 'l', name: 'Blue laser', sprite: 'gateB', hint: 'Off at first; on after a switch is pressed' },
    { ch: 'P', name: 'Start', sprite: 'rac0', hint: 'Exactly one, on a floor' },
    { ch: 'X', name: 'Exit rope', sprite: 'exit1', hint: 'Exactly one. Drops when every gem is taken' },
  ],
  levelSize: { w: 16, h: ROWS, minW: 16, maxW: 48 },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { tiptoe: TIPTOE_TUNE, chase: CHASE_TUNE },
  status: (s) => ({ over: s.over > 0 && s.overT <= 0, won: s.over === 2, scores: s.scores }),
  bot,
};
