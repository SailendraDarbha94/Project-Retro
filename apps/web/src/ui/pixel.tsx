/** Pixel-art building blocks: bitmap-font headings and sprite canvases, drawn from the same data the games use. */
import { useEffect, useRef, type CSSProperties } from 'react';
import { FONT, FONT_ADVANCE, FONT_H, FONT_W, type GameDef } from '@retro/engine';

/**
 * Text set in the games' own 5x7 bitmap font, as crisp SVG. `px` is the size of
 * one font pixel on screen. The SVG shrinks to fit narrow containers.
 */
export function PixelText({ text, px = 4, color = 'currentColor', className, style }: { text: string; px?: number; color?: string; className?: string; style?: CSSProperties }) {
  const lines = text.toUpperCase().split('\n');
  const cols = Math.max(1, ...lines.map((l) => l.length * FONT_ADVANCE - 1));
  const rows = lines.length * (FONT_H + 2) - 2;
  let d = '';
  lines.forEach((line, li) => {
    [...line].forEach((ch, ci) => {
      const g = FONT[ch] ?? FONT['?'];
      if (!g || ch === ' ') return;
      for (let y = 0; y < FONT_H; y++) {
        // Merge runs of pixels into one rectangle per run.
        for (let x = 0; x < FONT_W; x++) {
          if (g[y][x] !== '#') continue;
          let run = 1;
          while (x + run < FONT_W && g[y][x + run] === '#') run++;
          d += `M${ci * FONT_ADVANCE + x} ${li * (FONT_H + 2) + y}h${run}v1h-${run}z`;
          x += run - 1;
        }
      }
    });
  });
  return (
    <svg className={className} role="img" aria-label={text.replace(/\n/g, ' ')} viewBox={`0 0 ${cols} ${rows}`} width={cols * px} height={rows * px} shapeRendering="crispEdges" style={{ maxWidth: '100%', height: 'auto', display: 'block', ...style }}>
      <path d={d} fill={color} />
    </svg>
  );
}

export function drawSprite(ctx: CanvasRenderingContext2D, rows: string[], palette: Record<string, string>, ox = 0, oy = 0, size = 1): void {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const col = row[x] === '.' ? undefined : palette[row[x]];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(ox + x * size, oy + y * size, size, size);
    }
  }
}

/** A sprite (rows of palette characters) on a canvas with hard pixels. */
export function Sprite({ rows, palette, scale = 2, className, title }: { rows: string[]; palette: Record<string, string>; scale?: number; className?: string; title?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = rows[0]?.length ?? 1;
  const h = rows.length || 1;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, w, h);
    drawSprite(ctx, rows, palette);
  }, [rows, palette, w, h]);
  return <canvas ref={ref} className={`sprite ${className ?? ''}`} title={title} style={{ width: w * scale, height: h * scale }} />;
}

export function GameIcon({ game, scale = 3 }: { game: GameDef; scale?: number }) {
  return <Sprite rows={game.sprites[game.icon] ?? []} palette={game.palette} scale={scale} />;
}
