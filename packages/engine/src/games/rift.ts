/**
 * Rift Raiders — co-op run-and-gun.
 * A salvage crew blasts through crystal caverns and wrecked machines to seal
 * the dimensional rift guarded by the Warden at the end of every level.
 */
import { buttonArt } from '../buttons.ts';
import { BTN, PLAYER_COLORS, feelFor, findTiles, sfxFor, sfxForAll, level, overlap, px, rndInt, shiftRows } from '../core.ts';
import { pad } from '../font.ts';
import { AIR, FP, LEDGE, SOLID, moveBody, type Body } from '../platform.ts';
import { riff } from '../tunes.ts';
import type { BaseState, GameDef, Gfx, Lasting, LevelData, Tune } from '../types.ts';

const ID = 'rift';
const TS = 16;
const T = TS * FP;
const VW = 256;
const HUD = 16;
const LH = 14;

// ---------------------------------------------------------------- art

const TORSO_F = px(`
  .....kkkkkk.....
  ....kyyyyyyk....
  ...kyyyyyyyyk...
  ...kyykkkkkkk...
  ...kyykcWccck...
  ...kyykcccckk...
  ...kooyykkkk....
  ....kkooook.....
  ..kkkyyyyykk....
  .kGGkyyyykggkkk.
  .kGGkyyykgggggk.
  .kGGkoyykskGkkk.
  ..kkkooyykkk....
  ...kkooook......
`);

const TORSO_U = px(`
  ...........kk...
  .....kkkkk.kgk..
  ....kyyyyykkgk..
  ...kyyyyyyykgk..
  ...kyykkkkkkgk..
  ...kyykcWcckGk..
  ...kyykccckkgk..
  ...kooyykkkksk..
  ....kkoooookyk..
  ..kkkyyyyyyyyk..
  .kGGkyyyyyykk...
  .kGGkyyyyyk.....
  .kGGkoyyyyk.....
  ..kkkooook......
`);

const TORSO_D = px(`
  .....kkkkkk.....
  ....kyyyyyyk..k.
  ...kyyyyyyyykkgk
  ...kyykkkkkkkgk.
  ...kyykcWcckgk..
  ...kyykccckgk...
  ...kooyykkGk....
  ....kkoookskk...
  ..kkkyyyyyykk...
  .kGGkyyyyykk....
  .kGGkyyyyyk.....
  .kGGkoyyyyk.....
  ..kkkooyyk......
  ...kkooook......
`);

const TORSO_X = px(`
  .....kkkkkk.....
  ....kyyyyyyk....
  ...kyyyyyyyyk...
  ...kyykkkkkkk...
  ...kyykcWccck...
  ...kyykcccckk...
  ...kooyykkkk....
  ....kkooook.....
  ..kkkyyyyykk....
  .kGGkyyyyskk....
  .kGGkyyykkGgk...
  .kGGkoyyykkgk...
  ..kkkooyyk.kgk..
  ...kkooook..kk..
`);

const LEGS_S = px(`
  ...kooyyok......
  ...kyyyyyk......
  ...kyykyyk......
  ...kyykkyyk.....
  ..kyyk.kyyk.....
  ..kyyk.kyyk.....
  ..kook.kook.....
  ..kGGk.kGGk.....
  ..kGGGkkGGGk....
  ..kkkkkkkkkk....
`);

const LEGS_A = px(`
  ...kooyyok......
  ...kyyyyyyk.....
  ..kyyykkyyyk....
  .kyyyk..kyyyk...
  .kyyk....kyyk...
  kooyk....kyook..
  kGGk......kGGk..
  kGGk......kGGGk.
  .kk.......kkkkk.
  ................
`);

const LEGS_B = px(`
  ...kooyyok......
  ...kyyyyyk......
  ....kyyyyk......
  ....kyyyk.......
  ...kyyoyk.......
  ...kyokyyk......
  ..kook.kook.....
  ..kGGk.kGGk.....
  ..kGGGkkkk......
  ..kkkkk.........
`);

const LEGS_J = px(`
  ...kooyyok......
  ..kyyyyyyyk.....
  .kyyykkyyyyk....
  .kyyk..kkyyk....
  kooyk...kyook...
  kGGk....kGGGk...
  kGGGk...kkkkk...
  kkkkk...........
  ................
  ................
`);

const CROUCH = px(`
  ................
  ................
  ................
  ....kkkkkk......
  ...kyyyyyyk.....
  ..kyyyyyyyyk....
  ..kyykkkkkkk....
  ..kyykcWccck....
  ..kyykcccckk....
  ..kooyykkkkkkkk.
  .kkkkoookgggggk.
  kGGkyyyyskGkkkk.
  kGGkyyyykkkk....
  .kkkooyyyyook...
  ..kGGkkkkkGGGk..
  ..kkkk...kkkkk..
`);

const HERO: Record<string, string[]> = {};
{
  const torso: Record<string, string[]> = { f: TORSO_F, d: TORSO_D, u: TORSO_U, x: TORSO_X };
  const legs: Record<string, string[]> = { s: LEGS_S, a: LEGS_A, b: LEGS_B, j: LEGS_J };
  for (const a of Object.keys(torso)) for (const l of Object.keys(legs)) HERO[`hero_${a}_${l}`] = [...torso[a], ...legs[l]];
}

// Gnasher: a crystal-backed beetle that charges and leaps gaps. Faces left.
const GNASH_A = px(`
  ................
  ......p..v......
  .....pvp.pv.....
  ....kpvpkpvpk...
  ..kkkPpPPPpPPk..
  .kRRkPPPPPPPPPk.
  kRWRRkPPPPPPPPk.
  kRkRRRkkPPPPPPk.
  kWRRRRRRkkkkkkk.
  .kWkWkRRRRRRRk..
  ..k.k.kRRRRRk...
  .kWkWkkkkkkkk...
  ..kkkk.k..k.k...
  ......k..k..k...
  .....kk.kk.kk...
  ................
`);
const GNASH_B = [
  ...GNASH_A.slice(0, 12),
  ...px(`
    ..kkkk..k.k..k..
    .......k...k.k..
    ......kk..kk.kk.
    ................
  `),
];

const SENTRY = px(`
  ................
  ................
  .....kkkkkk.....
  ...kkGGGGGGkk...
  ..kGGggggggGGk..
  ..kGggWggggGGk..
  .kGGggggggGGGGk.
  .kGGGGGGGGGGGGk.
  .kGGGGGGGGGGGGk.
  ..kkGGGGGGGGkk..
  ...kkkkkkkkkk...
  ..kTTuTTTTuTTk..
  .kTTTuTTTTuTTTk.
  .kuuuuuuuuuuuuk.
  kTTTTTTTTTTTTTTk
  kkkkkkkkkkkkkkkk
`);

const HOP_A = px(`
  ................
  ................
  ................
  ................
  ....kk....kk....
  ...kcWk..kcWk...
  ...kcck..kcck...
  ..kkkkkkkkkkkk..
  .kLlllllllllllk.
  kLllllllllllllLk
  kLlllkkkkkklllLk
  kLLllkrrrrkllLLk
  .kLLLlkkkklLLLk.
  .kkLLLLLLLLLLkk.
  kLLkkkkkkkkkkLLk
  kkkk........kkkk
`);

const HOP_B = px(`
  ................
  ....kk....kk....
  ...kcWk..kcWk...
  ...kcck..kcck...
  ..kkkkkkkkkkkk..
  .kLlllllllllllk.
  kLllllllllllllLk
  kLlllkkkkkklllLk
  kLLllkrrrrkllLLk
  .kLLLlkkkklLLLk.
  ..kLLLLLLLLLLk..
  ..kkkkkkkkkkkk..
  .kLk........kLk.
  .kLk........kLk.
  kLLk........kLLk
  kkkk........kkkk
`);

const DRONE_A = px(`
  ................
  ......kkkk......
  .kk..kBBBBk..kk.
  kBBkkBbbbbBkkBBk
  kbBBBbbWWbbBBBbk
  .kbbbbWrrWbbbbk.
  ..kkbbWrrWbbkk..
  ....kbbWWbbk....
  .....kbbbbk.....
  ......kbbk......
  .......kk.......
  ................
`);

const DRONE_B = px(`
  .kk..........kk.
  kBBk..kkkk..kBBk
  kbBBkkBBBBkkBBbk
  .kbBBBbbbbBBBbk.
  ..kbBbbWWbbBbk..
  ...kbbWrrWbbk...
  ...kbbWrrWbbk...
  ....kbbWWbbk....
  .....kbbbbk.....
  ......kbbk......
  .......kk.......
  ................
`);

// Husk: a wrecked walker with a shoulder cannon. Faces left.
const HUSK_A = px(`
  ................
  kkkkk.kkkkkk....
  kggggkTTTTTTk...
  kkkkkTTkkkkTTk..
  ....kTkrrWkTTk..
  ....kTTkkkkTuk..
  ....kkTTTTTukk..
  ...kGkkkkkkkGk..
  ...kGkTTTTukGk..
  ...kkkTTTTukkk..
  .....kTuuuuk....
  .....kkkkkkk....
  ....kGGk.kGGk...
  ....kGk...kGk...
  ...kGGk..kGGk...
  ...kkkk..kkkk...
`);
const HUSK_B = [
  ...HUSK_A.slice(0, 12),
  ...px(`
    .....kGGkGGk....
    .....kGk.kGk....
    ....kGGkkGGk....
    ....kkkkkkkk....
  `),
];

const POD = px(`
  ................
  ....kkkkkkkk....
  ..kkggggggggkk..
  .kggWgggggggGGk.
  kggggggggggggGGk
  keeeeeeeeeeeeeek
  kwewewewewewewek
  keeeeeeeeeeeeeek
  kGGGGGGGGGGGGGGk
  .kGGGGGGGGGGGGk.
  ..kkGGGGGGGGkk..
  ....kkkkkkkk....
`);

function chip(icon: string[]): string[] {
  return ['.kkkkkkkkkk.', 'kwwwwwwwwwwk', ...icon.map((r) => 'kw' + r + 'wk'), 'kwwwwwwwwwwk', '.kkkkkkkkkk.'];
}
const CHIP_FAN = chip(px(`
  kkkkkkek
  kkkkeekk
  kkeekkkk
  eeeeeeee
  kkeekkkk
  kkkkeekk
  kkkkkkek
  kkkkkkkk
`));
const CHIP_NEEDLE = chip(px(`
  kkkkkkkk
  kcccckkk
  kkkkkkkk
  kkkccccc
  kkkkkkkk
  kcccckkk
  kkkkkkkk
  kkkccccc
`));
const CHIP_LANCE = chip(px(`
  kkkkkkkk
  kkkkkvkk
  kkkkkkvk
  pvvvvvvv
  pvvvvvvv
  kkkkkkvk
  kkkkkvkk
  kkkkkkkk
`));
const CHIP_SHIELD = chip(px(`
  kkBBBBkk
  kBkkkkBk
  BkkkBkkB
  BkkBkkkB
  BkkkkkkB
  BkkkkkkB
  kBkkkkBk
  kkBBBBkk
`));

