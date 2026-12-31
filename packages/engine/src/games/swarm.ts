/**
 * Nova Swarm — co-op fixed shooter.
 * An alien swarm hovers in formation and peels off in dive attacks. Clear every wave together.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, sfxFor, level, overlap, px, rndInt } from '../core.ts';
import { pad } from '../font.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'swarm';
const VW = 256;
const VH = 240;

// The level grid is the formation: GW x GH slots, each 16x16 sprite spaced CW x CH apart.
const GW = 12;
const GH = 6;
const CW = 18;
const CH = 16;
const FX0 = (VW - GW * CW) / 2 + 1;
const FY0 = 30;

// Moving things use sixteenths of a pixel.
const SWAY = 18 * 16; // how far the formation drifts either side of centre
const INTRO = 84; // ticks a new wave takes to fly in
const BAND_TOP = 176 * 16; // ships may roam between these heights
const BAND_BOT = 210 * 16;
const MIN_X = 2 * 16;
const MAX_X = (VW - 18) * 16;
const SHIP_V = 32;
const FAST_V = 46;
const SHOT_V = 5; // pixels per tick

/** Grid flag: the slot's alien is out diving (its hit points stay in the low bits). */
const AWAY = 16;

// Alien kinds. Index 0 is "no alien".
const MITE = 1, DARTER = 2, BRUTE = 3, CARRIER = 4, SPITTER = 5;
const KIND: Record<string, number> = { M: MITE, D: DARTER, B: BRUTE, C: CARRIER, S: SPITTER };
const SPR = ['', 'mite', 'darter', 'brute', 'carrier', 'spitter'];
const HP = [0, 1, 1, 2, 2, 1];
const POINTS = [0, 30, 50, 100, 150, 80];
const DIVE_VY = [0, 26, 40, 22, 15, 0]; // dive speed before the level's speed bonus
const DIVE_AX = [0, 3, 4, 2, 2, 0]; // sideways pull towards the target
const DIVE_VX = [0, 34, 40, 28, 30, 0];
const TURN_Y = [0, 152, 999, 174, 118, 0]; // height (px) where the dive pulls up; 999 = leaves through the floor
const SHOTS = [0, 1, 0, 2, 0, 0];
const WEIGHT = [0, 5, 5, 3, 1, 0]; // how eager each kind is to dive; spitters never leave

// Capsule kinds dropped by carriers.
const CAP_DOUBLE = 0, CAP_SHIELD = 1, CAP_SPEED = 2, CAP_PULSE = 3, CAP_LIFE = 4;

interface Ship {
  x: number;
  y: number;
  alive: boolean;
  lives: number;
  inv: number;
  resp: number;
  cd: number;
  dbl: number;
  fast: number;
  sh: number;
  pulse: number;
  /** Buttons held on the previous tick. */
  pi: number;
}

/**
 * An alien away from its slot. Phases: 0 peel off, 1 swoop, 2 pull up, 3 fly home.
 * In phase 3, x/y are relative to the (moving) slot so docking is exact.
 */
interface Diver { i: number; k: number; x: number; y: number; vx: number; vy: number; ph: number; tx: number; tg: number; cd: number; n: number }
interface Shot { x: number; y: number; o: number }
interface Bolt { x: number; y: number; vx: number; vy: number; c: number }
interface Capsule { x: number; y: number; kind: number }
interface Ring { x: number; y: number; t: number; o: number }
interface Fx { x: number; y: number; kind: number; ttl: number }

interface S extends BaseState {
  /** Per formation slot: 0 empty, else hit points left, plus AWAY while diving. */
  grid: number[];
  ships: Ship[];
  divers: Diver[];
  shots: Shot[];
  bolts: Bolt[];
  caps: Capsule[];
  rings: Ring[];
  fx: Fx[];
  wave: number;
  sway: number;
  intro: number;
  diveCd: number;
  spitCd: number;
  scores: number[];
  over: number; // 0 playing, 1 lost, 2 won
  overT: number;
}

// ---------------------------------------------------------------- art

/** Second animation frame: replace some rows of a sprite. */
function alt(rows: string[], changes: Record<number, string>): string[] {
  return rows.map((r, i) => changes[i] ?? r);
}

const SHIP_A = px(`
  .......ww.......
  ......wyyw......
  ......yyyy......
  .....yybbyy.....
  .....yybByy.....
  .....yyBByy.....
  .s...oyyyyo...s.
  .s..oyyyyyyo..s.
  .S.oyyyooyyyo.S.
  .SoyyyyooyyyyoS.
  sSyyyyooooyyyySs
  sSyyoooSSoooyySs
  sSoo..oSSo..ooSs
  .S....ffff....S.
  ......f..f......
  ................
`);
const SHIP_B = alt(SHIP_A, { 13: '.S....faaf....S.', 14: '.......ff.......' });

const MITE_A = px(`
  ................
  ................
  ................
  .cC..........Cc.
  .ccC..cccc..Ccc.
  .cccCccccccCccc.
  ..cCcwwccwwcCc..
  ...CcwkcckwcC...
  ....cccccccc....
  ....cCccccCc....
  .....cCffCc.....
  .....CcffcC.....
  ......CCCC......
  ................
  ................
  ................
`);
const MITE_B = alt(MITE_A, {
  3: '................',
  4: '......cccc......',
  5: '....cccccccc....',
  6: '...CcwwccwwcC...',
  7: '.cCCcwkcckwcCCc.',
  8: '.cccCccccccCccc.',
  9: '.cc.cCccccCc.cc.',
  10: '.c...cCffCc...c.',
});

const DARTER_A = px(`
  ................
  E..............E
  Ee............eE
  EeE....EE....EeE
  .EeE..EeeE..EeE.
  .EeeEEeeeeEEeeE.
  ..EeeeeffeeeeE..
  ..EEeeeeeeeeEE..
  ...EEeffffeEE...
  ....EeeeeeeE....
  ....EewEEweE....
  .....EkeekE.....
  .....EeeeeE.....
  ......EeeE......
  ......fEEf......
  .......ff.......
`);
const DARTER_B = alt(DARTER_A, {
  1: '................',
  2: 'E..............E',
  3: 'EeE....EE....EeE',
  4: 'EeeE..EeeE..EeeE',
});

const BRUTE_A = px(`
  ................
  ....PPPPPPPP....
  ..PPppppppppPP..
  .PppwpppppppppP.
  PppPPPPPPPPPPppP
  PppppppppppppppP
  PpPPPPPPPPPPPPpP
  PppppppppppppppP
  PppkkkkkkkkkkppP
  PppkffkkkkffkppP
  .PpkkkkkkkkkkpP.
  .PPppPPPPPPppPP.
  ..PpP......PpP..
  ..PpP......PpP..
  ...P........P...
  ................
`);
const BRUTE_B = alt(BRUTE_A, {
  9: 'PppkkffkkffkkppP',
  12: '.PpP........PpP.',
  13: '.PpP........PpP.',
  14: '..P..........P..',
});

