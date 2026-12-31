/**
 * Big Top Dash — circus stunt race.
 * Pip the unicyclist pedals along the ring floor through hoops, drums, trapeze
 * bars, cannons and tightropes toward the finish podium. Everyone rides the same
 * course at once as ghosts of one another; the best show (highest score) wins.
 *
 * Every moving obstacle is a pure function of the clock, so only the riders live
 * in the state and the bot can look ahead with the real physics.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, clamp, feelFor, findTiles, level, mapRows, overlap, pick, px, rndInt, tileRows } from '../core.ts';
import { pad } from '../font.ts';
import { AIR, FP, LEDGE, SOLID, moveBody, pxOf, type Body } from '../platform.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'bigtop';
const TS = 16;
const VW = 256;
const HY = 16; // HUD strip above the course
const LH = 14; // course height in tiles

// Rider body (pixels) and physics (sub-pixels per tick).
const BW = 10;
const STAND = 22;
const DUCK = 12;
const VMAX = 320;
const VBACK = 150;
const ACC = 12;
const BRAKE = 26;
const FRIC = 10;
const AIR_ACC = 8;
const CRAWL = 150;
const SLIDE = 3;
const JUMP_V = 800;
const G_HOLD = 30;
const G_FALL = 60;
const G_SPRING = 44;
const SPRING_V = 1600;
const VY_MAX = 1536;
const COYOTE = 5;
const BUFFER = 6;
const STUN_T = 36;
const INV_T = 110;
const KNOCK = 200;
const KNOCK_UP = 420;
const HEARTS = 3;

// Match flow (ticks).
const START_T = 90;
const GRACE = 15 * 60;
const END_T = 210;

// Obstacle timing and motion.
const CAN_PER = 160;
const CAN_ON = 50;
const CAN_WARN = 126;
const BLAST_H = 64;
const DRUM_PER = 130;
const DRUM_ROLL = 8 * TS;
const PIN_PER = 84;
const PIN_VX = 230;
const PIN_UP = 350;
const PIN_G = 22;
const PIN_BOUNCE = 540;
const PIN_BOUNCES = 2;
const BALL_V = 640;
const BALL_G = 19;

const K_DRUM = 0, K_PIN = 1, K_BALL = 2;
/** Things rolling drums and pins never cross: they pop before reaching one. */
const BLOCKERS = 'OB^TSF';

// Stunt zones: passing one without a stumble is a clean stunt.
const Z_HOOP = 0, Z_BAR = 1, Z_BALL = 2, Z_CANNON = 3, Z_DRUM = 4, Z_SEAL = 5, Z_PIT = 6, Z_WIRE = 7;
const ZONE_NAME = ['HOOP', 'LIMBO', 'BOUNCE', 'BLAST', 'DRUMS', 'JUGGLE', 'LEAP', 'HIGH WIRE', 'OOPS!', 'TA-DA!'];
const ZONE_PTS = [100, 100, 100, 100, 150, 150, 100, 200];
const POP_OOPS = 8, POP_DONE = 9;
const MAX_MULT = 5;
const STAR_PTS = 50;
const PLACE = ['1ST', '2ND', '3RD', '4TH'];
const PLACE_PTS = [1000, 600, 400, 250];

// What happened to a rider this tick.
const EV_JUMP = 1, EV_LAND = 2, EV_SPRING = 4, EV_HIT = 8, EV_FALL = 16, EV_WALL = 32, EV_OUT = 64;

interface Runner extends Body {
  /** 1 while ducking or sliding. */
  duck: number;
  /** 1 while the jump can still be stretched by holding the button. */
  hold: number;
  /** 1 while flying off a springboard. */
  spr: number;
  coy: number;
  buf: number;
  /** Previous input mask. */
  pin: number;
  stun: number;
  inv: number;
  hearts: number;
  /** Last safe spot (sub-pixels). */
  sx: number;
  sy: number;
  /** Furthest x reached (pixels) and ticks since it last grew. */
  far: number;
  still: number;
  combo: number;
  /** Next stunt zone to pass, and zones below this index are spoiled by a stumble. */
  zone: number;
  spoil: number;
  stars: number;
  /** Collected stars and hearts, as bit sets. */
  got: number[];
  /** 0 riding, 1..4 finishing place, -1 out of hearts. */
  done: number;
  doneT: number;
  /** Floating message: points, label index, ticks left. */
  pop: number;
  popK: number;
  popT: number;
}

interface S extends BaseState {
  name: string;
  run: Runner[];
  scores: number[];
  /** Clock offset for obstacle timing, so every show runs a little differently. */
  off: number;
  /** Tick at which the curtain falls no matter what. */
  limit: number;
  /** Tick the first rider reached the podium (0: nobody yet). */
  first: number;
  placed: number;
  over: number;
  overT: number;
}

// ---------------------------------------------------------------- art

const RUN_A = px(`
  .....kkkkkk.....
  ....kppppppk....
  ...kppwwpppPk...
  ...kPPPPPPPPPPP.
  ...ksssssksk....
  ...kssssssssk...
  ....ksssssSk....
  .rr..krrrrk.....
  rrrrkkppppkk....
  r.spkppwppkps...
  ....kPppppk.....
  ....kPPpppk.....
  .....kBBBBk.....
  .....kkkkkk.....
  ......kkkB......
  ....kkaaaaBk....
  ...kaa.AA.Bak...
  ...ka..AA.rrk...
  ...kaAAyyAAak...
  ...kaAAyyAAak...
  ...ka..AA..ak...
  ...kaa.AA.aak...
  ....kkaaaakk....
  ......kkkk......
`);

const RUN_B = px(`
  .....kkkkkk.....
  ....kppppppk....
  ...kppwwpppPk...
  ...kPPPPPPPPPPP.
  ...ksssssksk....
  ...kssssssssk...
  ....ksssssSk....
  rrr..krrrrk.....
  .rrrkkppppkk....
  ..spkppwppkps...
  ....kPppppk.....
  ....kPPpppk.....
  .....kBBBBk.....
  .....kkkkkk.....
  ......kBkk......
  ....kkBaaakk....
  ...kaAB...Aak...
  ...kaBA..A.ak...
  ...karryy..ak...
  ...ka..yy..ak...
  ...ka.A..A.ak...
  ...kaA....Aak...
  ....kkaaaakk....
  ......kkkk......
`);

const JUMP = px(`
  .....kkkkkk.....
  ....kppppppk....
  ...kppwwpppPk...
  ...kPPPPPPPPPPP.
  ...ksssssksk....
  .s.kssssssssk.s.
  .p..ksssssSk..p.
  .pp..krrrrk..pp.
  ..ppkkppppkkpp..
  .r..kppwppk.....
  rr..kPppppk.....
  r...kPPpppk.....
  .....kBBBBk.....
  .....kkkkkk.....
  ......kkkB......
  ....kkaaaaBk....
  ...kaa.AA.Bak...
  ...ka..AA.rrk...
  ...kaAAyyAAak...
  ...kaAAyyAAak...
  ...ka..AA..ak...
  ...kaa.AA.aak...
  ....kkaaaakk....
  ......kkkk......
`);

const DUCK_SPR = px(`
  ................
  ................
  ................
  ................
  ..........kkkk..
  .rr......kpppPk.
  rrr.kkkkkPPPPPPP
  ...kpppppksssks.
  ...kPpwppkssssk.
  ...kkkkkkkkkkk..
  ...kaAAyyAAak...
  ...kaAAyyAAak...
  ...ka..AA..ak...
  ...kaa.AA.aak...
  ....kkaaaakk....
  ......kkkk......
`);

/** Wobble pose: the jump pose with a yelp and the wheel shooting out in front. */
const OOPS = JUMP.map((r, y) => (y === 4 ? '...kssssskkk....' : y === 6 ? '....ksssRRsk....' : y >= 14 ? '..' + r.slice(0, 14) : r));

/** See-through twin of a sprite for the other performers: outline plus a dithered fill in the costume colour. */
function ghost(rows: string[]): string[] {
  const h = rows.length, w = rows[0].length;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && rows[y][x] !== '.';
  return rows.map((r, y) =>
    r
      .split('')
      .map((ch, x) => {
        if (ch === '.') return '.';
        const edge = !solid(x - 1, y) || !solid(x + 1, y) || !solid(x, y - 1) || !solid(x, y + 1);
        return edge ? 'p' : (x + y) & 1 ? 'P' : '.';
      })
      .join(''),
  );
}

const FLOOR = px(`
  rrrrwwwwrrrrwwww
  rrrrwwwwrrrrwwww
  NNNNNNNNNNNNNNNN
  tttttttttttttttt
  ttTtttttttTttttt
  tttttTttttttttTt
  TtttttttTttttttt
  ttttTtttttttTttt
  TTTTTTTTTTTTTTTT
  TTnTTTTTTTnTTTTT
  TTTTTTnTTTTTTTnT
  nTTTTTTTTnTTTTTT
  nnnnnnnnnnnnnnnn
  nNnnnnnnNnnnnnnn
  NNNNNNNNNNNNNNNN
  NNNNNNNNNNNNNNNN
`);

const DIRT = tileRows(
  px(`
    nnnnnnnNnnnnnnnN
    nnnnnnnNnnnnnnnN
    nnnnnnnNnnnnnnnN
    NNNNNNNNNNNNNNNN
    nnnNnnnnnnnNnnnn
    nnnNnnnnnnnNnnnn
    nnnNnnnnnnnNnnnn
    NNNNNNNNNNNNNNNN
  `),
  1,
  2,
);

const BLANK = '.'.repeat(16);
const ROPE = ['wwwwwwwwwwwwwwww', 'tTtTtTtTtTtTtTtT', ...new Array<string>(14).fill(BLANK)];
const ROPE_V = new Array<string>(16).fill('...t........t...');

const HOOP_TOP = px(`
  .....kkkkkk.....
  ...kkyyyyyykk...
  ..kyyyooooyyyk..
  ..kyookkkkooyk..
  .kyyok....koyyk.
  .kyok......koyk.
`);
const HOOP_POST = px(`
  ......kAAk......
  ......kAAk......
  ......kAAk......
  ......kAAk......
  ......kAAk......
  .....kkAAkk.....
  ....kAAAAAAk....
  ...kkkkkkkkkk...
`);

/** The whole 16x64 hoop; `phase` moves the marquee bulbs. */
function hoopRows(phase: number): string[] {
  const rows = [...HOOP_TOP];
  for (let i = 0; i < 44; i++) rows.push((i + phase) % 8 === 0 ? '.kWok......koWk.' : '.kyok......koyk.');
  rows.push(...[...HOOP_TOP].reverse(), ...HOOP_POST);
  return rows;
}
const columns = (rows: string[], from: number, to: number): string[] =>
  rows.map((r) => r.split('').map((ch, x) => (x >= from && x < to ? ch : '.')).join(''));
/** Far half of the ring (drawn behind the riders), a shade darker. */
const hoopBack = (phase: number) => mapRows(columns(hoopRows(phase), 0, 8), { y: 'o', o: 'n' });
const hoopFront = (phase: number) => columns(hoopRows(phase), 8, 16);

const HOOP_ICON = px(`
  .....kkkkkk.....
  ...kkyyyyyykk...
  ..kyyokkkkoyyk..
  ..kyok....koyk..
  ..kyok....koyk..
  ..kyok....koyk..
  ..kyok....koyk..
  ..kyok....koyk..
  ..kyok....koyk..
  ..kyyokkkkoyyk..
  ...kkyyyyyykk...
  .....kkAAkk.....
  ......kAAk......
  ......kAAk......
  ....kAAAAAAk....
  ...kkkkkkkkkk...
`);