const GROUND_TOP = px(`
  vnnvnnnnnvnnnnvn
  nnnnnnnnnnnnnnnn
  nmnnmmnmnnmmnmnm
  mmmmmmmmmmmmmmmm
  mmmMMmmmmmmmmMmm
  mmMMMMmmmmmmMMMm
  mmmMMmmmmnmmmMmm
  mmmmmmmmnnnmmmmm
  Mmmmmmmmmnmmmmmm
  MMmmmmmmmmmmmmMM
  Mmmmmpmmmmmmmmmm
  mmmmpvpmmmmMmmmm
  mmmmmpmmmmMMMmmm
  mmmmmmmmmmmMmmmm
  mmMmmmmmmmmmmmmm
  mMMMmmmmmmmmmnmm
`);
const GROUND_IN = px(`
  mMMmmmmmmmmMMmmm
  MMMMmmMMMMMMMMMm
  MMMMMMMMMMMMMMMM
  MMMmMMMMMMMMMMMM
  MMmmmMMMMMMMmMMM
  MMMmMMMMMMMmmmMM
  MMMMMMMMMMMMmMMM
  MMMMMMMMMMMMMMMM
  MMMMMMMkMMMMMMMM
  MMMMMMkkkMMMMMMM
  MmMMMMMkMMMMMMMM
  mmmMMMMMMMMMMMMM
  MmMMMMMMMMMMkMMM
  MMMMMMMMMMMkkkMM
  MMMMMMMMMMMMkMMM
  MMMMMMMMMMMMMMMM
`);

const METAL = px(`
  gggggggggggggggk
  gGGGGGGGGGGGGGGk
  gGkGGGGGGGGGGkGk
  gGGGGGGGGGGGGGGk
  gGGGeeGGeeGGeeGk
  gGGeeGGeeGGeeGGk
  gGeeGGeeGGeeGGGk
  gGGGGGGGGGGGGGGk
  gGGGGGGGGGGGGGGk
  gGGuuuuuuuuuuGGk
  gGGuTTTTTTTTuGGk
  gGGuuuuuuuuuuGGk
  gGGGGGGGGGGGGGGk
  gGkGGGGGGGGGGkGk
  gGGGGGGGGGGGGGGk
  kkkkkkkkkkkkkkkk
`);

const LEDGE_SPR = px(`
  gggggggggggggggg
  GcGGGGGGcGGGGGGG
  GGGGGGGGGGGGGGGG
  kGkkkkGkkGkkkkGk
  .k....k..k....k.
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
`);

const ACID_A = px(`
  ................
  ................
  ..l......l......
  .lWl..l.lWl...l.
  llllllllllllllll
  lLllllLlllllLlll
  LLLlLLLLLlLLLLLl
  LLLLLLLLLLLLLLLL
  LLLLlLLLLLLLLLLL
  LLLlLlLLLLLLlLLL
  LLLLlLLLLLLLLLLL
  LLLLLLLLLLLLLLLL
  LLLLLLLLLlLLLLLL
  LLLLLLLLLLLLLLLL
  LLlLLLLLLLLLLLLL
  LLLLLLLLLLLLLLLL
`);
const ACID_DEEP = [...ACID_A.slice(8), ...ACID_A.slice(8)];

const BOOM0 = px(`
  ................
  ................
  ................
  ................
  ................
  .......v........
  ......vWv.......
  .....vWWWv......
  ......vWv.......
  .......v........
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
  .......e........
  ...e...w...e....
  ....e.www.e.....
  .....wwWww......
  ....wwWWWww.....
  ..ewwWWWWWwwe...
  ....wwWWWww.....
  .....wwWww......
  ....e.www.e.....
  ...e...w...e....
  .......e........
  ................
  ................
  ................
`);
const BOOM2 = px(`
  .......p........
  ..p....e....p...
  ...e.......e....
  ....e..e..e.....
  ......e.e.......
  ................
  .pe.e.....e.ep..
  ......e.e.......
  ....e..e..e.....
  ...e.......e....
  ..p....e....p...
  .......p........
  ................
  ................
  ................
  ................
`);

const FLAG = px(`
  ................
  ...kk...........
  ...kykkk........
  ...kyyyykkk.....
  ...kyyyyyyyk....
  ...kyyyykkk.....
  ...kykkk........
  ...kk...........
  ...kk...........
  ...kk...........
  ...kk...........
  ...kk...........
  ...kk...........
  ..kggk..........
  .kggggk.........
  kkkkkkkk........
`);

/** The Warden: a round armoured rift machine, built from rings so it stays symmetrical. */
function buildBoss(): string[] {
  const g: string[][] = Array.from({ length: 48 }, () => new Array<string>(48).fill('.'));
  for (let y = 0; y < 48; y++) {
    for (let x = 0; x < 48; x++) {
      const dx = 2 * x - 47, dy = 2 * y - 53;
      const d2 = dx * dx + dy * dy;
      if (d2 > 40 * 40) continue;
      let c = 'k';
      if (d2 <= 37 * 37) {
        c = dy < -16 ? 'g' : dy > 18 ? 'u' : 'G';
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (Math.abs(ax - ay) <= 1 || ax <= 1) c = 'k'; // plate seams
        if (d2 > 34 * 34 && dy < -6) c = 'W'; // rim light
      }
      if (d2 <= 28 * 28) c = 'P';
      if (d2 <= 25 * 25) c = 'k';
      if (d2 <= 22 * 22) c = d2 <= 13 * 13 ? 'v' : dy < -8 ? 'f' : 'p';
      g[y][x] = c;
    }
  }
  const stamp = (rows: string[], x0: number, y0: number, flip: boolean) => {
    rows.forEach((r, j) => {
      for (let i = 0; i < r.length; i++) {
        const c = r[flip ? r.length - 1 - i : i];
        if (c !== '.' && y0 + j < 48) g[y0 + j][flip ? 47 - x0 - (r.length - 1) + i : x0 + i] = c;
      }
    });
  };
  const horn = px(`
    v.......
    vp......
    vpk.....
    vppk....
    vpPpk...
    kpPPpk..
    kpPPPpk.
    .kpPPPk.
    .kpPPPPk
    ..kPPPPk
    ..kkPPkk
    ...kkkk.
  `);
  const gun = px(`
    .kkkk.
    kTTTTk
    kTuuTk
    kTuuTk
    kkTTkk
    .krrk.
    .kkkk.
  `);
  const jaw = px(`
    k..k..k..k..k..k
    kwwkwwkwwkwwkwwk
    kwwkwwkwwkwwkwwk
    .kk.kk.kk.kk.kk.
  `);
  stamp(horn, 5, 2, false);
  stamp(horn, 5, 2, true);
  stamp(gun, 0, 26, false);
  stamp(gun, 0, 26, true);
  stamp(jaw, 16, 44, false);
  return g.map((r) => r.join(''));
}
const BOSS = buildBoss();
/** Small editor icon of the boss: every third pixel. */
const BOSS_ICON = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => BOSS[y * 3 + 1][x * 3 + 1]).join(''));

// ---------------------------------------------------------------- levels

const isSolid = (c: string): boolean => c === '#' || c === 'M';
const ENEMY_CH = 'rthdg';

interface Chunk { min: number; w: number; rows: string[] }

/** A level piece. Rows not given are air (rows 0-11) or ground (rows 12-13). */
function chunk(min: number, w: number, rows: Record<number, string>): Chunk {
  const out: string[] = [];
  for (let r = 0; r < LH; r++) {
    const row = rows[r] ?? (r >= 12 ? '#' : '.').repeat(w);
    if (row.length !== w) throw new Error(`rift chunk row ${r} is ${row.length} wide, expected ${w}`);
    out.push(row);
  }
  return { min, w, rows: out };
}

const START = chunk(1, 12, { 11: '..S.........' });
const ARENA = chunk(1, 20, {
  7: '..............B.....',
  9: '..====....====......',
});

const CHUNKS: Record<string, Chunk> = {
  flat: chunk(1, 16, { 11: '........r.....r.' }),
  steps: chunk(1, 18, {
    8: '.........t........',
    9: '.......#####......',
    10: '.....#########....',
    11: '...#############..',
  }),
  ledges: chunk(1, 20, {
    5: '......c.............',
    6: '..........====......',
    9: '....====....====....',
    11: '.......h.......g....',
  }),
  pit: chunk(1, 14, {
    11: '..........r...',
    12: '#####..#######',
    13: '#####..#######',
  }),
  scrap: chunk(1, 20, {
    6: '.........c..........',
    10: '.....M........M.....',
    11: '....MM...g...MMM..r.',
  }),
  pitledge: chunk(2, 18, {
    10: '......====........',
    11: '..............h...',
    12: '#####......#######',
    13: '#####^^^^^^#######',
  }),
  acid: chunk(2, 20, {
    6: '.........d..........',
    11: '.................r..',
    12: '####^^^##^^^##^^####',
  }),
  swarm: chunk(2, 16, {
    5: '...d........d...',
    7: '.......c........',
    11: '.....h....h.....',
  }),
  tower: chunk(2, 16, {
    8: '.......t........',
    9: '......MMM.......',
    10: '......MMM.......',
    11: '......MMM...g...',
  }),
  bridge: chunk(3, 22, {
    6: '..........d......d....',
    10: '.....==...==...==.....',
    12: '####..............####',
    13: '####^^^^^^^^^^^^^^####',
  }),
  gauntlet: chunk(3, 18, {
    6: '.........c........',
    8: '....t.............',
    9: '...===......===...',
    11: '........g..r...t..',
  }),
  zigzag: chunk(3, 20, {
    8: '.........h..........',
    9: '......######........',
    10: '......######...==...',
    11: '...==.######......t.',
    12: '####^^######^^^#####',
  }),
  chasm: chunk(4, 20, {
    5: '....d...............',
    7: '..........t.........',
    8: '.........===........',
    10: '...==..........==...',
    11: '.......r....h.......',
    12: '###...###..###...###',
    13: '###^^^###^^###^^^###',
  }),
  highroad: chunk(4, 22, {
    5: '...........c..........',
    7: '........======........',
    8: '..................d...',
    9: '....===.......===.....',
    11: '..........t...........',
    12: '####^^^^^####^^^^^####',
  }),
};
CHUNKS.cave = chunk(1, 18, {
  0: '..##############..',
  1: '..##############..',
  2: '..##############..',
  3: '...############...',
  4: '....####..####....',
  5: '.....##....##.....',
  11: '......h.....r.....',
});
CHUNKS.ridge = chunk(1, 20, {
  8: '.......t............',
  9: '......##............',
  10: '....######....##....',
  11: '..##########.####.h.',
});
CHUNKS.wreck = chunk(2, 20, {
  7: '....t...............',
  8: '...MMM.......c......',
  9: '...........MMMM.....',
  11: '.......g........r...',
});
const CHUNK_IDS = Object.keys(CHUNKS);
/** Share of enemy markers kept at each difficulty, in percent. */
const KEEP = [0, 72, 80, 87, 94, 100];