const CARRIER_A = px(`
  ................
  .....GGGGGG.....
  ...GGggggggGG...
  ..GggwgggggggG..
  ..GgwggggggggG..
  .GgggggffgggggG.
  .GggggfWWfggggG.
  .GggggfWWfggggG.
  .GgggggffgggggG.
  ..GggggggggggG..
  ..GGGGGGGGGGGG..
  ...g.G.gg.G.g...
  ...g.G.gg.G.g...
  ...g.G....G.g...
  ................
  ................
`);
const CARRIER_B = alt(CARRIER_A, {
  5: '.GggggffffggggG.',
  6: '.GgggfWWWWfgggG.',
  7: '.GgggfWWWWfgggG.',
  8: '.GggggffffggggG.',
  11: '..g..G.gg.G..g..',
  12: '...g.G.gg.G.g...',
  13: '...g..G..G..g...',
});

const SPITTER_A = px(`
  ................
  ....AAAAAAAA....
  ...AaaaaaaaaA...
  ..AaawwwwwwaaA..
  ..AawwwwwwwwaA..
  ..AawwwkkwwwaA..
  ..AawwwkkwwwaA..
  ..AaawwwwwwaaA..
  a..AaaaaaaaaA..a
  aA..AAaaaaAA..Aa
  .aA...AaaA...Aa.
  ..aAA.AaaA.AAa..
  ...aaAAaaAAaa...
  ......AeeA......
  .......AA.......
  ................
`);
const SPITTER_B = alt(SPITTER_A, {
  4: '..AaaaaaaaaaaA..',
  5: '..AawwwwwwwwaA..',
  6: '..AawwwkkwwwaA..',
  7: '..AaawwkkwwaaA..',
  13: '......AffA......',
  14: '.......ee.......',
});

const SHIELD_SPR = px(`
  ......cccccccc......
  ....cc........cc....
  ...c..WW........c...
  ..c..W...........c..
  .c..W.............c.
  .c................c.
  c..................c
  c..................c
  c..................c
  c..................c
  c..................c
  c..................c
  c..................c
  c..................c
  .c................c.
  .c.............b..c.
  ..c...........b..c..
  ...c........bb..c...
  ....cc........cc....
  ......cccccccc......
`);

/** A 12x12 power-up capsule: frame plus an 8x8 icon on a coloured background. */
function capsule(bg: string, icon: string[]): string[] {
  const body = icon.map((r) => 'kw' + r.split('').map((c) => (c === '.' ? bg : c)).join('') + 'sk');
  return ['..kkkkkkkk..', '.kwwwwwwwwk.', ...body, '.kssssssssk.', '..kkkkkkkk..'];
}

const CAP_SPR = [
  capsule('B', px(`
    ........
    .W....W.
    WWW..WWW
    .W....W.
    .W....W.
    .W....W.
    .W....W.
    ........
  `)),
  capsule('C', px(`
    ........
    .WWWWWW.
    .W....W.
    .W....W.
    .W....W.
    ..W..W..
    ...WW...
    ........
  `)),
  capsule('G', px(`
    ........
    ...WW...
    ..W..W..
    .W....W.
    ...WW...
    ..W..W..
    .W....W.
    ........
  `)),
  capsule('P', px(`
    ...WW...
    .W.WW.W.
    ..WWWW..
    WWW..WWW
    WWW..WWW
    ..WWWW..
    .W.WW.W.
    ...WW...
  `)),
  capsule('E', px(`
    ........
    .WW..WW.
    WWWWWWWW
    WWWWWWWW
    .WWWWWW.
    ..WWWW..
    ...WW...
    ........
  `)),
];

const BOOM0 = px(`
  ................
  ................
  ................
  ................
  ................
  ......ffff......
  .....fWWWWf.....
  .....fWWWWf.....
  .....fWWWWf.....
  .....fWWWWf.....
  ......ffff......
  ................
  ................
  ................
  ................
  ................
`);

const BOOM1 = px(`
  ................
  .......a........
  ...a...a....a...
  ....a.afa..a....
  .....affffa.....
  ....affWWffa....
  .aaaffWWWWffa...
  ....fWWWWWWfaaa.
  .aaafWWWWWWf....
  ...affWWWWffaaa.
  ....affWWffa....
  .....affffa.....
  ....a..afa.a....
  ...a....a...a...
  ........a.......
  ................
`);

const BOOM2 = px(`
  ................
  ....a..aa..a....
  ..a..aeeeea..a..
  ....aee..eea....
  ...ae......ea...
  .aae........eaa.
  ..e..........e..
  .ae..........ea.
  .ae..........ea.
  ..e..........e..
  .aae........eaa.
  ...ae......ea...
  ....aee..eea....
  ..a..aeeeea..a..
  ....a..aa..a....
  ................
`);

const BOOM3 = px(`
  ................
  ..e....E....e...
  ................
  .....E....E.....
  .E............E.
  ................
  ...E........E...
  ................
  ................
  ...E........E...
  ................
  .E............E.
  .....E....E.....
  ................
  ..e....E....e...
  ................
`);

// ---------------------------------------------------------------- levels

const LEVELS: LevelData[] = [
  level(ID, 'First Contact', [
    '....C..C....',
    '..BMMMMMMB..',
    '..MMMMMMMM..',
    '...MMMMMM...',
    '....MMMM....',
    '............',
  ], { waves: 4, speed: 1, dive: 1 }),
  level(ID, 'Red Stingers', [
    '..C..BB..C..',
    '.DD.MMMM.DD.',
    '.MMMMMMMMMM.',
    '..DMMMMMMD..',
    '...M.MM.M...',
    '............',
  ], { waves: 4, speed: 2, dive: 2 }),
  level(ID, 'The Watchers', [
    '.S..C..C..S.',
    '.BB.SMMS.BB.',
    'DDMMMMMMMMDD',
    '.DMM.MM.MMD.',
    '..MM....MM..',
    '............',
  ], { waves: 4, speed: 3, dive: 2 }),
  level(ID, 'Pincer', [
    'B.S.CBBC.S.B',
    'DD.DMSSMD.DD',
    'DMM.MMMM.MMD',
    '.MMM.DD.MMM.',
    '..MM....MM..',
    '...D....D...',
  ], { waves: 4, speed: 3, dive: 3 }),
  level(ID, 'Twin Hives', [
    '.CBB....BBC.',
    'SDDDS..SDDDS',
    'MDMDM..MDMDM',
    'MMMMM..MMMMM',
    '.MDM....MDM.',
    '..M......M..',
  ], { waves: 4, speed: 4, dive: 4 }),
  level(ID, 'Hive Heart', [
    'S.CBSBBSBC.S',
    'DDSD.BB.DSDD',
    'MDDMMDDMMDDM',
    '.MMDMMMMDMM.',
    '..MMMDDMMM..',
    '...D.MM.D...',
  ], { waves: 3, speed: 5, dive: 5 }),
];

const PROPS: [string, number, number, number][] = [
  // key, default, min, max
  ['waves', 2, 1, 6],
  ['speed', 2, 1, 5],
  ['dive', 2, 1, 5],
];

function validate(lv: LevelData): string[] {
  const errs: string[] = [];
  let aliens = 0;
  let carriers = 0;
  for (const row of lv.tiles) {
    for (const ch of row) {
      if (KIND[ch]) aliens++;
      if (ch === 'C') carriers++;
    }
  }
  if (aliens < 6) errs.push('Place at least 6 aliens');
  if (carriers > 8) errs.push('At most 8 carriers');
  for (const [key, , lo, hi] of PROPS) {
    const v = lv.props?.[key];
    if (v === undefined) continue;
    const n = Number(v);
    if (!Number.isInteger(n) || n < lo || n > hi) errs.push(`Setting "${key}" must be a whole number from ${lo} to ${hi}`);
  }
  return errs;
}

