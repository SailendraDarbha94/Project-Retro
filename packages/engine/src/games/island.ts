/**
 * Coconut Run — co-op side-scrolling island platformer.
 * Pip the castaway dashes across a chain of little islands, eating fruit to keep
 * going, lobbing coconuts at the wildlife and racing for the Golden Conch.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, clamp, feelFor, sfxFor, findTiles, level, overlap, pick, pressed, px, rndInt, shiftRows, tileRows } from '../core.ts';
import { pad } from '../font.ts';
import { AIR, FP, LEDGE, SOLID, moveBody, pxOf, type Body, type TileKind } from '../platform.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'island';
const TS = 16;
const VIEW_W = 256;
const HUD_H = 16;
/** Level height in tiles: 14 rows of 16px under a 16px HUD. */
const LH = 14;

// Hero physics, in sub-pixels (FP per pixel) per tick.
const HW = 10;
const HH = 14;
const MAXV = 400;
const ACC_G = 28;
const ACC_A = 20;
const FRIC_G = 36;
const FRIC_A = 6;
const GRAV = 52;
const MAXFALL = 1536;
const JUMP = 1280;
const JUMP_CUT = 384;
const SPRING = 1760;
const STOMP = 760;
const COYOTE = 6;

const EN_MAX = 2700; // 45 seconds of running without fruit
const EN_FRUIT = 420;
const LIVES = 3;
const DEAD_T = 70;
const INV_T = 120;

const NUT_CD = 20;
const NUT_MAX = 2;
const NUT_G = 24;

// Foe kinds: 0 crab (walker), 1 hopper, 2 flyer, 3 snapper.
const FOE_CH = 'chbp';
const FOE_W = [12, 12, 14, 10];
const FOE_H = [10, 12, 10, 11];
const FOE_HP = [1, 1, 1, 2];
const FOE_PTS = [100, 150, 200, 300];
const SNAP_PERIOD = 180;
const SNAP_OPEN = 100;

interface Hero {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 1 while standing. */
  g: number;
  /** Facing: 1 right, -1 left. */
  f: number;
  /** 1 while a jump can still be cut short by letting go of A. */
  j: number;
  /** Ticks left in which a jump still works after running off an edge. */
  coy: number;
  /** Buttons held on the previous tick. */
  pi: number;
  cd: number;
  inv: number;
  /** Counts down while knocked out; respawn (or out) at zero. */
  dead: number;
  lives: number;
  en: number;
  /** Tile index of the last checkpoint touched, or -1 for the start. */
  ck: number;
}

interface Foe { i: number; k: number; x: number; y: number; vx: number; vy: number; d: number; a: number; m: number; hp: number }
interface Nut { x: number; y: number; vx: number; vy: number; o: number; t: number }
interface Fx { x: number; y: number; k: number; t: number }

interface S extends BaseState {
  pl: Hero[];
  en: Foe[];
  nuts: Nut[];
  fx: Fx[];
  /** Tile indices (y * w + x) of fruit already eaten. */
  got: number[];
  /** Tile indices of foe markers that are gone for good. */
  gone: number[];
  /** Start and goal tiles. */
  sx: number;
  sy: number;
  gx: number;
  scores: number[];
  over: number; // 0 playing, 1 lost, 2 won
  overT: number;
}

// ---------------------------------------------------------------- art

const HERO_IDLE = px(`
  ................
  .....PPPPP......
  ...PPpxxxpPP....
  ..PppxxxxxppP...
  .PppppppppppPP..
  ..kPPPPPPPPPk...
  ...khsssssSk....
  ...khskssksk....
  ...kssssssSk....
  ....kksssSk.....
  ...kggggggGk....
  ..ksgglgggGsk...
  ..kkgggggGGkk...
  ...kGGGkGGGk....
  ...kssk.kSSk....
  ...kkkk.kkkk....
`);

const HERO_RUN1 = [...HERO_IDLE.slice(0, 13), ...px(`
  ...kGGGGGGGk....
  ..kssk...kSSk...
  ..kkk.....kkk...
`)];

const HERO_RUN2 = [...HERO_IDLE.slice(0, 13), ...px(`
  ...kGGGGGGGk....
  ....kssSSk......
  ....kkkkkk......
`)];

const HERO_JUMP = [...HERO_IDLE.slice(0, 7), ...px(`
  .s.khskssksk.s..
  .sk.kssssSk.ks..
  ..kkkksssSkkk...
  ...kggggggGk....
  ...kgglgggGk....
  ...kgggggGGk....
  ..kGGGk.kGGGk...
  ..kssk...kSSk...
  ..kkk.....kkk...
`)];

const CRAB0 = px(`
  ................
  ................
  ................
  ................
  .rr.........rr..
  rRRr.......rRRr.
  rr.r.......r.rr.
  .r..rrrrrrr..r..
  .rrrrwkrwkrrrr..
  ..rrrrrrrrrrr...
  ..rRrrrrrrrRr...
  ..rRRrrrrrRRr...
  ...rRRRRRRRr....
  ..r.r.r.r.r.r...
  .r..r.r.r.r..r..
  ................
`);

const CRAB1 = [...CRAB0.slice(0, 13), ...px(`
  ...r.r.r.r.r....
  ..r.r.r.r.r.r...
  ................
`)];

const HOP0 = px(`
  ................
  ................
  ................
  ................
  .......l........
  ......lgl.......
  .......G........
  ....tttttttt....
  ...ttwkttwktt...
  ..tttttttttttt..
  ..tTtttttttTtt..
  ..tTTttttttTTt..
  ..ttTTTTTTTTtt..
  .tTt.tttttt.tTt.
  .TT...TTTT...TT.
  ................
`);

const HOP1 = px(`
  ................
  ................
  .......l........
  ......lgl.......
  .......G........
  ....tttttttt....
  ...ttwkttwktt...
  ..tttttttttttt..
  ..tTtttttttTtt..
  ..tTTttttttTTt..
  ..ttTTTTTTTTtt..
  ...tt.tttt.tt...
  ...tT......Tt...
  ...tT......Tt...
  ..TT........TT..
  ................
`);

const FLY0 = px(`
  ................
  ................
  .vv..........vv.
  .vVv........vVv.
  ..vVv......vVv..
  ..vVVv.vv.vVVv..
  ...vVVvvvvVVv...
  ....vvwkwkvv....
  ....vvvvvvvv....
  .....vVooVv.....
  ......vVVv......
  .......vv.......
  ................
  ................
  ................
  ................
`);

const FLY1 = px(`
  ................
  ................
  ................
  ................
  ................
  .......vv.......
  ....vvvvvvvv....
  ...vvvwkwkvvv...
  ..vVvvvvvvvvVv..
  .vVVvvVooVvvVVv.
  .vVv..vVVv..vVv.
  .vv....vv....vv.
  ................
  ................
  ................
  ................
`);

const SNAP0 = px(`
  ................
  ................
  ................
  ................
  ................
  .....mmmmmm.....
  ....mrrrrrrm....
  ...mrrwrrwrrm...
  ...mrrrrrrrrm...
  ...mkwkwkwkwm...
  ...mrrrrrrrrm...
  ....mRRRRRRm....
  .....GmmmmG.....
  ..gg..GggG..gg..
  .gGGg.GggG.gGGg.
  ..gggGGggGGggg..
`);

const SNAP1 = px(`
  ................
  ................
  ................
  ...mm......mm...
  ..mrrm....mrrm..
  ..mrrrm..mrrrm..
  ..mrwrrmmrrwrm..
  ..mrrrrrrrrrrm..
  ..mwkrrrrrrkwm..
  ..mkwkRRRRkwkm..
  ...mwkRRRRkwm...
  ...mrrRRRRrrm...
  ....mrrrrrrm....
  .....mmmmmm.....
  ......GggG......
  ......GggG......
  ......GggG......
  .....gGggG......
  ....ggGggG......
  ......GggGg.....
  ......GggGgg....
  ......GggG......
  ......GggG......
  ......GggG......
  .....gGggG......
  ....ggGggG......
  ......GggGg.....
  ......GggGgg....
  ......GggG......
  ..gg..GggG..gg..
  .gGGg.GggG.gGGg.
  ..gggGGggGGggg..
`);

const SAND = tileRows(
  px(`
    yyyyyyyy
    yyYyyyyy
    yyyyyyyy
    yyyyyYyy
    yyyyyyyy
    yYyyyyyy
    yyyyyyYy
    yyyyyyyy
  `),
  2,
  2,
);

const TOP = [
  ...px(`
    lglllgllllgllglg
    gggglggggggglggg
    gGgggggGggggggGg
    GgGgGGgggGgGGgGg
    yGyGyyGGyGGyyGyG
  `),
  ...SAND.slice(5),
];

const LEDGE_SPR = [
  ...px(`
    CCCCCCCCCCCCCCCC
    cooocooocooocooo
    cccCcccCcccCcccC
    CCCCCCCCCCCCCCCC
    .C....C..C....C.
  `),
  ...tileRows(['................'], 1, 11),
];

const WATER0 = px(`
  ................
  ................
  ................
  ................
  ..BB......BB....
  .BbbB....BbbB...
  BbbbbBBBBbbbbBBB
  bbbbbbbbbbbbbbbb
  bbbbBBbbbbbbBBbb
  bbbbbbbbbbbbbbbb
  bbnbbbbbbbnbbbbb
  bbbbbbbbbbbbbbbb
  bbbbbbnbbbbbbbnb
  bnbbbbbbbnbbbbbb
  bbbbbbbbbbbbbbbb
  nbbbnbbbnbbbnbbb
`);