const BAR = px(`
  ...t........t...
  ...t........t...
  ...t........t...
  ...t........t...
  ...t........t...
  ...t........t...
  ...t........t...
  ...t........t...
  ...t........t...
  ...t........t...
  ..ktk......ktk..
  kkkkkkkkkkkkkkkk
  rrwwrrwwrrwwrrww
  rwwrrwwrrwwrrwwr
  wwrrwwrrwwrrwwrr
  kkkkkkkkkkkkkkkk
`);

const CHUTE = px(`
  ...t........t...
  ...t........t...
  ..kkkkkkkkkkkk..
  .kbbwwbbwwbbwwk.
  .kbbwwbbwwbbwwk.
  .kbbwwbbwwbbwwk.
  .kyyyyyyyyyyyyk.
  .kbbwwbbwwbbwwk.
  .kbbwwbbwwbbwwk.
  .kbbwwbbwwbbwwk.
  .kkkkkkkkkkkkkk.
  ..kn........nk..
  ..kn........nk..
  ...k........k...
  ................
  ................
`);

const SEAL = px(`
  ...t........t...
  ...t........t...
  ...t.kkk....t...
  ...tkaaak...t...
  ..kkaakaak..t...
  .kaaaaaaak..t...
  ..kkwaaaak..t...
  ...tkrrrrk..t...
  ...tkaaaaak.t...
  ...kaawaaaakt...
  ...kaawwaaakt...
  ..kaaawwaaAAk...
  .kkaaaaaaaAAAkk.
  kkkkkkkkkkkkkkkk
  .nnnnnnnnnnnnnn.
  ................
`);

const DRUM = px(`
  .....kkkkkk.....
  ...kkrrrrrrkk...
  ..krrwwwwwwrrk..
  .krwwwwyywwwwrk.
  .krwwwwyywwwwrk.
  krwwyyyyyyyywwrk
  krwwwyyyyyywwwrk
  krwwwwyyyywwwwrk
  krwwwyyyyyywwwrk
  krwwwyywwyywwwrk
  krwwyywwwwyywwrk
  .krwwwwwwwwwwrk.
  .krwwwwwwwwwwrk.
  ..krrwwwwwwrrk..
  ...kkrrrrrrkk...
  .....kkkkkk.....
`);

const PIN = px(`
  ............
  .....kk.....
  ....kwwk....
  ....kwwk....
  .....kk.....
  ....krrk....
  ...krrrrk...
  ...kwwwwk...
  ...krrrrk...
  ...krrrrk...
  ....kkkk....
  ............
`);

const BALL = px(`
  ................
  .....kkkkkk.....
  ...kkrrwwyykk...
  ..krrrrwwyyyyk..
  ..krrrrwwyyyyk..
  .krrrrrwwyyyyyk.
  .krrrrrwwyyyyyk.
  .kwwwwwwwwwwwwk.
  .kwwwwwwwwwwwwk.
  .kbbbbbwwgggggk.
  .kbbbbbwwgggggk.
  ..kbbbbwwggggk..
  ..kbbbbwwggggk..
  ...kkbbwwggkk...
  .....kkkkkk.....
  ................
`);

const CANNON = px(`
  rrkAAAAAAAAAAkww
  rrkAkkkkkkkkAkww
  NNkAkddddddkAkNN
  ttkAkddddddkAktt
  ttkAAkkkkkkAAktt
  tTkaAAAAAAAAaktt
  TtkaaaaaaaaaakTt
  ttkkkkkkkkkkkktT
  TTykykykykykykTT
  TTkykykykykykyTT
  TTykykykykykykTT
  nTkkkkkkkkkkkkTT
  nnnnnnnnnnnnnnnn
  nNnnnnnnNnnnnnnn
  NNNNNNNNNNNNNNNN
  NNNNNNNNNNNNNNNN
`);

const BLAST8 = px(`
  ...wyWWWWWWyw...
  ...yWWrWWWcWy...
  ...wWWWWyWWWw...
  ...yWgWWWWWhy...
  ...wWWWWWcWWw...
  ...yWhWWWWWWy...
  ...wWWWyWWgWw...
  ...yWWWWWWWWy...
`);
const BLAST = tileRows(BLAST8, 1, 2);
/** The confetti stream scrolled half a tile, for the second frame. */
const BLAST_B = [...BLAST.slice(4), ...BLAST.slice(0, 4)];

const BURST = px(`
  ................
  ....y......c....
  ..h....W....y...
  .....WWWWW......
  ...yWWWWWWWg....
  ..WWWWrWWWWWW.h.
  .cWWWWWWWcWWWW..
  ..WWyWWWWWWWhW..
  ...WWWWWgWWWW...
  ...wWWWWWWWWw...
  ...yWWhWWWWWy...
  ...wWWWWWWcWw...
  ...yWWWWyWWWy...
  ...wWrWWWWWWw...
  ...yWWWWWWgWy...
  ...wWWWWWWWWw...
`);

const SPARK = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  .......y........
  ....y..W..y.....
  .....yWWWy......
  ...yyWWWWWyy....
  .....yWWWy......
  ....y..W..y.....
  .......y........
  ................
`);

const SPRING = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ................
  .kkkkkkkkkkkkkk.
  .krrryyrrryyrrk.
  .kRRRRRRRRRRRRk.
  .kkkkkkkkkkkkkk.
  ...a.a....a.a...
  ....a......a....
  ...a.a....a.a...
  ..kkkkkkkkkkkk..
  ..kAAAAAAAAAAk..
`);

const STAR = px(`
  ................
  ................
  .......ww.......
  .......yy.......
  ......yyyy......
  ..yyyyyyyyyyyy..
  ...yyyWyyyyyy...
  ....yyyyyyyy....
  ....yyyyyyyy....
  ...yyyyooyyyy...
  ...yyyo..oyyy...
  ..yyo......oyy..
  ..o..........o..
  ................
  ................
  ................
`);

const HEART = px(`
  ................
  ................
  ................
  ...rrr....rrr...
  ..rWrrr..rrrrr..
  ..rWrrrrrrrrrr..
  ..rrrrrrrrrrrr..
  ..rrrrrrrrrrRr..
  ...rrrrrrrrRr...
  ....rrrrrrRr....
  .....rrrrRr.....
  ......rrRr......
  .......rr.......
  ................
  ................
  ................
`);

const START = px(`
  ..yy............
  .yyyy...........
  ..ka.ggggggg....
  ..ka.gggggggggg.
  ..ka.gwwgwwwggg.
  ..ka.gggggggggg.
  ..ka.ggggggg....
  ..ka............
  ..ka............
  ..ka............
  ..ka............
  ..ka............
  ..ka............
  ..ka............
  .kkkk...........
  kAAAAk..........
`);

const PODIUM = px(`
  .kkkkkkkkkkkkkk.
  .kwwwwwwwwwwwwk.
  .kwwwwwwwwwwwwk.
  .kkkkkkkkkkkkkk.
  ..kryrrrrrryrk..
  ..krrrryyrrrrk..
  ..krrryyyyrrrk..
  ..krrryyyyrrrk..
  .krrrrryyrrrrrk.
  .krryrrrrrryrrk.
  .krrrrrrrrrrrrk.
  .kRRRRRRRRRRRRk.
  kwwwwwwwwwwwwwwk
  kwwwwwwwwwwwwwwk
  kRRRRRRRRRRRRRRk
  kkkkkkkkkkkkkkkk
`);

const FLAG = [
  ...px(`
    .......kk.......
    ......kyyk......
    .......kk.......
    .......kAkkkkkkk
    .......kAwwkkwwk
    .......kAwwkkwwk
    .......kAkkwwkkk
    .......kAkkwwkkk
    .......kAwwkkwwk
    .......kAwwkkwwk
    .......kAkkkkkkk
  `),
  ...new Array<string>(21).fill('.......kA.......'),
];

const PUFF = px(`
  ................
  ................
  ....y.....c.....
  ..h....w....y...
  ......www.......
  ...c.wwwww..h...
  ....wwwwwww.....
  ..y.wwwwwww.g...
  ....wwwwwww.....
  ...h.wwwww..y...
  ......www.......
  ..g....w....c...
  ....c.....h.....
  ................
  ................
  ................
`);

const DAZE = px(`
  ..y.........y...
  .yyy...y...yyy..
  ..y...yyy...y...
  .......y........
  ................
  ................
  ................
  ................
`);

const VAL = px(`
  rrrrrrrrrrrrrrrr
  rrrrrrrrrrrrrrrr
  rrrrrrrrrrrrrrrr
  RRRRRRRRRRRRRRRR
  yyyyyyyyyyyyyyyy
  rrrrrrrrrrrrrrrr
  .rrrrrrrrrrrrrr.
  .RrrrrrrrrrrrrR.
  ..RrrrrrrrrrrR..
  ...RRrrrrrrRR...
  .....RRyyRR.....
  .......yy.......
`);

const BUNT = px(`
  AAAAAAAAAAAAAAAA
  .ccccccc.hhhhhhh
  .ccccccc.hhhhhhh
  ..ccccc...hhhhh.
  ..ccccc...hhhhh.
  ...ccc.....hhh..
  ...ccc.....hhh..
  ....c.......h...
  ................
  ................
`);

const CROWD_A = px(`
  ................
  ................
  ................
  ...ee......ee...
  ..eeee....eeee..
  ..eeee....eeee..
  ...ee......ee...
  ..VVVV....VVVV..
  .VVVVVV..VVVVVV.
  .VVVVVV..VVVVVV.
  .VVVVVV..VVVVVV.
  .VVVVVV..VVVVVV.
  dddddddddddddddd
  dddddddddddddddd
  dddddddddddddddd
  dddddddddddddddd
`);

const CROWD_B = px(`
  ................
  ................
  .V.ee.V..V.ee.V.
  .VeeeeV..VeeeeV.
  .VeeeeV..VeeeeV.
  .V.ee.V..V.ee.V.
  .VVVVVV..VVVVVV.
  .VVVVVV..VVVVVV.
  ..VVVV....VVVV..
  ..VVVV....VVVV..
  ..VVVV....VVVV..
  ..VVVV....VVVV..
  dddddddddddddddd
  dddddddddddddddd
  dddddddddddddddd
  dddddddddddddddd
`);

const WALL = [
  'uuuuuuuuuuuuuuuu',
  'uuuuuuuuuuuuuuuu',
  'dddddddddddddddd',
  ...new Array<string>(8).fill('EEEEEEEEEEEEEEEd'),
  'EEEEEEEuEEEEEEEd',
  'EEEEEEuuuEEEEEEd',
  'EEEEEuuuuuEEEEEd',
  'EEEEuuuuuuuEEEEd',
  'EEEEEuuuuuEEEEEd',
  'EEEEEEuuuEEEEEEd',
  'EEEEEEEuEEEEEEEd',
  ...new Array<string>(10).fill('EEEEEEEEEEEEEEEd'),
  'dddddddddddddddd',
  'dddddddddddddddd',
];

const NET = tileRows(
  px(`
    u...u...u...u...
    .u.u.u.u.u.u.u.u
    ..u...u...u...u.
    .u.u.u.u.u.u.u.u
  `),
  1,
  4,
);