function build(name: string, ids: string[], diff: number, theme: number, salt: number): LevelData {
  const parts = [START, ...ids.map((id) => CHUNKS[id]), ARENA];
  let n = 0;
  const tiles: string[] = [];
  for (let r = 0; r < LH; r++) tiles.push(parts.map((p) => p.rows[r]).join(''));
  // Thin out enemies column by column so easier levels are calmer.
  const grid = tiles.map((row) => row.split(''));
  for (let x = 0; x < grid[0].length; x++) {
    for (let y = 0; y < LH; y++) {
      if (!ENEMY_CH.includes(grid[y][x])) continue;
      if ((n * 37 + salt * 11) % 100 >= KEEP[diff]) grid[y][x] = '.';
      n++;
    }
  }
  return level(ID, name, grid.map((row) => row.join('')), { difficulty: diff, theme });
}

const LEVELS: LevelData[] = [
  build('Shard Hollow', ['flat', 'ledges', 'steps', 'cave', 'pit', 'scrap', 'ridge', 'swarm'], 1, 0, 1),
  build('Scrapfall', ['scrap', 'pitledge', 'tower', 'acid', 'ridge', 'swarm', 'wreck', 'steps', 'pit', 'ledges'], 2, 1, 2),
  build('Acid Veins', ['acid', 'bridge', 'zigzag', 'cave', 'ledges', 'gauntlet', 'pitledge', 'swarm', 'wreck', 'tower'], 3, 0, 3),
  build('The Gearworks', ['gauntlet', 'chasm', 'tower', 'highroad', 'zigzag', 'bridge', 'wreck', 'swarm', 'chasm', 'cave'], 4, 1, 4),
  build('Rift Heart', ['chasm', 'highroad', 'gauntlet', 'bridge', 'zigzag', 'tower', 'wreck', 'swarm', 'chasm', 'highroad'], 5, 2, 5),
];

function solidAt(lv: LevelData, x: number, y: number): boolean {
  if (x < 0 || x >= lv.w) return true;
  if (y < 0 || y >= lv.h) return false;
  return isSolid(lv.tiles[y][x]);
}

/** Can a hero stand with its feet in cell (x, y)? */
function canStand(lv: LevelData, x: number, y: number): boolean {
  if (x < 0 || x >= lv.w || y < 1 || y >= lv.h - 1) return false;
  const below = lv.tiles[y + 1][x];
  if (!isSolid(below) && below !== '=') return false;
  return !solidAt(lv, x, y) && !solidAt(lv, x, y - 1) && lv.tiles[y][x] !== '^';
}

/** Cells (x, y0..y1) hold nothing that stops or hurts a hero. */
function clearCol(lv: LevelData, x: number, y0: number, y1: number): boolean {
  for (let y = y0; y <= y1; y++) if (solidAt(lv, x, y) || (y >= 0 && y < lv.h && lv.tiles[y][x] === '^')) return false;
  return true;
}

/** Row where a hero dropped into cell (x, y) comes to rest, or -1 if it would be lost. */
function landing(lv: LevelData, x: number, y: number): number {
  for (let yy = Math.max(0, y); yy < lv.h; yy++) {
    if (solidAt(lv, x, yy) || lv.tiles[yy][x] === '^') return -1;
    if (canStand(lv, x, yy)) return yy;
  }
  return -1;
}

/**
 * Cells a hero can reach from (sx, sy) under a cautious model of its jump:
 * across gaps of up to 3 tiles, up 3 tiles onto a neighbouring column (or
 * 2 tiles across a 2-tile gap), down any distance, and through ledges.
 */
function reachable(lv: LevelData, sx: number, sy: number): Uint8Array {
  const seen = new Uint8Array(lv.w * lv.h);
  const q: number[] = [sy * lv.w + sx];
  seen[q[0]] = 1;
  const visit = (x: number, y: number) => {
    if (y < 0) return;
    const i = y * lv.w + x;
    if (!seen[i]) {
      seen[i] = 1;
      q.push(i);
    }
  };
  while (q.length) {
    const i = q.pop()!;
    const x = i % lv.w;
    const y = (i - x) / lv.w;
    if (lv.tiles[y + 1][x] === '=') visit(x, landing(lv, x, y + 1));
    for (const d of [-1, 1]) {
      for (let n = 1; n <= 4; n++) {
        const tx = x + d * n;
        if (!clearCol(lv, tx, n === 1 ? y - 1 : y - 3, y)) break;
        if (n > 1 && !clearCol(lv, x, y - 3, y)) break;
        visit(tx, landing(lv, tx, y));
      }
      for (let up = 1; up <= 3; up++) {
        for (let n = 1; n <= (up === 3 ? 2 : 3); n++) {
          const tx = x + d * n, ty = y - up;
          if (!canStand(lv, tx, ty)) continue;
          const top = ty - (n === 1 ? 1 : 2);
          let ok = clearCol(lv, x, top, y);
          for (let k = 1; k <= n && ok; k++) ok = clearCol(lv, x + d * k, top, ty);
          if (ok) visit(tx, ty);
        }
      }
    }
  }
  return seen;
}

function validate(lv: LevelData): string[] {
  const errs: string[] = [];
  const st = findTiles(lv, 'S');
  const bs = findTiles(lv, 'B');
  if (st.length !== 1) errs.push('Place exactly one start (S)');
  if (bs.length !== 1) errs.push('Place exactly one boss marker (B)');
  if (errs.length) return errs;
  const s0 = st[0], b0 = bs[0];
  if (!canStand(lv, s0.x, s0.y)) errs.push('The start must be in open air directly above ground or a ledge');
  if (b0.x < s0.x + 16) errs.push('The boss marker must be at least 16 tiles to the right of the start');
  if (b0.x < 8 || b0.x > lv.w - 3 || b0.y < 3 || b0.y > lv.h - 5) {
    errs.push('Put the boss marker in mid air: rows 4 to 10, at least 2 tiles from the right edge');
  } else {
    let open = true;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (solidAt(lv, b0.x + dx, b0.y + dy)) open = false;
    if (!open) errs.push('Leave open air all around the boss marker');
  }
  let foes = 0;
  for (const row of lv.tiles) for (const c of row) if (c === 'c' || ENEMY_CH.includes(c)) foes++;
  if (foes > 160) errs.push('Too many enemies and capsules (at most 160)');
  if (errs.length) return errs;
  const seen = reachable(lv, s0.x, s0.y);
  let ok = false;
  for (let x = Math.max(0, b0.x - 9); x <= Math.min(lv.w - 1, b0.x + 2) && !ok; x++) {
    for (let y = 0; y < lv.h; y++) if (seen[y * lv.w + x]) ok = true;
  }
  if (!ok) errs.push('The crew cannot reach the boss arena: keep gaps to 3 tiles wide, steps to 3 tiles high (2 when jumping across a gap), and leave head room for jumps');
  return errs;
}

function generate(seed: number, difficulty = 2): LevelData {
  const r = { rng: seed | 0 };
  const d = Math.max(1, Math.min(5, Math.round(difficulty) || 1));
  const name = `Rift ${(seed >>> 0) % 1000}`;
  const pool = CHUNK_IDS.filter((id) => CHUNKS[id].min <= d);
  for (let attempt = 0; attempt < 20; attempt++) {
    const ids: string[] = [];
    let w = START.w + ARENA.w;
    for (let i = 0; i < 5 + d; i++) {
      // Prefer pieces close to the requested difficulty; never the same piece twice in a row.
      let id = pool[rndInt(r, pool.length)];
      if (CHUNKS[id].min < d - 1) id = pool[rndInt(r, pool.length)];
      if (id === ids[ids.length - 1]) id = pool[(pool.indexOf(id) + 1) % pool.length];
      if (w + CHUNKS[id].w > 236) break;
      ids.push(id);
      w += CHUNKS[id].w;
    }
    const lv = build(name, ids, d, rndInt(r, 3), rndInt(r, 9));
    if (lv.w >= 50 && validate(lv).length === 0) return lv;
  }
  return { ...LEVELS[0], name };
}

// ---------------------------------------------------------------- rules

const HERO_W = 10, STAND_H = 20, CROUCH_H = 12;
const RUN = 384, JUMP = -1344, JUMP_CUT = -448, GRAV = 56, MAX_FALL = 1536;
const MAX_FOES = 12, MAX_FOE_SHOTS = 26, MAX_FX = 14, IDLE_MAX = 900;

const WEAPON = ['BOLT', 'FAN', 'NEEDLE', 'LANCE'];
const W_SPD = [1280, 1152, 1664, 1792];
const W_CD = [11, 17, 5, 20];
const W_DMG = [1, 1, 1, 4];
const W_MAX = [4, 9, 6, 3];
const W_TTL = [38, 32, 30, 28];

// Foe kinds: 1 gnasher, 2 sentry, 3 skitter, 4 wisp, 5 husk, 6 supply pod.
const MARK = 'rthdgc';
const F_W = [0, 14, 14, 12, 14, 12, 14];
const F_H = [0, 12, 14, 12, 10, 16, 10];
const F_HP = [0, 1, 3, 2, 1, 3, 1];
const F_PTS = [0, 100, 250, 150, 150, 300, 50];
/** Eight directions, counter-clockwise from right. */
const DIR8 = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]];

interface Hero extends Body {
  f: number; aim: number; cr: number; pi: number; jb: number; air: number; drop: number;
  lives: number; dead: number; inv: number; wp: number; cd: number; sh: number;
  sx: number; sy: number; idle: number;
}
interface Foe extends Body { id: number; k: number; hp: number; f: number; t: number; a: number; c: number; fl: number }
interface Shot { x: number; y: number; vx: number; vy: number; o: number; k: number; ttl: number; h: number }
interface Chip { x: number; y: number; k: number; ttl: number }
interface Fx { x: number; y: number; k: number; t: number }
interface Boss { x: number; y: number; hp: number; max: number; on: number; ph: number; t: number; fl: number; hx: number; hy: number }