const NAME_A = ['Amber', 'Cobalt', 'Crimson', 'Jade', 'Violet', 'Silver', 'Ashen', 'Golden'];
const NAME_B = ['Drift', 'Veil', 'Reef', 'Halo', 'Maw', 'Spiral', 'Bloom', 'Rift'];

/** Is the slot `h` columns out from the centre (0..5) on row `y` part of formation shape `shape`? */
function inShape(shape: number, h: number, y: number, rows: number): boolean {
  switch (shape) {
    case 0: return h <= (y < 2 ? 5 : 4); // block
    case 1: return h <= 5 - y; // wedge
    case 2: return h <= 2 + 2 * Math.min(y, rows - 1 - y); // diamond
    case 3: return h >= (y === 0 ? 1 : 2) && h <= 5 - (y >> 1); // twin clusters under a bridge
    case 4: return y === 0 || (h + y) % 2 === 0; // checker
    case 5: return y === 0 || h % 2 === 0; // comb
    case 6: return y <= 1 || h >= 4; // arch
    default: return Math.abs(h - y) <= 1; // chevron
  }
}

function generate(seed: number, difficulty = 2): LevelData {
  const r = { rng: seed | 0 };
  const want = Math.round(Number(difficulty));
  const d = Number.isFinite(want) ? Math.max(1, Math.min(5, want)) : 2;
  const n = (seed >>> 0) % 1000;
  const name = `${NAME_A[n % 8]} ${NAME_B[(n >> 3) % 8]} ${n}`;
  const props = { waves: 4, speed: d, dive: d };
  for (let attempt = 0; attempt < 20; attempt++) {
    const rows = Math.min(GH, 3 + ((d + 1) >> 1));
    const shape = rndInt(r, 8);
    // Build the right half (h = columns out from the centre) and mirror it.
    const half: string[][] = Array.from({ length: GH }, () => new Array(GW / 2).fill('.'));
    for (let y = 0; y < rows; y++) {
      // Tougher kinds sit at the back (top); each row mixes at most two kinds in a regular pattern.
      const kindFor = (): string => {
        const v = rndInt(r, 100);
        if (y === 0) return v < 10 + d * 9 ? 'B' : v < 14 + d * 14 ? 'S' : 'M';
        if (y === 1) return v < 25 + d * 3 ? 'D' : v < 25 + d * 8 ? 'S' : v < 25 + d * 12 ? 'B' : 'M';
        if (y < rows - 2) return v < 10 + d * 10 ? 'D' : 'M';
        return v < d * 7 ? 'D' : 'M';
      };
      let main = kindFor();
      let other = rndInt(r, 2) ? kindFor() : main;
      // Gentle levels only sprinkle the heavy kinds in; they never fill a whole row.
      if (d <= 2 && (main === 'B' || main === 'S')) {
        other = main;
        main = 'M';
      }
      const stride = 2 + rndInt(r, 2);
      for (let h = 0; h < GW / 2; h++) if (inShape(shape, h, y, rows)) half[y][h] = h % stride === stride - 1 ? other : main;
    }
    // Carriers ride at the back; harder levels get a second pair.
    half[0][1 + rndInt(r, 4)] = 'C';
    if (d >= 3) half[1][rndInt(r, 5)] = 'C';
    const tiles = half.map((row) => [...row].reverse().join('') + row.join(''));
    const aliens = tiles.join('').replace(/\./g, '').length;
    // Big formations get one wave fewer so a match stays a sensible length.
    const lv = level(ID, name, tiles, { ...props, waves: aliens > 40 ? 3 : props.waves });
    if (validate(lv).length === 0 && aliens >= 14) return lv;
  }
  return { ...LEVELS[0], name, props };
}

// ---------------------------------------------------------------- rules

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** A numeric level setting, forced into its legal range. */
function prop(lv: LevelData, idx: number): number {
  const [key, def, lo, hi] = PROPS[idx];
  const v = Math.round(Number(lv.props?.[key] ?? def));
  return v >= lo && v <= hi ? v : v > hi ? hi : v < lo ? lo : def;
}

/** Waves to clear: the level's setting plus one for every extra pilot, so bigger crews get a full match. */
function waveCount(lv: LevelData, players: number): number {
  return Math.min(8, prop(lv, 0) + Math.max(0, players - 1));
}

/**
 * How far the swarm has heated up: 0 on the first wave, rising by the last wave to what a lone
 * pilot would face there. Extra waves for a bigger crew stretch the climb instead of steepening it.
 */
function heat(s: S, lv: LevelData): number {
  return Math.floor((s.wave * prop(lv, 0)) / waveCount(lv, s.ships.length));
}

function kindAt(lv: LevelData, i: number): number {
  const row = lv.tiles[(i / GW) | 0];
  return (row && KIND[row[i % GW]]) || 0;
}

function fill(lv: LevelData): number[] {
  const grid: number[] = [];
  for (let i = 0; i < GW * GH; i++) grid.push(HP[kindAt(lv, i)]);
  return grid;
}

const isHome = (g: number) => g > 0 && g < AWAY;

/** Formation drift in pixels for a sway phase (a triangle wave). */
function swayPx(sway: number): number {
  return (sway < 2 * SWAY ? sway - SWAY : 3 * SWAY - sway) >> 4;
}

function slotX(s: S, c: number): number {
  return FX0 + c * CW + swayPx(s.sway);
}

/** Slot height in pixels. While a wave flies in, columns drop into place from the wings inward. */
function slotY(s: S, c: number, r: number): number {
  const k = s.intro - Math.abs(2 * c - (GW - 1)) * 3;
  return FY0 + r * CH - (k > 0 ? k * 3 : 0);
}

function diverX(s: S, d: Diver): number {
  return d.ph === 3 ? slotX(s, d.i % GW) * 16 + d.x : d.x;
}

function diverY(s: S, d: Diver): number {
  return d.ph === 3 ? slotY(s, d.i % GW, (d.i / GW) | 0) * 16 + d.y : d.y;
}

function spawnX(i: number, players: number): number {
  return (Math.floor(((i + 1) * VW) / (players + 1)) - 8) * 16;
}

function init(o: { level: LevelData; players: number; seed: number }): S {
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    grid: fill(o.level),
    ships: [], divers: [], shots: [], bolts: [], caps: [], rings: [], fx: [],
    wave: 0, sway: SWAY, intro: INTRO, diveCd: 70, spitCd: 110,
    scores: new Array(o.players).fill(0),
    over: 0, overT: 0,
  };
  for (let i = 0; i < o.players; i++) {
    s.ships.push({
      x: spawnX(i, o.players), y: BAND_BOT - 8 * 16, alive: true, lives: 3, inv: 90, resp: 0, cd: 0,
      dbl: 0, fast: 0, sh: 0, pulse: 1, pi: 0,
    });
  }
  return s;
}

function addFx(s: S, x: number, y: number, kind: number): void {
  if (s.fx.length < 24) s.fx.push({ x, y, kind, ttl: kind === 2 ? 24 : kind === 1 ? 15 : 6 });
}