const ICON = px(`
  .......rr.......
  .......kr.......
  .......k........
  ......rwwr......
  .....rrwwrr.....
  ....rrwwwwrr....
  ...rrrwwwwrrr...
  ..rrrwwwwwwrrr..
  .rrrrwwwwwwrrrr.
  yyyyyyyyyyyyyyyy
  .rwwrrwkkwrrwwr.
  .rwwrrkkkkrrwwr.
  .rwwrrkkkkrrwwr.
  .rwwrrkkkkrrwwr.
  .rwwrrkkkkrrwwr.
  tttttttttttttttt
`);

// ---------------------------------------------------------------- course chunks

/** A stunt set piece. Rows run top to bottom and sit on the bottom of the course; the last two are ring floor. */
interface Chunk {
  id: string;
  tier: number;
  rows: string[];
}

const CHUNKS: Record<string, Chunk> = {};
function chunk(id: string, tier: number, src: string): void {
  CHUNKS[id] = { id, tier, rows: px(src) };
}

chunk('stars', 1, `
  ..***..
  .*...*.
  .......
  #######
  #######
`);
chunk('hoop', 1, `
  ....*....
  .........
  ....O....
  #########
  #########
`);
chunk('bar', 1, `
  ....T....
  ...***...
  #########
  #########
`);
chunk('pit2', 1, `
  ...****...
  ..........
  ..........
  ####..####
  ####..####
`);
chunk('ball', 1, `
  ...B...
  #######
  #######
`);
chunk('cannon', 1, `
  ...*...
  .......
  ###C###
  #######
`);
chunk('steps', 1, `
  ......**......
  ..............
  .....####.....
  ...########...
  ##############
  ##############
`);
chunk('hoops', 2, `
  ...*.....*...
  .............
  ...O.....O...
  #############
  #############
`);
chunk('bars', 2, `
  ....TT....
  ...****...
  ##########
  ##########
`);
chunk('pit3', 2, `
  ....***....
  ...*...*...
  ...........
  ...........
  ####...####
  ####...####
`);
chunk('drum', 2, `
  ..........D..
  .............
  ....*...*....
  .............
  .............
  #############
  #############
`);
chunk('springpit', 2, `
  .......*......
  ......*.*.....
  ..............
  .....*........
  .........*....
  ..............
  ..............
  ....^.........
  #####....#####
  #####....#####
`);
chunk('wire', 2, `
  .....*.....*......
  ..................
  ..................
  ####===..===..####
  ####..........####
`);
chunk('balls', 2, `
  ...B..B..B...
  #############
  #############
`);
chunk('stage', 2, `
  ......*........
  ...............
  ......O........
  ..#########....
  ###############
  ###############
`);
chunk('seal', 3, `
  ...........J..
  ..............
  ..............
  ..............
  ...*...*......
  ..............
  ##############
  ##############
`);
chunk('cannons', 3, `
  ...*.*.*...
  ...........
  ###C#C#C###
  ###########
`);
chunk('cannon2', 3, `
  ###CC###
  ########
`);
chunk('highwire', 3, `
  .......*......*.........
  ........................
  ...##====..====..===##..
  ..###...............###.
  #####...............####
  #####...............####
`);
chunk('hiroad', 3, `
  ........*..*..*.....
  ....................
  ......=========.....
  ....................
  ....................
  ....................
  ...^.......B..B.....
  ####################
  ####################
`);
chunk('islands', 3, `
  ....*....*...*......
  ....................
  ....................
  ####..###...##..####
  ####..###...##..####
`);
chunk('drums', 4, `
  .........D.....D..
  ..................
  ....*....*....*...
  ..................
  ..................
  ##################
  ##################
`);
chunk('drumhoop', 4, `
  .............D..
  ................
  ...*............
  ................
  ...O............
  ################
  ################
`);
chunk('barball', 4, `
  ....T..........
  .........B.....
  ###############
  ###############
`);
chunk('sealpit', 4, `
  ............J...
  ................
  ................
  ......**........
  ................
  ................
  ######..########
  ######..########
`);
chunk('wiredrum', 4, `
  ...............D....
  ....................
  ....................
  ....*....*..........
  ....................
  ####==========######
  ####..........######
`);
chunk('hoopline', 4, `
  ...*....*....*...
  .................
  ...O....O....O...
  #################
  #################
`);
chunk('ballpit', 4, `
  ..B........B..
  #####..#######
  #####..#######
`);
chunk('gauntlet', 5, `
  ...T.........
  .........O...
  ######C######
  #############
`);
chunk('sealwire', 5, `
  ................J...
  ....................
  ....................
  ....................
  ......*....*........
  ....................
  ####====..====..####
  ####............####
`);
chunk('crossfire', 5, `
  .........D........J..
  .....................
  .....................
  .....................
  ....*.......*........
  .....................
  #####################
  #####################
`);

const P_START = px(`
  ..S.....
  ########
  ########
`);
const P_FINISH = px(`
  ...F....
  ########
  ########
`);

/** Plain floor; odd lengths of three or more carry a star to scoop up. */
function flat(n: number): string[] {
  const star = n >= 3 && n % 2 === 1;
  const mid = n >> 1;
  return [star ? '.'.repeat(mid) + '*' + '.'.repeat(n - mid - 1) : '.'.repeat(n), '#'.repeat(n), '#'.repeat(n)];
}

/** Glue parts side by side, bottom-aligned, into LH full-width rows. */
function assemble(parts: string[][]): string[] {
  const out = new Array<string>(LH).fill('');
  for (const rows of parts) {
    const w = rows[0].length;
    const top = LH - rows.length;
    for (let y = 0; y < LH; y++) out[y] += y < top ? '.'.repeat(w) : rows[y - top];
  }
  return out;
}

/** A built-in course: stunt chunk names with stretches of plain floor (numbers) between them. */
function show(name: string, difficulty: number, plan: (string | number)[]): LevelData {
  const parts: string[][] = [P_START];
  for (const it of plan) parts.push(typeof it === 'number' ? flat(it) : CHUNKS[it].rows);
  parts.push(P_FINISH);
  return level(ID, name, assemble(parts), { difficulty });
}

const LEVELS: LevelData[] = [
  show('Opening Night', 1, [
    3, 'hoop', 4, 'stars', 3, 'bar', 4, 'pit2', 5, 'ball', 4, 'hoop', 3, 'steps', 4, 'cannon', 5,
    'springpit', 4, 'hoops', 4, 'bar', 3, 'drum', 4, 'pit2', 3, 'stage', 4, 'stars', 3,
  ]),
  show('Drum Roll', 2, [
    3, 'drum', 3, 'hoops', 4, 'bars', 3, 'pit3', 4, 'balls', 3, 'wire', 4, 'drum', 3, 'stage', 3,
    'cannon', 3, 'springpit', 3, 'hoop', 2, 'drums', 4, 'bar', 3, 'pit3', 3, 'hoops', 3,
  ]),
  show('High Wire', 3, [
    3, 'wire', 3, 'seal', 3, 'highwire', 3, 'hoops', 3, 'hiroad', 3, 'islands', 3, 'bars', 3,
    'cannons', 3, 'highwire', 3, 'drum', 2, 'springpit', 3, 'seal', 3, 'wire', 3, 'hoop', 3,
  ]),
  show('Confetti Alley', 4, [
    3, 'cannons', 3, 'ballpit', 3, 'drumhoop', 3, 'cannon2', 3, 'barball', 3, 'sealpit', 3, 'hoopline', 3,
    'cannons', 2, 'wiredrum', 3, 'balls', 3, 'hiroad', 3, 'drums', 3, 'cannon2', 3, 'islands', 3, 'bars', 3,
  ]),
  show('Grand Finale', 5, [
    2, 'gauntlet', 3, 'drums', 2, 'sealwire', 3, 'hoopline', 2, 'crossfire', 3, 'highwire', 2, 'barball', 3,
    'cannons', 2, 'sealpit', 3, 'wiredrum', 2, 'gauntlet', 3, 'drumhoop', 3, 'islands', 2,
    'springpit', 2,
  ]),
];

// ---------------------------------------------------------------- course model

interface Rect { x: number; y: number; w: number; h: number; bar: number }
interface Cannon { x: number; y: number; ph: number; tx: number }
/** Something that throws the same projectile along the same path every `per` ticks. */
interface Emitter {
  id: number;
  k: number;
  per: number;
  ph: number;
  /** Ticks a projectile lives; `path` holds its centre (x, y) for each of them. */
  n: number;
  path: Int16Array;
  hw: number;
  hh: number;
  x0: number;
  x1: number;
}
interface Zone { x0: number; x1: number; k: number; pts: number }

/** Everything about a level that never changes during a match, worked out once. */
interface Course {
  rows: string[];
  w: number;
  h: number;
  kind: (tx: number, ty: number) => number;
  at: (tx: number, ty: number) => string;
  /** Rider start (pixels) and finish tile. */
  sx: number;
  sy: number;
  fx: number;
  fy: number;
  picks: number;
  /** Per cell: index of the star or heart there, or -1. */
  pickAt: Int16Array;
  /** Per column: what can hurt a rider there. */
  rects: Rect[][];
  cans: Cannon[][];
  emits: Emitter[][];
  allEmits: Emitter[];
  hoops: { x: number; y: number }[];
  zones: Zone[];
  /** Per column: 1 where it is fair to put a fallen rider back. */
  calm: Uint8Array;
}

const CACHE = new WeakMap<LevelData, Course>();

function course(lv: LevelData): Course {
  const c = CACHE.get(lv);
  if (c && c.rows.length === lv.tiles.length) {
    let same = true;
    for (let i = 0; i < c.rows.length; i++) if (c.rows[i] !== lv.tiles[i]) { same = false; break; }
    if (same) return c;
  }
  const fresh = parse(lv);
  CACHE.set(lv, fresh);
  return fresh;
}