interface S extends BaseState {
  h: Hero[];
  foes: Foe[];
  shots: Shot[];
  chips: Chip[];
  fx: Fx[];
  /** Level markers that have already spawned their enemy (x * 16 + y). */
  used: number[];
  boss: Boss;
  diff: number;
  sc: number[];
  over: number; // 0 playing, 1 lost, 2 won
  overT: number;
  nid: number;
  cn: number;
}

const sign = (v: number): number => (v > 0 ? 1 : v < 0 ? -1 : 0);
const lim = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

function tileKind(lv: LevelData, drop: boolean): (tx: number, ty: number) => number {
  return (tx, ty) => {
    if (tx < 0 || tx >= lv.w) return SOLID;
    if (ty < 0 || ty >= lv.h) return AIR;
    const c = lv.tiles[ty][tx];
    return isSolid(c) ? SOLID : c === '=' && !drop ? LEDGE : AIR;
  };
}

/** Tile character at a pixel position (air outside the level). */
function chAt(lv: LevelData, x: number, y: number): string {
  const tx = x >> 4, ty = y >> 4;
  if (tx < 0 || tx >= lv.w || ty < 0 || ty >= lv.h) return '.';
  return lv.tiles[ty][tx];
}
const floorCh = (c: string): boolean => isSolid(c) || c === '=';

function boxSolid(lv: LevelData, x: number, y: number, w: number, h: number): boolean {
  const x1 = Math.floor((x + w * FP - 1) / T), y1 = Math.floor((y + h * FP - 1) / T);
  for (let ty = Math.floor(y / T); ty <= y1; ty++) for (let tx = Math.floor(x / T); tx <= x1; tx++) if (solidAt(lv, tx, ty)) return true;
  return false;
}

/**
 * One tick of hero movement from a button mask. Touches only the hero, so the
 * bot can try moves on a copy. Returns 1 if the hero fell or touched a hazard, +2 if it jumped.
 */
function moveHero(p: Hero, inp: number, lv: LevelData): number {
  let ev = 0;
  const left = (inp & BTN.LEFT) !== 0, right = (inp & BTN.RIGHT) !== 0;
  const up = (inp & BTN.UP) !== 0, down = (inp & BTN.DOWN) !== 0;
  const dir = left === right ? 0 : left ? -1 : 1;
  if (dir) p.f = dir;
  const crouch = p.ground && down && !dir;
  if (crouch && !p.cr) {
    p.cr = 1;
    p.y += (STAND_H - CROUCH_H) * FP;
    p.h = CROUCH_H;
  } else if (!crouch && p.cr) {
    const ny = p.y - (STAND_H - CROUCH_H) * FP;
    if (!boxSolid(lv, p.x, ny, HERO_W, STAND_H)) {
      p.cr = 0;
      p.y = ny;
      p.h = STAND_H;
    }
  }
  p.aim = up ? (dir ? 1 : 2) : down ? (dir ? 3 : p.ground ? 0 : 4) : 0;
  p.vx = p.cr ? 0 : dir * RUN;

  if (inp & BTN.A && !(p.pi & BTN.A)) p.jb = 6;
  else if (p.jb > 0) p.jb--;
  if (p.jb > 0 && (p.ground || p.air < 6)) {
    const feet = Math.floor((p.y + p.h * FP) / FP);
    const px0 = Math.floor(p.x / FP);
    const a = chAt(lv, px0, feet), b = chAt(lv, px0 + HERO_W - 1, feet);
    if (down && p.ground && !isSolid(a) && !isSolid(b) && (a === '=' || b === '=')) {
      p.drop = 10; // slip through the ledge
      p.air = 99;
    } else {
      p.vy = JUMP;
      p.air = 99;
      ev |= 2;
    }
    p.jb = 0;
  }
  if (p.vy < JUMP_CUT && !(inp & BTN.A)) p.vy = JUMP_CUT;
  p.vy = Math.min(p.vy + GRAV, MAX_FALL);
  if (p.drop > 0) p.drop--;
  moveBody(p, tileKind(lv, p.drop > 0));
  p.air = p.ground ? 0 : Math.min(p.air + 1, 99);
  p.pi = inp;

  const x0 = Math.floor(p.x / FP), bottom = Math.floor((p.y + p.h * FP) / FP);
  if (bottom > lv.h * TS + 24) return ev | 1;
  if (chAt(lv, x0 + 2, bottom - 6) === '^' || chAt(lv, x0 + HERO_W - 3, bottom - 6) === '^') return ev | 1;
  if (p.ground && floorCh(chAt(lv, x0, bottom)) && floorCh(chAt(lv, x0 + HERO_W - 1, bottom))) {
    p.sx = p.x;
    p.sy = p.y + (p.h - STAND_H) * FP;
  }
  return ev;
}

function init(o: { level: LevelData; players: number; seed: number }): S {
  const lv = o.level;
  const st = findTiles(lv, 'S')[0] ?? { x: 1, y: lv.h - 3 };
  const bm = findTiles(lv, 'B')[0] ?? { x: lv.w - 6, y: 7 };
  const diff = lim(Math.round(Number(lv.props?.difficulty ?? 2)) || 2, 1, 5);
  const max = Math.floor(((40 + diff * 12) * (o.players + 1)) / 2);
  const s: S = {
    t: 0, rng: o.seed | 0, sfx: [], felt: [],
    h: [], foes: [], shots: [], chips: [], fx: [], used: [],
    boss: { x: bm.x * TS + 8, y: bm.y * TS + 8, hp: max, max, on: 0, ph: 0, t: 0, fl: 0, hx: bm.x * TS + 8, hy: bm.y * TS + 8 },
    diff,
    sc: new Array(o.players).fill(0),
    over: 0, overT: 0, nid: 1, cn: 0,
  };
  s.cn = rndInt(s, 4);
  for (let i = 0; i < o.players; i++) {
    let x = Math.max(0, st.x * TS + 3 - i * 9);
    if (!canStand(lv, (x + 5) >> 4, st.y) || !canStand(lv, x >> 4, st.y)) x = st.x * TS + 3;
    const y = (st.y * TS + TS - STAND_H) * FP;
    s.h.push({
      x: x * FP, y, vx: 0, vy: 0, w: HERO_W, h: STAND_H, ground: false,
      f: 1, aim: 0, cr: 0, pi: 0, jb: 0, air: 0, drop: 0,
      lives: 3, dead: 0, inv: 0, wp: 0, cd: 0, sh: 0, sx: x * FP, sy: y, idle: 0,
    });
  }
  return s;
}

function addFx(s: S, x: number, y: number, k: number): void {
  if (s.fx.length >= MAX_FX) s.fx.shift();
  s.fx.push({ x, y, k, t: k ? 18 : 8 });
}

function shot(s: S, x: number, y: number, vx: number, vy: number, o: number, k: number): void {
  s.shots.push({ x, y, vx, vy, o, k, ttl: o >= 0 ? W_TTL[k] : 170, h: 0 });
}

function foeShot(s: S, x: number, y: number, vx: number, vy: number, k: number): void {
  let n = 0;
  for (const b of s.shots) if (b.o < 0) n++;
  if (n < MAX_FOE_SHOTS) shot(s, x, y, vx, vy, -1, k);
}

/** Nearest living hero to a point, by horizontal distance. */
function nearest(s: S, x: number): Hero | null {
  let best: Hero | null = null;
  let bd = 1e12;
  for (const p of s.h) {
    if (p.dead > 0) continue;
    const d = Math.abs(p.x - x);
    if (d < bd) {
      bd = d;
      best = p;
    }
  }
  return best;
}

function dir8(dx: number, dy: number): number {
  const ax = Math.abs(dx), ay = Math.abs(dy);
  if (ay * 2 < ax) return dx > 0 ? 0 : 4;
  if (ax * 2 < ay) return dy < 0 ? 2 : 6;
  return dx > 0 ? (dy < 0 ? 1 : 7) : dy < 0 ? 3 : 5;
}

function hurt(s: S, p: Hero, force: boolean): void {
  if (p.dead > 0) return;
  if (!force) {
    if (p.inv > 0) return;
    if (p.sh) {
      p.sh = 0;
      p.inv = 60;
      s.sfx.push('tink');
      feelFor(s, s.h.indexOf(p), 'bounce');
      return;
    }
  }
  p.lives--;
  p.dead = p.lives > 0 ? 75 : 1;
  p.wp = 0;
  p.sh = 0;
  addFx(s, Math.floor(p.x / FP) - 3, Math.floor(p.y / FP) + p.h - 16, 1);
  sfxFor(s, s.h.indexOf(p), 'die');
}

function fire(s: S, slot: number): void {
  const p = s.h[slot];
  const wp = p.wp;
  let n = 0;
  for (const b of s.shots) if (b.o === slot) n++;
  if (n >= W_MAX[wp]) return;
  const spd = W_SPD[wp], dg = (spd * 181) >> 8;
  const a = p.cr ? 0 : p.aim;
  const vx = a === 2 || a === 4 ? 0 : p.f * (a === 0 ? spd : dg);
  const vy = a === 0 ? 0 : a === 1 ? -dg : a === 2 ? -spd : a === 3 ? dg : spd;
  const mx = p.x + (5 + p.f * [8, 8, 4, 6, 2][a]) * FP;
  const my = p.y + (p.cr ? 6 : [6, -3, -5, 10, 18][a]) * FP;
  shot(s, mx, my, vx, vy, slot, wp);
  if (wp === 1) {
    const sx = -vy >> 2, sy = vx >> 2;
    shot(s, mx, my, vx + sx, vy + sy, slot, 1);
    shot(s, mx, my, vx - sx, vy - sy, slot, 1);
  }
  p.cd = W_CD[wp];
  sfxFor(s, slot, wp === 3 ? 'zap' : 'shoot');
}

function spawnFoe(s: S, k: number, tx: number, ty: number, near: Hero): void {
  const w = F_W[k], h = F_H[k];
  const x = (tx * TS + 8) * FP - (w * FP) / 2;
  const y = (ty * TS + TS - h) * FP;
  s.foes.push({
    x, y, vx: 0, vy: 0, w, h, ground: false,
    id: s.nid++, k, hp: F_HP[k], f: near.x < x ? -1 : 1, t: 30 + rndInt(s, 30), a: k === 4 || k === 6 ? ty * TS + TS - h : 0, c: 60 + rndInt(s, 40), fl: 0,
  });
}