/** One point of damage to the alien of slot `i`, drawn at pixel (x, y). Returns true if it died. */
function damage(s: S, lv: LevelData, i: number, by: number, x: number, y: number, bonus: boolean): boolean {
  const k = kindAt(lv, i);
  const hp = (s.grid[i] & 15) - 1;
  if (hp > 0) {
    s.grid[i] = (s.grid[i] & AWAY) | hp;
    addFx(s, x, y, 0);
    s.sfx.push('tink');
    return false;
  }
  s.grid[i] = 0;
  if (by >= 0 && by < s.scores.length) s.scores[by] += POINTS[k] * (bonus ? 2 : 1);
  addFx(s, x, y, 1);
  sfxFor(s, by, 'boom');
  if (k === CARRIER && s.caps.length < 6) {
    const v = rndInt(s, 20);
    const hurt = s.ships.some((p) => p.lives < 3);
    const kind = v < 1 && hurt ? CAP_LIFE : v < 7 ? CAP_DOUBLE : v < 12 ? CAP_SHIELD : v < 16 ? CAP_SPEED : CAP_PULSE;
    s.caps.push({ x: x + 2, y: y + 2, kind });
    s.sfx.push('pickup');
  }
  return true;
}

function killShip(s: S, p: Ship, slot: number): void {
  p.alive = false;
  p.lives--;
  p.resp = p.lives > 0 ? 100 : 0;
  p.dbl = 0;
  p.fast = 0;
  p.sh = 0;
  addFx(s, p.x >> 4, p.y >> 4, 2);
  sfxFor(s, slot, 'die');
}

/** Enemy shot from (x, y) angled towards (tx, ty), all in sixteenths. */
function bolt(s: S, x: number, y: number, tx: number, ty: number, v: number, spread: number, c: number): void {
  const dy = Math.max(ty - y, 32 * 16);
  const lim = (v * 3) >> 2;
  const vx = clamp(Math.trunc(((tx - x) * v) / dy), -lim, lim) + spread;
  s.bolts.push({ x, y, vx, vy: v, c });
}

function launch(s: S, i: number, k: number, tg: number, tx: number, dir: number, shots: number): void {
  const c = i % GW;
  s.grid[i] |= AWAY;
  s.divers.push({
    i, k, x: slotX(s, c) * 16, y: slotY(s, c, (i / GW) | 0) * 16,
    vx: dir * 18, vy: -30, ph: 0, tx, tg, cd: 8, n: shots,
  });
}

/** Send one alien (and a brute's escorts) into a dive at a random living ship. */
function startDive(s: S, lv: LevelData, live: number[], dv: number): void {
  let total = 0;
  for (let i = 0; i < s.grid.length; i++) if (isHome(s.grid[i])) total += WEIGHT[kindAt(lv, i)];
  if (total === 0) return;
  let roll = rndInt(s, total);
  let at = -1;
  for (let i = 0; i < s.grid.length && at < 0; i++) {
    if (!isHome(s.grid[i])) continue;
    roll -= WEIGHT[kindAt(lv, i)];
    if (roll < 0) at = i;
  }
  if (at < 0) return;
  const k = kindAt(lv, at);
  const c = at % GW;
  const r = (at / GW) | 0;
  const sx = slotX(s, c) * 16;
  const tg = live.length ? live[rndInt(s, live.length)] : -1;
  const tx = tg >= 0 ? s.ships[tg].x : sx;
  // Peel away from the target first so the swoop curves back in; never off the side of the screen.
  let dir = tx > sx ? -1 : tx < sx ? 1 : rndInt(s, 2) ? 1 : -1;
  if (sx < 40 * 16) dir = 1;
  else if (sx > (VW - 56) * 16) dir = -1;
  launch(s, at, k, tg, tx, dir, SHOTS[k] + (k === MITE && dv >= 6 ? 1 : 0));
  s.sfx.push('bounce');
  if (k !== BRUTE) return;
  // A brute brings up to two neighbours along, flying its line in formation.
  let escorts = 0;
  for (const [dc, dr] of [[-1, 1], [1, 1], [-1, 0], [1, 0]]) {
    const ec = c + dc, er = r + dr;
    if (escorts >= 2 || ec < 0 || ec >= GW || er >= GH) continue;
    const j = er * GW + ec;
    const ek = kindAt(lv, j);
    if (!isHome(s.grid[j]) || (ek !== MITE && ek !== DARTER)) continue;
    launch(s, j, BRUTE, tg, tx + dc * CW * 16, dir, 0);
    escorts++;
  }
}

