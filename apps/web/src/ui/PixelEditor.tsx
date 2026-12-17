/** Pixel-art editor used for sprites, avatars and level art. Works on the same text-grid format the games use. */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { PixelSprite } from '../api.ts';

export const STARTER_PALETTE: Record<string, string> = {
  k: '#1a1c2c', w: '#f4f4f4', r: '#d9463e', o: '#ef8a3c', y: '#f2c14e', g: '#63c74d',
  t: '#3ec6b8', b: '#4a7de0', p: '#9a5bd9', n: '#8a5a3c', s: '#f0b89a', d: '#5a6988',
};
const KEYS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const SIZES = [8, 12, 16, 24, 32];

export const blankSprite = (w = 16, h = 16): PixelSprite => ({ palette: { ...STARTER_PALETTE }, rows: Array.from({ length: h }, () => '.'.repeat(w)) });

type Tool = 'pen' | 'erase' | 'fill' | 'pick';

interface Props {
  value: PixelSprite;
  onChange(v: PixelSprite): void;
  /** Colours that belong to a game: usable, but not editable. */
  locked?: Record<string, string>;
  /** Keep the canvas size (level art must match the sprite it replaces). */
  fixedSize?: boolean;
  maxColors?: number;
}

export function PixelEditor({ value, onChange, locked, fixedSize, maxColors = 24 }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState<string>(() => Object.keys(value.palette)[0] ?? '.');
  const [mirror, setMirror] = useState(false);
  const [picker, setPicker] = useState('#ff8844');
  const undo = useRef<PixelSprite[]>([]);
  const drawing = useRef(false);

  const w = value.rows[0]?.length ?? 1;
  const h = value.rows.length;
  const cell = Math.max(6, Math.floor(400 / Math.max(w, h)));
  const all = useMemo(() => ({ ...(locked ?? {}), ...value.palette }), [locked, value.palette]);
  const custom = Object.keys(value.palette).filter((k) => !(locked && k in locked));

  // If the selected colour disappears (palette replaced), fall back to something valid.
  useEffect(() => {
    if (color !== '.' && !(color in all)) setColor(Object.keys(all)[0] ?? '.');
  }, [all, color]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    c.width = w * cell;
    c.height = h * cell;
    const ctx = c.getContext('2d')!;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const ch = value.rows[y][x];
        ctx.fillStyle = ch === '.' || !all[ch] ? ((x + y) & 1 ? '#15152c' : '#1c1c3a') : all[ch];
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }
    if (cell >= 8) {
      ctx.fillStyle = '#00000038';
      for (let x = 1; x < w; x++) ctx.fillRect(x * cell, 0, 1, h * cell);
      for (let y = 1; y < h; y++) ctx.fillRect(0, y * cell, w * cell, 1);
    }
  }, [value.rows, all, w, h, cell]);

  const commit = useCallback((rows: string[], palette = value.palette) => onChange({ palette, rows }), [onChange, value.palette]);
  const snapshot = () => {
    undo.current.push({ palette: { ...value.palette }, rows: value.rows.slice() });
    if (undo.current.length > 60) undo.current.shift();
  };

  const paint = (x: number, y: number, first: boolean) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    if (tool === 'pick') {
      setColor(value.rows[y][x]);
      setTool('pen');
      return;
    }
    const ch = tool === 'erase' ? '.' : color;
    const grid = value.rows.map((r) => [...r]);
    if (tool === 'fill') {
      if (!first) return;
      const from = grid[y][x];
      if (from === ch) return;
      const todo: [number, number][] = [[x, y]];
      while (todo.length) {
        const [cx, cy] = todo.pop()!;
        if (cx < 0 || cy < 0 || cx >= w || cy >= h || grid[cy][cx] !== from) continue;
        grid[cy][cx] = ch;
        todo.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
      }
    } else {
      if (grid[y][x] === ch && (!mirror || grid[y][w - 1 - x] === ch)) return;
      grid[y][x] = ch;
      if (mirror) grid[y][w - 1 - x] = ch;
    }
    commit(grid.map((r) => r.join('')));
  };

  const at = (e: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) / r.width) * w), Math.floor(((e.clientY - r.top) / r.height) * h)];
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    if (tool !== 'pick') snapshot();
    paint(...at(e), true);
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => drawing.current && paint(...at(e), false);
  const up = () => (drawing.current = false);

  const transform = (fn: (g: string[][]) => string[][]) => {
    snapshot();
    commit(fn(value.rows.map((r) => [...r])).map((r) => r.join('')));
  };
  const shift = (dx: number, dy: number) => transform((g) => g.map((_, y) => g[0].map((__, x) => g[(y - dy + h) % h][(x - dx + w) % w])));
  const resize = (nw: number, nh: number) => {
    snapshot();
    const ox = Math.floor((nw - w) / 2);
    const oy = Math.floor((nh - h) / 2);
    commit(Array.from({ length: nh }, (_, y) => Array.from({ length: nw }, (__, x) => value.rows[y - oy]?.[x - ox] ?? '.').join('')));
  };
  const addColor = () => {
    if (Object.keys(all).length >= maxColors) return;
    const existing = Object.entries(all).find(([, c]) => c.toLowerCase() === picker.toLowerCase());
    if (existing) return setColor(existing[0]);
    const key = [...KEYS].find((k) => !(k in all));
    if (!key) return;
    snapshot();
    commit(value.rows, { ...value.palette, [key]: picker.toLowerCase() });
    setColor(key);
  };
  const recolor = (hex: string) => {
    if (color === '.' || (locked && color in locked)) return;
    commit(value.rows, { ...value.palette, [color]: hex.toLowerCase() });
  };
  const tidy = () => {
    const used = new Set(value.rows.join(''));
    snapshot();
    commit(value.rows, Object.fromEntries(Object.entries(value.palette).filter(([k]) => used.has(k) || (locked && k in locked))));
  };
  const back = () => {
    const prev = undo.current.pop();
    if (prev) onChange(prev);
  };

  const toolBtn = (t: Tool, label: string) => (
    <button type="button" className={`btn small ${tool === t ? 'on' : 'ghost'}`} onClick={() => setTool(t)}>{label}</button>
  );
  const editable = color !== '.' && !(locked && color in locked);

  return (
    <div className="pixel-editor">
      <canvas ref={canvas} className="pad px" style={{ width: w * cell, height: h * cell, maxWidth: '100%' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
      <div className="stack" style={{ gap: 10 }}>
        <div className="row" style={{ gap: 6 }}>
          {toolBtn('pen', 'Pen')}{toolBtn('erase', 'Erase')}{toolBtn('fill', 'Fill')}{toolBtn('pick', 'Pick')}
        </div>
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className={`btn small ${mirror ? 'on' : 'ghost'}`} onClick={() => setMirror(!mirror)} title="Paint both halves at once">Mirror</button>
          <button type="button" className="btn small ghost" onClick={back}>Undo</button>
          <button type="button" className="btn small ghost" onClick={() => transform((g) => g.map((r) => r.reverse()))}>Flip</button>
          <button type="button" className="btn small ghost" onClick={() => transform((g) => g.map((r) => r.map(() => '.')))}>Clear</button>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <span className="small dim">Nudge</span>
          <button type="button" className="btn small ghost" onClick={() => shift(-1, 0)} aria-label="Nudge left">&lt;</button>
          <button type="button" className="btn small ghost" onClick={() => shift(1, 0)} aria-label="Nudge right">&gt;</button>
          <button type="button" className="btn small ghost" onClick={() => shift(0, -1)} aria-label="Nudge up">^</button>
          <button type="button" className="btn small ghost" onClick={() => shift(0, 1)} aria-label="Nudge down">v</button>
        </div>
        <div className="swatches">
          <button type="button" className={`swatch clear ${color === '.' ? 'active' : ''}`} onClick={() => setColor('.')} title="Transparent" aria-label="Transparent" />
          {Object.entries(all).map(([k, c]) => (
            <button type="button" key={k} className={`swatch ${color === k ? 'active' : ''} ${locked && k in locked ? 'locked' : ''}`} style={{ background: c }} onClick={() => { setColor(k); if (tool === 'erase') setTool('pen'); }} title={`${c}${locked && k in locked ? ' (game colour)' : ''}`} aria-label={`Colour ${c}`} />
          ))}
        </div>
        <div className="row" style={{ gap: 6 }}>
          <input type="color" value={picker} onChange={(e) => setPicker(e.target.value)} aria-label="New colour" />
          <button type="button" className="btn small ghost" onClick={addColor} disabled={Object.keys(all).length >= maxColors}>Add colour</button>
          {custom.length > 0 && <button type="button" className="btn small ghost" onClick={tidy} title="Remove colours that are not used">Tidy</button>}
        </div>
        {editable && (
          <label className="row small dim" style={{ gap: 6 }}>
            Change selected
            <input type="color" value={all[color]} onChange={(e) => recolor(e.target.value)} />
          </label>
        )}
        {!fixedSize && (
          <div className="row" style={{ gap: 6 }}>
            <span className="small dim">Size</span>
            <select value={w} onChange={(e) => resize(Number(e.target.value), h)} style={{ width: 70 }} aria-label="Width">{[...new Set([...SIZES, w])].sort((a, b) => a - b).map((s) => <option key={s}>{s}</option>)}</select>
            <span className="dim">x</span>
            <select value={h} onChange={(e) => resize(w, Number(e.target.value))} style={{ width: 70 }} aria-label="Height">{[...new Set([...SIZES, h])].sort((a, b) => a - b).map((s) => <option key={s}>{s}</option>)}</select>
          </div>
        )}
      </div>
    </div>
  );
}