function hitFoe(s: S, e: Foe, dmg: number, slot: number): void {
  e.hp -= dmg;
  e.fl = 6;
  if (e.hp > 0) {
    s.sfx.push('hit');
    return;
  }
  s.sc[slot] += F_PTS[e.k];
  const ex = Math.floor(e.x / FP), ey = Math.floor(e.y / FP);
  addFx(s, ex + (e.w >> 1) - 8, ey + (e.h >> 1) - 8, 1);
  sfxFor(s, slot, 'boom');
  if (e.k === 6) s.chips.push({ x: ex + 1, y: ey, k: 1 + (s.cn++ & 3), ttl: 900 });
}

function stepFoe(s: S, e: Foe, lv: LevelData, kind: (tx: number, ty: number) => number): void {
  if (e.fl > 0) e.fl--;
  const cx = e.x + (e.w * FP) / 2;
  const tg = nearest(s, cx);
  const dx = tg ? tg.x + 5 * FP - cx : 0;
  const dy = tg ? tg.y + (tg.h * FP) / 2 - (e.y + (e.h * FP) / 2) : 0;
  if (tg && Math.abs(dx) > 340 * FP) {
    e.hp = -1; // left far behind
    return;
  }
  const k = e.k;
  if (k === 4 || k === 6) {
    // Fliers ignore terrain: steady sideways drift with a saw-tooth bob.
    if (k === 4 && tg) {
      if (dx > 70 * FP) e.f = 1;
      else if (dx < -70 * FP) e.f = -1;
      if (s.t & 1) e.a += sign(Math.floor(tg.y / FP) + 8 - e.a);
    }
    e.x += e.f * (k === 4 ? 230 : 140);
    e.t++;
    const ph = e.t % 56;
    e.y = e.a * FP - (ph < 28 ? ph : 56 - ph) * 200;
    if (k === 4 && s.diff >= 2 && tg && --e.c <= 0) {
      e.c = 170 - s.diff * 16 + rndInt(s, 30);
      if (Math.abs(dx) < 130 * FP) {
        const d = DIR8[dir8(dx, dy)];
        const sp = 400 + s.diff * 32;
        const v = d[0] && d[1] ? (sp * 181) >> 8 : sp;
        foeShot(s, cx, e.y + 8 * FP, d[0] * v, d[1] * v, 4);
      }
    }
    return;
  }
  // Walkers.
  const feet = Math.floor((e.y + e.h * FP) / FP);
  const ahead = floorCh(chAt(lv, Math.floor(e.x / FP) + (e.f > 0 ? e.w + 2 : -3), feet));
  if (k === 1) {
    e.vx = e.f * (288 + s.diff * 16);
    if (e.ground && !ahead) e.vy = -1000; // leap the gap
  } else if (k === 2) {
    e.a = tg ? dir8(dx, dy) : e.a;
    if (e.t > 0) e.t--;
    if (tg && e.t <= 0 && Math.abs(dx) < 150 * FP && Math.abs(dy) < 130 * FP) {
      e.t = 125 - s.diff * 12 + rndInt(s, 20);
      const d = DIR8[e.a];
      const sp = 430 + s.diff * 40;
      const v = d[0] && d[1] ? (sp * 181) >> 8 : sp;
      foeShot(s, cx + d[0] * 8 * FP, e.y + (6 + d[1] * 8) * FP, d[0] * v, d[1] * v, 4);
      s.sfx.push('blip');
    }
  } else if (k === 3) {
    if (e.ground) {
      e.vx = 0;
      if (tg && --e.t <= 0) {
        e.f = dx < 0 ? -1 : 1;
        e.vy = e.a++ % 3 === 2 ? -1300 : -1000;
        e.vx = e.f * 300;
        e.t = 58 - s.diff * 5 + rndInt(s, 20);
      }
    }
  } else {
    // Husk: patrols its platform, stops to fire level shots.
    const sees = tg !== null && Math.abs(dx) < 140 * FP && Math.abs(dy) < 30 * FP;
    if (sees) {
      e.f = dx < 0 ? -1 : 1;
      e.vx = 0;
      if (--e.c <= 0) {
        e.c = 105 - s.diff * 10 + rndInt(s, 20);
        foeShot(s, cx + e.f * 8 * FP, e.y + 2 * FP, e.f * (560 + s.diff * 32), 0, 4);
        s.sfx.push('blip');
      }
    } else {
      if (e.ground && !ahead) e.f = -e.f;
      e.vx = e.f * 128;
    }
  }
  e.vy = Math.min(e.vy + GRAV, MAX_FALL);
  const r = moveBody(e, kind);
  if (r.hitX) {
    if (k === 1) {
      if (e.ground) e.vy = -1000;
      if (++e.c > 150) {
        e.f = -e.f;
        e.c = 0;
      }
    } else if (k === 5) e.f = -e.f;
    else if (k === 3) e.vx = 0;
  }
  const by = Math.floor((e.y + e.h * FP) / FP);
  if (by > lv.h * TS + 24) e.hp = -1;
  else if (chAt(lv, Math.floor(cx / FP), by - 5) === '^') {
    e.hp = -1;
    addFx(s, Math.floor(cx / FP) - 8, by - 16, 1);
    s.sfx.push('splash');
  }
}

function hitBoss(s: S, dmg: number, slot: number): void {
  const b = s.boss;
  b.hp -= dmg;
  b.fl = 3;
  s.sc[slot] += 10 * dmg;
  s.sfx.push('hit');
  if (b.hp > 0) return;
  b.hp = 0;
  b.on = 2;
  b.t = 96;
  s.sc[slot] += 2000;
  for (let i = 0; i < s.h.length; i++) if (s.h[i].lives > 0) s.sc[i] += 500;
  for (const o of s.shots) if (o.o < 0) o.ttl = 0;
  for (const e of s.foes) e.hp = -1;
}

function stepBoss(s: S): void {
  const b = s.boss;
  if (b.fl > 0) b.fl--;
  if (b.on === 0) {
    if (s.h.some((p) => p.dead === 0 && p.x > (b.hx - 190) * FP)) {
      b.on = 1;
      b.t = 0;
      s.sfx.push('zap');
    }
    return;
  }
  if (b.on === 2) {
    b.t--;
    if (b.t % 8 === 0) {
      addFx(s, b.x - 28 + rndInt(s, 40), b.y - 28 + rndInt(s, 40), 1);
      s.sfx.push('boom');
    }
    if (b.t <= 0) {
      b.on = 3;
      s.over = 2;
      s.overT = 200;
      sfxForAll(s, 'bigboom');
      s.sfx.push('win');
    }
    return;
  }
  if (b.on !== 1) return;
  b.t++;
  const rage = b.hp * 2 <= b.max;
  const tg = nearest(s, b.x * FP);
  let tx = b.hx, ty = b.hy;
  if (b.ph === 0) {
    // Hover in front of the rift and fire aimed bursts.
    const ph = b.t % 128;
    ty = b.hy + (ph < 64 ? ph : 128 - ph) - 32;
    const every = (rage ? 64 : 88) - s.diff * 6;
    if (tg && b.t % every === every - 1) {
      const dx = Math.floor(tg.x / FP) + 5 - b.x, dy = Math.floor(tg.y / FP) + (tg.h >> 1) - b.y;
      const m = Math.max(Math.abs(dx), Math.abs(dy), 1);
      const sp = 440 + s.diff * 40;
      const vx = Math.trunc((dx * sp) / m), vy = Math.trunc((dy * sp) / m);
      const qx = Math.trunc(vy / 4), qy = Math.trunc(vx / 4);
      foeShot(s, b.x * FP, b.y * FP, vx, vy, 4);
      foeShot(s, b.x * FP, b.y * FP, vx - qx, vy + qy, 4);
      foeShot(s, b.x * FP, b.y * FP, vx + qx, vy - qy, 4);
      if (rage && (b.t / every) & 1) for (const d of DIR8) foeShot(s, b.x * FP, b.y * FP, d[0] * (d[1] ? 300 : 420), d[1] * (d[0] ? 300 : 420), 4);
      s.sfx.push('zap');
    }
    if (b.t >= 300) {
      b.ph = 1;
      b.t = 0;
    }
  } else {
    // Sweep across the arena raining shards.
    const q = b.t < 130 ? b.t : 260 - b.t;
    tx = b.hx - Math.min(112, Math.floor((q * 112) / 110));
    ty = b.hy - 36;
    const every = (rage ? 17 : 25) - s.diff * 2;
    if (b.t > 24 && b.t % every === 0) {
      foeShot(s, b.x * FP, (b.y + 18) * FP, 0, 200, 5);
      s.sfx.push('tick');
    }
    if (b.t >= 260) {
      b.ph = 0;
      b.t = 0;
    }
  }
  b.x += lim(tx - b.x, -2, 2);
  b.y += lim(Math.max(30, ty) - b.y, -1, 1);
  for (const p of s.h) {
    if (p.dead === 0 && overlap(b.x - 17, b.y - 17, 34, 34, Math.floor(p.x / FP), Math.floor(p.y / FP), HERO_W, p.h)) hurt(s, p, false);
  }
}