function step(s: S, inputs: number[], lv: LevelData): void {
  // Effects always animate, even after the match is decided.
  for (const f of s.fx) f.ttl--;
  s.fx = s.fx.filter((f) => f.ttl > 0);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }

  const waves = waveCount(lv, s.ships.length);
  const sv = Math.min(9, prop(lv, 1) + heat(s, lv)); // speed level, rising as waves go by
  const dv = Math.min(9, prop(lv, 2) + heat(s, lv)); // dive level, likewise

  s.sway = (s.sway + 3 + sv) % (4 * SWAY);
  if (s.intro > 0) s.intro--;

  // Ships
  for (let i = 0; i < s.ships.length; i++) {
    const p = s.ships[i];
    const inp = inputs[i] | 0;
    const was = p.pi;
    p.pi = inp;
    if (!p.alive) {
      if (p.resp > 0 && --p.resp === 0) {
        p.x = spawnX(i, s.ships.length);
        p.y = BAND_BOT - 8 * 16;
        p.alive = true;
        p.inv = 150;
        p.cd = 0;
        p.pulse = Math.max(p.pulse, 1);
      }
      continue;
    }
    if (p.inv > 0) p.inv--;
    if (p.sh > 0) p.sh--;
    if (p.cd > 0) p.cd--;
    const v = p.fast ? FAST_V : SHIP_V;
    if (inp & BTN.LEFT) p.x -= v;
    if (inp & BTN.RIGHT) p.x += v;
    if (inp & BTN.UP) p.y -= 24;
    if (inp & BTN.DOWN) p.y += 24;
    p.x = clamp(p.x, MIN_X, MAX_X);
    p.y = clamp(p.y, BAND_TOP, BAND_BOT);
    if (inp & BTN.A && p.cd === 0) {
      let mine = 0;
      for (const b of s.shots) if (b.o === i) mine++;
      const n = p.dbl ? 2 : 1;
      if (mine < 2 * n) {
        const x = (p.x >> 4) + 8, y = (p.y >> 4) - 2;
        if (p.dbl) s.shots.push({ x: x - 5, y: y + 4, o: i }, { x: x + 5, y: y + 4, o: i });
        else s.shots.push({ x, y, o: i });
        p.cd = 10;
        sfxFor(s, i, 'shoot');
      }
    }
    if (inp & BTN.B && !(was & BTN.B) && p.pulse > 0) {
      p.pulse--;
      s.rings.push({ x: (p.x >> 4) + 8, y: (p.y >> 4) + 8, t: 0, o: i });
      s.sfx.push('zap');
    }
  }

  const live: number[] = [];
  let active = 0;
  for (let i = 0; i < s.ships.length; i++) {
    if (s.ships[i].alive) live.push(i);
    if (s.ships[i].lives > 0) active++;
  }
  const boltCap = Math.min(16, 4 + dv + active);
  const boltV = 24 + sv * 3;

  // Pulses: a growing ring that eats enemy shots and scares divers back up.
  for (const g of s.rings) {
    g.t++;
    const rad = 10 + g.t * 4;
    for (const b of s.bolts) {
      const dx = (b.x >> 4) - g.x, dy = (b.y >> 4) - g.y;
      if (b.vy > 0 && dx * dx + dy * dy <= rad * rad) {
        b.vy = 0;
        if (g.o < s.scores.length) s.scores[g.o] += 5;
      }
    }
    for (const d of s.divers) {
      if (d.ph > 1) continue;
      const dx = (d.x >> 4) + 8 - g.x, dy = (d.y >> 4) + 8 - g.y;
      if (dx * dx + dy * dy <= rad * rad) {
        d.ph = 2;
        d.vy = Math.min(d.vy, 0);
        d.n = 0;
      }
    }
  }
  s.rings = s.rings.filter((g) => g.t < 15);

  // Player shots
  for (const b of s.shots) {
    b.y -= SHOT_V;
    if (b.y < 14) {
      b.o = -1;
      continue;
    }
    let hit = false;
    for (const d of s.divers) {
      if (d.ph > 3) continue;
      const x = diverX(s, d) >> 4, y = diverY(s, d) >> 4;
      if (!overlap(b.x - 1, b.y, 2, 8, x + 2, y + 2, 12, 12)) continue;
      if (damage(s, lv, d.i, b.o, x, y, true)) d.ph = 9;
      hit = true;
      break;
    }
    for (let i = 0; i < s.grid.length && !hit; i++) {
      if (!isHome(s.grid[i])) continue;
      const c = i % GW;
      const x = slotX(s, c), y = slotY(s, c, (i / GW) | 0);
      if (y < 12 || !overlap(b.x - 1, b.y, 2, 8, x + 2, y + 2, 12, 12)) continue;
      damage(s, lv, i, b.o, x, y, false);
      hit = true;
    }
    if (hit) b.o = -1;
  }
  s.shots = s.shots.filter((b) => b.o >= 0);

  // The swarm picks its moments: more dives as the wave thins out and as the level heats up.
  if (s.intro === 0) {
    let total = 0, left = 0;
    const spitters: number[] = [];
    for (let i = 0; i < s.grid.length; i++) {
      const k = kindAt(lv, i);
      if (k) total++;
      if (s.grid[i]) left++;
      if (k === SPITTER && isHome(s.grid[i])) spitters.push(i);
    }
    if (s.diveCd > 0) s.diveCd--;
    else {
      const cap = Math.min(8, 1 + ((dv + 1) >> 1) + Math.max(0, active - 1));
      if (s.divers.length < cap) startDive(s, lv, live, dv);
      // Half the wait when the wave is nearly gone; shorter too when more pilots share the heat.
      const thin = ((150 - dv * 14) * (8 + Math.floor((8 * left) / Math.max(1, total)))) >> 4;
      const base = Math.floor((thin * 4) / (3 + Math.max(1, active)));
      s.diveCd = Math.max(14, left <= 4 ? Math.min(base, 24) : base) + rndInt(s, 24);
    }
    if (s.spitCd > 0) s.spitCd--;
    else {
      if (spitters.length && live.length && s.bolts.length < boltCap) {
        const i = spitters[rndInt(s, spitters.length)];
        const c = i % GW;
        const t = s.ships[live[rndInt(s, live.length)]];
        bolt(s, (slotX(s, c) + 8) * 16, (slotY(s, c, (i / GW) | 0) + 14) * 16, t.x + 8 * 16, t.y + 8 * 16, boltV, 0, 1);
        s.sfx.push('blip');
      }
      // More spitters spit more often, up to a point.
      s.spitCd = Math.floor((Math.max(44, 170 - dv * 14) * 4) / (3 + Math.min(5, spitters.length))) + rndInt(s, 30);
    }
  }

  // Divers
  for (const d of s.divers) {
    if (d.ph > 3) continue;
    const k = d.k;
    const c = d.i % GW;
    const tg = d.tg >= 0 && s.ships[d.tg].alive ? s.ships[d.tg] : null;
    if (d.ph === 0) {
      // Peel off: a hop up and out that tips over into the dive.
      d.vy += 2;
      d.x += d.vx;
      d.y += d.vy;
      if (d.vy >= DIVE_VY[k] + sv * 2) d.ph = 1;
    } else if (d.ph === 1) {
      // Swoop: steady descent while a spring pulls sideways towards the target line.
      // Darters keep tracking their ship until they are nearly on it, then commit.
      if (k === DARTER && tg && d.y < tg.y - 44 * 16) d.tx = tg.x;
      d.vx = clamp(d.vx + clamp((d.tx - d.x) >> 5, -DIVE_AX[k], DIVE_AX[k]), -DIVE_VX[k], DIVE_VX[k]);
      if (k === DARTER) d.vx -= d.vx >> 3;
      d.x += d.vx;
      d.y += d.vy;
      if (d.n > 0 && d.y > 40 * 16 && d.y < 150 * 16) {
        if (d.cd > 0) d.cd--;
        else if (s.bolts.length < boltCap) {
          const mx = d.x + 8 * 16, my = d.y + 14 * 16;
          const ax = tg ? tg.x + 8 * 16 : mx, ay = tg ? tg.y + 8 * 16 : BAND_BOT;
          if (k === BRUTE) for (const sp of [-12, 0, 12]) bolt(s, mx, my, ax, ay, boltV, sp, 0);
          else bolt(s, mx, my, (mx + ax) >> 1, ay, boltV, 0, 0);
          d.n--;
          d.cd = 34;
          s.sfx.push('blip');
        }
      }
      if (d.y >= (TURN_Y[k] + ((d.i * 7) % 20)) * 16) d.ph = 2;
      else if (d.y > (VH + 4) * 16) {
        // Gone through the floor: come back in over the top.
        d.y = -24 * 16;
        d.x -= slotX(s, c) * 16;
        d.y -= slotY(s, c, (d.i / GW) | 0) * 16;
        d.vx = 0;
        d.ph = 3;
      }
    } else if (d.ph === 2) {
      // Pull up: brake, climb and lean back towards the slot.
      const hx = slotX(s, c) * 16;
      d.vy -= 3;
      d.vx = clamp(d.vx + clamp((hx - d.x) >> 5, -3, 3), -36, 36);
      d.x += d.vx;
      d.y += d.vy;
      if (d.vy <= -36) {
        d.x -= hx;
        d.y -= slotY(s, c, (d.i / GW) | 0) * 16;
        d.ph = 3;
      }
    } else {
      // Fly home: steer towards the slot, easing in.
      const wx = clamp(Math.trunc(-d.x / 8), -48, 48), wy = clamp(Math.trunc(-d.y / 8), -44, 44);
      d.vx += clamp(wx - d.vx, -4, 4);
      d.vy += clamp(wy - d.vy, -4, 4);
      d.x += d.vx;
      d.y += d.vy;
      if (Math.abs(d.x) < 24 && Math.abs(d.y) < 24) {
        s.grid[d.i] &= 15;
        d.ph = 9;
      }
    }
  }

  // Enemy shots
  for (const b of s.bolts) {
    if (b.vy === 0) continue;
    b.x += b.vx;
    b.y += b.vy;
    if (b.y > 230 * 16 || b.x < -4 * 16 || b.x > (VW + 4) * 16) b.vy = 0;
  }

  // What hits the ships
  for (let i = 0; i < s.ships.length; i++) {
    const p = s.ships[i];
    if (!p.alive || p.inv > 0) continue;
    const bx = (p.x >> 4) + 3, by = (p.y >> 4) + 4;
    let hit = false;
    for (const b of s.bolts) {
      if (hit || b.vy === 0 || !overlap(bx, by, 10, 10, (b.x >> 4) - 1, (b.y >> 4) - 2, 3, 5)) continue;
      b.vy = 0;
      hit = true;
    }
    for (const d of s.divers) {
      if (hit || d.ph > 3) continue;
      const x = diverX(s, d) >> 4, y = diverY(s, d) >> 4;
      if (!overlap(bx, by, 10, 10, x + 3, y + 3, 10, 10)) continue;
      if (damage(s, lv, d.i, -1, x, y, true)) d.ph = 9; // ramming earns nothing
      hit = true;
    }
    if (!hit) continue;
    if (p.sh > 0) {
      p.sh = 0;
      p.inv = 50;
      addFx(s, p.x >> 4, p.y >> 4, 0);
      sfxFor(s, i, 'hurt');
    } else killShip(s, p, i);
  }
  s.bolts = s.bolts.filter((b) => b.vy > 0);
  s.divers = s.divers.filter((d) => d.ph <= 3);

  // Capsules
  for (const k of s.caps) {
    k.y++;
    for (const p of s.ships) {
      if (k.kind < 0 || !p.alive || !overlap((p.x >> 4) + 1, (p.y >> 4) + 1, 14, 14, k.x, k.y, 12, 12)) continue;
      if (k.kind === CAP_DOUBLE) p.dbl = 1;
      else if (k.kind === CAP_SHIELD) p.sh = 900;
      else if (k.kind === CAP_SPEED) p.fast = 1;
      else if (k.kind === CAP_PULSE) p.pulse = Math.min(3, p.pulse + 1);
      else p.lives = Math.min(5, p.lives + 1);
      s.scores[s.ships.indexOf(p)] += 50;
      sfxFor(s, s.ships.indexOf(p), 'power');
      k.kind = -1;
    }
  }
  s.caps = s.caps.filter((k) => k.kind >= 0 && k.y < 230);

  // Outcome
  if (s.ships.every((p) => !p.alive && p.lives <= 0)) {
    s.over = 1;
    s.overT = 150;
    s.sfx.push('lose');
  } else if (s.grid.every((g) => g === 0)) {
    if (s.wave + 1 >= waves) {
      s.over = 2;
      s.overT = 150;
      s.bolts = [];
      s.sfx.push('win');
    } else {
      // Next wave: the swarm refills and comes back faster. Fallen pilots rejoin with one life.
      s.wave++;
      s.grid = fill(lv);
      s.intro = INTRO + 40;
      s.diveCd = 50;
      s.spitCd = 80;
      for (let i = 0; i < s.ships.length; i++) {
        const p = s.ships[i];
        if (p.lives > 0) s.scores[i] += 100;
        else {
          p.lives = 1;
          p.resp = 40;
        }
      }
      s.sfx.push('start');
    }
  }
}

