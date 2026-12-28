import { FONT, FONT_ADVANCE, FONT_H, FONT_W, type GameDef, type Gfx, type LevelSkin, type SprOpts, type TextOpts } from '@retro/engine';

/** How much finer the picture is drawn in the smooth look. */
const SMOOTH = 4;

/**
 * Double a drawing's size while rounding its corners (the classic Scale2x rule): a corner takes
 * its neighbours' colour where two of them agree. No colours are invented, so the art stays crisp.
 */
function scale2x(rows: string[]): string[] {
  const out: string[] = [];
  for (let y = 0; y < rows.length; y++) {
    let top = '';
    let bottom = '';
    for (let x = 0; x < rows[y].length; x++) {
      const p = rows[y][x];
      const up = rows[y - 1]?.[x] ?? p;
      const down = rows[y + 1]?.[x] ?? p;
      const left = rows[y][x - 1] ?? p;
      const right = rows[y][x + 1] ?? p;
      const round = up !== down && left !== right;
      top += (round && left === up ? left : p) + (round && up === right ? right : p);
      bottom += (round && left === down ? left : p) + (round && down === right ? right : p);
    }
    out.push(top, bottom);
  }
  return out;
}

/** A letter in the phone's own typeface, squeezed into the cell the pixel font would have used so layouts still fit. */
function smoothGlyph(ch: string, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = FONT_W * SMOOTH;
  c.height = FONT_H * SMOOTH;
  const ctx = c.getContext('2d')!;
  // Capitals are about 0.72 of the type size tall; this makes them fill the cell from top to bottom.
  ctx.font = `800 ${(FONT_H * SMOOTH) / 0.74}px system-ui, -apple-system, Roboto, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  const w = ctx.measureText(ch).width;
  const squeeze = Math.min(1, (c.width + 1) / w);
  ctx.setTransform(squeeze, 0, 0, 1, c.width / 2, c.height - 1);
  ctx.fillText(ch, 0, 0);
  return c;
}

/** Turn sprite rows into a canvas, one canvas pixel per character (or a SMOOTH-sized block with rounded corners). */
export function renderSprite(
  rows: string[],
  palette: Record<string, string>,
  swap?: Record<string, string>,
  smooth = false,
): HTMLCanvasElement {
  const art = smooth ? scale2x(scale2x(rows)) : rows;
  const c = document.createElement('canvas');
  c.width = Math.max(1, art[0]?.length ?? 1);
  c.height = Math.max(1, art.length);
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < art.length; y++) {
    const row = art[y];
    for (let x = 0, end = 0; x < row.length; x = end) {
      const ch = row[x];
      end = x + 1;
      while (end < row.length && row[end] === ch) end++;
      const col = ch === '.' ? undefined : swap?.[ch] ?? palette[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, end - x, 1);
    }
  }
  return c;
}

function transform(src: HTMLCanvasElement, rot: number, flipX: boolean, flipY: boolean): HTMLCanvasElement {
  const turned = rot & 1;
  const c = document.createElement('canvas');
  c.width = turned ? src.height : src.width;
  c.height = turned ? src.width : src.height;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rot * Math.PI) / 2);
  ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

/** Canvas implementation of the engine's drawing surface. */
export class CanvasGfx implements Gfx {
  readonly ctx: CanvasRenderingContext2D;
  private game: GameDef | null = null;
  private sprites = new Map<string, HTMLCanvasElement>();
  private glyphs = new Map<string, HTMLCanvasElement>();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  private skin: LevelSkin | undefined;
  /** Canvas pixels per game pixel: 1 in the pixel look, SMOOTH in the smooth one. */
  private res = 1;

  setSmooth(on: boolean): void {
    const res = on ? SMOOTH : 1;
    if (res === this.res) return;
    this.res = res;
    this.glyphs.clear();
    if (this.game) this.load(this.game, this.skin);
  }

  /** Switch to a game: resize the virtual screen and drop cached art. `skin` is a level's custom art. */
  load(game: GameDef, skin?: LevelSkin): void {
    this.game = game;
    this.skin = skin;
    this.sprites.clear();
    this.canvas.width = game.view.w * this.res;
    this.canvas.height = game.view.h * this.res;
    this.ctx.imageSmoothingEnabled = false;
  }

  /** Cached canvas for a sprite with the given options (also used by menus for icons). */
  sprite(id: string, o?: SprOpts): HTMLCanvasElement | null {
    const g = this.game;
    if (!g) return null;
    const rot = (o?.rot ?? 0) & 3;
    const key = `${id}|${o?.swap ?? ''}|${rot}|${o?.flipX ? 1 : 0}${o?.flipY ? 1 : 0}`;
    let c = this.sprites.get(key);
    if (c) return c;
    const rows = this.skin?.sprites[id] ?? g.sprites[id];
    if (!rows) return null;
    const palette = this.skin?.colors ? { ...g.palette, ...this.skin.colors } : g.palette;
    c = renderSprite(rows, palette, o?.swap ? g.swaps?.[o.swap] : undefined, this.res > 1);
    if (rot || o?.flipX || o?.flipY) c = transform(c, rot, !!o?.flipX, !!o?.flipY);
    this.sprites.set(key, c);
    return c;
  }

  clear(color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    this.ctx.fillStyle = color;
    const r = this.res;
    this.ctx.fillRect(Math.round(x * r), Math.round(y * r), Math.round(w * r), Math.round(h * r));
  }

  spr(id: string, x: number, y: number, o?: SprOpts): void {
    const c = this.sprite(id, o);
    if (c) this.ctx.drawImage(c, Math.round(x * this.res), Math.round(y * this.res));
  }

  text(str: string, x: number, y: number, color = '#ffffff', o?: TextOpts): void {
    const s = String(str).toUpperCase();
    const scale = o?.scale ?? 1;
    const width = (s.length * FONT_ADVANCE - 1) * scale;
    let cx = Math.round(x);
    if (o?.align === 'center') cx = Math.round(x - width / 2);
    else if (o?.align === 'right') cx = Math.round(x - width);
    const cy = Math.round(y);
    for (const ch of s) {
      if (ch !== ' ') {
        const g = this.glyph(ch, color);
        const r = this.res;
        if (g) this.ctx.drawImage(g, cx * r, cy * r, FONT_W * scale * r, FONT_H * scale * r);
      }
      cx += FONT_ADVANCE * scale;
    }
  }

  private glyph(ch: string, color: string): HTMLCanvasElement | null {
    const key = color + ch;
    let c = this.glyphs.get(key);
    if (c) return c;
    const rows = (FONT[ch] ?? FONT['?']).slice(0, FONT_H).map((r) => r.slice(0, FONT_W).replace(/[^#]/g, '.'));
    c = this.res > 1 && /[A-Z0-9!-/:?]/.test(ch) ? smoothGlyph(ch, color) : renderSprite(rows, { '#': color }, undefined, this.res > 1);
    this.glyphs.set(key, c);
    return c;
  }
}

/** Standalone drawing for menus, shown at `scale` screen pixels per art pixel. */
export function artCanvas(rows: string[], palette: Record<string, string>, scale: number, smooth: boolean): HTMLCanvasElement {
  const src = renderSprite(rows, palette, undefined, smooth);
  const c = document.createElement('canvas');
  const w = (rows[0]?.length ?? 1) * scale;
  const h = Math.max(1, rows.length) * scale;
  // Twice the shown size, so it stays sharp on phone screens.
  c.width = w * 2;
  c.height = h * 2;
  c.style.width = `${w}px`;
  c.style.height = `${h}px`;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = smooth;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

export function iconCanvas(game: GameDef, sprite: string, scale: number, smooth: boolean): HTMLCanvasElement {
  return artCanvas(game.sprites[sprite] ?? [], game.palette, scale, smooth);
}

/**
 * A drawing stamped in one colour, as on the action buttons: everything it paints becomes `ink`, whatever
 * colours the game or a level's custom art gave it, so it reads on a button of any colour.
 */
export function stampCanvas(rows: string[], ink: string, scale: number, smooth: boolean): HTMLCanvasElement {
  const palette: Record<string, string> = {};
  for (const row of rows) for (const ch of row) if (ch !== '.') palette[ch] = ink;
  return artCanvas(rows, palette, scale, smooth);
}