function step(s: S, inputs: number[], lv: LevelData): void {
  for (const f of s.fx) f.t--;
  s.fx = s.fx.filter((f) => f.t > 0);
  if (s.over) {
    if (s.overT > 0) s.overT--;
    return;
  }

  // Heroes
  for (let i = 0; i < s.h.length; i++) {
    const p = s.h[i];
    const inp = inputs[i] | 0;
    if (p.dead > 0) {
      if (p.lives > 0 && --p.dead === 0) {
        p.x = p.sx;
        p.y = p.sy;
        p.vx = p.vy = 0;
        p.h = STAND_H;
        p.cr = p.drop = p.jb = 0;
        p.air = 99;
        p.ground = false;
        p.inv = 150;
        p.pi = inp;
      }
      continue;
    }
    p.idle = inp ? 0 : Math.min(p.idle + 1, IDLE_MAX);
    if (p.inv > 0) p.inv--;
    if (p.cd > 0) p.cd--;
    const ev = moveHero(p, inp, lv);
    if (ev & 2) s.sfx.push('jump');
    if (ev & 1) {
      hurt(s, p, true);
      continue;
    }
    if (inp & BTN.B && p.cd === 0) fire(s, i);
  }

  // Wake enemies whose markers come within range of a living hero.
  if ((s.t & 3) === 0) {
    for (const p of s.h) {
      if (p.dead > 0) continue;
      const c = Math.floor(p.x / T);
      for (let x = Math.max(0, c - 11); x <= Math.min(lv.w - 1, c + 12); x++) {
        for (let y = 0; y < lv.h; y++) {
          const k = MARK.indexOf(lv.tiles[y][x]) + 1;
          if (k < 1 || s.foes.length >= MAX_FOES || s.used.includes(x * 16 + y)) continue;
          s.used.push(x * 16 + y);
          spawnFoe(s, k, x, y, p);
        }
      }
    }
  }

  const kind = tileKind(lv, false);
  for (const e of s.foes) {
    stepFoe(s, e, lv, kind);
    if (e.hp <= 0 || e.k === 6) continue;
    const ex = Math.floor(e.x / FP), ey = Math.floor(e.y / FP);
    for (const p of s.h) {
      if (p.dead === 0 && overlap(ex + 1, ey + 1, e.w - 2, e.h - 2, Math.floor(p.x / FP), Math.floor(p.y / FP), HERO_W, p.h)) hurt(s, p, false);
    }
  }
  stepBoss(s);

  // Shots
  const b0 = s.boss;
  for (const b of s.shots) {
    if (b.ttl <= 0) continue;
    if (b.k === 5) b.vy = Math.min(b.vy + 20, 900);
    b.x += b.vx;
    b.y += b.vy;
    b.ttl--;
    const bx = Math.floor(b.x / FP), by = Math.floor(b.y / FP);
    if (bx < 0 || bx >= lv.w * TS || by < -40 || by >= lv.h * TS) b.ttl = 0;
    else if (solidAt(lv, bx >> 4, by >> 4)) {
      b.ttl = 0;
      if (b.o >= 0) addFx(s, bx - 8, by - 8, 0);
    }
    if (b.ttl <= 0) continue;
    if (b.o >= 0) {
      for (const e of s.foes) {
        if (e.hp <= 0 || b.h === e.id) continue;
        if (!overlap(bx - 3, by - 3, 6, 6, Math.floor(e.x / FP), Math.floor(e.y / FP), e.w, e.h)) continue;
        hitFoe(s, e, W_DMG[b.k], b.o);
        if (b.k === 3) b.h = e.id;
        else {
          b.ttl = 0;
          break;
        }
      }
      if (b.ttl > 0 && b0.on === 1 && b.h !== -1 && overlap(bx - 3, by - 3, 6, 6, b0.x - 20, b0.y - 20, 40, 40)) {
        hitBoss(s, W_DMG[b.k], b.o);
        if (b.k === 3) b.h = -1;
        else b.ttl = 0;
      }
    } else {
      for (const p of s.h) {
        if (p.dead > 0 || !overlap(bx - 2, by - 2, 4, 4, Math.floor(p.x / FP) + 1, Math.floor(p.y / FP) + 2, HERO_W - 2, p.h - 3)) continue;
        b.ttl = 0;
        hurt(s, p, false);
        break;
      }
    }
  }
  s.shots = s.shots.filter((b) => b.ttl > 0);
  s.foes = s.foes.filter((e) => e.hp > 0);

  // Weapon chips
  for (const c of s.chips) {
    c.ttl--;
    if (!floorCh(chAt(lv, c.x + 6, c.y + 12))) c.y += 2;
    if (c.y > lv.h * TS) c.ttl = 0;
    for (let i = 0; i < s.h.length && c.ttl > 0; i++) {
      const p = s.h[i];
      if (p.dead > 0 || !overlap(c.x, c.y, 12, 12, Math.floor(p.x / FP), Math.floor(p.y / FP), HERO_W, p.h)) continue;
      c.ttl = 0;
      if (c.k === 4) p.sh = 1;
      else p.wp = c.k;
      s.sc[i] += 100;
      sfxFor(s, i, 'power');
    }
  }
  s.chips = s.chips.filter((c) => c.ttl > 0);

  // The crew is lost when nobody who is still playing has lives left.
  if (!s.over && s.h.some((p) => p.lives <= 0) && s.h.every((p) => p.lives <= 0 || p.idle >= IDLE_MAX)) {
    s.over = 1;
    s.overT = 180;
    s.sfx.push('lose');
  }
}

// ---------------------------------------------------------------- drawing

const BG = ['#120f1f', '#15100e', '#170a1c'];
const FAR = ['#1b1730', '#211813', '#24102b'];
const MID = ['#262043', '#30221b', '#371540'];
const FOE_SPR = ['', 'gnash', 'sentry', 'hop', 'wisp', 'husk', 'pod'];
const FOE_DY = [0, -3, -2, -4, -1, 0, -1];

function hash(n: number): number {
  let v = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  v ^= v >>> 13;
  v = Math.imul(v, 0xc2b2ae35);
  return (v ^ (v >>> 16)) >>> 0;
}

function drawShot(g: Gfx, b: Shot, x: number, y: number, t: number): void {
  const flat = Math.abs(b.vx) > Math.abs(b.vy) * 2, tall = Math.abs(b.vy) > Math.abs(b.vx) * 2;
  if (b.k === 0) {
    g.rect(x - 2, y - 2, 4, 4, '#f2c14e');
    g.rect(x - 1, y - 1, 2, 2, '#ffffff');
  } else if (b.k === 1) {
    g.rect(x - 2, y - 2, 4, 4, '#ff8a3c');
    g.rect(x - 1, y - 1, 2, 2, '#fff4d6');
  } else if (b.k === 2) {
    if (flat) g.rect(x - 3, y - 1, 6, 2, '#3ad6c6');
    else if (tall) g.rect(x - 1, y - 3, 2, 6, '#3ad6c6');
    else g.rect(x - 1, y - 1, 3, 3, '#3ad6c6');
  } else if (b.k === 3) {
    if (flat) {
      g.rect(x - 7, y - 2, 14, 4, '#9b5de5');
      g.rect(x - 6, y - 1, 12, 2, '#ffffff');
    } else if (tall) {
      g.rect(x - 2, y - 7, 4, 14, '#9b5de5');
      g.rect(x - 1, y - 6, 2, 12, '#ffffff');
    } else {
      g.rect(x - 3, y - 3, 6, 6, '#9b5de5');
      g.rect(x - 2, y - 2, 4, 4, '#ffffff');
    }
  } else if (b.k === 4) {
    g.rect(x - 3, y - 2, 6, 4, '#e43b44');
    g.rect(x - 2, y - 3, 4, 6, '#e43b44');
    g.rect(x - 1, y - 1, 2, 2, t & 4 ? '#fff4d6' : '#ff8a3c');
  } else {
    g.rect(x - 2, y - 4, 4, 7, '#ff77a8');
    g.rect(x - 1, y + 3, 2, 2, '#ff77a8');
    g.rect(x - 1, y - 3, 2, 3, '#ffffff');
  }
}