function parse(lv: LevelData): Course {
  const rows = lv.tiles.slice();
  const h = rows.length;
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const at = (tx: number, ty: number): string => (ty < 0 || ty >= h || tx < 0 ? '.' : rows[ty][tx] ?? '.');
  const kinds = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = at(x, y);
      kinds[y * w + x] = ch === '#' || ch === 'C' ? SOLID : ch === '=' ? LEDGE : AIR;
    }
  }
  const kind = (tx: number, ty: number): number => (tx < 0 || tx >= w ? SOLID : ty < 0 || ty >= h ? AIR : kinds[ty * w + tx]);
  /** Row of the first thing to stand on at or below `from`. */
  const drop = (tx: number, from: number): number => {
    for (let r = Math.max(0, from); r < h; r++) if (kind(tx, r) !== AIR) return r;
    return h;
  };
  const blocked = (tx: number, row: number): boolean => {
    for (let r = row - 3; r <= row; r++) if (BLOCKERS.includes(at(tx, r))) return true;
    return false;
  };

  const c: Course = {
    rows, w, h, kind, at,
    sx: TS + 3, sy: 0, fx: w - 2, fy: 0,
    picks: 0,
    pickAt: new Int16Array(w * h).fill(-1),
    rects: Array.from({ length: w }, () => []),
    cans: Array.from({ length: w }, () => []),
    emits: Array.from({ length: w }, () => []),
    allEmits: [],
    hoops: [],
    zones: [],
    calm: new Uint8Array(w).fill(1),
  };
  const addRect = (r: Rect) => {
    for (let tx = Math.max(0, r.x >> 4); tx <= Math.min(w - 1, (r.x + r.w - 1) >> 4); tx++) c.rects[tx].push(r);
  };
  const addEmitter = (k: number, per: number, ph: number, pts: number[], hw: number, hh: number, zone: number) => {
    const n = pts.length >> 1;
    if (n === 0) return;
    let x0 = 1e9, x1 = -1e9;
    for (let i = 0; i < n; i++) {
      x0 = Math.min(x0, pts[i * 2] - hw);
      x1 = Math.max(x1, pts[i * 2] + hw);
    }
    const e: Emitter = { id: c.allEmits.length, k, per, ph, n, path: Int16Array.from(pts), hw, hh, x0, x1 };
    c.allEmits.push(e);
    for (let tx = Math.max(0, x0 >> 4); tx <= Math.min(w - 1, x1 >> 4); tx++) c.emits[tx].push(e);
    if (zone >= 0) c.zones.push({ x0, x1, k: zone, pts: ZONE_PTS[zone] });
  };

  /** A drum drops from its chute, lands and rolls left until it runs out of room. */
  const drumPath = (tx: number, ty: number): number[] => {
    const out: number[] = [];
    let x = tx * TS + 8, y = (ty * TS + 8) * FP, vy = 0, rolled = 0, landedOnce = false, col = tx;
    for (let i = 0; i < 400; i++) {
      out.push(x, pxOf(y));
      if (landedOnce) {
        x--;
        const nc = x >> 4;
        if (nc !== col) {
          col = nc;
          if (blocked(col - 1, pxOf(y) >> 4) || blocked(col - 2, pxOf(y) >> 4)) break;
        }
        if (kind((x - 7) >> 4, pxOf(y) >> 4) === SOLID) break;
      }
      vy = Math.min(vy + 36, 1100);
      const ob = pxOf(y) + 8, nb = pxOf(y + vy) + 8;
      let land = -1;
      for (let r = Math.ceil(ob / TS); r * TS <= nb; r++) {
        if (kind(x >> 4, r) !== AIR) { land = r; break; }
      }
      if (land >= 0) {
        y = (land * TS - 8) * FP;
        vy = 0;
        if (!landedOnce) {
          landedOnce = true;
          if (blocked(col, land - 1) || blocked(col - 1, land - 1) || blocked(col - 2, land - 1)) break;
        }
        if (++rolled >= DRUM_ROLL) break;
      } else {
        y += vy;
        if (pxOf(y) > h * TS + 16) break;
      }
    }
    return out;
  };

  /** A juggling pin lobbed left by a seal: one long arc down, then a couple of bounces. */
  const pinPath = (tx: number, ty: number): number[] => {
    const out: number[] = [];
    let x = (tx * TS + 4) * FP, y = (ty * TS + 6) * FP, vy = -PIN_UP, bounces = 0;
    for (let i = 0; i < 400; i++) {
      out.push(pxOf(x), pxOf(y));
      vy = Math.min(vy + PIN_G, 1400);
      x -= PIN_VX;
      const cx = pxOf(x) >> 4;
      if (cx < 0 || kind(cx, pxOf(y) >> 4) === SOLID) break;
      const ob = pxOf(y) + 5, nb = pxOf(y + vy) + 5;
      let land = -1;
      if (vy > 0) {
        for (let r = Math.ceil(ob / TS); r * TS <= nb; r++) {
          if (kind(cx, r) !== AIR) { land = r; break; }
        }
      }
      if (land >= 0) {
        y = (land * TS - 5) * FP;
        if (bounces >= PIN_BOUNCES) break;
        let stop = false;
        for (let d = 0; d <= 3; d++) if (blocked(cx - d, land - 1)) stop = true;
        if (stop) break;
        bounces++;
        vy = -PIN_BOUNCE;
      } else {
        y += vy;
        if (pxOf(y) > h * TS + 16) break;
      }
    }
    return out;
  };

  /** A beach ball bouncing on the spot. */
  const ballPath = (tx: number, ty: number): number[] => {
    const out: number[] = [];
    const rest = ((ty + 1) * TS - 8) * FP;
    let y = rest, vy = -BALL_V;
    do {
      out.push(tx * TS + 8, pxOf(y));
      vy += BALL_G;
      y += vy;
    } while (y < rest && out.length < 400);
    return out;
  };

  let start = false, finish = false;
  const picks: { x: number; y: number }[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = at(x, y);
      if (ch === '.' || ch === '#') continue;
      const floorY = (y + 1) * TS;
      if (ch === 'S' && !start) {
        start = true;
        c.sx = x * TS + 3;
        c.sy = floorY - STAND;
      } else if (ch === 'F' && !finish) {
        finish = true;
        c.fx = x;
        c.fy = y;
      } else if (ch === '*' || ch === 'H') {
        picks.push({ x, y });
      } else if (ch === 'O') {
        const cx = x * TS + 8;
        addRect({ x: cx - 2, y: floorY - 12, w: 4, h: 12, bar: 0 });
        addRect({ x: cx - 2, y: floorY - 64, w: 4, h: 6, bar: 0 });
        c.hoops.push({ x, y });
        c.zones.push({ x0: cx - 10, x1: cx + 10, k: Z_HOOP, pts: ZONE_PTS[Z_HOOP] });
      } else if (ch === 'T') {
        // The bar hangs at the bottom of its tile; its ropes fill the two tiles above.
        addRect({ x: x * TS, y: floorY - 3 * TS, w: TS, h: 3 * TS, bar: 1 });
        if (at(x - 1, y) !== 'T') {
          let x1 = x;
          while (at(x1 + 1, y) === 'T') x1++;
          c.zones.push({ x0: x * TS, x1: x1 * TS + TS, k: Z_BAR, pts: ZONE_PTS[Z_BAR] });
        }
      } else if (ch === 'C') {
        const cn: Cannon = { x: x * TS + 3, y: y * TS - BLAST_H, ph: (CAN_PER - ((x * 40) % CAN_PER)) % CAN_PER, tx: x };
        c.cans[x].push(cn);
        if (at(x - 1, y) !== 'C') {
          let x1 = x;
          while (at(x1 + 1, y) === 'C') x1++;
          c.zones.push({ x0: x * TS, x1: x1 * TS + TS, k: Z_CANNON, pts: ZONE_PTS[Z_CANNON] });
        }
      } else if (ch === 'D') {
        addEmitter(K_DRUM, DRUM_PER, (x * 53) % DRUM_PER, drumPath(x, y), 6, 6, Z_DRUM);
      } else if (ch === 'J') {
        addEmitter(K_PIN, PIN_PER, (x * 31) % PIN_PER, pinPath(x, y), 3, 4, Z_SEAL);
      } else if (ch === 'B') {
        const pts = ballPath(x, y);
        const n = pts.length >> 1;
        addEmitter(K_BALL, n, (x * 17) % n, pts, 6, 6, -1);
        c.zones.push({ x0: x * TS, x1: x * TS + TS, k: Z_BALL, pts: ZONE_PTS[Z_BALL] });
      }
    }
  }
  if (!start) c.sy = drop(1, 0) * TS - STAND;
  if (!finish) c.fy = drop(c.fx, 0) - 1;

  // Stars and hearts are numbered left to right so each rider can tick them off in a bit set.
  picks.sort((a, b) => a.x - b.x || a.y - b.y);
  c.picks = picks.length;
  picks.forEach((p, i) => (c.pickAt[p.y * w + p.x] = i));

  // Pits: runs of columns with nothing solid in them. A rope across makes it a wire act.
  const isPit = (cx: number): boolean => {
    for (let y = 0; y < h; y++) if (kinds[y * w + cx] === SOLID) return false;
    return true;
  };
  for (let x = 0; x < w; x++) {
    if (!isPit(x)) continue;
    let x1 = x, wire = false;
    while (x1 + 1 < w && isPit(x1 + 1)) x1++;
    for (let cx = x; cx <= x1; cx++) for (let y = 0; y < h; y++) if (kinds[y * w + cx] === LEDGE) wire = true;
    const k = wire ? Z_WIRE : Z_PIT;
    c.zones.push({ x0: x * TS, x1: x1 * TS + TS, k, pts: ZONE_PTS[k] });
    x = x1;
  }

  c.zones.sort((a, b) => a.x1 - b.x1 || a.x0 - b.x0);
  for (const z of c.zones) {
    for (let tx = Math.max(0, (z.x0 - TS) >> 4); tx <= Math.min(w - 1, (z.x1 + TS) >> 4); tx++) c.calm[tx] = 0;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (at(x, y) === '^') for (let tx = Math.max(0, x - 1); tx <= Math.min(w - 1, x + 1); tx++) c.calm[tx] = 0;
    }
  }
  return c;
}

// ---------------------------------------------------------------- validation