// ---------------------------------------------------------------- computer player

function bot(s: S, slot: number, lv: LevelData): number {
  const p = s.ships[slot];
  if (!p || !p.alive || s.over) return 0;
  const sv = Math.min(9, prop(lv, 1) + heat(s, lv));
  const speed = p.fast ? FAST_V : SHIP_V;
  const py = p.y >> 4;
  const HORIZON = 30;

  // Where every threat will be over the next half second: per tick, a flat list of x, y, w, h.
  const boxes: number[][] = [];
  for (let t = 0; t <= HORIZON; t++) boxes.push([]);
  if (p.inv < 20) {
    for (const b of s.bolts) {
      for (let t = 1; t <= HORIZON; t++) boxes[t].push(((b.x + b.vx * t) >> 4) - 3, ((b.y + b.vy * t) >> 4) - 4, 7, 9);
    }
    for (const d of s.divers) {
      if (d.ph > 2) continue;
      const k = d.k;
      let x = d.x, y = d.y, vx = d.vx, vy = d.vy, ph = d.ph;
      const tx = k === DARTER && d.tg === slot ? p.x : d.tx;
      for (let t = 1; t <= HORIZON && ph <= 2; t++) {
        if (ph === 0) {
          vy += 2;
          if (vy >= DIVE_VY[k] + sv * 2) ph = 1;
        } else if (ph === 1) {
          vx = clamp(vx + clamp((tx - x) >> 5, -DIVE_AX[k], DIVE_AX[k]), -DIVE_VX[k], DIVE_VX[k]);
          if (k === DARTER) vx -= vx >> 3;
          if (y >= (TURN_Y[k] + ((d.i * 7) % 20)) * 16) ph = 2;
        } else {
          vy -= 3;
          if (vy <= -36) ph = 3;
        }
        x += vx;
        y += vy;
        boxes[t].push((x >> 4) - 1, (y >> 4) - 1, 18, 18);
      }
    }
  }
  /** Cost of holding a direction: 1000 or more means something lands within a few ticks. */
  const danger = (dir: number): number => {
    let cost = 0;
    for (let t = 1; t <= HORIZON; t++) {
      const x = clamp(p.x + dir * speed * t, MIN_X, MAX_X) >> 4;
      const bx = boxes[t];
      for (let j = 0; j < bx.length; j += 4) {
        if (overlap(x + 2, py + 3, 12, 12, bx[j], bx[j + 1], bx[j + 2], bx[j + 3])) cost += t <= 6 ? 1000 : 50 - t;
      }
    }
    return cost;
  };

  // Where to be: under a falling capsule, else lined up with the nearest alien (leading the sway).
  let goal = -1;
  let best = 1e9;
  let crew = 0, rank = 0;
  for (let j = 0; j < s.ships.length; j++) {
    if (!s.ships[j].alive) continue;
    crew++;
    if (j < slot) rank++;
  }
  for (const k of s.caps) {
    const need = (k.x - 2) * 16;
    const dist = Math.abs(need - p.x);
    // The nearest pilot fetches it.
    if (s.ships.some((q, j) => j !== slot && q.alive && (Math.abs(need - q.x) < dist || (Math.abs(need - q.x) === dist && j < slot)))) continue;
    if (k.y > 40 && dist < best && dist / speed < py - k.y + 24) {
      best = dist;
      goal = need;
    }
  }
  if (goal < 0) {
    const rate = 3 + sv;
    for (let i = 0; i < s.grid.length; i++) {
      if (!isHome(s.grid[i])) continue;
      const c = i % GW;
      const y = slotY(s, c, (i / GW) | 0);
      if (y < 0) continue;
      const ticks = Math.max(0, Math.floor((py - y - 12) / SHOT_V));
      const need = (FX0 + c * CW + swayPx((s.sway + rate * ticks) % (4 * SWAY))) * 16;
      // Each pilot works its own stretch of the formation first, so the crew spreads out.
      const dist = Math.abs(need - p.x) + (Math.floor((c * crew) / GW) === rank ? 0 : 400 * 16);
      if (dist < best) {
        best = dist;
        goal = need;
      }
    }
  }
  if (goal < 0) {
    for (const d of s.divers) {
      const need = diverX(s, d);
      const dist = Math.abs(need - p.x);
      if (dist < best) {
        best = dist;
        goal = need;
      }
    }
  }

  const dead = (speed >> 1) + 4;
  const want = goal < 0 ? 0 : goal > p.x + dead ? 1 : goal < p.x - dead ? -1 : 0;
  const cost = [danger(-1), danger(0), danger(1)];
  let dir = want;
  let least = cost[want + 1];
  if (least > 0) {
    // Not safe: take the safest option, preferring to hold still, then the side we wanted anyway.
    const side = want || ((s.t >> 5) & 1 ? 1 : -1);
    for (const c of [0, side, -side]) {
      if (cost[c + 1] < least) {
        least = cost[c + 1];
        dir = c;
      }
    }
  }
  let out = BTN.A;
  if (dir < 0) out |= BTN.LEFT;
  else if (dir > 0) out |= BTN.RIGHT;
  if (p.y < BAND_BOT) out |= BTN.DOWN;
  if (least >= 1000 && p.pulse > 0 && p.sh === 0 && !(p.pi & BTN.B)) out |= BTN.B;
  return out;
}