function draw(s: S, g: Gfx, viewer: number, lv: LevelData): void {
  const theme = lim(Math.round(Number(lv.props?.theme ?? 0)) || 0, 0, 2);
  const me = s.h[viewer] ?? s.h[0];
  // Out of lives: watch a crewmate who is still going.
  const foc = me.lives > 0 ? me : s.h.find((p) => p.lives > 0 && p.dead === 0) ?? s.h.find((p) => p.lives > 0) ?? me;
  const cam = lim(Math.floor(foc.x / FP) + 5 - 112, 0, Math.max(0, lv.w * TS - VW));
  const b = s.boss;

  g.clear(BG[theme]);
  for (let layer = 0; layer < 2; layer++) {
    const off = cam >> (2 - layer);
    const w = 22 + layer * 10;
    const col = layer ? MID[theme] : FAR[theme];
    for (let i = Math.floor(off / w); i * w - off < VW; i++) {
      const v = hash(i * 2 + layer);
      const x = i * w - off;
      const up = 30 + (v % 70) + layer * 10;
      if (v & 0x300) {
        g.rect(x + 3, 240 - up, w - 6, up, col);
        g.rect(x + 7, 234 - up, w - 14, 6, col);
      }
      const down = 8 + ((v >>> 10) % 34);
      if (v & 0x1000) {
        g.rect(x + 5, HUD, w - 10, down, col);
        g.rect(x + 8, HUD + down, w - 16, 5, col);
      }
    }
  }

  // The rift itself: a jagged tear behind the Warden.
  if (b.on < 3) {
    const rx = b.hx - cam;
    if (rx > -30 && rx < VW + 30) {
      for (let j = -11; j <= 11; j++) {
        const w = 15 - Math.abs(j);
        const o = (hash(j * 31 + (s.t >> 3)) % 7) - 3;
        g.rect(rx - w + o, HUD + b.hy + j * 4, w * 2, 4, j & 1 ? '#5a2d91' : '#9b5de5');
        if (w > 5) g.rect(rx - (w >> 1) + o + 2, HUD + b.hy + j * 4, w - 4, 4, w > 9 ? '#ffffff' : '#ff77a8');
      }
    }
  }

  const swap = theme ? `th${theme}` : undefined;
  const tx1 = Math.min(lv.w - 1, (cam + VW - 1) >> 4);
  for (let tx = cam >> 4; tx <= tx1; tx++) {
    for (let ty = 0; ty < lv.h; ty++) {
      const c = lv.tiles[ty][tx];
      if (c === '.') continue;
      const x = tx * TS - cam, y = HUD + ty * TS;
      if (c === '#') g.spr(ty > 0 && isSolid(lv.tiles[ty - 1][tx]) ? 'rock' : 'rockTop', x, y, { swap });
      else if (c === 'M') g.spr('metal', x, y);
      else if (c === '=') g.spr('ledge', x, y);
      else if (c === '^') g.spr(ty > 0 && lv.tiles[ty - 1][tx] === '^' ? 'acidD' : (s.t >> 4) & 1 ? 'acid1' : 'acid0', x, y);
    }
  }

  for (const c of s.chips) {
    if (c.ttl < 150 && (s.t >> 2) & 1) continue;
    g.spr(`chip${c.k}`, c.x - cam, HUD + c.y - ((s.t >> 4) & 1));
  }

  for (const e of s.foes) {
    const ex = Math.floor(e.x / FP) - cam, ey = HUD + Math.floor(e.y / FP);
    if (ex < -20 || ex > VW + 4) continue;
    const k = e.k;
    const fr = k === 2 || k === 6 ? '' : k === 3 ? (e.ground ? 'A' : 'B') : (s.t >> 3) & 1 ? 'A' : 'B';
    const hit = e.fl > 0 ? 'hit' : undefined;
    g.spr(FOE_SPR[k] + fr, ex - ((16 - e.w) >> 1), ey + FOE_DY[k], { flipX: (k === 1 || k === 5) && e.f > 0, swap: hit });
    if (k === 2) {
      const d = DIR8[e.a & 7];
      g.rect(ex + 6 + d[0] * 4, ey + 4 + d[1] * 4, 3, 3, '#59607a');
      g.rect(ex + 6 + d[0] * 7, ey + 4 + d[1] * 7, 3, 3, e.t < 18 && (s.t & 2) ? '#ffffff' : '#e43b44');
    } else if (k === 6 && (s.t >> 3) & 1) g.rect(ex + 6, ey - 1, 2, 2, '#ffffff');
  }

  if (b.on < 3 && (b.on !== 2 || s.t & 2)) {
    const bx = b.x - cam, by = HUD + b.y;
    if (bx > -30 && bx < VW + 30) {
      g.spr('warden', bx - 24, by - 27, { swap: b.fl > 1 ? 'ouch' : undefined });
      if (b.on === 0) g.rect(bx - 9, by - 2, 18, 4, '#5a2d91');
      else {
        const tg = nearest(s, b.x * FP);
        const ox = tg ? sign(Math.floor(tg.x / FP) + 5 - b.x) * 3 : 0;
        const oy = tg ? sign(Math.floor(tg.y / FP) - b.y) * 2 : 0;
        g.rect(bx - 3 + ox, by - 3 + oy, 6, 6, '#14151f');
        g.rect(bx - 2 + ox, by - 2 + oy, 2, 2, b.hp * 2 <= b.max ? '#e43b44' : '#ffffff');
      }
    }
  }

  // The viewer's own hero is drawn last so it is never hidden behind a crewmate.
  for (let n = 0; n < s.h.length; n++) {
    const i = (viewer + 1 + n) % s.h.length;
    const p = s.h[i];
    if (p.dead > 0 || (p.inv > 0 && s.t & 2)) continue;
    const x = Math.floor(p.x / FP) - cam, y = HUD + Math.floor(p.y / FP);
    if (x < -20 || x > VW + 4) continue;
    const legs = !p.ground ? 'j' : p.vx !== 0 ? ((s.t >> 3) & 1 ? 'a' : 'b') : 's';
    g.spr(p.cr ? 'crouch' : `hero_${'fduxx'[p.aim]}_${legs}`, x - 3, y - 4, { flipX: p.f < 0, swap: i ? `p${i}` : undefined });
    if (p.sh) {
      const c = s.t & 4 ? '#6fb3ff' : '#3ad6c6';
      g.rect(x - 3, y - 4, 16, 1, c);
      g.rect(x - 3, y + p.h, 16, 1, c);
      g.rect(x - 4, y - 3, 1, p.h + 3, c);
      g.rect(x + 13, y - 3, 1, p.h + 3, c);
    }
    if (s.h.length > 1) g.rect(x + 4, y - 8, 2, 2, PLAYER_COLORS[i]);
  }

  for (const o of s.shots) {
    const x = Math.floor(o.x / FP) - cam;
    if (x > -8 && x < VW + 8) drawShot(g, o, x, HUD + Math.floor(o.y / FP), s.t);
  }
  for (const f of s.fx) {
    const spr = f.k ? (f.t > 12 ? 'boom0' : f.t > 6 ? 'boom1' : 'boom2') : 'boom0';
    g.spr(spr, f.x - cam, HUD + f.y);
  }

  // HUD
  g.rect(0, 0, VW, HUD, '#0c0d14');
  for (let i = 0; i < s.h.length; i++) {
    const p = s.h[i];
    const x = 2 + i * 64;
    g.text(`P${i + 1} ${pad(s.sc[i], 5)}`, x, 1, PLAYER_COLORS[i]);
    if (p.lives > 0) {
      g.text(`♥${p.lives}`, x, 9, '#e43b44');
      g.text(WEAPON[p.wp] + (p.sh ? '+' : ''), x + 18, 9, '#aab4c4');
    } else g.text('OUT', x, 9, '#6b7890');
  }
  if (b.on === 1 || b.on === 2) {
    g.text('WARDEN', 44, 229, '#d6b3ff', { align: 'right' });
    g.rect(48, 229, 162, 7, '#14151f');
    g.rect(49, 230, Math.floor((160 * b.hp) / b.max), 5, b.hp * 2 <= b.max ? '#ff8a3c' : '#e43b44');
    if (b.ph === 0 && b.t < 100 && b.hp === b.max && (s.t >> 3) & 1) g.text('THE WARDEN WAKES', 128, 40, '#ff77a8', { align: 'center' });
  } else if (s.t < 150) {
    g.text(lv.name, 128, 44, '#fff4d6', { align: 'center', scale: lv.name.length > 20 ? 1 : 2 });
    g.text('SEAL THE RIFT', 128, 64, '#d6b3ff', { align: 'center' });
  }
  if (!s.over && me.lives <= 0) g.text('OUT - WATCHING THE CREW', 128, 24, '#6b7890', { align: 'center' });

  if (s.over) {
    g.rect(40, 96, 176, 40, '#0c0d14');
    g.text(s.over === 2 ? 'RIFT SEALED' : 'CREW LOST', 128, 108, s.over === 2 ? '#63c74d' : '#e43b44', { align: 'center', scale: 2 });
  }
}

// ---------------------------------------------------------------- bot

/**
 * Play a plan on a copy of the hero: `first` this tick, then `rest` (letting go of A after
 * `hold` ticks) until it stands again. Shots and enemies are projected along their current
 * course. `hit` is the tick the hero would be lost, or 999 if the plan looks safe.
 */
function sim(s: S, lv: LevelData, p: Hero, first: number, rest: number, hold: number, minT: number, blind = false): { hit: number; c: Hero } {
  const c = { ...p };
  const b = s.boss;
  for (let i = 0; i < 80; i++) {
    if (moveHero(c, i === 0 ? first : i < hold ? rest : rest & ~BTN.A, lv) & 1) return { hit: i, c };
    const cx = Math.floor(c.x / FP), cy = Math.floor(c.y / FP), t = i + 1;
    if (p.inv <= t && !blind) {
      for (const o of s.shots) {
        if (o.o >= 0 || o.ttl < t) continue;
        const oy = o.y + o.vy * t + (o.k === 5 ? 10 * t * (t + 1) : 0);
        if (overlap(Math.floor((o.x + o.vx * t) / FP) - 4, Math.floor(oy / FP) - 4, 8, 8, cx, cy, HERO_W, c.h)) return { hit: i, c };
      }
      for (const e of s.foes) {
        if (e.k === 6) continue;
        const ex = Math.floor((e.x + (e.k === 4 ? e.f * 230 : e.vx) * t) / FP);
        const m = e.k === 4 ? 8 : 2;
        if (overlap(ex - 2, Math.floor(e.y / FP) - m, e.w + 4, e.h + m * 2, cx, cy, HERO_W, c.h)) return { hit: i, c };
      }
      if (b.on === 1 && overlap(b.x - 22, b.y - 22, 44, 44, cx, cy, HERO_W, c.h)) return { hit: i, c };
    }
    if (c.ground && t >= minT) break;
  }
  return { hit: 999, c };
}

/** Is there solid rock on the straight line between two pixel columns at height y? */
function wallBetween(lv: LevelData, x0: number, x1: number, y: number): boolean {
  for (let tx = Math.min(x0, x1) >> 4; tx <= Math.max(x0, x1) >> 4; tx++) if (solidAt(lv, tx, y >> 4)) return true;
  return false;
}

function bot(s: S, slot: number, lv: LevelData): number {
  const p = s.h[slot];
  if (!p || p.dead > 0 || s.over) return 0;
  const { A, B, UP, DOWN, LEFT, RIGHT } = BTN;
  const hx = Math.floor(p.x / FP) + 5, top = Math.floor(p.y / FP), feet = top + p.h;
  const heldA = (p.pi & A) !== 0;
  const b = s.boss;
  const fight = b.on === 1;
  // Where the bot wants to be: under the Warden's diagonal, otherwise as far right as it can get.
  const goal = fight ? (b.hx - 57) * FP : 1e9;

  if (!p.ground) {
    // Airborne: keep, cut or steer the jump, whichever lands safely nearest the goal.
    let best = 0, bs = -1e18;
    for (const d of [p.pi & (LEFT | RIGHT), 0, RIGHT, LEFT]) {
      for (const hold of heldA ? [99, 10, 0] : [0]) {
        const m = d | (hold ? A : 0);
        const r = sim(s, lv, p, m, d | A, hold, 1);
        const score = (r.hit >= 999 ? 1e15 : r.hit * 1e12) - Math.abs(r.c.x - goal) + (d === (p.pi & (LEFT | RIGHT)) ? 1e8 : 0);
        if (score > bs) {
          bs = score;
          best = m;
        }
      }
    }
    return best | B | (fight && Math.abs(b.x - hx) < 15 ? UP : 0);
  }

  // What we would like to do: [this tick, following ticks, ticks to hold A].
  let want: number[] | null = null;
  if (fight) {
    const dx = b.x - hx, adx = Math.abs(dx), rise = top - 3 - b.y;
    const toward = dx > 0 ? RIGHT : LEFT;
    const off = p.x - goal;
    const shift = off > 4 * FP ? LEFT : off < -4 * FP ? RIGHT | UP : UP;
    if (adx < 15) want = [UP | B, UP | B, 0];
    else if (rise < 14) want = [(p.f === sign(dx) ? 0 : toward) | B, B, 0];
    else if (Math.abs(adx - rise) < 22 && p.cd <= 1) want = [UP | toward | B, UP | B, 0];
    else want = [shift | B, shift | B, 0];
  } else if (s.t % 420 < 360) {
    // Shoot what is in the way.
    let tg: Foe | null = null;
    let bd = 150;
    for (const e of s.foes) {
      const d = Math.abs(Math.floor(e.x / FP) + (e.w >> 1) - hx);
      if (d < bd) {
        bd = d;
        tg = e;
      }
    }
    if (tg) {
      const ex = Math.floor(tg.x / FP) + (tg.w >> 1), ey = Math.floor(tg.y / FP) + (tg.h >> 1);
      const dx = ex - hx, adx = Math.abs(dx), rise = top + 2 - ey;
      const toward = dx > 0 ? RIGHT : LEFT;
      const turn = p.f === sign(dx) || dx === 0 ? 0 : toward;
      if (rise < 12 && ey < feet + 4) {
        // Level with us: stand (or duck for low targets) and fire.
        const low = ey > feet - 12 ? DOWN : 0;
        if (!wallBetween(lv, hx, ex, feet - 8) && (tg.k !== 6 || adx < 100)) want = turn ? [turn | B, low | B, 0] : [low | B, low | B, 0];
      } else if (rise >= 12) {
        if (adx < 10) want = [UP | B, UP | B, 0];
        else if (Math.abs(adx - rise) < 12) want = [UP | B | (p.cd <= 1 || turn ? toward : 0), UP | B, 0];
        else if (tg.k === 4 && adx < 60) want = [turn | UP | B, UP | B, 0]; // let the wisp come to us
        else if (rise < 62 && adx < 130 && tg.k !== 6 && !wallBetween(lv, hx, ex, ey)) want = turn ? [turn | B, B, 0] : heldA ? [B, B, 0] : [A | B, A | B, 99]; // jump and fire level
      }
    }
  }
  // Now and then press on without minding the enemies, so nothing can stall the run for good.
  const rush = !fight && s.t % 420 >= 360;
  if (!want) {
    // Travel right: walk when it is safe, otherwise find a jump that lands.
    const walk = sim(s, lv, p, RIGHT | B, RIGHT | B, 0, 8, rush);
    if (walk.hit >= 999 && walk.c.x - p.x > 4 * FP) return RIGHT | B;
    if (!heldA) {
      let best = 0, bx = p.x + 4 * FP;
      for (const hold of [99, 14, 8]) {
        const r = sim(s, lv, p, RIGHT | A | B, RIGHT | A | B, hold, 2, rush);
        if (r.hit >= 999 && r.c.x > bx) {
          bx = r.c.x;
          best = hold;
        }
      }
      if (best) return RIGHT | A | B;
    }
    // Not there yet: creep up to the edge if one more step is safe.
    const inch = sim(s, lv, p, RIGHT | B, B, 0, 1, rush);
    want = inch.hit >= 999 && inch.c.ground ? [RIGHT | B, B, 0] : [B, B, 0];
  }
  if (rush) return want[0];
  if (sim(s, lv, p, want[0], want[1], want[2], 20).hit >= 999) return want[0];

  // The plan would get us hurt: find a way out, preferring ones that keep the gun on target.
  const outs = [[B, 0], [DOWN | B, 0], [A | B, 99], [RIGHT | A | B, 99], [LEFT | B, 0], [RIGHT | B, 0], [LEFT | A | B, 99]];
  let best = want[0], bt = -1;
  for (const [m, hold] of outs) {
    if (hold && heldA) continue;
    const r = sim(s, lv, p, m, m, hold, 20);
    if (r.hit > bt) {
      bt = r.hit;
      best = m;
    }
  }
  return best;
}

