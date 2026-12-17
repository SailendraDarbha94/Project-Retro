/**
 * Headless screenshots of a game: runs the rules with scripted inputs and
 * writes a PNG contact sheet, so a game can be checked without a browser.
 *
 *   npx tsx tools/shot.ts --game tanks --script "U40 A5 R60" --at 30,120,300 --out /tmp/x.png
 *   npx tsx tools/shot.ts --file packages/engine/src/games/foo.ts --bot --ticks 1800
 *   npx tsx tools/shot.ts --game tanks --sprites --out /tmp/sprites.png
 *
 * Options
 *   --game <id> | --file <path>   registered game, or a game file exporting one GameDef
 *   --level <n>                   built-in level index (default 0)
 *   --gen <seed>[,<difficulty>]   use a generated level instead
 *   --players <n>                 number of slots (default: the game's minimum)
 *   --script "<p1>|<p2>|..."      per-slot inputs: tokens of button letters and a tick count,
 *                                 e.g. "R60 RA30 -20 U10" (U D L R A B; "-" = nothing)
 *   --bot                         slots without a script are played by the game's bot
 *   --ticks <n>                   how long to run (default 600)
 *   --at <t1,t2,...>              ticks to capture (default: six evenly spaced)
 *   --viewer <slot>               whose camera to draw (default 0)
 *   --scale <n>                   pixel scale of the output (default 2)
 *   --sprites                     write the game's sprite sheet instead of gameplay
 *   --out <file.png>              output path (required)
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BTN, FONT, FONT_ADVANCE, FONT_H, FONT_W, getGame, stepGame, validateLevel, type GameDef, type Gfx, type LevelSkin, type SprOpts, type TextOpts } from '../packages/engine/src/index.ts';
import { Bitmap } from '../apps/server/src/util.ts';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

function rotate(rows: string[]): string[] {
  // Quarter turn clockwise.
  const h = rows.length, w = rows[0].length;
  const out: string[] = [];
  for (let x = 0; x < w; x++) {
    let r = '';
    for (let y = h - 1; y >= 0; y--) r += rows[y][x];
    out.push(r);
  }
  return out;
}

/** Engine drawing surface backed by a Bitmap, offset and scaled into a larger sheet. */
class BitmapGfx implements Gfx {
  ox = 0;
  oy = 0;
  skin: LevelSkin | undefined;
  constructor(
    readonly bmp: Bitmap,
    readonly game: GameDef,
    readonly scale: number,
  ) {}

  clear(color: string): void {
    this.bmp.fill(this.ox, this.oy, this.game.view.w * this.scale, this.game.view.h * this.scale, color);
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    const s = this.scale;
    const x0 = Math.max(0, Math.round(x)), y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.game.view.w, Math.round(x) + Math.round(w)), y1 = Math.min(this.game.view.h, Math.round(y) + Math.round(h));
    if (x1 > x0 && y1 > y0) this.bmp.fill(this.ox + x0 * s, this.oy + y0 * s, (x1 - x0) * s, (y1 - y0) * s, color);
  }

  spr(id: string, x: number, y: number, o?: SprOpts): void {
    let rows = this.skin?.sprites[id] ?? this.game.sprites[id];
    if (!rows) return;
    for (let i = 0; i < ((o?.rot ?? 0) & 3); i++) rows = rotate(rows);
    if (o?.flipX) rows = rows.map((r) => r.split('').reverse().join(''));
    if (o?.flipY) rows = [...rows].reverse();
    const palette = { ...this.game.palette, ...(this.skin?.colors ?? {}), ...(o?.swap ? this.game.swaps?.[o.swap] : {}) };
    const px = Math.round(x), py = Math.round(y);
    for (let ry = 0; ry < rows.length; ry++) {
      for (let rx = 0; rx < rows[ry].length; rx++) {
        const c = palette[rows[ry][rx]];
        if (rows[ry][rx] !== '.' && c) this.rect(px + rx, py + ry, 1, 1, c);
      }
    }
  }

  text(str: string, x: number, y: number, color = '#ffffff', o?: TextOpts): void {
    const s = String(str).toUpperCase();
    const k = o?.scale ?? 1;
    const width = (s.length * FONT_ADVANCE - 1) * k;
    let cx = Math.round(x);
    if (o?.align === 'center') cx = Math.round(x - width / 2);
    else if (o?.align === 'right') cx = Math.round(x - width);
    for (const ch of s) {
      const g = FONT[ch] ?? FONT['?'];
      for (let gy = 0; gy < FONT_H; gy++) for (let gx = 0; gx < FONT_W; gx++) if (g[gy][gx] === '#') this.rect(cx + gx * k, Math.round(y) + gy * k, k, k, color);
      cx += FONT_ADVANCE * k;
    }
  }
}

function label(bmp: Bitmap, text: string, x: number, y: number, color: string): void {
  let cx = x;
  for (const ch of text.toUpperCase()) {
    const g = FONT[ch] ?? FONT['?'];
    for (let gy = 0; gy < FONT_H; gy++) for (let gx = 0; gx < FONT_W; gx++) if (g[gy][gx] === '#') bmp.fill(cx + gx, y + gy, 1, 1, color);
    cx += FONT_ADVANCE;
  }
}