const DEEP = tileRows(
  px(`
    bbbbbbbb
    bbnnbbbb
    bbbbbbbb
    bbbbbbnn
    bbbbbbbb
    nbbbbbbb
    bbbbnnbb
    bbbbbbbb
  `),
  2,
  2,
);

const THORN = px(`
  ................
  ................
  ................
  ................
  ................
  ................
  ....k......k....
  ...kRk....kRk...
  ...kRk.k..kRk.k.
  .k.kRkkRk.kRkkRk
  kRkkRrkRkkRRrkRk
  kRrRRrRRrRRrrRRk
  kRrrRrrRrrRrrrRk
  GkRrrrrrrrrrrRkG
  gGkkRRRRRRRRkkGg
  ggGGkkkkkkkkGGgg
`);

const DRUM = px(`
  .kkkkkkkkkkkkkk.
  kwmmmmmmmmmmmmmk
  kmmmmmmmmmmmmmrk
  krrrrrrrrrrrrrrk
  kkkkkkkkkkkkkkkk
  kcacccacccacccak
  kccacaccacaccack
  kcccaccccaccccak
  kCcccccccccccCCk
  kCcccccccccccCCk
  kCcccccccccccCCk
  kkCccccccccCCCkk
  YkCccccccccCCCkY
  YkCCcccccccCCCkY
  YkkCCCCCCCCCCkkY
  YYkkkkkkkkkkkkYY
`);

const FRUIT0 = px(`
  ................
  ................
  ........G.......
  .......Gg.gg....
  .......kGggg....
  .....ooook......
  ....oaaooook....
  ...oawaoooork...
  ...oaaoooorrk...
  ...oooooorrrk...
  ...ooooorrrrk...
  ....ooorrrrk....
  .....orrrrk.....
  ......kkkk......
  ................
  ................
`);

const FRUIT1 = px(`
  ................
  ................
  ...........C....
  ..........Ck....
  .........aak....
  ........aaAk....
  .......aaaAk....
  ..a...aaaaAk....
  ..aa.aaaaAAk....
  ..aaaaaaaAAk....
  ...aaaaaAAk.....
  ....AAAAAk......
  .....kkkk.......
  ................
  ................
  ................
`);

const FRUIT2 = px(`
  ................
  ................
  .......gg.......
  ......gGGg......
  .....mmGGmm.....
  ....mmmmmmmm....
  ...mmwmmmmmrm...
  ...mmmmmmmrrm...
  ...mmmmmmrrrm...
  ...mmmmmrrrrm...
  ....mmmrrrrm....
  .....mrrrrm.....
  ......mmmm......
  ................
  ................
  ................
`);

const TORCH_POLE = px(`
  ....CCCCCCCC....
  ....CccccccC....
  .....CccccC.....
  ......CccC......
  .......Cc.......
  .......Cc.......
  .......Cc.......
  .......Cc.......
  .......Cc.......
  .......Cc.......
  ......CCcC......
`);

const TORCH0 = [...tileRows(['................'], 1, 5), ...TORCH_POLE];

const TORCH1 = [
  ...px(`
    .......o........
    ......oao.......
    .....oaaao......
    .....oawao......
    ....roaaaor.....
  `),
  ...TORCH_POLE,
];

const CONCH = px(`
  ................
  .........aa.....
  .......aaaAa....
  ......aawaaAa...
  .....aawaaaAAa..
  ....aaaaaaAAAa..
  ...waaaaaAAaAa..
  ..waaaaaaAaaAa..
  ..wwaaaaAAaAA...
  ...wwaaAAAAA....
  ....mmwwAAA.....
  .....mm.........
  ...EeeeeeeeE....
  ..EeeeeeeeeeE...
  ..EEeeeeeeEEE...
  ..EEEEEEEEEEE...
`);

const NUT_SPR = px(`
  ..CCCC..
  .CccccC.
  CcwcccCC
  CccccCCC
  CccccCCC
  CCccCCCC
  .CCCCCC.
  ..CCCC..
`);

const PUFF0 = px(`
  ................
  ................
  ................
  ................
  ......ww........
  .....wwww.w.....
  ....wwwwwwww....
  ....wwwwwwww....
  .....wwwwww.....
  ....w.wwww......
  .......ww.......
  ................
  ................
  ................
  ................
  ................
`);

const PUFF1 = px(`
  ................
  ................
  ....w.....w.....
  ..w...ww........
  .....w..w...w...
  ...w........w...
  ..w..........w..
  ................
  ..w..........w..
  ...w........w...
  .....w..w.......
  ..w...ww....w...
  ....w.....w.....
  ................
  ................
  ................
`);

const SPLASH = px(`
  ................
  ................
  .......B........
  ...B...B...B....
  ....B..B..B.....
  ..B..B.B.B..B...
  ...B..BBB..B....
  ....BBBBBBB.....
  ...BBBBBBBBB....
  ................
  ................
  ................
  ................
  ................
  ................
  ................
`);

const SPARK = px(`
  ...a....
  ...a....
  ..awa...
  aawwwaa.
  ..awa...
  ...a....
  ...a....
  ........
`);

const CLOUD = px(`
  ................................
  ..........qqqqqq................
  ........qqqqqqqqqq....qqqq......
  ......qqqqqqqqqqqqq.qqqqqqqq....
  ....qqqqqqqqqqqqqqqqqqqqqqqqq...
  ..qqqqqqqqqqqqqqqqqqqqqqqqqqqq..
  .qqqqqqqqqqqqqqqqqqqqqqqqqqqqqq.
  .uqqqqqqqqqqqqqqqqqqqqqqqqqqqqu.
  ..uuqqqqqqqqqquuuqqqqqqqqqquuu..
  ....uuuuuuuuuu...uuuuuuuuuu.....
`);

const PALM = px(`
  ................
  ...iii....iii...
  ..iiiii..iiiii..
  .ii..iiiiii..ii.
  .i...iiIiii...i.
  ....iiiIIiii....
  ...iii.II.iii...
  ..ii...II...ii..
  ..i....II....i..
  .......II.......
  .......II.......
  ......II........
  ......II........
  ......II........
  .....II.........
  .....II.........
  .....II.........
  .....II.........
  ....III.........
  ....III.........
`);

const ROCK = tileRows(
  px(`
    dddddddd
    dDdddddd
    ddddYddd
    dddddddd
    dddddDDd
    dYdddddd
    dddddddd
    dddDdddd
  `),
  2,
  2,
);

/** Foreground palm: hand-drawn fronds on a ringed trunk that leans a little. */
const TREE = [
  ...px(`
    ........................
    ....GGGGG.....GGGGG.....
    ..GGgggggGG.GGgggggGG...
    .GggllllgggGggglllggGG..
    GgglGGGgggggggggGGGlggG.
    GgG....GGgggggGG....GgG.
    GG....GggGgggGggG....GG.
    G....GggG.GcG.GggG....G.
    ....GggG..ccC..GggG.....
    ...GggG...ccC...GggG....
    ...GgG....ccC....GgG....
    ...GG.....ccC.....GG....
  `),
  ...Array.from({ length: 36 }, (_, i) => {
    const o = i < 12 ? 10 : i < 24 ? 9 : 8;
    return '.'.repeat(o) + (i % 4 === 3 ? 'CCC' : 'ccC') + '.'.repeat(21 - o);
  }),
];

const TUFT = [
  ...tileRows(['................'], 1, 10),
  ...px(`
    .......m........
    ......mam.......
    .......m........
    ...g...G...g....
    ..gGg..G..gGg...
    .gGgGg.G.gGgGg..
  `),
];

const TUFT2 = [
  ...tileRows(['................'], 1, 14),
  ...px(`
    ..l..g....l..g..
    .lgl.gGg.lgl.gG.
  `),
];

const SUN = px(`
  .....aaaaaa.....
  ...aaaaaaaaaa...
  ..aaaaaaaaaaaa..
  .aaaawwwaaaaaaa.
  .aaawwaaaaaaaaa.
  aaaawaaaaaaaaaaa
  aaaaaaaaaaaaaaaa
  aaaaaaaaaaaaaaaa
  aaaaaaaaaaaaaaaa
  aaaaaaaaaaaaaaaa
  aaaaaaaaaaaaaaaA
  .aaaaaaaaaaaaAA.
  .aaaaaaaaaaaAAA.
  ..aaaaaaaaAAAA..
  ...aaaaAAAAAA...
  .....AAAAAA.....
`);

// ---------------------------------------------------------------- levels

interface Chunk { id: string; t: number; w: number; h: number; rows: string[] }

/** A pre-authored slice of level. Rows are bottom-aligned; the sky above is filled in. */
function chunk(id: string, t: number, src: string): Chunk {
  const rows = px(src);
  const w = rows[0].length;
  // Two more rows of whatever is at the bottom, so the action sits mid-screen.
  rows.push(rows[rows.length - 1], rows[rows.length - 1]);
  const sky: string[] = [];
  for (let i = rows.length; i < LH; i++) sky.push('.'.repeat(w));
  return { id, t, w, h: rows.length, rows: [...sky, ...rows] };
}

const START = chunk('start', 0, `
  ......
  ..S...
  ######
  ######
  ######
`);

const GOAL = chunk('goal', 0, `
  .....G..
  ....###.
  ########
  ########
  ########
`);

const CHECK = chunk('check', 0, `
  ..k..
  #####
  #####
  #####
`);