// ---------------------------------------------------------------- drawing

const STAR_COL = ['#2c3350', '#5a6788', '#aab4c4'];
const BOLT_COL = ['#ff9a3c', '#ff5d8f'];

// A circle as 24 points scaled by 64 (a lookup table: the rules use no trigonometry).
const ARC = [[64, 0], [62, 17], [55, 32], [45, 45], [32, 55], [17, 62]];
const ARC_HALF = [[63, 8], [59, 24], [51, 39], [39, 51], [24, 59], [8, 63]]; // the same, half a step round
const CIRCLE: number[][] = [];
const CIRCLE_HALF: number[][] = [];
for (const [a, b] of ARC) CIRCLE.push([a, b], [-b, a], [-a, -b], [b, -a]);
for (const [a, b] of ARC_HALF) CIRCLE_HALF.push([a, b], [-b, a], [-a, -b], [b, -a]);

function drawAlien(g: Gfx, k: number, x: number, y: number, frame: number, hurt: boolean, flipY: boolean): void {
  if (y < -16 || y > VH) return;
  g.spr(SPR[k] + (frame ? 'B' : 'A'), x, y, { swap: hurt ? 'hurt' : undefined, flipY });
}

function draw(s: S, g: Gfx, viewer: number, lv: LevelData): void {
  g.clear('#070812');

  // Starfield: three layers drifting at different speeds, positions hashed from the star index.
  for (let i = 0; i < 66; i++) {
    const h = Math.imul(i + 1, 0x9e3779b1) >>> 0;
    const layer = i % 3;
    const y = ((h >>> 9) + ((s.t * (layer + 1)) >> 2)) % VH;
    const twinkle = layer === 2 && ((s.t >> 3) + i) % 11 === 0;
    g.rect(h % VW, y, 1, layer === 2 ? 2 : 1, twinkle ? '#ffffff' : STAR_COL[layer]);
  }

  // Formation
  for (let i = 0; i < s.grid.length; i++) {
    const v = s.grid[i];
    if (!isHome(v)) continue;
    const k = kindAt(lv, i);
    if (!k) continue;
    const c = i % GW, r = (i / GW) | 0;
    drawAlien(g, k, slotX(s, c), slotY(s, c, r), ((s.t >> 4) + c + r) & 1, v < HP[k], false);
  }
  // Divers
  for (const d of s.divers) {
    const k = kindAt(lv, d.i);
    if (!k) continue;
    drawAlien(g, k, diverX(s, d) >> 4, diverY(s, d) >> 4, (s.t >> 2) & 1, (s.grid[d.i] & 15) < HP[k], d.ph >= 2 && d.vy < 0);
  }

  for (const k of s.caps) {
    if (k.kind < 0) continue;
    g.spr(`cap${k.kind}`, k.x + (((s.t >> 3) & 3) === 1 ? 1 : ((s.t >> 3) & 3) === 3 ? -1 : 0), k.y);
  }

  for (const b of s.shots) {
    g.rect(b.x - 1, b.y, 2, 5, '#fff4d6');
    g.rect(b.x - 1, b.y + 5, 2, 3, PLAYER_COLORS[b.o] ?? '#ffffff');
  }
  for (const b of s.bolts) {
    const x = b.x >> 4, y = b.y >> 4;
    g.rect(x - 1, y - 2, 3, 5, BOLT_COL[b.c] ?? BOLT_COL[0]);
    g.rect(x, y - 1, 1, 3, '#fff4d6');
  }

  // Ships
  for (let i = 0; i < s.ships.length; i++) {
    const p = s.ships[i];
    if (!p.alive) continue;
    const x = p.x >> 4, y = p.y >> 4;
    if (p.inv === 0 || (s.t >> 1) & 3) {
      g.spr((s.t >> 2) & 1 ? 'shipB' : 'shipA', x, y, { swap: i === 0 ? undefined : `p${i}` });
      if (p.dbl) {
        // Twin guns on the wings.
        g.rect(x + 3, y + 3, 1, 4, '#fff4d6');
        g.rect(x + 12, y + 3, 1, 4, '#fff4d6');
      }
      if (p.fast) {
        // Afterburner.
        g.rect(x + 6, y + 15, 1, 2 + ((s.t >> 1) & 1), '#3ad6c6');
        g.rect(x + 9, y + 15, 1, 2 + ((s.t >> 1) & 1), '#3ad6c6');
      }
    }
    if (p.sh > 0 && (p.sh > 150 || (s.t >> 2) & 1)) g.spr('shield', x - 2, y - 2);
    if (i === viewer && p.inv > 0) {
      // A little arrow so you can find your own ship after (re)spawning.
      g.rect(x + 5, y - 8, 6, 2, PLAYER_COLORS[i]);
      g.rect(x + 6, y - 6, 4, 1, PLAYER_COLORS[i]);
      g.rect(x + 7, y - 5, 2, 1, PLAYER_COLORS[i]);
    }
  }

  for (const r of s.rings) {
    const rad = 10 + r.t * 4;
    const col = r.t < 5 ? '#ffffff' : r.t < 11 ? '#3ad6c6' : '#1b8c84';
    for (const [a, b] of CIRCLE) g.rect(r.x + ((a * rad) >> 6) - 1, r.y + ((b * rad) >> 6) - 1, 3, 3, col);
    for (const [a, b] of CIRCLE_HALF) {
      g.rect(r.x + ((a * (rad - 4)) >> 6) - 1, r.y + ((b * (rad - 4)) >> 6) - 1, 2, 2, r.t < 11 ? '#3ad6c6' : '#1b8c84');
      if (r.t > 3) g.rect(r.x + ((a * (rad - 11)) >> 6), r.y + ((b * (rad - 11)) >> 6), 1, 1, '#1b8c84');
    }
  }

  for (const f of s.fx) {
    const spr = f.kind === 2 ? (f.ttl > 18 ? 'boom0' : f.ttl > 12 ? 'boom1' : f.ttl > 6 ? 'boom2' : 'boom3')
      : f.kind === 1 ? (f.ttl > 10 ? 'boom0' : f.ttl > 5 ? 'boom1' : 'boom2')
      : 'boom0';
    g.spr(spr, f.x, f.y);
  }

  // HUD
  g.rect(0, 0, VW, 23, '#0b0c18');
  g.rect(0, 23, VW, 1, '#23263a');
  g.rect(0, 229, VW, 11, '#0b0c18');
  for (let i = 0; i < s.ships.length; i++) {
    const p = s.ships[i];
    const x = 8 + i * 62;
    g.text(`P${i + 1} ${pad(s.scores[i], 5)}`, x, 3, PLAYER_COLORS[i]);
    if (p.lives > 0) {
      g.text(`♥${p.lives}`, x, 13, '#e43b44');
      // Pulses left, under the drawing the B button wears.
      g.spr('btnB', x + 14, 12, { swap: p.pulse > 0 ? 'ready' : 'spent' });
      g.text(`${p.pulse}`, x + 24, 13, p.pulse > 0 ? '#3ad6c6' : '#4a5068');
      g.text((p.dbl ? 'D' : '') + (p.fast ? 'F' : '') + (p.sh > 0 ? 'S' : ''), x + 32, 13, '#aab4c4');
    } else g.text('OUT', x, 13, '#6b7890');
    if (i === viewer) g.rect(x, 21, 47, 1, PLAYER_COLORS[i]);
  }
  const waves = waveCount(lv, s.ships.length);
  g.text(lv.name.slice(0, 28), 8, 232, '#6b7890');
  g.text(`WAVE ${s.wave + 1}/${waves}`, VW - 8, 232, '#aab4c4', { align: 'right' });

  if (s.over) {
    g.rect(40, 100, 176, 40, '#0b0c18');
    g.rect(40, 100, 176, 1, s.over === 2 ? '#63c74d' : '#e43b44');
    g.rect(40, 139, 176, 1, s.over === 2 ? '#63c74d' : '#e43b44');
    g.text(s.over === 2 ? 'SWARM CLEARED' : 'FLEET LOST', VW / 2, 113, s.over === 2 ? '#63c74d' : '#e43b44', { align: 'center', scale: 2 });
  } else if (s.intro > 24) {
    const last = waves > 1 && s.wave + 1 === waves;
    g.text(last ? 'FINAL WAVE' : `WAVE ${s.wave + 1}`, VW / 2, 138, last ? '#ff9a3c' : '#fff4d6', { align: 'center', scale: 2 });
    if (s.wave === 0) g.text(lv.name, VW / 2, 158, '#6b7890', { align: 'center' });
  }
}