function validate(lv: LevelData): string[] {
  const rows = lv.tiles;
  const w = lv.w, h = lv.h;
  if (!Array.isArray(rows) || rows.length !== h || h < 6 || rows.some((r) => typeof r !== 'string' || r.length !== w)) {
    return ['Level rows are malformed'];
  }
  const errs: string[] = [];
  const say = (msg: string) => {
    if (errs.length < 8 && !errs.includes(msg)) errs.push(msg);
  };
  const at = (x: number, y: number): string => (x < 0 || y < 0 || x >= w || y >= h ? '.' : rows[y][x]);
  const solid = (x: number, y: number): boolean => x < 0 || x >= w || (y >= 0 && y < h && (rows[y][x] === '#' || rows[y][x] === 'C'));
  const support = (x: number, y: number): boolean => solid(x, y) || at(x, y) === '=';
  const plain = (x: number, y: number): boolean => '.*H'.includes(at(x, y));

  const ss = findTiles(lv, 'S');
  const fs = findTiles(lv, 'F');
  if (ss.length !== 1) say('Place exactly one start');
  if (fs.length !== 1) say('Place exactly one finish podium');
  if (errs.length) return errs;
  const st = ss[0], fin = fs[0];
  if (at(st.x, st.y + 1) !== '#') say('The start must stand on the ring floor');
  if (at(fin.x, fin.y + 1) !== '#') say('The finish podium must stand on the ring floor');
  if (fin.x < st.x + 8) say('The finish podium must be at least 8 tiles to the right of the start');

  // Each stunt has to be set up so the acrobat can actually perform it.
  let picks = 0;
  const stunt = new Array<string>(w).fill('');
  const throwers: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      const col = `Column ${x + 1}`;
      if (ch === '*' || ch === 'H') picks++;
      if ('OTB^C'.includes(ch)) stunt[x] = stunt[x] === '' || stunt[x] === ch ? ch : 'X';
      if (ch === '^') {
        if (at(x, y + 1) !== '#') say(`${col}: a springboard must sit on the ring floor`);
      } else if (ch === 'O') {
        if (at(x, y + 1) !== '#') say(`${col}: a hoop must stand on the ring floor`);
        for (let r = y - 3; r < y; r++) if (!plain(x, r)) say(`${col}: a hoop needs three clear tiles above it`);
        for (const dx of [-2, -1, 1, 2]) {
          if (!plain(x + dx, y) || !solid(x + dx, y + 1)) say(`${col}: a hoop needs two tiles of flat floor on each side`);
        }
      } else if (ch === 'B') {
        if (at(x, y + 1) !== '#') say(`${col}: a bouncing ball must sit on the ring floor`);
        for (let r = y - 3; r < y; r++) if (!plain(x, r)) say(`${col}: a bouncing ball needs three clear tiles above it`);
      } else if (ch === 'T') {
        if (!plain(x, y + 1) || !support(x, y + 2)) say(`${col}: a trapeze bar must hang exactly two tiles above the floor`);
        if (at(x - 1, y) !== 'T') {
          let x1 = x;
          while (at(x1 + 1, y) === 'T') x1++;
          if (x1 - x > 1) say(`${col}: at most two trapeze bars side by side`);
          for (const cx of [x - 2, x - 1, x1 + 1, x1 + 2]) {
            if (!plain(cx, y) || !plain(cx, y + 1) || !support(cx, y + 2)) say(`${col}: leave two tiles of flat floor before and after a trapeze bar`);
          }
        }
      } else if (ch === 'C') {
        for (let r = y - 4; r < y; r++) if (solid(x, r) || (r === y - 1 && !plain(x, r))) say(`${col}: a cannon needs open air above it`);
        if (!solid(x - 1, y) || !solid(x + 1, y)) say(`${col}: a cannon must be set into flat floor`);
        if (at(x - 1, y) === 'C' && at(x - 2, y) === 'C') say(`${col}: at most two cannons side by side`);
      } else if (ch === 'D' || ch === 'J') {
        throwers.push(x);
        const what = ch === 'D' ? 'a drum chute' : 'a juggling seal';
        for (let r = y + 1; r <= y + 3; r++) if (r >= h || !plain(x, r)) say(`${col}: ${what} must hang at least three tiles above the floor`);
        const reach = ch === 'D' ? 2 : 4;
        for (let dx = 0; dx <= reach; dx++) {
          for (let r = y + 1; r < h; r++) {
            if (BLOCKERS.includes(at(x - dx, r))) say(`${col}: keep the ${reach} tiles left of ${what} free of other stunts`);
          }
        }
      }
    }
  }
  if (picks > 120) say('Too many stars and hearts (at most 120)');
  if (throwers.length > 40) say('Too many drum chutes and seals (at most 40)');
  throwers.sort((a, b) => a - b);
  for (let i = 1; i < throwers.length; i++) {
    if (throwers[i] - throwers[i - 1] < 4) say(`Column ${throwers[i] + 1}: drum chutes and seals need at least three tiles between them`);
  }

  // Breathing room between stunts on the floor.
  let prevEnd = -10, prevKind = '';
  for (let x = 0; x < w; x++) {
    const k = stunt[x];
    if (k === '') continue;
    if (k === 'X') say(`Column ${x + 1}: two different stunts share this column`);
    let x1 = x;
    while ((k === 'T' || k === 'C') && stunt[x1 + 1] === k) x1++;
    const gap = x - prevEnd - 1;
    const cannonPair = k === 'C' && prevKind === 'C' && gap === 1;
    if (prevKind !== '' && gap < 2 && !cannonPair) say(`Leave two clear tiles between the stunts at columns ${prevEnd + 1} and ${x + 1}`);
    prevEnd = x1;
    prevKind = k;
    x = x1;
  }
  for (let x = st.x; x <= st.x + 3; x++) if (x < w && stunt[x] !== '') say('Keep the first three tiles after the start clear of stunts');
  if (throwers.some((x) => x >= st.x - 1 && x <= st.x + 4)) say('Keep drum chutes and seals away from the start');
  if (errs.length) return errs;

  // Can a cautious acrobat get from the start to the podium? Jumps are judged
  // well inside what the rider can really do.
  const stand = (x: number, y: number): boolean => x >= 0 && x < w && y >= 0 && y < h - 1 && !solid(x, y) && !solid(x, y - 1) && support(x, y + 1);
  const clearPath = (x: number, y: number, nx: number, ny: number, head: number): boolean => {
    const dir = nx > x ? 1 : -1;
    const top = Math.max(0, Math.min(y, ny) - head);
    const low = Math.max(y, ny);
    for (let cx = x; ; cx += dir) {
      const bottom = cx === x ? y : cx === nx ? ny : low;
      for (let r = top; r <= bottom; r++) if (solid(cx, r)) return false;
      if (cx === nx) break;
    }
    return true;
  };
  const seen = new Uint8Array(w * h);
  const queue: number[] = [st.y * w + st.x];
  seen[queue[0]] = 1;
  let far = st.x;
  const visit = (x: number, y: number) => {
    const i = y * w + x;
    if (seen[i]) return;
    seen[i] = 1;
    queue.push(i);
    if (x > far) far = x;
  };
  while (queue.length) {
    const i = queue.pop()!;
    const x = i % w, y = (i - x) / w;
    const spring = rows[y][x] === '^';
    for (const dir of [1, -1]) {
      if (stand(x + dir, y)) visit(x + dir, y);
      for (let dx = 1; dx <= 5; dx++) {
        const nx = x + dir * dx;
        if (nx < 0 || nx >= w) break;
        for (let ny = 0; ny < h - 1; ny++) {
          if (seen[ny * w + nx] || !stand(nx, ny)) continue;
          const up = y - ny;
          if (spring && up <= 5 && clearPath(x, y, nx, ny, 8)) {
            visit(nx, ny);
            continue;
          }
          if (up > 2) continue;
          const reach = up === 2 ? 2 : up === 1 ? 3 : up <= -3 ? 5 : 4;
          if (dx <= reach && clearPath(x, y, nx, ny, 3)) visit(nx, ny);
        }
      }
    }
  }
  if (!seen[fin.y * w + fin.x]) {
    say(`The acrobat cannot reach the podium: the way is too wide or too high to jump near column ${Math.min(w, far + 2)}`);
  }
  return errs;
}

function generate(seed: number, difficulty = 2): LevelData {
  const d = clamp(Math.round(difficulty) || 2, 1, 5);
  const r = { rng: (seed | 0) ^ Math.imul(d, 0x9e3779b1) };
  const name = `Tour Stop ${(seed >>> 0) % 1000}`;
  const pool = Object.values(CHUNKS).filter((ch) => ch.tier <= d && ch.tier >= d - 2);
  const target = 150 + d * 18;
  for (let attempt = 0; attempt < 30; attempt++) {
    const parts: string[][] = [P_START];
    let width = P_START[0].length + P_FINISH[0].length + 3;
    let last = '';
    for (;;) {
      // Breathing room shrinks as the show gets harder.
      const gap = 2 + rndInt(r, d <= 2 ? 4 : 3) + (d === 1 ? 1 : 0);
      let ch = pick(r, pool);
      if (ch.id === last) ch = pick(r, pool);
      if (width + gap + ch.rows[0].length > target) break;
      parts.push(flat(gap), ch.rows);
      width += gap + ch.rows[0].length;
      last = ch.id;
    }
    parts.push(flat(3), P_FINISH);
    const lv = level(ID, name, assemble(parts), { difficulty: d });
    if (validate(lv).length === 0) return lv;
  }
  return { ...LEVELS[d - 1], name };
}

// ---------------------------------------------------------------- rules

function init(o: { level: LevelData; players: number; seed: number }): S {
  const lv = o.level;
  const c = course(lv);
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    name: lv.name,
    run: [],
    scores: new Array(o.players).fill(0),
    off: 0,
    limit: 0,
    first: 0,
    placed: 0,
    over: 0,
    overT: 0,
  };
  s.off = rndInt(s, 960);
  const secs = clamp(Math.round(Number(lv.props?.time) || 45 + c.w / 2), 30, 300);
  s.limit = START_T + secs * 60;
  for (let i = 0; i < o.players; i++) {
    s.run.push({
      x: c.sx * FP, y: c.sy * FP, vx: 0, vy: 0, w: BW, h: STAND, ground: true,
      duck: 0, hold: 0, spr: 0, coy: 0, buf: 0, pin: 0, stun: 0, inv: 0,
      hearts: HEARTS, sx: c.sx * FP, sy: c.sy * FP, far: c.sx, still: 0,
      combo: 0, zone: 0, spoil: 0, stars: 0,
      got: new Array(Math.max(1, Math.ceil(c.picks / 32))).fill(0),
      done: 0, doneT: 0, pop: 0, popK: 0, popT: 0,
    });
  }
  return s;
}

const toward0 = (v: number, by: number): number => (v > by ? v - by : v < -by ? v + by : 0);

/** Could the rider sit up straight here without bumping a trapeze bar or a ceiling? */
function canStand(c: Course, p: Runner): boolean {
  const bx = pxOf(p.x), top = pxOf(p.y) + p.h - STAND;
  const tx0 = bx >> 4, tx1 = (bx + BW - 1) >> 4;
  const ty0 = Math.floor(top / TS), ty1 = Math.floor((pxOf(p.y) - 1) / TS);
  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) if (c.kind(tx, ty) === SOLID) return false;
    if (tx < 0 || tx >= c.w) continue;
    const rects = c.rects[tx];
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (r.bar && overlap(bx + 1, top + 1, BW - 2, STAND - 2, r.x, r.y, r.w, r.h)) return false;
    }
  }
  return true;
}

/** Which hazard caused the latest bump, fall or wall stop (scratch value for the bot's look-ahead). */
let mishap = 0;