// Every chunk starts and ends on ground at the same height, so any order fits together.
const CHUNKS: Chunk[] = [
  chunk('stroll', 1, `
    ........
    ..f..f..
    ########
    ########
    ########
  `),
  chunk('hop2', 1, `
    ....f....
    .........
    ####..###
    ####~~###
    ####~~###
  `),
  chunk('hill', 1, `
    .....ff.....
    ....####....
    ..########..
    ############
    ############
    ############
  `),
  chunk('thorns1', 1, `
    ........
    ...ff...
    ...^^...
    ########
    ########
    ########
  `),
  chunk('crabwalk', 1, `
    ............
    ..f...c..f..
    ############
    ############
    ############
  `),
  chunk('stairs', 1, `
    ........ff....
    .......====...
    ...f..........
    ..====........
    ..............
    ##############
    ##############
    ##############
  `),
  chunk('hop3', 2, `
    ....ff....
    ..........
    ###...####
    ###~~~####
    ###~~~####
  `),
  chunk('bridge', 2, `
    ......ff......
    ..f..====..f..
    ..===....===..
    ##..........##
    ##~~~~~~~~~~##
    ##~~~~~~~~~~##
  `),
  chunk('drumwall', 2, `
    ......ff......
    ....######....
    ....######....
    ....######....
    ....######....
    ....######....
    ###o##########
    ##############
    ##############
  `),
  chunk('hopper', 2, `
    ............
    ..f..h...f..
    ############
    ############
    ############
  `),
  chunk('gapcrab', 2, `
    ....f......f....
    .......c........
    ###..######..###
    ###~~######~~###
    ###~~######~~###
  `),
  chunk('thornhill', 2, `
    ....fff.....
    ............
    ..##^^^##...
    ############
    ############
    ############
  `),
  chunk('highroad', 2, `
    ......ffffff........
    .....========.......
    ..f.................
    .===................
    ........c....h......
    ####################
    ####################
    ####################
  `),
  chunk('flyer', 3, `
    .....b......
    ............
    ............
    ............
    ..f.....f...
    ############
    ############
    ############
  `),
  chunk('snapper', 3, `
    ....f.....
    ..........
    ..........
    ....p.....
    ##########
    ##########
    ##########
  `),
  chunk('gauntlet', 3, `
    .......ff.........
    ..................
    ...c...^^....h....
    ##################
    ##################
    ##################
  `),
  chunk('islands', 3, `
    ....f...f....f....
    ..................
    ###...##..##...###
    ###~~~##~~##~~~###
    ###~~~##~~##~~~###
  `),
  chunk('drumgap', 3, `
    .....fff........
    ................
    ................
    ................
    ................
    ................
    ###o....########
    ####~~~~########
    ####~~~~########
  `),
  chunk('thorngap', 3, `
    .....f......
    ...^........
    ####..######
    ####~~######
    ####~~######
  `),
  chunk('pillars', 3, `
    ....f..f....f...
    .........##.....
    ###..##..##...##
    ###~~##~~##~~~##
    ###~~##~~##~~~##
  `),
];

const BY_ID: Record<string, Chunk> = { start: START, goal: GOAL, check: CHECK };
for (const c of CHUNKS) BY_ID[c.id] = c;

/** Where a chunk goes: `lift` rows above (or below) the usual ground line. */
interface Part { c: Chunk; lift: number }

/** Ground can sit this many rows above or below the usual line. */
const LIFT = 2;

function stitch(name: string, parts: Part[]): LevelData {
  const rows: string[] = new Array(LH).fill('');
  for (const { c, lift } of parts) {
    for (let y = 0; y < LH; y++) {
      // Shift the chunk; whatever is at its bottom (ground or sea) fills in underneath.
      const src = y + lift;
      rows[y] += src < 0 ? '.'.repeat(c.w) : c.rows[Math.min(LH - 1, src)];
    }
  }
  return level(ID, name, rows);
}

/** Largest lift a chunk can take without poking out of the top of the level. */
const maxLift = (c: Chunk): number => Math.min(LIFT, LH - c.h);

/** Build a level from chunk names; "up" and "down" step the ground two rows. */
function built(name: string, ids: string): LevelData {
  const parts: Part[] = [];
  let lift = 0;
  for (const id of ids.trim().split(/\s+/)) {
    if (id === 'up') lift = Math.min(LIFT, lift + 2);
    else if (id === 'down') lift = Math.max(-LIFT, lift - 2);
    else {
      const c = BY_ID[id];
      lift = Math.min(lift, maxLift(c));
      parts.push({ c, lift });
    }
  }
  return stitch(name, parts);
}

const LEVELS: LevelData[] = [
  built('Sandy Shallows', `
    start stroll hop2 up hill crabwalk check down stairs thorns1 hop2 down stroll crabwalk check
    up hill hop2 up thorns1 stairs down crabwalk stroll goal
  `),
  built('Driftwood Steps', `
    start stroll stairs up hop3 hopper check bridge down crabwalk thornhill check
    highroad down hop2 hill up hopper check up bridge gapcrab down goal
  `),
  built('Drum Canyon', `
    start hop2 drumwall down gapcrab hopper check drumgap up thornhill bridge check
    drumwall hop3 up highroad check down bridge drumgap down thorns1 goal
  `),
  built('Thornback Ridge', `
    start thorns1 snapper up gapcrab flyer check thorngap down gauntlet stairs snapper check
    down islands thornhill up flyer hop3 check up pillars gauntlet goal
  `),
  built('Stormcrest', `
    start islands up flyer pillars check down gauntlet drumgap down snapper thorngap check
    up bridge pillars drumwall check up islands gauntlet down snapper hop3 goal
  `),
];

/**
 * Horizontal pixels covered at full run speed before the feet sink back below
 * `rise` pixels above the take-off point (negative = a drop); -1 if a launch at
 * speed `v0` never clears that height with a little room to spare.
 */
function airReach(v0: number, rise: number): number {
  let y = 0;
  let vy = -v0;
  let top = 0;
  for (let t = 1; t < 400; t++) {
    vy = Math.min(vy + GRAV, MAXFALL);
    y -= vy;
    if (y > top) top = y;
    if (vy > 0 && y <= rise * FP) return top >= (rise + 4) * FP ? Math.floor(((t - 1) * MAXV) / FP) : -1;
  }
  return -1;
}

/** Widest gap the level checker will accept, whatever the drop. */
const MAXGAP = 5;
/** Highest step-up the tables cover (a drum bounce manages 6). */
const MAXRISE = 8;

/** Gap (in tiles) that can be cleared for each rise from -LH to MAXRISE rows; -1 = cannot climb that high. */
function gapTable(v0: number): number[] {
  const out: number[] = [];
  for (let r = -LH; r <= MAXRISE; r++) {
    const reach = airReach(v0, r * TS);
    // A full tile of slack for imperfect timing.
    out.push(reach < 0 ? -1 : Math.min(MAXGAP, Math.floor((reach - TS) / TS)));
  }
  return out;
}

const GAP_J = gapTable(JUMP);
const GAP_S = gapTable(SPRING);
const JUMP_GAP = GAP_J[LH];
const JUMP_RISE = GAP_J.lastIndexOf(-1) < 0 ? MAXRISE : GAP_J.findIndex((v, i) => i > LH && v < 0) - LH - 1;

