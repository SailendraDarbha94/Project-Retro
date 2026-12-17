import { FONT, FONT_ADVANCE, FONT_H, FONT_W, type GameDef, type Gfx, type LevelSkin, type SprOpts, type TextOpts } from '@retro/engine';

/** Turn sprite rows into a canvas, one canvas pixel per character. */
export function renderSprite(
  rows: string[],
  palette: Record<string, string>,
  swap?: Record<string, string>,
): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, rows[0]?.length ?? 1);
  c.height = Math.max(1, rows.length);
  const ctx = c.getContext('2d')!;
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      const col = swap?.[ch] ?? palette[ch];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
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

  /** Switch to a game: resize the virtual screen and drop cached art. `skin` is a level's custom art. */
  load(game: GameDef, skin?: LevelSkin): void {
    this.game = game;
    this.skin = skin;
    this.sprites.clear();
    this.canvas.width = game.view.w;
    this.canvas.height = game.view.h;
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
    c = renderSprite(rows, palette, o?.swap ? g.swaps?.[o.swap] : undefined);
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
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  spr(id: string, x: number, y: number, o?: SprOpts): void {
    const c = this.sprite(id, o);
    if (c) this.ctx.drawImage(c, Math.round(x), Math.round(y));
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
        if (g) this.ctx.drawImage(g, cx, cy, FONT_W * scale, FONT_H * scale);
      }
      cx += FONT_ADVANCE * scale;
    }
  }

  private glyph(ch: string, color: string): HTMLCanvasElement | null {
    const key = color + ch;
    let c = this.glyphs.get(key);
    if (c) return c;
    const rows = FONT[ch] ?? FONT['?'];
    c = document.createElement('canvas');
    c.width = FONT_W;
    c.height = FONT_H;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color;
    for (let y = 0; y < FONT_H; y++) for (let x = 0; x < FONT_W; x++) if (rows[y][x] === '#') ctx.fillRect(x, y, 1, 1);
    this.glyphs.set(key, c);
    return c;
  }
}

/** Standalone icon canvas for menus: a game's sprite scaled up with hard pixels. */
export function iconCanvas(game: GameDef, sprite: string, scale: number): HTMLCanvasElement {
  const src = renderSprite(game.sprites[sprite] ?? [], game.palette);
  const c = document.createElement('canvas');
  c.width = src.width * scale;
  c.height = src.height * scale;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