/** Deep space: a slow, thin line a long way above a figure that never stops turning. D minor. */
const SWARM_TUNE: Tune = {
  bpm: 138,
  key: 'D E F G A A# C C#',
  tracks: [
    {
      wave: 'pulse12', env: 'lead', vol: 0.08,
      notes: `
        D5 - - - - - F5 - A5 - - - - - G5 - |
        F5 - - - - - E5 - D5 - - - . . . . |
        D5 - - - - - F5 - A#5 - - - - - A5 - |
        G5 - - - - - E5 - C5 - - - . . E5 - |
        F5 - - - A5 - - - D6 - - - - - C6 - |
        A5 - - - - - F5 - D5 - - - . . . . |
        G5 - - - A#5 - - - D6 - - - A#5 - G5 - |
        A5 - - - - - E5 - C#5 - - - E5 - A5 -`,
    },
    {
      wave: 'square', env: 'pluck', vol: 0.028,
      notes: riff('1 2 3 4 3 2 1 2 3 4 3 2 1 2 3 2', 'D4 F4 A4 D5', 'D4 F4 A4 D5', 'A#3 D4 F4 A#4', 'C4 E4 G4 C5', 'D4 F4 A4 D5', 'D4 F4 A4 D5', 'G3 A#3 D4 G4', 'A3 C#4 E4 A4'),
    },
    {
      wave: 'bass', env: 'bass', vol: 0.15,
      notes: riff('1 . 1 . 1 . 1 . 1 . 1 . 1 . 2 .', 'D3 A2', 'D3 A2', 'A#2 F2', 'C3 G2', 'D3 A2', 'D3 A2', 'G2 D3', 'A2 E3'),
    },
  ],
  drums: new Array(8).fill('k . h . h . h . k . h . h . h h').join(' | '),
  drumVol: 0.6,
};

/** Music only: the tune plays for everyone for as long as the swarm is fought. */
const lasting = (s: S): Lasting[] => (s.over ? [] : [{ k: 'tune', tune: 'swarm', a: 1 }]);

export const swarm: GameDef<S> = {
  id: ID,
  name: 'Nova Swarm',
  tagline: 'They dive. You dodge. Everybody shoots.',
  genre: 'Fixed shooter',
  howTo: ['D-PAD fly', 'A fire', 'B pulse: wipes shots, scares divers', 'Pop green pods for power-ups'],
  buttons: { a: { does: 'FIRE', icon: 'btnA' }, b: { does: 'PULSE', icon: 'btnB' } },
  // The ship flies in every direction.
  ways: 'eight',
  minPlayers: 1,
  maxPlayers: 4,
  coop: true,
  view: { w: VW, h: VH },
  palette: {
    k: '#14151f', w: '#fff4d6', W: '#ffffff', y: '#f2c14e', o: '#c8862a',
    s: '#aab4c4', S: '#6b7890', b: '#6fb3ff', B: '#2f6fd0', c: '#3ad6c6',
    C: '#1b8c84', e: '#e43b44', E: '#8f1d2c', p: '#9a6cf0', P: '#5a3aa8',
    g: '#63c74d', G: '#2e8b3d', a: '#ff9a3c', A: '#b4502e', f: '#ffe478',
  },
  swaps: {
    p1: { y: '#63c74d', o: '#2e8b3d' },
    p2: { y: '#6fb3ff', o: '#2f6fd0' },
    p3: { y: '#ff77a8', o: '#b0305c' },
    hurt: { p: '#d6c8ff', P: '#8f7fd0', g: '#d4f0a8', G: '#7fae6a' },
    ready: { w: '#3ad6c6' },
    spent: { w: '#4a5068' },
  },
  sprites: {
    btnA: buttonArt('bolt', 'w'),
    btnB: buttonArt('pulse', 'w'),
    shipA: SHIP_A,
    shipB: SHIP_B,
    miteA: MITE_A,
    miteB: MITE_B,
    darterA: DARTER_A,
    darterB: DARTER_B,
    bruteA: BRUTE_A,
    bruteB: BRUTE_B,
    carrierA: CARRIER_A,
    carrierB: CARRIER_B,
    spitterA: SPITTER_A,
    spitterB: SPITTER_B,
    shield: SHIELD_SPR,
    cap0: CAP_SPR[0],
    cap1: CAP_SPR[1],
    cap2: CAP_SPR[2],
    cap3: CAP_SPR[3],
    cap4: CAP_SPR[4],
    boom0: BOOM0,
    boom1: BOOM1,
    boom2: BOOM2,
    boom3: BOOM3,
  },
  icon: 'darterA',
  tiles: [
    { ch: '.', name: 'Empty', color: '#070812' },
    { ch: 'M', name: 'Mite', sprite: 'miteA', hint: 'Drone. Weaves down, fires once, loops home' },
    { ch: 'D', name: 'Darter', sprite: 'darterA', hint: 'Fast diver that chases a ship' },
    { ch: 'B', name: 'Brute', sprite: 'bruteA', hint: 'Two hits. Dives with escorts and a spread shot' },
    { ch: 'C', name: 'Carrier', sprite: 'carrierA', hint: 'Two hits. Drops a power-up' },
    { ch: 'S', name: 'Spitter', sprite: 'spitterA', hint: 'Stays put and spits aimed shots' },
  ],
  levelSize: { w: GW, h: GH },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { swarm: SWARM_TUNE },
  status: (s) => ({ over: s.over > 0 && s.overT <= 0, won: s.over === 2, scores: s.scores }),
  bot,
};