function validate(lv: LevelData): string[] {
  const errs: string[] = [];
  const starts = findTiles(lv, 'S');
  const goals = findTiles(lv, 'G');
  if (starts.length !== 1) errs.push(starts.length ? 'Place only one start' : 'Place a start for the heroes');
  if (goals.length !== 1) errs.push(goals.length ? 'Place only one Golden Conch' : 'Place a Golden Conch as the goal');
  if (errs.length) return errs;
  const W = lv.w;
  const H = lv.h;
  const st = starts[0];
  const go = goals[0];
  // Beyond the sides is wall; above and below is open air.
  const ch = (x: number, y: number): string => (x < 0 || x >= W ? '#' : y < 0 || y >= H ? '.' : lv.tiles[y][x]);
  const solid = (x: number, y: number): boolean => {
    const c = ch(x, y);
    return c === '#' || c === 'o';
  };
  const stand = (x: number, y: number): boolean => {
    if (x < 0 || x >= W || y < 0 || y >= H - 1) return false;
    const c = ch(x, y);
    if (c === '#' || c === 'o' || c === '=' || c === '~' || c === '^') return false;
    const f = ch(x, y + 1);
    return f === '#' || f === 'o' || f === '=';
  };
  const under = st.y < H - 1 ? ch(st.x, st.y + 1) : '.';
  if (under !== '#' && under !== '=') return ['The start needs ground directly beneath it'];

  // The conch can be touched from its own tile or by jumping from up to two tiles below it.
  let goalCell = -1;
  for (let k = 0; k <= 2 && goalCell < 0; k++) {
    if (k > 0 && solid(go.x, go.y + k)) break;
    if (stand(go.x, go.y + k)) goalCell = (go.y + k) * W + go.x;
  }
  if (goalCell < 0) return ['The Golden Conch must be within reach of a place to stand (at most 2 tiles up)'];

  /** Can the hero get from standing in (x0,y0) to standing in (x1,y1) in one move? Deliberately cautious. */
  const canMove = (x0: number, y0: number, x1: number, y1: number, spring: boolean): boolean => {
    const tab = spring ? GAP_S : GAP_J;
    const rise = y0 - y1;
    if (rise > MAXRISE) return false;
    const dx = x1 - x0;
    const gap = Math.abs(dx) - 1;
    if (dx === 0) {
      // Straight up through a ledge.
      if (rise <= 0 || tab[rise + LH] < 0 || ch(x0, y1 + 1) !== '=') return false;
      for (let y = y1; y < y0; y++) if (solid(x0, y)) return false;
      return true;
    }
    if (gap > tab[rise + LH]) return false;
    if (gap === 0) {
      if (rise <= 0) {
        // Walk across, or step off and drop.
        for (let y = y0; y <= y1; y++) if (solid(x1, y)) return false;
        return true;
      }
      // Step up: needs head room to rise that far.
      for (let k = 1; k <= rise + 1; k++) if (solid(x0, y0 - k)) return false;
      return true;
    }
    // A real leap: needs open air above the take-off, over the gap and down onto the landing.
    const top = y0 - Math.max(rise + 1, spring ? rise + 2 : 4);
    const low = Math.max(y0, y1);
    for (let y = top; y < y0; y++) if (solid(x0, y)) return false;
    const sx = dx > 0 ? 1 : -1;
    for (let x = x0 + sx; x !== x1; x += sx) {
      for (let y = top; y <= low; y++) {
        const c = ch(x, y);
        if (c === '#' || c === 'o' || c === '=') return false;
        if ((c === '^' || c === '~') && y < low) return false;
      }
    }
    for (let y = top; y <= y1; y++) {
      const c = ch(x1, y);
      if (c === '#' || c === 'o' || (c === '=' && y < y1)) return false;
    }
    return true;
  };

  const seen = new Uint8Array(W * H);
  const q: number[] = [st.y * W + st.x];
  seen[q[0]] = 1;
  while (q.length) {
    const i = q.pop()!;
    const x0 = i % W;
    const y0 = (i - x0) / W;
    const spring = ch(x0, y0 + 1) === 'o';
    for (let x1 = Math.max(0, x0 - MAXGAP - 1); x1 <= Math.min(W - 1, x0 + MAXGAP + 1); x1++) {
      for (let y1 = Math.max(0, y0 - MAXRISE); y1 < H - 1; y1++) {
        const j = y1 * W + x1;
        if (seen[j] || !stand(x1, y1) || !canMove(x0, y0, x1, y1, spring)) continue;
        seen[j] = 1;
        q.push(j);
      }
    }
  }
  if (seen[goalCell]) return errs;

  // Explain where the route breaks: the furthest column reached on the way to the conch.
  const dir = go.x >= st.x ? 1 : -1;
  let fx = st.x;
  let fy = st.y;
  for (let i = 0; i < seen.length; i++) {
    if (!seen[i]) continue;
    const x = i % W;
    const y = (i - x) / W;
    if ((x - fx) * dir > 0 || (x === fx && y < fy)) {
      fx = x;
      fy = y;
    }
  }
  let ahead = -1;
  let aheadY = -1;
  for (let k = 1; k <= MAXGAP + 1 && ahead < 0; k++) {
    const x = fx + dir * k;
    for (let y = H - 2; y >= 0; y--) {
      if (!stand(x, y)) continue;
      // Prefer the foothold closest in height to where the hero stands.
      if (ahead < 0 || Math.abs(y - fy) < Math.abs(aheadY - fy)) {
        ahead = x;
        aheadY = y;
      }
    }
  }
  const gapCol = fx + dir + 1;
  if (ahead < 0 || Math.abs(ahead - fx) - 1 > JUMP_GAP) {
    errs.push(`The gap at column ${gapCol} is too wide to jump (the hero clears ${JUMP_GAP} tiles; a bounce drum reaches further)`);
  } else if (fy - aheadY > JUMP_RISE) {
    errs.push(`The step at column ${ahead + 1} is too high to climb (the hero jumps ${JUMP_RISE} tiles up; a bounce drum reaches 6)`);
  } else if (Math.abs(ahead - fx) > 1) {
    errs.push(`The gap at column ${gapCol} is too wide to jump at that height, or something blocks the leap`);
  } else {
    errs.push(`The way is blocked near column ${fx + 1}, so the Golden Conch cannot be reached`);
  }
  return errs;
}

function generate(seed: number, difficulty = 2): LevelData {
  const r = { rng: seed | 0 };
  const d = clamp(Math.round(difficulty) || 2, 1, 5);
  const name = `Isle ${(seed >>> 0) % 1000}`;
  const maxTier = d <= 1 ? 1 : d <= 3 ? 2 : 3;
  const minTier = d >= 5 ? 2 : 1;
  const pool = CHUNKS.filter((c) => c.t <= maxTier && c.t >= minTier);
  for (let attempt = 0; attempt < 30; attempt++) {
    const parts: Part[] = [{ c: START, lift: 0 }];
    let width = START.w;
    let lift = 0;
    let last = '';
    const n = 9 + d * 2;
    for (let i = 0; i < n; i++) {
      let c = pick(r, pool);
      // Avoid immediate repeats, and lean towards the harder chunks on harder settings.
      for (let k = 0; k < 3 && (c.id === last || (d >= 3 && c.t < maxTier && rndInt(r, 3) === 0)); k++) c = pick(r, pool);
      const cp = i > 0 && i % 4 === 0 ? CHECK.w : 0;
      if (width + cp + c.w + GOAL.w > 240) break;
      if (cp) parts.push({ c: CHECK, lift });
      // Now and then the ground steps up or down two rows.
      if (rndInt(r, 4) === 0) lift = clamp(lift + (rndInt(r, 2) ? 2 : -2), -LIFT, LIFT);
      lift = Math.min(lift, maxLift(c));
      parts.push({ c, lift });
      width += cp + c.w;
      last = c.id;
    }
    parts.push({ c: GOAL, lift });
    const lv = stitch(name, parts);
    if (validate(lv).length === 0) return lv;
  }
  return built(name, 'start stroll hop2 stroll hill stroll goal');
}

// ---------------------------------------------------------------- rules

function kindOf(lv: LevelData): TileKind {
  const { w, h, tiles } = lv;
  return (tx, ty) => {
    if (tx < 0 || tx >= w) return SOLID;
    if (ty < 0 || ty >= h) return AIR;
    const c = tiles[ty][tx];
    return c === '#' || c === 'o' ? SOLID : c === '=' ? LEDGE : AIR;
  };
}

function tileAt(lv: LevelData, tx: number, ty: number): string {
  return tx < 0 || ty < 0 || tx >= lv.w || ty >= lv.h ? '.' : lv.tiles[ty][tx];
}

/**
 * Move a hero one tick. Touches only the hero, so the bot can try moves on a copy.
 * Returns event bits: 1 jumped, 2 bounced off a drum.
 */
function physStep(p: Hero, inp: number, kind: TileKind, lv: LevelData): number {
  let ev = 0;
  const dir = (inp & BTN.RIGHT ? 1 : 0) - (inp & BTN.LEFT ? 1 : 0);
  if (dir !== 0) {
    let acc = p.g ? ACC_G : ACC_A;
    if (p.vx * dir < 0) acc *= 2; // skid to a stop faster than you speed up
    p.vx = clamp(p.vx + dir * acc, -MAXV, MAXV);
    p.f = dir;
  } else {
    const fr = p.g ? FRIC_G : FRIC_A;
    p.vx = p.vx > 0 ? Math.max(0, p.vx - fr) : Math.min(0, p.vx + fr);
  }
  if (pressed(inp, p.pi, BTN.A) && (p.g || p.coy > 0)) {
    p.vy = -JUMP;
    p.j = 1;
    p.coy = 0;
    ev |= 1;
  }
  if (p.j && p.vy < -JUMP_CUT && !(inp & BTN.A)) p.vy = -JUMP_CUT;
  if (p.vy >= 0) p.j = 0;
  p.vy = Math.min(p.vy + GRAV, MAXFALL);
  const b: Body = { x: p.x, y: p.y, vx: p.vx, vy: p.vy, w: HW, h: HH, ground: false };
  const r = moveBody(b, kind);
  p.x = b.x;
  p.y = b.y;
  p.vx = b.vx;
  p.vy = b.vy;
  if (b.ground) {
    const cx = Math.floor((p.x + (HW * FP) / 2) / (TS * FP));
    if (tileAt(lv, cx, r.tileY) === 'o') {
      p.vy = -SPRING;
      p.j = 0;
      p.g = 0;
      p.coy = 0;
      ev |= 2;
    } else {
      p.g = 1;
      p.coy = COYOTE;
    }
  } else {
    p.g = 0;
    if (p.coy > 0) p.coy--;
  }
  p.pi = inp;
  return ev;
}

/** What the hero is touching: 0 nothing, 1 water or the drop below the level, 2 thorns. */
function hazard(p: { x: number; y: number }, lv: LevelData): number {
  const x = pxOf(p.x);
  const y = pxOf(p.y);
  if (y >= lv.h * TS) return 1;
  const tx0 = x >> 4, tx1 = (x + HW - 1) >> 4, ty0 = y >> 4, ty1 = (y + HH - 1) >> 4;
  let hz = 0;
  for (let ty = Math.max(0, ty0); ty <= ty1 && ty < lv.h; ty++) {
    for (let tx = Math.max(0, tx0); tx <= tx1 && tx < lv.w; tx++) {
      const c = lv.tiles[ty][tx];
      if (c === '~') {
        if (y + HH > ty * TS + 9) return 1;
      } else if (c === '^' && overlap(x, y, HW, HH, tx * TS + 3, ty * TS + 9, 10, 7)) hz = 2;
    }
  }
  return hz;
}

/** Is the snapper at marker `i` stretched out right now? */
function snapOpen(t: number, i: number): boolean {
  return (t + i * 37) % SNAP_PERIOD >= SNAP_OPEN;
}

/** Hit box of a foe in pixels: [x, y, w, h]. */
function foeBox(e: Foe, t: number, w: number): number[] {
  if (e.k === 3) {
    const cx = (e.i % w) * TS;
    const cy = Math.floor(e.i / w) * TS;
    return snapOpen(t, e.i) ? [cx + 3, cy - 12, 10, 28] : [cx + 3, cy + 5, 10, 11];
  }
  return [pxOf(e.x), pxOf(e.y), FOE_W[e.k], FOE_H[e.k]];
}

const active = (p: Hero): boolean => p.lives > 0 && p.dead === 0;