/** At a gallop through the caverns: the rhythm of a horse under a tune that keeps climbing. B minor. */
const RUN_TUNE: Tune = {
  bpm: 144,
  key: 'B C# D E F# G A A#',
  tracks: [
    {
      wave: 'pulse25', env: 'lead', vol: 0.08,
      notes: `
        B4 - B4 B4 D5 - D5 D5 F#5 - F#5 F#5 B5 - - - |
        A5 - A5 A5 F#5 - F#5 F#5 D5 - - - B4 - - - |
        G4 - G4 G4 B4 - B4 B4 D5 - D5 D5 G5 - - - |
        A5 - A5 A5 E5 - E5 E5 C#5 - - - E5 - - - |
        B4 - B4 B4 D5 - D5 D5 F#5 - F#5 F#5 B5 - D6 - |
        B5 - - - F#5 - - - D5 - F#5 - B5 - - - |
        G5 - G5 G5 D5 - D5 D5 B4 - D5 - G5 - B5 - |
        A#5 - - - F#5 - - - C#5 - F#5 - A#5 - C#6 -`,
    },
    {
      wave: 'square', env: 'pluck', vol: 0.028,
      set: { b: 'B3+D4+F#4', g: 'G3+B3+D4', a: 'A3+C#4+E4', f: 'F#3+A#3+C#4' },
      notes: riff('. . 1 . . . 1 . . . 1 . . . 1 .', 'b', 'b', 'g', 'a', 'b', 'b', 'g', 'f'),
    },
    {
      wave: 'bass', env: 'bass', vol: 0.15,
      notes: riff('1 . 1 1 1 . 1 1 1 . 1 1 1 . 1 1', 'B2', 'B2', 'G2', 'A2', 'B2', 'B2', 'G2', 'F#2'),
    },
  ],
  drums: new Array(8).fill('k . h h s . h h k . h h s . h h').join(' | '),
  drumVol: 0.8,
};

/** The Warden: lower, heavier and with nowhere to go. Four bars, round and round, for as long as it stands. */
const WARDEN_TUNE: Tune = {
  bpm: 156,
  key: 'B C# D E F# G A A#',
  tracks: [
    {
      wave: 'square', env: 'lead', vol: 0.065,
      notes: `
        B4 - - B4 . . B4 - D5 - - C#5 . . B4 - |
        F#4 - - F#4 . . F#4 - A#4 - - B4 . . C#5 - |
        D5 - - D5 . . D5 - G5 - - F#5 . . D5 - |
        C#5 - - C#5 . . A#4 - F#4 - - - A#4 - C#5 -`,
    },
    {
      wave: 'bass', env: 'bass', vol: 0.17,
      notes: riff('1 1 . 1 1 . 1 . 1 1 . 1 1 . 1 .', 'B2', 'F#2', 'G2', 'F#2'),
    },
  ],
  drums: new Array(4).fill('k . k . s . k k . k k . s . s s').join(' | '),
};

/** Music only: the run, and the Warden's own tune from the moment it wakes until it falls. */
const lasting = (s: S): Lasting[] => (s.over ? [] : [{ k: 'tune', tune: s.boss.on === 1 ? 'warden' : 'run', a: 1 }]);

export const rift: GameDef<S> = {
  id: ID,
  name: 'Rift Raiders',
  tagline: 'Run, gun and seal the rift.',
  genre: 'Run-and-gun',
  howTo: [
    'D-PAD run and aim (8 ways)',
    'A jump - hold for height',
    'B shoot - hold to keep firing',
    'DOWN crouch, DOWN+A drop through ledges',
    'Shoot supply pods for new weapons',
  ],
  buttons: { a: { does: 'JUMP', icon: 'btnA' }, b: { does: 'SHOOT', icon: 'btnB' } },
  // The hero aims eight ways.
  ways: 'eight',
  minPlayers: 1,
  maxPlayers: 4,
  coop: true,
  view: { w: VW, h: 240 },
  palette: {
    k: '#14151f', w: '#fff4d6', W: '#ffffff', s: '#f0b890', y: '#f2c14e', o: '#c8862a',
    g: '#aab4c4', G: '#59607a', c: '#3ad6c6', p: '#9b5de5', P: '#5a2d91', v: '#d6b3ff',
    r: '#e43b44', R: '#8f1d2c', e: '#ff8a3c', l: '#a8e63a', L: '#4f9a1e',
    m: '#3d3558', M: '#2a2440', n: '#6a5c99', b: '#2f6fd0', B: '#6fb3ff',
    T: '#a05a3c', u: '#6b3a28', f: '#ff77a8',
  },
  swaps: {
    p1: { y: '#63c74d', o: '#2e8b3d' },
    p2: { y: '#6fb3ff', o: '#2f6fd0' },
    p3: { y: '#ff77a8', o: '#b0305c' },
    th1: { m: '#4a3a34', M: '#30241f', n: '#8a6a52', p: '#c8862a', v: '#f2c14e' },
    th2: { m: '#40224c', M: '#2a1233', n: '#8a4a9a', p: '#ff77a8', v: '#ffffff' },
    ouch: { G: '#aab4c4', g: '#ffffff', u: '#a05a3c', P: '#9b5de5', p: '#d6b3ff', f: '#ffffff' },
    hit: {
      p: '#ffffff', P: '#ffffff', R: '#ffffff', r: '#ffffff', g: '#ffffff', G: '#ffffff', T: '#ffffff', u: '#ffffff',
      b: '#ffffff', B: '#ffffff', l: '#ffffff', L: '#ffffff', e: '#ffffff', f: '#ffffff', v: '#ffffff',
    },
  },
  sprites: {
    btnA: buttonArt('jump', 'w'),
    btnB: buttonArt('blaster', 'w'),
    ...HERO,
    crouch: CROUCH,
    gnashA: GNASH_A,
    gnashB: GNASH_B,
    sentry: SENTRY,
    hopA: HOP_A,
    hopB: HOP_B,
    wispA: DRONE_A,
    wispB: DRONE_B,
    huskA: HUSK_A,
    huskB: HUSK_B,
    pod: POD,
    chip1: CHIP_FAN,
    chip2: CHIP_NEEDLE,
    chip3: CHIP_LANCE,
    chip4: CHIP_SHIELD,
    rockTop: GROUND_TOP,
    rock: GROUND_IN,
    metal: METAL,
    ledge: LEDGE_SPR,
    acid0: ACID_A,
    acid1: shiftRows(ACID_A, 5),
    acidD: ACID_DEEP,
    boom0: BOOM0,
    boom1: BOOM1,
    boom2: BOOM2,
    flag: FLAG,
    warden: BOSS,
    wardenIcon: BOSS_ICON,
  },
  icon: 'crouch',
  tiles: [
    { ch: '.', name: 'Air', color: '#120f1f' },
    { ch: '#', name: 'Rock', sprite: 'rockTop', hint: 'Solid ground' },
    { ch: 'M', name: 'Wreck plating', sprite: 'metal', hint: 'Solid metal block' },
    { ch: '=', name: 'Ledge', sprite: 'ledge', hint: 'Jump up through it, DOWN+A to drop' },
    { ch: '^', name: 'Acid', sprite: 'acid0', hint: 'Touching it costs a life' },
    { ch: 'S', name: 'Start', sprite: 'flag', hint: 'Exactly one, standing on ground' },
    { ch: 'B', name: 'Warden', sprite: 'wardenIcon', hint: 'Exactly one, in mid air near the right end. Beat it to win' },
    { ch: 'r', name: 'Gnasher', sprite: 'gnashA', hint: 'Charges and leaps gaps' },
    { ch: 't', name: 'Sentry', sprite: 'sentry', hint: 'Turret that aims 8 ways' },
    { ch: 'h', name: 'Skitter', sprite: 'hopA', hint: 'Hops at the crew' },
    { ch: 'd', name: 'Wisp', sprite: 'wispA', hint: 'Flying drone that swoops in zigzags' },
    { ch: 'g', name: 'Husk', sprite: 'huskA', hint: 'Walker that fires level shots: duck!' },
    { ch: 'c', name: 'Supply pod', sprite: 'pod', hint: 'Shoot it for a weapon or shield' },
  ],
  levelSize: { w: 120, h: LH, minW: 50, maxW: 240 },
  levels: LEVELS,
  generate,
  validate,
  init,
  step,
  draw,
  lasting,
  tunes: { run: RUN_TUNE, warden: WARDEN_TUNE },
  status: (s) => ({ over: s.over > 0 && s.overT <= 0, won: s.over === 2, scores: s.sc }),
  bot,
};