/** "R60 RA30 -20" → one mask per tick. */
function parseScript(src: string): number[] {
  const out: number[] = [];
  const bits: Record<string, number> = { U: BTN.UP, D: BTN.DOWN, L: BTN.LEFT, R: BTN.RIGHT, A: BTN.A, B: BTN.B };
  for (const tok of src.trim().split(/\s+/).filter(Boolean)) {
    const m = /^([UDLRAB]+|-)(\d+)$/i.exec(tok);
    if (!m) throw new Error(`bad script token "${tok}" (expected e.g. R60, RA30 or -20)`);
    let mask = 0;
    if (m[1] !== '-') for (const c of m[1].toUpperCase()) mask |= bits[c];
    for (let i = 0; i < Number(m[2]); i++) out.push(mask);
  }
  return out;
}

async function loadGame(): Promise<GameDef> {
  const file = arg('file');
  if (file) {
    const mod = await import(pathToFileURL(resolve(file)).href);
    const defs = Object.values(mod).filter((v: any) => v && typeof v === 'object' && typeof v.step === 'function' && typeof v.init === 'function') as GameDef[];
    if (defs.length !== 1) throw new Error(`expected exactly one exported GameDef in ${file}, found ${defs.length}`);
    return defs[0];
  }
  const g = getGame(arg('game') ?? '');
  if (!g) throw new Error('pass --game <id> or --file <path>');
  return g;
}

function spriteSheet(game: GameDef, out: string): void {
  const names = Object.keys(game.sprites);
  const scale = 4;
  const cellW = Math.max(...names.map((n) => Math.max(game.sprites[n][0].length * scale, n.length * FONT_ADVANCE))) + 12;
  const cellH = Math.max(...names.map((n) => game.sprites[n].length * scale)) + 22;
  const cols = Math.max(1, Math.min(names.length, Math.floor(1200 / cellW)));
  const rowsN = Math.ceil(names.length / cols);
  const bmp = new Bitmap(cols * cellW, rowsN * cellH, '#3a3d52');
  names.forEach((n, i) => {
    const x = (i % cols) * cellW + 6;
    const y = Math.floor(i / cols) * cellH + 4;
    const rows = game.sprites[n];
    // Checkerboard behind each sprite so transparent pixels are visible.
    for (let cy = 0; cy < rows.length; cy++) for (let cx = 0; cx < rows[0].length; cx++) bmp.fill(x + cx * scale, y + cy * scale, scale, scale, (cx + cy) & 1 ? '#565a75' : '#4a4e66');
    bmp.stamp(rows, game.palette, x, y, scale);
    label(bmp, n, x, y + rows.length * scale + 4, '#ffffff');
  });
  writeFileSync(out, bmp.png());
  console.log(`${names.length} sprites → ${out} (${bmp.w}x${bmp.h})`);
}

const game = await loadGame();
const out = arg('out');
if (!out) throw new Error('pass --out <file.png>');

if (flag('sprites')) {
  spriteSheet(game, out);
} else {
  const gen = arg('gen');
  const level = gen ? game.generate(Number(gen.split(',')[0]) || 1, Number(gen.split(',')[1]) || 2) : game.levels[Number(arg('level') ?? 0)];
  if (!level) throw new Error('no such level');
  const errs = validateLevel(game, level);
  if (errs.length) console.log(`level "${level.name}" has problems: ${errs.join('; ')}`);
  const players = Number(arg('players') ?? game.minPlayers);
  const ticks = Number(arg('ticks') ?? 600);
  const viewer = Number(arg('viewer') ?? 0);
  const scale = Number(arg('scale') ?? 2);
  const scripts = (arg('script') ?? '').split('|').map((s) => (s.trim() ? parseScript(s) : null));
  const at = arg('at') ? arg('at')!.split(',').map(Number) : Array.from({ length: 6 }, (_, i) => Math.round(((i + 1) * ticks) / 6));
  const last = Math.max(ticks, ...at);

  const cols = Math.min(3, at.length);
  const cellW = game.view.w * scale + 8;
  const cellH = game.view.h * scale + 18;
  const bmp = new Bitmap(cols * cellW, Math.ceil(at.length / cols) * cellH, '#3a3d52');
  const gfx = new BitmapGfx(bmp, game, scale);
  gfx.skin = level.skin;

  const s = game.init({ level, players, seed: Number(arg('seed') ?? 1) });
  let shot = 0;
  let overAt = -1;
  for (let t = 1; t <= last; t++) {
    const inputs = Array.from({ length: players }, (_, slot) => {
      const sc = scripts[slot];
      if (sc) return sc[t - 1] ?? 0;
      return flag('bot') && game.bot ? game.bot(s, slot, level) | 0 : 0;
    });
    stepGame(game, s, inputs, level);
    if (overAt < 0 && game.status(s).over) overAt = t;
    while (shot < at.length && at[shot] === t) {
      gfx.ox = (shot % cols) * cellW + 4;
      gfx.oy = Math.floor(shot / cols) * cellH + 14;
      label(bmp, `tick ${t}`, gfx.ox, gfx.oy - 10, '#ffffff');
      game.draw(s, gfx, viewer, level);
      shot++;
    }
  }
  writeFileSync(out, bmp.png());
  const st = game.status(s);
  console.log(`${game.name} / ${level.name} / ${players}p: ran ${last} ticks → ${out}`);
  console.log(`status: over=${st.over}${overAt >= 0 ? ` (at tick ${overAt})` : ''} won=${st.won} scores=${JSON.stringify(st.scores)}${st.winner !== undefined ? ` winner=${st.winner}` : ''}`);
}