function spawnAt(p: Hero, tx: number, ty: number): void {
  p.x = (tx * TS + 3) * FP;
  p.y = (ty * TS + TS - HH) * FP;
  p.vx = 0;
  p.vy = 0;
  p.g = 0;
  p.j = 0;
  p.coy = 0;
  p.f = 1;
}

function init(o: { level: LevelData; players: number; seed: number }): S {
  const lv = o.level;
  const st = findTiles(lv, 'S')[0] ?? { x: 1, y: 1 };
  const go = findTiles(lv, 'G')[0] ?? { x: lv.w - 1, y: 1 };
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    pl: [], en: [], nuts: [], fx: [], got: [], gone: [],
    sx: st.x, sy: st.y, gx: go.x,
    scores: new Array(o.players).fill(0),
    over: 0, overT: 0,
  };
  for (let i = 0; i < o.players; i++) {
    const p: Hero = { x: 0, y: 0, vx: 0, vy: 0, g: 0, f: 1, j: 0, coy: 0, pi: 0, cd: 0, inv: 60, dead: 0, lives: LIVES, en: EN_MAX, ck: -1 };
    spawnAt(p, st.x, st.y);
    s.pl.push(p);
  }
  return s;
}

function addFx(s: S, x: number, y: number, k: number): void {
  if (s.fx.length < 16) s.fx.push({ x, y, k, t: 14 });
}

/** Knock a hero out. `how`: 0 foe or thorns, 1 water or a fall, 2 out of energy. */
function knockOut(s: S, p: Hero, how: number): void {
  if (!active(p)) return;
  p.lives--;
  p.dead = DEAD_T;
  p.vx = 0;
  p.vy = 0;
  const slot = s.pl.indexOf(p);
  if (how === 1) {
    addFx(s, pxOf(p.x) - 3, Math.min(pxOf(p.y), LH * TS - 16), 1);
    s.sfx.push('splash');
    feelFor(s, slot, 'hurt');
  } else sfxFor(s, slot, 'hurt');
  if (p.lives <= 0) sfxFor(s, slot, 'die');
}

function defeat(s: S, e: Foe, slot: number, w: number): void {
  e.hp = 0;
  s.gone.push(e.i);
  if (slot >= 0 && slot < s.scores.length) s.scores[slot] += FOE_PTS[e.k];
  const b = foeBox(e, s.t, w);
  addFx(s, b[0] + (b[2] >> 1) - 8, b[1] + (b[3] >> 1) - 8, 0);
}

function stepFoe(s: S, e: Foe, lv: LevelData, kind: TileKind): void {
  const W = lv.w;
  const homeX = (e.i % W) * TS + 8;
  const cx = pxOf(e.x) + (FOE_W[e.k] >> 1);
  if (e.k === 0 || e.k === 1) {
    // Ground creatures fall and bump into things like the hero does.
    e.vy = Math.min(e.vy + GRAV, MAXFALL);
    if (e.k === 0) e.vx = e.d * 112;
    const b: Body = { x: e.x, y: e.y, vx: e.vx, vy: e.vy, w: FOE_W[e.k], h: FOE_H[e.k], ground: false };
    const r = moveBody(b, kind);
    e.x = b.x;
    e.y = b.y;
    e.vy = b.vy;
    const feet = (pxOf(e.y) + FOE_H[e.k]) >> 4;
    if (e.k === 0) {
      // Crab: patrols, turning at walls, drops, thorns and the end of its beat.
      if (r.hitX) e.d = -e.d;
      else if (b.ground) {
        const front = Math.floor((e.d > 0 ? pxOf(e.x) + FOE_W[0] : pxOf(e.x) - 1) / TS);
        const c = tileAt(lv, front, feet - 1);
        if (kind(front, feet) === AIR || c === '^' || c === '~' || (cx - homeX) * e.d > 56) e.d = -e.d;
      }
    } else if (b.ground) {
      // Hopper: sits, then springs towards the nearest hero (never off a ledge).
      e.vx = 0;
      e.m = 0;
      if (e.a > 0) e.a--;
      else {
        let best = 140;
        let d = e.d;
        for (const p of s.pl) {
          if (!active(p)) continue;
          const dx = pxOf(p.x) + 5 - cx;
          if (Math.abs(dx) < best) {
            best = Math.abs(dx);
            d = dx >= 0 ? 1 : -1;
          }
        }
        if ((cx - homeX) * d > 48) d = -d;
        e.d = d;
        const land = Math.floor((cx + d * 28) / TS);
        const safe = kind(land, feet) !== AIR && kind(land, feet - 1) === AIR && tileAt(lv, land, feet - 1) !== '^' && tileAt(lv, land, feet - 1) !== '~';
        e.vx = safe ? d * 176 : 0;
        e.vy = -960;
        e.m = 1;
        e.a = 40 + rndInt(s, 40);
      }
    } else {
      e.vx = b.vx;
      e.m = 1;
    }
    // Lost to the sea.
    if (pxOf(e.y) > lv.h * TS || tileAt(lv, cx >> 4, (pxOf(e.y) + FOE_H[e.k] - 2) >> 4) === '~') {
      e.hp = 0;
      s.gone.push(e.i);
    }
    return;
  }
  if (e.k === 2) {
    // Flyer: drifts over its perch, then winds up and swoops at a hero below.
    const homeY = Math.floor(e.i / W) * TS + 3;
    if (e.m === 0) {
      e.x += e.d * 96;
      if ((cx - homeX) * e.d > 44) e.d = -e.d;
      e.y = (homeY + (Math.abs(((s.t + e.i * 5) % 48) - 24) >> 2)) * FP;
      if (e.a > 0) e.a--;
      else {
        for (const p of s.pl) {
          if (!active(p)) continue;
          const dx = pxOf(p.x) + 5 - cx;
          const dy = pxOf(p.y) - pxOf(e.y);
          if (Math.abs(dx) < 64 && dy > 20 && dy < 130) {
            e.m = 3;
            e.a = 26;
            e.d = dx >= 0 ? 1 : -1;
            break;
          }
        }
      }
    } else if (e.m === 3) {
      if (--e.a <= 0) {
        e.m = 1;
        e.a = 46;
      }
    } else if (e.m === 1) {
      e.x += e.d * 224;
      e.y += 448;
      e.a--;
      const below = (pxOf(e.y) + FOE_H[2] + 4) >> 4;
      if (e.a <= 0 || below >= lv.h - 1 || kind(cx >> 4, below) !== AIR || tileAt(lv, cx >> 4, below) === '~') e.m = 2;
    } else {
      e.x += e.d * 96;
      e.y -= 256;
      if (pxOf(e.y) <= homeY) {
        e.m = 0;
        e.a = 100;
      }
    }
    if (e.x < 0) {
      e.x = 0;
      e.d = 1;
    } else if (pxOf(e.x) > W * TS - FOE_W[2]) {
      e.x = (W * TS - FOE_W[2]) * FP;
      e.d = -1;
    }
  }
  // Snappers stay rooted; their reach comes from the clock (see snapOpen).
}

function win(s: S, slot: number, lv: LevelData): void {
  if (s.over) return;
  s.over = 2;
  s.overT = 180;
  s.scores[slot] += 1000;
  // Everyone still in the run shares a bonus for a quick finish (par: one second per tile).
  const bonus = Math.max(0, Math.floor((lv.w * 60 - s.t) / 60)) * 10;
  for (let i = 0; i < s.pl.length; i++) if (s.pl[i].lives > 0) s.scores[i] += bonus;
  s.sfx.push('win');
}