/** Is the rider touching a rim, a bar, a blast or anything flying at clock `tt`? */
function hurt(c: Course, p: Runner, tt: number): boolean {
  const bx = pxOf(p.x) + 1, by = pxOf(p.y) + 1, bw = BW - 2, bh = p.h - 2;
  const tx0 = Math.max(0, bx >> 4), tx1 = Math.min(c.w - 1, (bx + bw - 1) >> 4);
  for (let tx = tx0; tx <= tx1; tx++) {
    const rects = c.rects[tx];
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (overlap(bx, by, bw, bh, r.x, r.y, r.w, r.h)) {
        mishap = 1 + (r.x >> 4);
        return true;
      }
    }
    const cans = c.cans[tx];
    for (let i = 0; i < cans.length; i++) {
      const k = cans[i];
      if ((tt + k.ph) % CAN_PER < CAN_ON && overlap(bx, by, bw, bh, k.x, k.y, 10, BLAST_H)) {
        mishap = 1000 + k.tx;
        return true;
      }
    }
    const em = c.emits[tx];
    for (let i = 0; i < em.length; i++) {
      const e = em[i];
      for (let a = (tt + e.ph) % e.per; a < e.n; a += e.per) {
        if (overlap(bx, by, bw, bh, e.path[a * 2] - e.hw, e.path[a * 2 + 1] - e.hh, e.hw * 2, e.hh * 2)) {
          // The same projectile keeps its number for its whole flight.
          mishap = (e.id + 1) * 1000000 + (e.k === K_BALL ? 0 : tt - a);
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * One tick of one rider: controls, movement, springboards, bumps and falls.
 * Touches nothing but the rider, so the bot can run it on a copy to look ahead.
 */
function stepRunner(c: Course, p: Runner, input: number, tt: number): number {
  if (p.done > 0) return 0;
  let ev = 0;
  let inp = input;
  if (p.inv > 0) p.inv--;
  const stunned = p.stun > 0;
  if (stunned) p.stun--;
  if (stunned || p.done < 0) inp = 0;
  const jumpHeld = (inp & (BTN.A | BTN.UP)) !== 0;
  const press = jumpHeld && (p.pin & (BTN.A | BTN.UP)) === 0;
  p.pin = inp;
  const wasGround = p.ground;

  // Duck and slide. Under a bar the rider stays down until there is room to sit up.
  const want = p.ground && (inp & (BTN.B | BTN.DOWN)) !== 0;
  const duck = want || (p.duck === 1 && !canStand(c, p)) ? 1 : 0;
  if (duck !== p.duck) {
    p.duck = duck;
    p.y += (duck ? 1 : -1) * (STAND - DUCK) * FP;
    p.h = duck ? DUCK : STAND;
  }

  const right = (inp & BTN.RIGHT) !== 0;
  const left = !right && (inp & BTN.LEFT) !== 0;
  if (p.ground) {
    if (p.duck) {
      if (right) p.vx = p.vx > CRAWL ? Math.max(CRAWL, p.vx - SLIDE) : Math.min(CRAWL, p.vx + ACC);
      else if (left) p.vx = p.vx < -CRAWL ? Math.min(-CRAWL, p.vx + SLIDE) : Math.max(-CRAWL, p.vx - ACC);
      else p.vx = toward0(p.vx, SLIDE * 2);
    } else if (right) p.vx = Math.min(VMAX, p.vx + (p.vx < 0 ? BRAKE : ACC));
    else if (left) p.vx = Math.max(-VBACK, p.vx - (p.vx > 0 ? BRAKE : ACC));
    else p.vx = toward0(p.vx, FRIC);
  } else if (right) p.vx = Math.min(VMAX, p.vx + AIR_ACC);
  else if (left) p.vx = Math.max(-VBACK, p.vx - AIR_ACC);

  // Jump: a press is remembered for a moment, and the edge of a ledge is forgiving.
  if (press) p.buf = BUFFER;
  else if (p.buf > 0) p.buf--;
  if (p.ground) p.coy = COYOTE;
  else if (p.coy > 0) p.coy--;
  if (p.buf > 0 && p.coy > 0 && !p.duck && !stunned && p.done === 0) {
    p.vy = -JUMP_V;
    p.hold = 1;
    p.spr = 0;
    p.buf = 0;
    p.coy = 0;
    p.ground = false;
    ev |= EV_JUMP;
  }
  // Holding the button on the way up stretches the jump.
  const rising = p.hold === 1 && jumpHeld && p.vy < 0;
  if (!rising) p.hold = 0;
  p.vy = Math.min(p.vy + (p.spr ? G_SPRING : rising ? G_HOLD : G_FALL), VY_MAX);

  const res = moveBody(p, c.kind);
  if (res.hitX > 0) {
    ev |= EV_WALL;
    mishap = -1 - ((pxOf(p.x) + BW) >> 4);
  }
  if (p.ground) {
    p.spr = 0;
    if (!wasGround) ev |= EV_LAND;
    // Springboard under the wheel?
    const cx = pxOf(p.x) + (BW >> 1);
    const tx = cx >> 4;
    if (c.at(tx, (pxOf(p.y) + p.h - 1) >> 4) === '^' && Math.abs(cx - tx * TS - 8) <= 6) {
      p.vy = -SPRING_V;
      p.spr = 1;
      p.hold = 0;
      p.coy = 0;
      p.ground = false;
      ev |= EV_SPRING;
    }
  }

  if (p.inv === 0 && p.done === 0 && hurt(c, p, tt)) {
    ev |= EV_HIT;
    p.hearts--;
    p.stun = STUN_T;
    p.inv = INV_T;
    p.vx = -KNOCK;
    p.hold = 0;
    p.spr = 0;
    if (p.ground) {
      p.vy = -KNOCK_UP;
      p.ground = false;
    } else if (p.vy < 0) p.vy = 0;
  }

  if (pxOf(p.y) > c.h * TS + 16) {
    // Into the net: back to the last safe spot.
    ev |= EV_FALL;
    mishap = -1000 - (pxOf(p.x) >> 6);
    if (p.done === 0) p.hearts--;
    if (p.duck) {
      p.duck = 0;
      p.h = STAND;
    }
    p.x = p.sx;
    p.y = p.sy;
    p.vx = 0;
    p.vy = 0;
    p.hold = 0;
    p.spr = 0;
    p.ground = true;
    p.stun = 30;
    p.inv = INV_T;
  }
  if (p.done === 0 && p.hearts <= 0) {
    p.done = -1;
    ev |= EV_OUT;
  }

  const bx = pxOf(p.x);
  if (p.ground && !p.duck && p.stun === 0 && p.done === 0) {
    const tx = (bx + (BW >> 1)) >> 4;
    const ty = (pxOf(p.y) + p.h) >> 4;
    if (tx >= 0 && tx < c.w && c.calm[tx] && c.kind(tx, ty) === SOLID && c.kind(tx, ty - 1) !== SOLID && c.kind(tx, ty - 2) !== SOLID) {
      p.sx = (tx * TS + 3) * FP;
      p.sy = p.y;
    }
  }
  if (bx > p.far) {
    p.far = bx;
    p.still = 0;
  } else if (p.done === 0) p.still++;
  return ev;
}

const atPodium = (c: Course, p: Runner): boolean =>
  overlap(pxOf(p.x), pxOf(p.y), BW, p.h, c.fx * TS + 2, (c.fy - 2) * TS, 14, 3 * TS);

/** Riders doing the same thing in the same instant make one sound. What a rider feels is raised beside it, for that rider alone. */
function sound(s: S, name: string): void {
  if (!s.sfx.includes(name)) s.sfx.push(name);
}

function popup(p: Runner, k: number, pts: number): void {
  p.pop = pts;
  p.popK = k;
  p.popT = 50;
}

function step(s: S, inputs: number[], lv: LevelData): void {
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }
  if (s.t < START_T) {
    if (s.t === START_T - 1) sound(s, 'start');
    else if (s.t % 30 === 0) sound(s, 'tick');
    return;
  }
  const c = course(lv);
  const tt = s.t + s.off;

  for (let i = 0; i < s.run.length; i++) {
    const p = s.run[i];
    if (p.popT > 0) p.popT--;
    if (p.done > 0) continue;
    const ev = stepRunner(c, p, inputs[i] | 0, tt);
    if (ev & EV_JUMP) sound(s, 'jump');
    if (ev & EV_SPRING) {
      sound(s, 'bounce');
      feelFor(s, i, 'bounce');
    }
    if (ev & EV_LAND) sound(s, 'step');
    if (ev & (EV_HIT | EV_FALL)) {
      sound(s, ev & EV_FALL ? 'splash' : 'hurt');
      feelFor(s, i, 'hurt');
      p.combo = 0;
      popup(p, POP_OOPS, 0);
      // Every stunt the rider is in the middle of is spoiled.
      const edge = pxOf(ev & EV_FALL ? p.far * FP : p.x) + BW + 8;
      for (let z = p.zone; z < c.zones.length; z++) if (c.zones[z].x0 <= edge && z + 1 > p.spoil) p.spoil = z + 1;
    }
    if (ev & EV_OUT) {
      sound(s, 'lose');
      feelFor(s, i, 'die');
    }
    if (p.done !== 0) continue;

    // Stars and hearts
    const bx = pxOf(p.x), by = pxOf(p.y);
    const ty0 = Math.max(0, by >> 4), ty1 = Math.min(c.h - 1, (by + p.h - 1) >> 4);
    for (let tx = Math.max(0, bx >> 4); tx <= Math.min(c.w - 1, (bx + BW - 1) >> 4); tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        const k = c.pickAt[ty * c.w + tx];
        if (k < 0 || p.got[k >> 5] & (1 << (k & 31))) continue;
        if (!overlap(bx, by, BW, p.h, tx * TS + 3, ty * TS + 3, 10, 10)) continue;
        p.got[k >> 5] |= 1 << (k & 31);
        if (c.rows[ty][tx] === 'H') {
          p.hearts = Math.min(HEARTS, p.hearts + 1);
          sound(s, 'power');
          feelFor(s, i, 'power');
        } else {
          p.stars++;
          s.scores[i] += STAR_PTS;
          sound(s, 'coin');
        }
      }
    }

    // Clean stunts build the combo.
    while (p.zone < c.zones.length && bx > c.zones[p.zone].x1) {
      const z = c.zones[p.zone];
      if (p.zone >= p.spoil) {
        p.combo++;
        const pts = z.pts * Math.min(p.combo, MAX_MULT);
        s.scores[i] += pts;
        popup(p, z.k, pts);
        sound(s, 'blip');
      }
      p.zone++;
    }

    if (atPodium(c, p)) {
      p.done = ++s.placed;
      p.doneT = s.t;
      if (s.first === 0) s.first = s.t;
      const bonus = PLACE_PTS[p.done - 1] + p.hearts * 100 + Math.max(0, Math.floor((s.limit - s.t) / 60)) * 10;
      s.scores[i] += bonus;
      popup(p, POP_DONE, bonus);
      if (p.duck) {
        p.duck = 0;
        p.h = STAND;
      }
      p.x = (c.fx * TS + 3) * FP;
      p.y = (c.fy * TS - STAND) * FP;
      p.vx = 0;
      p.vy = 0;
      p.inv = 0;
      p.stun = 0;
      p.ground = true;
      sound(s, 'win');
    }
  }

  // The curtain falls when everyone is done, soon after the first finisher, or at the time limit.
  const end = s.first > 0 ? Math.min(s.limit, s.first + GRACE) : s.limit;
  if (s.t >= end || s.run.every((p) => p.done !== 0)) {
    s.over = 1;
    s.overT = END_T;
    sound(s, s.placed > 0 ? 'win' : 'lose');
  }
}

function winner(s: S): number {
  let best = -1, top = -1, tie = false;
  for (let i = 0; i < s.scores.length; i++) {
    if (s.scores[i] > top) {
      top = s.scores[i];
      best = i;
      tie = false;
    } else if (s.scores[i] === top) tie = true;
  }
  return tie ? -1 : best;
}

// ---------------------------------------------------------------- bot

const BOT_LOOK = 84;
/** Ticks back in the saddle that count as time enough to plan the next move. */
const BOT_SLACK = 14;
/** Cruising speeds, so a table of bots spreads out along the course. */
const BOT_CAPS = [304, 268, 288, 252];
/** One stunt in this many is fumbled (0: never), per bot personality. */
const BOT_SLIPS = [0, 24, 40, 16];
const R = BTN.RIGHT;
type Plan = [number, number];
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
const GROUND_PLANS: Plan[] = [
  ...[2, 5, 8, 11, 14, 18, 24, 34].map((n): Plan => [R | BTN.A, n]),
  ...[8, 14, 20, 28, 40].map((n): Plan => [R | BTN.B, n]),
];
const HOLD_PLANS: Plan[] = range(34).map((n): Plan => [R | BTN.A, n]);
const AIR_PLANS: Plan[] = [6, 12, 20, 30].map((n): Plan => [BTN.LEFT, n]);
const DUCK_PLANS: Plan[] = range(44).map((n): Plan => [R | BTN.B, n]);

/** Pseudo-move for a trial: brake to a halt and stand. */
const WAIT = -1;
/** How close (ticks) trouble must be before the bot stops short of it. */
const BOT_NEAR = 16;
/** How far ahead (ticks) a place to stand and wait must stay safe. */
const BOT_STAND = 48;

const cruise = (q: Runner, cap: number): number => (!q.ground || q.vx < cap ? R : 0);

function plansFor(q: Runner): Plan[] {
  if (!q.ground) return q.hold ? HOLD_PLANS.concat(AIR_PLANS) : AIR_PLANS;
  return q.duck ? DUCK_PLANS : GROUND_PLANS;
}

/** How far (sub-pixels) the latest plain look-ahead run got before its mishap. */
let reach = 0;

/**
 * Ride a copy of `p` forward: press `act` for `n` ticks, then just cruise.
 * Returns the tick of the first mishap (bump, fall, blocked by a wall), or -1.
 * With `known` set (the hazard a plain run meets first), a move counts as good
 * when it gets past that hazard: reaching some other wall is fine, and so is
 * meeting some other hazard a moment after the move is over, because that is
 * the next stunt, with time to plan for it.
 */
function trial(c: Course, p: Runner, tt: number, cap: number, act: number, n: number, ticks: number, known: number, trace?: Runner[]): number {
  const q = { ...p };
  let free = -1;
  if (known === 0) reach = 0;
  for (let k = 0; k < ticks; k++) {
    if (trace && k <= BOT_NEAR) trace.push({ ...q });
    if (free < 0 && k >= n && q.ground && !q.duck) free = k;
    const inp = k >= n ? cruise(q, cap) : act === WAIT ? (q.vx > 0 ? BTN.LEFT : 0) : act;
    const ev = stepRunner(c, q, inp, tt + k);
    if (known === 0 && ev & (EV_HIT | EV_FALL | EV_WALL)) reach = q.x;
    if (ev & (EV_HIT | EV_FALL)) return known !== 0 && mishap !== known && free >= 0 && k - free >= BOT_SLACK ? -1 : k;
    if (ev & EV_WALL && q.ground) return known !== 0 && mishap !== known && q.x > reach ? -1 : k;
    if (atPodium(c, q)) return -1;
  }
  return -1;
}

/** Small deterministic hash for giving each bot its own off moments. */
const mix = (a: number, b: number): number => (Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 7, 0x85ebca6b)) >>> 0;

function bot(s: S, slot: number, lv: LevelData): number {
  const p = s.run[slot];
  if (!p || p.done !== 0 || s.over || s.t < START_T || p.stun > 0) return 0;
  const c = course(lv);
  const tt = s.t + s.off;
  const who = (slot + s.off) & 3;
  const cap = BOT_CAPS[who];
  const go = cruise(p, cap);
  // Stuck for a long while: back up for a run-up, and eventually just barge through.
  if (p.still > 420) {
    const ph = p.still % 240;
    if (ph < 60) return BTN.LEFT;
    if (p.still > 1200) return R | (ph & 32 ? BTN.A : 0);
  }
  // Every performer but the ace loses focus at a stunt now and then and rides straight into it.
  const z = c.zones[p.zone];
  if (z && BOT_SLIPS[who] > 0 && p.spoil <= p.zone && pxOf(p.x) + BW > z.x0 - 20 && mix(p.zone, s.off + slot * 131) % BOT_SLIPS[who] === 0) return go;

  const trace: Runner[] = [];
  const crash = trial(c, p, tt, cap, 0, 0, BOT_LOOK, 0, trace);
  if (crash < 0 || crash > 60) return go;
  const known = mishap;
  // Trouble ahead: is there a move that gets through if made right now?
  // Failing that, remember whatever keeps the rider upright longest.
  let best = known < 0 && known > -1000 ? 0 : crash, bestAct = go;
  for (const [act, n] of plansFor(p)) {
    const r = trial(c, p, tt, cap, act, n, BOT_LOOK, known);
    if (r < 0) return act;
    if (r > best) {
      best = r;
      bestAct = act;
    }
  }
  if (crash > BOT_NEAR) return go;
  // Almost on it. Keep rolling if a move a few ticks from now still works.
  for (let d = 1; d < crash && d < trace.length; d++) {
    const q = trace[d];
    for (const [act, n] of plansFor(q)) if (trial(c, q, tt + d, cap, act, n, BOT_LOOK - d, known) < 0) return go;
  }
  // Otherwise stop short and wait for an opening, as long as this is a safe place to stand.
  const wait = p.vx > 0 ? BTN.LEFT : 0;
  const stand = trial(c, p, tt, cap, WAIT, BOT_STAND, BOT_STAND, 0);
  if (stand < 0) return wait;
  if (stand > best) {
    best = stand;
    bestAct = wait;
  }
  // Something is coming this way too: back off if that is safe, else take the least bad move.
  const back = trial(c, p, tt, cap, BTN.LEFT, BOT_STAND, BOT_STAND, 0);
  return back < 0 || back > best ? BTN.LEFT : bestAct;
}

// ---------------------------------------------------------------- drawing

const BOB = [0, -1, 0, 1];

function backdrop(g: Gfx, t: number, camX: number): void {
  g.clear('#191320');
  const bx = camX >> 1;
  // Striped tent wall
  g.rect(0, HY, VW, 112, '#2a1f3d');
  for (let x = -(bx % 64); x < VW; x += 64) g.rect(x, HY, 32, 112, '#33264a');
  const c0 = bx >> 4;
  const ox = -(bx & 15);
  for (let i = -1; i <= 16; i++) {
    const ci = c0 + i + 4;
    const x = ox + i * 16;
    g.spr(ci & 1 ? 'valB' : 'valA', x, HY);
    g.spr(ci & 1 ? 'buntB' : 'buntA', x, HY + 15);
    // Three rows of spectators; now and then someone jumps up to cheer.
    for (let r = 0; r < 3; r++) {
      const cheer = (ci * 7 + r * 5 + (t >> 4)) % 6 === 0;
      const tint = (ci * 3 + r) % 3;
      g.spr(cheer ? 'crowdB' : 'crowdA', x + (r & 1) * 8, HY + 112 + r * 16, tint ? { swap: `c${tint}` } : undefined);
    }
    g.spr('wall', x, HY + 160);
  }
  // Under the stage
  g.rect(0, HY + 192, VW, 32, '#100c17');
}

function drawRunner(g: Gfx, s: S, p: Runner, i: number, camX: number, isGhost: boolean): void {
  const x = pxOf(p.x) - 3 - camX;
  const yb = pxOf(p.y) + p.h + HY;
  if (x < -20 || x > VW + 4) return;
  if (p.done === 0 && p.inv > 0 && p.stun === 0 && s.t & 2) return;
  let spr = 'runA';
  let dy = 0;
  if (p.done > 0) {
    spr = 'jump';
    dy = (s.t >> 3) & 1;
  } else if (p.done < 0 || p.stun > 0) spr = 'oops';
  else if (p.duck) spr = 'duck';
  else if (!p.ground) spr = 'jump';
  else if ((pxOf(p.x) >> 2) & 1) spr = 'runB';
  const swap = i > 0 ? `p${i}` : undefined;
  g.spr(isGhost ? spr + 'G' : spr, x, yb - (spr === 'duck' ? 16 : 24) - dy, { swap });
  if (p.done <= 0 && (p.stun > 0 || p.done < 0)) g.spr('daze', x, yb - 30, { flipX: ((s.t >> 3) & 1) === 1 });
  if (isGhost) g.text(`P${i + 1}`, x + 8, yb - 34, PLAYER_COLORS[i], { align: 'center' });
  else if (p.done > 0) g.text(PLACE[p.done - 1], x + 8, yb - 36, '#fee761', { align: 'center' });
}

/**
 * The unicycle: a wheel that whirrs faster the faster Pip goes. Each rider hears only their own, the
 * others being ghosts. In the air and while stunned the wheel spins on with no foot on the pedals.
 */
function lasting(s: S, viewer: number): Lasting[] {
  if (s.over) return [];
  const out: Lasting[] = [{ k: 'tune', tune: 'circus', a: 1 }];
  const p = s.run[viewer];
  if (p && p.done === 0 && s.t >= START_T) out.push({ k: 'wheel', a: 1, v: Math.abs(p.vx) / VMAX, on: p.ground && p.stun === 0 });
  return out;
}

function draw(s: S, g: Gfx, viewer: number, lv: LevelData): void {
  const c = course(lv);
  const tt = s.t + s.off;
  // Spectators follow whoever is furthest along.
  let me = s.run[viewer];
  if (!me) for (const p of s.run) if (!me || p.x > me.x) me = p;
  const camX = me ? clamp(pxOf(me.x) + 5 - 88, 0, Math.max(0, c.w * TS - VW)) : 0;
  const own = s.run[viewer];
  backdrop(g, s.t, camX);

  const tx0 = Math.max(0, camX >> 4), tx1 = Math.min(c.w - 1, (camX + VW - 1) >> 4);
  for (let tx = tx0; tx <= tx1; tx++) {
    const sx = tx * TS - camX;
    for (let ty = 0; ty < c.h; ty++) {
      const ch = c.at(tx, ty);
      const sy = HY + ty * TS;
      if (ch === '.') {
        if (ty === c.h - 1 && c.kind(tx, ty - 1) !== SOLID) g.spr('net', sx, sy);
        continue;
      }
      if (ch === '#') g.spr(c.kind(tx, ty - 1) === SOLID ? 'dirt' : 'floor', sx, sy);
      else if (ch === 'C') g.spr('cannon', sx, sy);
      else if (ch === '=') {
        g.spr('rope', sx, sy);
        // A pole holds up each loose end of the rope.
        for (const side of [-1, 1]) {
          if (c.kind(tx + side, ty) !== AIR) continue;
          let r = ty + 1;
          while (r < c.h && c.kind(tx, r) !== SOLID) r++;
          g.rect(sx + (side < 0 ? 0 : 14), sy, 2, (r - ty) * TS, '#7a4a2a');
          g.rect(sx + (side < 0 ? -1 : 13), sy - 2, 4, 3, '#d9a066');
        }
      } else if (ch === 'S') g.spr('start', sx, sy);
      else if (ch === 'F') {
        g.spr('flag', sx, sy - 32);
        g.spr('podium', sx, sy);
      } else if (ch === '^') g.spr('spring', sx, sy);
      else if (ch === 'O') g.spr((tt >> 3) & 1 ? 'hoopBackB' : 'hoopBackA', sx, sy - 48);
      else if (ch === 'T' || ch === 'D' || ch === 'J') {
        g.spr(ch === 'T' ? 'bar' : ch === 'D' ? 'chute' : 'seal', sx, sy);
        for (let r = ty - 1; r >= 0 && c.at(tx, r) === '.'; r--) g.spr('ropeV', sx, HY + r * TS);
      } else if (ch === '*' || ch === 'H') {
        const k = c.pickAt[ty * c.w + tx];
        if (own && k >= 0 && own.got[k >> 5] & (1 << (k & 31))) continue;
        g.spr(ch === 'H' ? 'heart' : (tt + tx * 9) % 48 < 5 ? 'starB' : 'star', sx, sy + BOB[((s.t >> 3) + tx) & 3]);
      }
    }
  }

  for (let i = 0; i < s.run.length; i++) if (i !== viewer) drawRunner(g, s, s.run[i], i, camX, true);
  if (own) drawRunner(g, s, own, viewer, camX, false);

  // In front of the riders: near half of each hoop, cannon blasts, everything flying.
  for (const hp of c.hoops) {
    if (hp.x < tx0 - 1 || hp.x > tx1 + 1) continue;
    g.spr((tt >> 3) & 1 ? 'hoopFrontB' : 'hoopFrontA', hp.x * TS - camX, HY + hp.y * TS - 48);
  }
  for (let tx = tx0; tx <= tx1; tx++) {
    for (const k of c.cans[tx]) {
      const a = (tt + k.ph) % CAN_PER;
      const sx = tx * TS - camX;
      const base = HY + k.y + BLAST_H;
      if (a < CAN_ON) {
        const segs = a < 3 ? a + 1 : a >= CAN_ON - 3 ? CAN_ON - a : 4;
        for (let j = 1; j <= segs; j++) g.spr(j === segs ? 'burst' : (tt >> 1) & 1 ? 'blastB' : 'blastA', sx, base - j * TS);
      } else if (a >= CAN_WARN && (tt >> 2) & 1) g.spr('spark', sx, base - TS);
    }
  }
  for (const e of c.allEmits) {
    if (e.x1 < camX - 16 || e.x0 > camX + VW + 16) continue;
    for (let a = (tt + e.ph) % e.per; a < e.n + 8; a += e.per) {
      const j = Math.min(a, e.n - 1);
      const x = e.path[j * 2] - camX, y = e.path[j * 2 + 1] + HY;
      if (a >= e.n) {
        if (e.k !== K_BALL) g.spr('puff', x - 8, y - 8);
      } else if (e.k === K_DRUM) g.spr('drum', x - 8, y - 8, { rot: Math.floor(e.path[j * 2] / 12) & 3 });
      else if (e.k === K_PIN) g.spr('pin', x - 6, y - 6, { rot: (a >> 2) & 3 });
      else g.spr('ball', x - 8, y - 8, { rot: (tt >> 4) & 3 });
    }
  }

  if (own && own.popT > 0) {
    const x = clamp(pxOf(own.x) + 5 - camX, 40, VW - 40);
    const y = pxOf(own.y) + HY - 14 - ((50 - own.popT) >> 2);
    const label = own.pop > 0 ? `${ZONE_NAME[own.popK]} +${own.pop}` : ZONE_NAME[own.popK];
    g.text(label, x, y, own.popK === POP_OOPS ? '#ff6b6b' : '#fee761', { align: 'center' });
  }

  // HUD
  g.rect(0, 0, VW, HY + 1, '#100c17');
  for (let i = 0; i < s.run.length; i++) {
    const p = s.run[i];
    const x = 2 + i * 64;
    g.text(`P${i + 1} ${pad(s.scores[i], 5)}`, x, 1, PLAYER_COLORS[i]);
    if (p.done > 0) g.text(PLACE[p.done - 1], x, 9, '#fee761');
    else if (p.done < 0) g.text('OUT', x, 9, '#6b7890');
    else {
      g.text('♥'.repeat(p.hearts), x, 9, '#e43b44');
      if (p.combo > 1) g.text(`X${Math.min(p.combo, MAX_MULT)}`, x + 24, 9, '#ffffff');
      g.text(`★${p.stars}`, x + 60, 9, '#fee761', { align: 'right' });
    }
  }
  // Bottom strip: time left and everyone's progress toward the podium.
  const end = s.first > 0 ? Math.min(s.limit, s.first + GRACE) : s.limit;
  const secs = Math.max(0, Math.ceil((end - Math.max(s.t, START_T)) / 60));
  g.rect(0, 230, VW, 10, '#100c17');
  g.text(`${Math.floor(secs / 60)}:${pad(secs % 60, 2)}`, 3, 232, s.first > 0 || secs <= 15 ? '#ff6b6b' : '#aab4c4');
  g.rect(34, 235, 214, 1, '#55456e');
  g.rect(248, 231, 2, 8, '#fff1dc');
  g.rect(250, 231, 4, 4, '#e43b44');
  const span = Math.max(1, c.fx * TS - c.sx);
  for (let n = 0; n <= s.run.length; n++) {
    const i = n === s.run.length ? viewer : n;
    const p = s.run[i];
    if (!p || (n < s.run.length && i === viewer)) continue;
    const mx = 34 + clamp(Math.floor(((pxOf(p.x) - c.sx) * 212) / span), 0, 212);
    if (i === viewer) g.rect(mx - 2, 231, 5, 8, '#ffffff');
    g.rect(mx - 1, 232, 3, 6, PLAYER_COLORS[i]);
  }

  if (s.t < START_T + 40) {
    if (s.t < START_T) g.text(s.name, 128, 70, '#fff1dc', { align: 'center' });
    const word = s.t < 50 ? 'READY' : s.t < START_T ? 'SET' : 'GO!';
    g.text(word, 128, 86, s.t < START_T ? '#fee761' : '#63c74d', { align: 'center', scale: 2 });
  } else if (!s.over) {
    if (own && own.done < 0) g.text('OUT OF HEARTS', 128, 24, '#ff6b6b', { align: 'center' });
    else if (s.first > 0 && (s.t >> 4) & 1) g.text(`CURTAIN IN ${secs}`, 128, 24, '#ff6b6b', { align: 'center' });
  }

  if (s.over) {
    const order = s.run.map((_, i) => i).sort((a, b) => s.scores[b] - s.scores[a] || a - b);
    const hgt = 30 + order.length * 11;
    g.rect(38, 62, 180, hgt + 4, '#fee761');
    g.rect(40, 64, 176, hgt, '#100c17');
    g.text('CURTAIN CALL', 128, 70, '#fee761', { align: 'center', scale: 2 });
    order.forEach((i, n) => {
      const p = s.run[i];
      const note = p.done > 0 ? PLACE[p.done - 1] : p.done < 0 ? 'OUT' : '---';
      g.text(`${n + 1}. P${i + 1}  ${pad(s.scores[i], 5)}  ${note}`, 128, 90 + n * 11, PLAYER_COLORS[i], { align: 'center' });
    });
  }
}

/** The band in the ring: an oom-pah under a tune that runs up and down the chord. C major. */
const CIRCUS_TUNE: Tune = {
  bpm: 120,
  key: 'C D E F G A B',
  tracks: [
    {
      wave: 'pulse25', env: 'lead', vol: 0.08,
      notes: `
        E5 - G5 - C6 - G5 - E5 - G5 - C6 - - - |
        C6 - A5 - G5 - E5 - C5 - E5 - G5 - - - |
        D5 - G5 - B5 - G5 - D5 - G5 - B5 - - - |
        B5 - G5 - D5 - G5 - B4 - D5 - G5 - - - |
        F5 - A5 - C6 - A5 - F5 - A5 - C6 - D6 - |
        C6 - G5 - E5 - G5 - C6 - - - G5 - - - |
        F5 - D5 - B4 - D5 - G5 - B5 - D6 - B5 - |
        C6 - - - G5 - - - C5 - - - . . . .`,
    },
    {
      wave: 'square', env: 'pluck', vol: 0.03,
      set: { c: 'E4+G4+C5', g: 'D4+G4+B4', f: 'F4+A4+C5' },
      notes: riff('. . . . 1 - . . . . . . 1 - . .', 'c', 'c', 'g', 'g', 'f', 'c', 'g', 'c'),
    },
    {
      wave: 'bass', env: 'bass', vol: 0.16,
      notes: riff('1 - . . . . . . 2 - . . . . . .', 'C3 G2', 'C3 G2', 'G2 D3', 'G2 D3', 'F2 C3', 'C3 G2', 'G2 D3', 'C3 G2'),
    },
  ],
  drums: new Array(8).fill('k . . . s . . . k . . . s . h h').join(' | '),
  drumVol: 0.8,
};

export const bigtop: GameDef<S> = {
  id: ID,
  name: 'Big Top Dash',
  tagline: 'One wheel, three hearts, a roaring crowd.',
  genre: 'Circus stunt race',
  howTo: [
    'RIGHT pedal faster, LEFT brake or back up',
    'A jump: hold for height, tap for hoops',
    'B or DOWN duck and slide',
    'Clean stunts in a row multiply your score',
  ],
  buttons: { a: { does: 'JUMP', icon: 'btnA' }, b: { does: 'DUCK', icon: 'btnB' } },
  // Up jumps and down ducks, like A and B.
  ways: 'sides',
  minPlayers: 1,
  maxPlayers: 4,
  coop: false,
  view: { w: VW, h: 240 },
  palette: {
    k: '#16121d', w: '#fff1dc', W: '#ffffff', s: '#f6c09a', S: '#c98a62',
    p: PLAYER_COLORS[0], P: '#c8862a',
    r: '#e43b44', R: '#9a2436', o: '#f77622', y: '#fee761',
    g: '#63c74d', b: '#4f8fe6', B: '#2a4d9c', c: '#3ad6c6', h: '#ff77a8',
    t: '#e0b070', T: '#b9824a', n: '#7a4a2a', N: '#4a2c20',
    a: '#b8c2d0', A: '#727d94',
    d: '#1e1729', E: '#3a2a4a', u: '#55456e', e: '#7d6c94', V: '#4a3b66',
  },
  swaps: {
    p1: { p: PLAYER_COLORS[1], P: '#2e8b3d' },
    p2: { p: PLAYER_COLORS[2], P: '#2f6fd0' },
    p3: { p: PLAYER_COLORS[3], P: '#b0305c' },
    c1: { V: '#5a3550' },
    c2: { V: '#34506a' },
  },
  sprites: {
    btnA: buttonArt('jump', 'w'),
    btnB: buttonArt('duck', 'w'),
    runA: RUN_A,
    runB: RUN_B,
    jump: JUMP,
    duck: DUCK_SPR,
    oops: OOPS,
    runAG: ghost(RUN_A),
    runBG: ghost(RUN_B),
    jumpG: ghost(JUMP),
    duckG: ghost(DUCK_SPR),
    oopsG: ghost(OOPS),
    floor: FLOOR,
    dirt: DIRT,
    rope: ROPE,
    ropeV: ROPE_V,
    net: NET,
    start: START,
    podium: PODIUM,
    flag: FLAG,
    star: STAR,
    starB: mapRows(STAR, { y: 'W', o: 'y' }),
    heart: HEART,
    spring: SPRING,
    hoop: HOOP_ICON,
    hoopBackA: hoopBack(0),
    hoopBackB: hoopBack(4),
    hoopFrontA: hoopFront(0),
    hoopFrontB: hoopFront(4),
    bar: BAR,
    chute: CHUTE,
    drum: DRUM,
    seal: SEAL,
    pin: PIN,
    ball: BALL,
    cannon: CANNON,
    blastA: BLAST,
    blastB: BLAST_B,
    burst: BURST,
    spark: SPARK,
    puff: PUFF,
    daze: DAZE,
    valA: VAL,
    valB: mapRows(VAL, { r: 'w', R: 't' }),
    buntA: BUNT,
    buntB: mapRows(BUNT, { c: 'y', h: 'g' }),
    crowdA: CROWD_A,
    crowdB: CROWD_B,
    wall: WALL,
    icon: ICON,
  },
  icon: 'icon',
  tiles: [
    { ch: '.', name: 'Air', color: '#2a1f3d' },
    { ch: '#', name: 'Ring floor', sprite: 'floor', hint: 'Solid. Leave gaps for pits' },
    { ch: '=', name: 'Tightrope', sprite: 'rope', hint: 'Ride along it or hop up through it' },
    { ch: 'S', name: 'Start', sprite: 'start', hint: 'Exactly one, on the floor' },
    { ch: 'F', name: 'Finish podium', sprite: 'podium', hint: 'Exactly one, on the floor, right of the start' },
    { ch: '*', name: 'Star', sprite: 'star', hint: 'Points for whoever rides through it' },
    { ch: 'H', name: 'Heart', sprite: 'heart', hint: 'Gives back one heart' },
    { ch: '^', name: 'Springboard', sprite: 'spring', hint: 'On the floor. Launches the rider high and far' },
    { ch: 'O', name: 'Hoop', sprite: 'hoop', hint: 'On the floor. Hop through, mind the rim' },
    { ch: 'T', name: 'Trapeze bar', sprite: 'bar', hint: 'Two tiles above the floor. Duck under it' },
    { ch: 'D', name: 'Drum chute', sprite: 'chute', hint: 'Hang it high. Drops drums that roll left' },
    { ch: 'J', name: 'Juggling seal', sprite: 'seal', hint: 'Hang it high. Lobs bouncing pins to the left' },
    { ch: 'B', name: 'Bouncing ball', sprite: 'ball', hint: 'On the floor. Slip under while it is up' },
    { ch: 'C', name: 'Confetti cannon', sprite: 'cannon', hint: 'Part of the floor. Blasts upward on a timer' },
  ],
  levelSize: { w: 150, h: LH, minW: 60, maxW: 300 },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { circus: CIRCUS_TUNE },
  status: (s) => {
    const win = winner(s);
    return { over: s.over > 0 && s.overT <= 0, won: win >= 0, scores: s.scores, winner: win };
  },
  bot,
};