function step(s: S, inputs: number[], lv: LevelData): void {
  for (const f of s.fx) f.t--;
  s.fx = s.fx.filter((f) => f.t > 0);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }
  const kind = kindOf(lv);
  const W = lv.w;
  const H = lv.h;

  // Heroes
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    const inp = inputs[i] | 0;
    if (p.dead > 0) {
      p.pi = inp;
      if (--p.dead === 0 && p.lives > 0) {
        if (p.ck >= 0) spawnAt(p, p.ck % W, Math.floor(p.ck / W));
        else spawnAt(p, s.sx, s.sy);
        p.inv = INV_T;
        p.en = EN_MAX;
      }
      continue;
    }
    if (p.lives <= 0) {
      p.pi = inp;
      continue;
    }
    if (p.inv > 0) p.inv--;
    if (p.cd > 0) p.cd--;
    const ev = physStep(p, inp, kind, lv);
    if (ev & 1) s.sfx.push('jump');
    if (ev & 2) sfxFor(s, i, 'bounce');
    const x = pxOf(p.x);
    const y = pxOf(p.y);

    // Coconuts: a flat throw, or a high lob with UP held.
    if (inp & BTN.B && p.cd === 0) {
      let mine = 0;
      for (const n of s.nuts) if (n.o === i) mine++;
      if (mine < NUT_MAX) {
        const up = (inp & BTN.UP) !== 0;
        s.nuts.push({
          x: (x + 2) * FP, y: (y + 3) * FP,
          vx: p.f * (up ? 360 : 640) + (p.vx >> 1), vy: up ? -1000 : -200,
          o: i, t: 150,
        });
        p.cd = NUT_CD;
        sfxFor(s, i, 'shoot');
      }
    }

    // Things in the tiles the hero overlaps.
    for (let ty = Math.max(0, y >> 4); ty <= (y + HH - 1) >> 4 && ty < H; ty++) {
      for (let tx = Math.max(0, x >> 4); tx <= (x + HW - 1) >> 4 && tx < W; tx++) {
        const c = lv.tiles[ty][tx];
        const idx = ty * W + tx;
        if (c === 'f') {
          if (!s.got.includes(idx)) {
            s.got.push(idx);
            s.scores[i] += 50;
            p.en = Math.min(EN_MAX, p.en + EN_FRUIT);
            addFx(s, tx * TS + 4, ty * TS + 2, 2);
            s.sfx.push('pickup');
          }
        } else if (c === 'k') {
          if (p.ck !== idx && (p.ck < 0 || tx > p.ck % W)) {
            p.ck = idx;
            s.scores[i] += 100;
            sfxFor(s, i, 'power');
          }
        } else if (c === 'G') win(s, i, lv);
      }
    }

    // Energy runs down all the time; fruit tops it up.
    p.en--;
    if (p.en > 0 && p.en < EN_MAX / 5 && p.en % 45 === 0) s.sfx.push('tick');
    const hz = hazard(p, lv);
    if (hz === 1) knockOut(s, p, 1);
    else if (hz === 2 && p.inv === 0) knockOut(s, p, 0);
    else if (p.en <= 0) knockOut(s, p, 2);
  }
  if (s.over) return;

  // Wake foes from their markers as heroes come near; let far-away ones go back to sleep.
  if ((s.t & 3) === 0) {
    for (const p of s.pl) {
      if (p.lives <= 0 && p.dead === 0) continue;
      const c0 = Math.max(0, (pxOf(p.x) >> 4) - 13);
      const c1 = Math.min(W - 1, (pxOf(p.x) >> 4) + 13);
      for (let ty = 0; ty < H; ty++) {
        const row = lv.tiles[ty];
        for (let tx = c0; tx <= c1; tx++) {
          const k = FOE_CH.indexOf(row[tx]);
          if (k < 0) continue;
          const idx = ty * W + tx;
          if (s.gone.includes(idx) || s.en.some((e) => e.i === idx) || s.en.length >= 40) continue;
          s.en.push({
            i: idx, k,
            x: (tx * TS + ((TS - FOE_W[k]) >> 1)) * FP,
            y: (ty * TS + (k === 2 ? 3 : TS - FOE_H[k])) * FP,
            vx: 0, vy: 0, d: -1, a: k === 1 ? 30 : 60, m: 0, hp: FOE_HP[k],
          });
        }
      }
    }
    for (const e of s.en) {
      let near = false;
      for (const p of s.pl) if ((p.lives > 0 || p.dead > 0) && Math.abs(pxOf(p.x) - pxOf(e.x)) < 300) near = true;
      if (!near) e.hp = -1; // asleep again, not defeated
    }
    s.en = s.en.filter((e) => e.hp > 0);
  }

  for (const e of s.en) stepFoe(s, e, lv, kind);

  // Coconuts
  for (const n of s.nuts) {
    n.vy = Math.min(n.vy + NUT_G, MAXFALL);
    n.x += n.vx;
    n.y += n.vy;
    n.t--;
    const nx = pxOf(n.x);
    const ny = pxOf(n.y);
    const tx = (nx + 3) >> 4;
    const ty = (ny + 3) >> 4;
    if (nx < -8 || nx > W * TS || ny > H * TS) n.t = 0;
    else if (ty >= 0 && kind(tx, ty) === SOLID) {
      n.t = 0;
      addFx(s, nx - 5, ny - 5, 0);
      s.sfx.push('tink');
    } else if (tileAt(lv, tx, ty) === '~' && ny + 3 > ty * TS + 8) {
      n.t = 0;
      addFx(s, nx - 5, ty * TS, 1);
    }
    if (n.t <= 0) continue;
    for (const e of s.en) {
      if (e.hp <= 0) continue;
      const b = foeBox(e, s.t, W);
      if (!overlap(nx, ny, 6, 6, b[0], b[1], b[2], b[3])) continue;
      n.t = 0;
      if (--e.hp <= 0) {
        defeat(s, e, n.o, W);
        s.sfx.push('hit');
      } else {
        addFx(s, nx - 5, ny - 5, 0);
        s.sfx.push('tink');
      }
      break;
    }
  }
  s.nuts = s.nuts.filter((n) => n.t > 0);

  // Heroes against foes: land on top to stomp, anything else stings.
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    if (!active(p)) continue;
    const x = pxOf(p.x);
    const y = pxOf(p.y);
    for (const e of s.en) {
      if (e.hp <= 0) continue;
      const b = foeBox(e, s.t, W);
      if (!overlap(x, y, HW, HH, b[0], b[1], b[2], b[3])) continue;
      if (e.k !== 3 && p.vy > 0 && y + HH - Math.ceil(p.vy / FP) <= b[1] + 6) {
        defeat(s, e, i, W);
        p.vy = inputs[i] & BTN.A ? -JUMP : -STOMP;
        p.j = 0;
        sfxFor(s, i, 'bounce');
      } else if (p.inv === 0) {
        knockOut(s, p, 0);
        break;
      }
    }
  }
  s.en = s.en.filter((e) => e.hp > 0);
  // Keep the state small even on a level crammed with fruit or foes (the oldest come back).
  while (s.gone.length > 300) s.gone.shift();
  while (s.got.length > 300) s.got.shift();

  if (s.pl.every((p) => p.lives <= 0 && p.dead === 0)) {
    s.over = 1;
    s.overT = 150;
    s.sfx.push('lose');
  }
}

// ---------------------------------------------------------------- computer player

const BOT_DEAD = -100000;
/** Ways to steer a leap: [ticks of holding forward, 1 = then steer back / 0 = then let go]. Boldest first. */
const BOT_STEER: number[][] = [
  [999, 0], [26, 0], [20, 0], [16, 0], [12, 0], [9, 0], [6, 0], [3, 0], [0, 0],
  [20, 1], [12, 1], [6, 1], [0, 1],
];

/** Did a trial run (see botSim) end with the hero safe? */
const botOk = (r: number): boolean => r > BOT_DEAD + 1000;

/**
 * Try a plan on a copy of the hero: play `plan(n)` until it has run `minT` ticks and
 * the hero stands again, then let go and check the landing holds. Nearby foes are
 * moved along by the real rules on copies. Returns the progress in pixels towards
 * the goal, or BOT_DEAD plus the ticks survived if the plan ends badly.
 */
function botSim(s: S, lv: LevelData, kind: TileKind, p0: Hero, dir: number, plan: (n: number) => number, minT: number): number {
  const h: Hero = { ...p0 };
  const W = lv.w;
  const x0 = pxOf(p0.x);
  const foes: Foe[] = [];
  for (const e of s.en) if (Math.abs(pxOf(e.x) - x0) < 220) foes.push({ ...e });
  // A throwaway copy of the match for the foes to live in; the real state is never touched.
  const fake: S = { ...s, gone: [], pl: s.pl.map((q) => (q === p0 ? h : q)) };
  let landed = -1;
  for (let n = 0; n < 150; n++) {
    physStep(h, landed >= 0 ? 0 : plan(n), kind, lv);
    if (hazard(h, lv)) return BOT_DEAD + n;
    const x = pxOf(h.x);
    const y = pxOf(h.y);
    for (const e of foes) {
      if (e.hp <= 0) continue;
      stepFoe(fake, e, lv, kind);
      if (e.hp <= 0) continue;
      const b = foeBox(e, fake.t, W);
      if (overlap(x, y, HW, HH, b[0], b[1], b[2], b[3])) {
        // Same test as the real thing: a clean landing on top is a stomp.
        if (e.k === 3 || h.vy <= 0 || y + HH - Math.ceil(h.vy / FP) > b[1] + 6) return BOT_DEAD + n;
        e.hp = 0;
        h.vy = -STOMP;
        h.j = 0;
      } else if (overlap(x, y, HW, HH, b[0] - 3, b[1] - 3, b[2] + 6, b[3] + 6)) {
        // A near miss is too close for comfort, unless the hero is dropping in from above.
        if (e.k === 3 || h.vy <= 0 || y + HH > b[1] + 2) return BOT_DEAD + n;
      }
    }
    fake.t++;
    if (landed < 0) {
      if (n >= minT && h.g) landed = n;
    } else if (n - landed >= 12) return h.g ? (pxOf(h.x) - x0) * dir : BOT_DEAD + n;
  }
  return BOT_DEAD + 150;
}

function bot(s: S, slot: number, lv: LevelData): number {
  const p = s.pl[slot];
  if (!p || s.over || !active(p)) return 0;
  const kind = kindOf(lv);
  const x = pxOf(p.x);
  const A = BTN.A;
  const off = s.gx * TS + 8 - (x + 5);
  const dir = off >= 0 ? 1 : -1;
  const GO = dir > 0 ? BTN.RIGHT : BTN.LEFT;
  const BACK = dir > 0 ? BTN.LEFT : BTN.RIGHT;
  const sim = (plan: (n: number) => number, minT: number): number => botSim(s, lv, kind, p, dir, plan, minT);
  const tap = (mask: number): number => (p.pi & A ? mask & ~A : mask);

  // Coconuts for anything in the way.
  let fire = 0;
  if (p.f === dir) {
    for (const e of s.en) {
      const b = foeBox(e, s.t, lv.w);
      const dx = (b[0] + (b[2] >> 1) - (x + 5)) * dir;
      if (dx > 8 && dx < 100 && b[1] + b[3] > pxOf(p.y) - 6 && b[1] < pxOf(p.y) + HH + 4) fire = BTN.B;
    }
  }

  /** Input `j` ticks into a leap: A for `hold` ticks, forward for `m` ticks, then coast (or steer back). */
  const air = (j: number, hold: number, st: number[]): number => (j < hold ? A : 0) | (j < st[0] ? GO : st[1] ? BACK : 0);

  if (!p.g) {
    // Airborne: steer whichever way lands safely furthest along.
    let best = BOT_DEAD;
    let choice = GO | A;
    for (const hold of p.vy < 0 || p.coy > 0 ? [40, 0] : [0]) {
      for (const st of BOT_STEER) {
        const r = sim((n) => air(n, hold, st), 0);
        if (r > best) {
          best = r;
          choice = air(0, hold, st);
        }
      }
    }
    return choice | fire;
  }

  // Right under the conch: jump for it.
  if (Math.abs(off) < 10) return tap(A);

  const walk = sim(() => GO, 16);
  if (walk >= 4) return GO | fire;
  /** Best safe result of walking on for `k` ticks and then leaping; stops at the first leap that beats `need`. */
  const jumpAt = (k: number, need: number): number => {
    for (const hold of [40, 7]) {
      for (const st of BOT_STEER) {
        const r = sim((n) => (n < k ? GO : air(n - k, hold, st)), k + 2);
        if (r > need) return r;
      }
    }
    return BOT_DEAD;
  };
  const now = jumpAt(0, botOk(walk) ? walk + 4 : 0);
  if (botOk(walk)) {
    // Walking gets nowhere (a wall): hop up it if that helps.
    if (botOk(now)) return tap(GO | A) | fire;
  } else {
    // Walking on ends badly. Jump while the chance lasts, but not earlier than needed.
    let later = false;
    let closing = false;
    for (let k = 2; k <= 14; k += 2) {
      if (jumpAt(k, 0) > 0) later = true;
      else if (k <= 6) closing = true;
    }
    if (now > 0 && (closing || !later)) return tap(GO | A) | fire;
    if (later) return GO | fire;
  }

  // Nothing ahead works yet: wait for an opening, backing off now and then for a run-up.
  if (botOk(sim(() => 0, 20))) {
    if (((s.t >> 6) & 3) === 3 && botOk(sim(() => BACK, 16))) return BACK;
    return fire;
  }
  for (const o of [A, BACK | A, BACK, GO | A]) if (botOk(sim(() => o, 2))) return tap(o);
  return tap(GO | A);
}

// ---------------------------------------------------------------- drawing

const FRUITS = ['fruit0', 'fruit1', 'fruit2'];
const SWAP: (string | undefined)[] = [undefined, 'p1', 'p2', 'p3'];

function drawBackdrop(s: S, g: Gfx, cam: number): void {
  // Sky in bands, getting paler towards the horizon.
  g.clear('#3fa9f0');
  g.rect(0, 52, VIEW_W, 34, '#62bdf4');
  g.rect(0, 86, VIEW_W, 28, '#8bd2f6');
  g.rect(0, 114, VIEW_W, 20, '#b9e6f8');
  g.rect(0, 134, VIEW_W, 12, '#e3f5f2');
  g.spr('sun', 204, 26);
  for (let i = 0; i < 5; i++) {
    const cx = ((((i * 83 + 30 - Math.floor(cam / 6) - Math.floor(s.t / 24)) % 352) + 352) % 352) - 48;
    g.spr('cloud', cx, 22 + ((i * 37) % 84));
  }
  // Far islands on the horizon, drifting by slower than the ground.
  for (let i = 0; i < 3; i++) {
    const ix = ((((i * 190 + 80 - Math.floor(cam / 3)) % 570) + 570) % 570) - 110;
    g.spr('palm', ix + 34 + (i & 1) * 16, 113);
    if (i !== 1) g.spr('palm', ix + 58 - (i & 2) * 10, 118, { flipX: true });
    g.rect(ix + 26, 132, 44, 5, '#7cc8b0');
    g.rect(ix + 12, 137, 76, 5, '#7cc8b0');
    g.rect(ix, 142, 100, 4, '#58a898');
  }
  // The open sea behind everything, paler than the water you can fall into.
  g.rect(0, 146, VIEW_W, 94, '#4f9fe8');
  g.rect(0, 146, VIEW_W, 1, '#e3f5f2');
  g.rect(0, 147, VIEW_W, 4, '#7cc0f2');
  g.rect(0, 151, VIEW_W, 7, '#62aeee');
  for (let i = 0; i < 9; i++) {
    const wx = ((((i * 67 - Math.floor(cam / 2) + ((s.t >> 4) & 3)) % 290) + 290) % 290) - 16;
    g.rect(wx, 154 + i * 9, 12, 1, '#8fd0f6');
  }
}

function draw(s: S, g: Gfx, viewer: number, lv: LevelData): void {
  const W = lv.w;
  const H = lv.h;
  const own = s.pl[viewer] ?? s.pl[0];
  // Out of lives: ride along with a team-mate who is still running.
  const watching = own.lives <= 0 && own.dead === 0;
  const me = watching ? s.pl.find((p) => p.lives > 0) ?? own : own;
  const cam = clamp(pxOf(me.x) + 5 - 112, 0, Math.max(0, W * TS - VIEW_W));

  drawBackdrop(s, g, cam);

  // Greenery standing on open ground (decided by the column, so it never moves).
  const tx0 = cam >> 4;
  for (let tx = Math.max(0, tx0 - 1); tx <= tx0 + 17 && tx < W; tx++) {
    const pick = (Math.imul(tx + 7, 0x9e3779b1) >>> 0) % 12;
    if (pick > 3) continue;
    for (let ty = 3; ty < H; ty++) {
      if (lv.tiles[ty][tx] !== '#') continue;
      if (lv.tiles[ty - 1][tx] === '.' && lv.tiles[ty - 2][tx] === '.' && lv.tiles[ty - 3][tx] === '.') {
        const x = tx * TS - cam;
        const y = HUD_H + ty * TS;
        if (pick === 0) g.spr('tree', x - 2, y - 48);
        else g.spr(pick === 3 ? 'tuft' : 'tuft2', x, y - 16);
      }
      break;
    }
  }

  // Tiles
  let litX = -1;
  for (const p of s.pl) if (p.ck >= 0) litX = Math.max(litX, p.ck % W);
  const wf = (s.t >> 4) & 1 ? 'water1' : 'water0';
  for (let ty = 0; ty < H; ty++) {
    const row = lv.tiles[ty];
    for (let tx = tx0; tx <= tx0 + 16 && tx < W; tx++) {
      const c = row[tx];
      if (c === '.') continue;
      const x = tx * TS - cam;
      const y = HUD_H + ty * TS;
      const above = ty > 0 ? lv.tiles[ty - 1][tx] : '.';
      if (c === '#') {
        const deep = ty > 1 && (lv.tiles[ty - 2][tx] === '#' || lv.tiles[ty - 2][tx] === 'o');
        g.spr(above === '#' || above === 'o' ? (deep ? 'rock' : 'sand') : 'top', x, y);
      }
      else if (c === '=') g.spr('ledge', x, y);
      else if (c === '~') g.spr(above === '~' ? 'deep' : wf, x, y);
      else if (c === '^') g.spr('thorn', x, y);
      else if (c === 'o') g.spr('drum', x, y);
      else if (c === 'f') {
        if (!s.got.includes(ty * W + tx)) g.spr(FRUITS[(tx + ty) % 3], x, y + (((s.t >> 4) + tx) & 1));
      } else if (c === 'k') g.spr(tx <= litX ? 'torch1' : 'torch0', x, y, { flipX: tx <= litX && ((s.t >> 3) & 1) === 1 });
      else if (c === 'G') {
        g.spr('conch', x, y);
        g.spr('spark', x + 1 + ((s.t >> 3) % 3) * 4, y - 7 + ((s.t >> 4) & 1) * 3);
      }
    }
  }

  // Foes
  for (const e of s.en) {
    const ex = pxOf(e.x) - cam;
    const ey = HUD_H + pxOf(e.y);
    if (e.k === 0) g.spr((pxOf(e.x) >> 2) & 1 ? 'crab1' : 'crab0', ex - 2, ey - 5);
    else if (e.k === 1) g.spr(e.m ? 'hop1' : 'hop0', ex - 2, ey - 3);
    else if (e.k === 2) {
      const shake = e.m === 3 ? ((s.t >> 1) & 1) * 2 - 1 : 0;
      g.spr(e.m === 1 || (e.m !== 3 && (s.t >> 3) & 1) ? 'fly1' : 'fly0', ex - 1 + shake, ey - 2);
    } else {
      const cx = (e.i % W) * TS - cam;
      const cy = HUD_H + Math.floor(e.i / W) * TS;
      const ph = (s.t + e.i * 37) % SNAP_PERIOD;
      if (ph >= SNAP_OPEN) g.spr('snap1', cx, cy - 16);
      else g.spr('snap0', cx + (ph >= SNAP_OPEN - 20 ? ((s.t >> 1) & 1) * 2 - 1 : 0), cy);
    }
  }

  // Heroes: team-mates first, the one being followed on top.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < s.pl.length; i++) {
      const p = s.pl[i];
      if ((p === me) !== (pass === 1)) continue;
      const x = pxOf(p.x) - 3 - cam;
      const y = HUD_H + pxOf(p.y) - 2;
      if (p.dead > 0) {
        const t = DEAD_T - p.dead;
        g.spr('heroJump', x, y + Math.floor((t * t) / 8) - t * 4, { flipY: true, swap: SWAP[i] });
        continue;
      }
      if (p.lives <= 0 || (p.inv > 0 && (s.t >> 1) & 1)) continue;
      const frame = !p.g ? 'heroJump' : Math.abs(p.vx) > 48 ? ((pxOf(p.x) >> 3) & 1 ? 'heroRun1' : 'heroRun2') : 'heroIdle';
      g.spr(frame, x, y, { flipX: p.f < 0, swap: SWAP[i] });
      if (p !== own && s.pl.length > 1) g.text(`P${i + 1}`, x + 8, y - 8, PLAYER_COLORS[i], { align: 'center' });
    }
  }

  for (const n of s.nuts) g.spr('nut', pxOf(n.x) - 1 - cam, HUD_H + pxOf(n.y) - 1);
  for (const f of s.fx) {
    const x = f.x - cam;
    const y = HUD_H + f.y;
    if (f.k === 0) g.spr(f.t > 7 ? 'puff0' : 'puff1', x, y);
    else if (f.k === 1) g.spr('splash', x, y - (f.t > 7 ? 14 - f.t : f.t - 7));
    else g.spr('spark', x, y - (14 - f.t));
  }

  // HUD
  g.rect(0, 0, VIEW_W, HUD_H, '#14151f');
  for (let i = 0; i < s.pl.length; i++) {
    const p = s.pl[i];
    const x = 3 + i * 64;
    g.text(`P${i + 1} ${pad(s.scores[i], 5)}`, x, 1, PLAYER_COLORS[i]);
    if (p.lives <= 0) {
      g.text('OUT', x, 9, '#6c7690');
      continue;
    }
    g.text(`♥${p.lives}`, x, 9, '#e8504a');
    g.rect(x + 15, 10, 34, 5, '#3a3d52');
    const low = p.en < EN_MAX / 5;
    const bar = Math.ceil((clamp(p.en, 0, EN_MAX) * 32) / EN_MAX);
    if (!(low && (s.t >> 3) & 1)) g.rect(x + 16, 11, bar, 3, low ? '#e8504a' : p.en < EN_MAX / 2 ? '#ffe066' : '#63c74d');
  }

  if (s.over) {
    const won = s.over === 2;
    g.rect(24, 34, 208, 46, '#14151f');
    g.rect(24, 34, 208, 2, won ? '#ffe066' : '#e8504a');
    g.text(won ? 'CONCH FOUND!' : 'WASHED UP', 128, 43, won ? '#ffe066' : '#e8504a', { align: 'center', scale: 2 });
    g.text(won ? 'THE ISLANDS ARE SAFE' : 'THE TIDE WINS THIS TIME', 128, 66, '#b4bccc', { align: 'center' });
  } else if (s.t < 150) {
    g.text(lv.name, 129, 37, '#14151f', { align: 'center' });
    g.text(lv.name, 128, 36, '#ffffff', { align: 'center' });
  } else if (watching) {
    g.text('OUT - CHEER YOUR FRIENDS ON', 128, 22, '#ffffff', { align: 'center' });
  }
}

/** Steel pans in the sun. C major, with the lilt on the off-beats. */
const ISLAND_TUNE: Tune = {
  bpm: 126,
  key: 'C D E F G A B',
  tracks: [
    {
      wave: 'pan', env: 'bell', vol: 0.17,
      notes: `
        E5 . G5 . . E5 . G5 A5 - G5 . E5 - . . |
        D5 . E5 . . D5 . C5 . . C5 - . . . . |
        F5 . A5 . . F5 . A5 C6 - A5 . F5 - . . |
        G5 . B5 . . G5 . D5 . . G5 - . . . . |
        E5 . G5 . . E5 . G5 C6 - B5 . G5 - . . |
        A5 . G5 . . E5 . C5 . . E5 - . . . . |
        F5 . A5 . C6 . A5 . G5 . B5 . D6 . B5 . |
        C6 - . G5 . . E5 . C5 - - - . . . .`,
    },
    {
      wave: 'square', env: 'pluck', vol: 0.028,
      set: { c: 'E4+G4', f: 'F4+A4', g: 'D4+G4', a: 'E4+A4' },
      notes: [riff('. . 1 . . . 1 . . . 1 . . . 1 .', 'c', 'c', 'f', 'g', 'c', 'a'), '. . f . . . f . . . g . . . g .', '. . c . . . c . c - - - . . . .'].join(' | '),
    },
    {
      wave: 'bass', env: 'bass', vol: 0.16,
      notes: [riff('1 - . 1 . . 2 - . . 1 - 3 . 2 .', 'C3 G2 E3', 'C3 G2 E3', 'F2 C3 A2', 'G2 D3 B2', 'C3 G2 E3', 'A2 E3 C3'), 'F2 - . F2 . . C3 - G2 - . G2 . . D3 -', 'C3 - . C3 . . G2 - C3 - - - . . . .'].join(' | '),
    },
  ],
  drums: new Array(8).fill('k . h . h . k . k . h . s . h .').join(' | '),
  drumVol: 0.7,
};

/** Music only: the island's tune for as long as the run lasts. */
const lasting = (s: S): Lasting[] => (s.over ? [] : [{ k: 'tune', tune: 'island', a: 1 }]);

export const island: GameDef<S> = {
  id: ID,
  name: 'Coconut Run',
  tagline: 'Dash the islands. Find the Golden Conch.',
  genre: 'Co-op platformer',
  howTo: [
    'LEFT/RIGHT run',
    'A jump (hold to go higher)',
    'B throw a coconut (UP+B lobs it)',
    'Eat fruit before your energy runs out',
    'Land on crabs, hoppers and flyers to squash them',
    'Anyone reaching the conch wins it for the team',
  ],
  buttons: { a: { does: 'JUMP', icon: 'btnA' }, b: { does: 'THROW', icon: 'btnB' } },
  // Up only lobs a throw.
  ways: 'sides',
  minPlayers: 1,
  maxPlayers: 4,
  coop: true,
  view: { w: VIEW_W, h: 240 },
  palette: {
    k: '#1a1626', w: '#fff6e4', s: '#f6b98a', S: '#cf8457', h: '#6a3b22',
    p: '#f2c14e', P: '#c8862a', x: '#ffe9a0', g: '#4fb04a', G: '#2a7a40', l: '#a4e05c',
    y: '#f4dc98', Y: '#d8b468', b: '#2f86e0', B: '#8fd8fa', n: '#1f5cb4',
    r: '#e8504a', R: '#a82c3c', o: '#f59a38', c: '#9a6238', C: '#643e24',
    m: '#f07ab0', v: '#9a66dc', V: '#5e3c9c', e: '#b4bccc', E: '#6c7690',
    t: '#3cc8b4', T: '#1f8c84', a: '#ffe066', A: '#e0a020', q: '#ffffff',
    u: '#cfeefa', i: '#7cc8b0', I: '#58a898', d: '#e2c47c', D: '#c9a660',
  },
  swaps: {
    p1: { p: '#63c74d', P: '#2e8b3d', x: '#b6f08a' },
    p2: { p: '#6fb3ff', P: '#2f6fd0', x: '#c4e2ff' },
    p3: { p: '#ff77a8', P: '#b0305c', x: '#ffc4dc' },
  },
  sprites: {
    btnA: buttonArt('jump', 'w'),
    btnB: buttonArt('toss', 'w'),
    heroIdle: HERO_IDLE,
    heroRun1: HERO_RUN1,
    heroRun2: HERO_RUN2,
    heroJump: HERO_JUMP,
    crab0: CRAB0,
    crab1: CRAB1,
    hop0: HOP0,
    hop1: HOP1,
    fly0: FLY0,
    fly1: FLY1,
    snap0: SNAP0,
    snap1: SNAP1,
    top: TOP,
    sand: SAND,
    rock: ROCK,
    ledge: LEDGE_SPR,
    water0: WATER0,
    water1: shiftRows(WATER0, 4),
    deep: DEEP,
    thorn: THORN,
    drum: DRUM,
    fruit0: FRUIT0,
    fruit1: FRUIT1,
    fruit2: FRUIT2,
    torch0: TORCH0,
    torch1: TORCH1,
    conch: CONCH,
    nut: NUT_SPR,
    puff0: PUFF0,
    puff1: PUFF1,
    splash: SPLASH,
    spark: SPARK,
    cloud: CLOUD,
    palm: PALM,
    sun: SUN,
    tree: TREE,
    tuft: TUFT,
    tuft2: TUFT2,
  },
  icon: 'heroIdle',
  tiles: [
    { ch: '.', name: 'Sky', color: '#62bdf4' },
    { ch: '#', name: 'Ground', sprite: 'top', hint: 'Solid island' },
    { ch: '=', name: 'Plank ledge', sprite: 'ledge', hint: 'Jump up through it, land on top' },
    { ch: '~', name: 'Sea', sprite: 'water0', hint: 'Falling in costs a life' },
    { ch: '^', name: 'Thorns', sprite: 'thorn', hint: 'Costs a life to touch' },
    { ch: 'o', name: 'Bounce drum', sprite: 'drum', hint: 'Solid; launches heroes up to 6 tiles high' },
    { ch: 'f', name: 'Fruit', sprite: 'fruit0', hint: 'Refills energy' },
    { ch: 'k', name: 'Torch', sprite: 'torch1', hint: 'Checkpoint: respawn here' },
    { ch: 'S', name: 'Start', sprite: 'heroIdle', hint: 'Exactly one, on the ground' },
    { ch: 'G', name: 'Golden Conch', sprite: 'conch', hint: 'Exactly one. The goal' },
    { ch: 'c', name: 'Crab', sprite: 'crab0', hint: 'Patrols its patch; stomp it' },
    { ch: 'h', name: 'Hopper', sprite: 'hop0', hint: 'Springs at heroes; stomp it' },
    { ch: 'b', name: 'Swooper', sprite: 'fly0', hint: 'Hovers, then dives at heroes below' },
    { ch: 'p', name: 'Snapper', sprite: 'snap0', hint: 'Rooted plant that stretches up; two coconuts' },
  ],
  levelSize: { w: 100, h: LH, minW: 40, maxW: 240 },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { island: ISLAND_TUNE },
  status: (s) => ({ over: s.over > 0 && s.overT <= 0, won: s.over === 2, scores: s.scores }),
  bot,
};
