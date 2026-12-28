/**
 * Level editor. Works on the same LevelData the games play, and uses each game's own
 * validator in the browser, so what the Check panel says is exactly what the server
 * will say when the level is published.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { GAMES, getGame, validateLevel, type GameDef, type LevelData, type TileInfo } from '@retro/engine';
import { api, errText, type Asset, type LevelFull, type PixelSprite } from '../api.ts';
import { AiLeft, useAiStatus, type AiStatus } from '../ui/ai.tsx';
import { Modal, useToast } from '../ui/bits.tsx';
import { PixelEditor } from '../ui/PixelEditor.tsx';
import { Sprite, drawSprite } from '../ui/pixel.tsx';
import { Decide, FIRST_LEVEL_NOTE, SENT_FOR_APPROVAL, STATUS_TAG, usePublishing } from '../ui/review.tsx';
import { useAuth } from '../auth.tsx';

const TS = 16;
type Tool = 'draw' | 'fill' | 'rect' | 'pick';
type Panel = 'check' | 'make' | 'play' | 'art' | 'save';

const clone = (lv: LevelData): LevelData => JSON.parse(JSON.stringify(lv));
const randomSeed = () => Math.floor(Math.random() * 0x7fffffff);

/** Settings the game's own levels use, with an example value each. */
function knownProps(g: GameDef): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const lv of [...g.levels, g.generate(1, 1), g.generate(2, 5)]) Object.assign(out, lv.props ?? {});
  return out;
}

function TileSwatch({ game, tile, skin }: { game: GameDef; tile: TileInfo; skin?: LevelData['skin'] }) {
  const rows = tile.sprite ? (skin?.sprites[tile.sprite] ?? game.sprites[tile.sprite]) : undefined;
  if (rows) {
    const palette = skin?.colors ? { ...game.palette, ...skin.colors } : game.palette;
    const scale = Math.max(1, Math.floor(24 / Math.max(rows.length, rows[0].length)));
    return <span className="sw" style={{ background: '#07071a' }}><Sprite rows={rows} palette={palette} scale={scale} /></span>;
  }
  return <span className="sw" style={{ background: tile.color ?? '#07071a', color: tile.color ? '#000' : 'var(--dim)' }}>{tile.color ? '' : tile.ch}</span>;
}

export function LevelEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [toast, say] = useToast();
  const { user } = useAuth();
  const publishing = usePublishing();

  const [level, setLevel] = useState<LevelData | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [status, setStatus] = useState<'draft' | 'pending' | 'refused' | 'published'>('draft');
  /** What the moderator wrote when refusing this level. */
  const [reviewNote, setReviewNote] = useState('');
  /**
   * Set when an admin has opened someone else's level, to look at it and play it before approving or
   * refusing it. Nothing they change here is saved.
   */
  const [looking, setLooking] = useState<{ creator: string; username: string } | null>(null);
  const [loadError, setLoadError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');

  const [tile, setTile] = useState('.');
  const [tool, setTool] = useState<Tool>('draw');
  const [zoom, setZoom] = useState(2);
  const [panel, setPanel] = useState<Panel>('check');
  const [hover, setHover] = useState<[number, number] | null>(null);
  const [growTop, setGrowTop] = useState(false);

  const game = level ? getGame(level.game) : undefined;
  const history = useRef<{ past: LevelData[]; future: LevelData[] }>({ past: [], future: [] });
  /** The level as of the latest change, readable from callbacks without waiting for a render. */
  const levelRef = useRef(level);
  levelRef.current = level;

  // ---------------------------------------------------------------- load

  useEffect(() => {
    history.current = { past: [], future: [] };
    if (id === 'new') {
      const g = getGame(params.get('game') ?? '') ?? GAMES[0];
      const lv = g.generate(randomSeed(), 2);
      lv.name = 'Untitled level';
      setLevel(lv);
      setSavedId(null);
      setStatus('draft');
      setReviewNote('');
      setLooking(null);
      setTile(g.tiles[1]?.ch ?? g.tiles[0].ch);
      setDirty(true);
      return;
    }
    api<{ level: LevelFull }>(`/levels/${id}`)
      .then(({ level: l }) => {
        if (!l.mine && !user?.isAdmin) return setLoadError('This level belongs to another creator.');
        const g = getGame(l.game);
        if (!g) return setLoadError('This level is for a game that no longer exists.');
        setLevel(l.data);
        setSavedId(l.id);
        setStatus(l.status === 'removed' ? 'draft' : l.status);
        setReviewNote(l.reviewNote ?? '');
        setLooking(l.mine ? null : { creator: l.creator, username: l.creatorUsername });
        // An admin opens a level to play it and decide, so those two panels come first.
        if (!l.mine) setPanel('play');
        setTile(g.tiles[1]?.ch ?? g.tiles[0].ch);
        setDirty(false);
      })
      .catch((e) => setLoadError(errText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // Leaving with unsaved work is asked about. An admin who is only looking has none: nothing of theirs is saved.
  const unsaved = dirty && !looking;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  // ---------------------------------------------------------------- editing

  /** Replace the level, remembering the previous one for undo. */
  const change = useCallback((next: LevelData, remember = true) => {
    const prev = levelRef.current;
    if (prev && remember) {
      history.current.past.push(prev);
      if (history.current.past.length > 80) history.current.past.shift();
      history.current.future = [];
    }
    levelRef.current = next;
    setLevel(next);
    setDirty(true);
  }, []);

  const undo = useCallback(() => {
    const cur = levelRef.current;
    const prev = history.current.past.pop();
    if (!prev || !cur) return;
    history.current.future.push(cur);
    levelRef.current = prev;
    setLevel(prev);
    setDirty(true);
  }, []);
  const redo = useCallback(() => {
    const cur = levelRef.current;
    const next = history.current.future.pop();
    if (!next || !cur) return;
    history.current.past.push(cur);
    levelRef.current = next;
    setLevel(next);
    setDirty(true);
  }, []);

  const [problems, setProblems] = useState<string[]>([]);
  useEffect(() => {
    if (!level || !game) return;
    const t = window.setTimeout(() => {
      try {
        setProblems(validateLevel(game, level));
      } catch {
        setProblems(['The level could not be checked.']);
      }
    }, 180);
    return () => window.clearTimeout(t);
  }, [level, game]);

  // ---------------------------------------------------------------- canvas

  const canvas = useRef<HTMLCanvasElement>(null);
  const stroke = useRef<{ grid: string[][]; start: [number, number] } | null>(null);
  const [rectEnd, setRectEnd] = useState<[number, number] | null>(null);

  const sprites = useMemo(() => {
    const map = new Map<string, HTMLCanvasElement>();
    if (!game || !level) return map;
    const palette = level.skin?.colors ? { ...game.palette, ...level.skin.colors } : game.palette;
    for (const t of game.tiles) {
      if (!t.sprite) continue;
      const rows = level.skin?.sprites[t.sprite] ?? game.sprites[t.sprite];
      if (!rows) continue;
      const c = document.createElement('canvas');
      c.width = rows[0].length;
      c.height = rows.length;
      drawSprite(c.getContext('2d')!, rows, palette);
      map.set(t.ch, c);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, level?.skin]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !level || !game) return;
    const s = TS * zoom;
    c.width = level.w * s;
    c.height = level.h * s;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#0c0c22';
    ctx.fillRect(0, 0, c.width, c.height);
    const legend = new Map(game.tiles.map((t) => [t.ch, t]));
    ctx.font = `${Math.round(s * 0.6)}px ui-monospace, Menlo, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let y = 0; y < level.h; y++) {
      const row = level.tiles[y] ?? '';
      for (let x = 0; x < level.w; x++) {
        const ch = row[x];
        const spr = sprites.get(ch);
        if (spr) {
          // Taller sprites (doors, trees) stand on the bottom of their tile.
          ctx.drawImage(spr, x * s, (y + 1) * s - spr.height * zoom, spr.width * zoom, spr.height * zoom);
          continue;
        }
        const info = legend.get(ch);
        if (info?.color) {
          ctx.fillStyle = info.color;
          ctx.fillRect(x * s, y * s, s, s);
        } else if (ch !== game.tiles[0].ch) {
          ctx.fillStyle = info ? '#8d8ab0' : '#ef6f6c';
          ctx.fillText(ch ?? '?', x * s + s / 2, y * s + s / 2);
        }
      }
    }
    ctx.fillStyle = '#ffffff10';
    for (let x = 1; x < level.w; x++) ctx.fillRect(x * s, 0, 1, c.height);
    for (let y = 1; y < level.h; y++) ctx.fillRect(0, y * s, c.width, 1);
    if (stroke.current && rectEnd && tool === 'rect') {
      const [x0, y0] = stroke.current.start;
      const [x1, y1] = rectEnd;
      ctx.strokeStyle = '#f2c14e';
      ctx.lineWidth = 2;
      ctx.strokeRect(Math.min(x0, x1) * s + 1, Math.min(y0, y1) * s + 1, (Math.abs(x1 - x0) + 1) * s - 2, (Math.abs(y1 - y0) + 1) * s - 2);
    }
  }, [level, game, zoom, sprites, rectEnd, tool]);

  const cellAt = (e: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.floor((e.clientX - r.left) / (TS * zoom)), Math.floor((e.clientY - r.top) / (TS * zoom))];
  };
  const inside = (x: number, y: number) => !!level && x >= 0 && y >= 0 && x < level.w && y < level.h;

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!level) return;
    const [x, y] = cellAt(e);
    if (!inside(x, y)) return;
    if (tool === 'pick' || e.altKey || e.button === 2) {
      setTile(level.tiles[y][x]);
      if (tool === 'pick') setTool('draw');
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const grid = level.tiles.map((r) => [...r]);
    stroke.current = { grid, start: [x, y] };
    if (tool === 'fill') {
      const from = grid[y][x];
      if (from !== tile) {
        const todo: [number, number][] = [[x, y]];
        while (todo.length) {
          const [cx, cy] = todo.pop()!;
          if (!inside(cx, cy) || grid[cy][cx] !== from) continue;
          grid[cy][cx] = tile;
          todo.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
        }
        change({ ...level, tiles: grid.map((r) => r.join('')) });
      }
      stroke.current = null;
    } else if (tool === 'draw') {
      grid[y][x] = tile;
      history.current.past.push(level);
      history.current.future = [];
      change({ ...level, tiles: grid.map((r) => r.join('')) }, false);
    } else setRectEnd([x, y]);
  };

  const onMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!level) return;
    const [x, y] = cellAt(e);
    setHover(inside(x, y) ? [x, y] : null);
    const st = stroke.current;
    if (!st || !inside(x, y)) return;
    if (tool === 'draw') {
      if (st.grid[y][x] === tile) return;
      st.grid[y][x] = tile;
      change({ ...level, tiles: st.grid.map((r) => r.join('')) }, false);
    } else if (tool === 'rect') setRectEnd([x, y]);
  };

  const onUp = () => {
    const st = stroke.current;
    stroke.current = null;
    if (st && level && tool === 'rect' && rectEnd) {
      const [x0, y0] = st.start;
      const [x1, y1] = rectEnd;
      for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y++) for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) st.grid[y][x] = tile;
      change({ ...level, tiles: st.grid.map((r) => r.join('')) });
    }
    setRectEnd(null);
  };

  const resize = (w: number, h: number) => {
    if (!level || !game) return;
    const s = game.levelSize;
    w = Math.max(s.minW ?? s.w, Math.min(s.maxW ?? s.w, w));
    h = Math.max(s.minH ?? s.h, Math.min(s.maxH ?? s.h, h));
    const fill = game.tiles[0].ch;
    let rows = level.tiles.map((r) => (r.length >= w ? r.slice(0, w) : r + fill.repeat(w - r.length)));
    if (h > rows.length) {
      const extra = Array.from({ length: h - rows.length }, () => fill.repeat(w));
      rows = growTop ? [...extra, ...rows] : [...rows, ...extra];
    } else if (h < rows.length) rows = growTop ? rows.slice(rows.length - h) : rows.slice(0, h);
    change({ ...level, w, h, tiles: rows });
  };

  // ---------------------------------------------------------------- saving

  const save = useCallback(async (): Promise<number | null> => {
    if (!level) return null;
    if (looking) {
      say(`This is ${looking.creator}'s level, so nothing you change here is saved.`);
      return null;
    }
    setBusy('save');
    try {
      let lid = savedId;
      if (lid === null) {
        lid = (await api<{ id: number }>('/levels', { body: { level } })).id;
        setSavedId(lid);
        nav(`/studio/level/${lid}`, { replace: true });
      } else await api(`/levels/${lid}`, { method: 'PUT', body: { level } });
      setDirty(false);
      say('Saved');
      return lid;
    } catch (e) {
      say(errText(e));
      return null;
    } finally {
      setBusy('');
    }
  }, [level, savedId, looking, nav, say]);

  const publish = async () => {
    const lid = await save();
    if (lid === null) return;
    setBusy('publish');
    try {
      // A new creator's first level waits for a moderator. The server decides and says which happened.
      const r = await api<{ status: 'published' | 'pending' }>(`/levels/${lid}/publish`, { method: 'POST' });
      setStatus(r.status);
      setReviewNote('');
      say(r.status === 'pending' ? SENT_FOR_APPROVAL : 'Published. It is live in the app.');
    } catch (e) {
      say(errText(e));
    } finally {
      setBusy('');
      publishing.reload();
    }
  };
  /** Back to a draft: takes a published level out of the app, or a waiting one off the waiting list. */
  const unpublish = async () => {
    if (savedId === null) return;
    await api(`/levels/${savedId}/unpublish`, { method: 'POST' }).then(() => { setStatus('draft'); publishing.reload(); }).catch((e) => say(errText(e)));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      } else if (mod && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (!typing && !mod) {
        const t = ({ b: 'draw', f: 'fill', r: 'rect', i: 'pick' } as Record<string, Tool>)[e.key.toLowerCase()];
        if (t) setTool(t);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save, undo, redo]);

  // ---------------------------------------------------------------- generators

  const [difficulty, setDifficulty] = useState(2);
  const [prompt, setPrompt] = useState('');
  const [aiNote, setAiNote] = useState('');
  const [ai, setAi] = useAiStatus();
  const roll = () => {
    if (!level || !game) return;
    const lv = game.generate(randomSeed(), difficulty);
    change({ ...lv, name: level.name, ...(level.skin ? { skin: level.skin } : {}) });
  };
  const askAi = async () => {
    if (!level || !game) return;
    setBusy('ai');
    setAiNote('');
    try {
      const r = await api<{ level: LevelData; source: string; note: string | null; ai: AiStatus }>('/ai/level', { body: { game: game.id, prompt, difficulty } });
      change({ ...r.level, ...(level.skin ? { skin: level.skin } : {}) });
      setAi(r.ai);
      setAiNote(r.note ?? 'The AI drew this level from your description. Check it, then make it yours.');
    } catch (e) {
      setAiNote(errText(e));
    } finally {
      setBusy('');
    }
  };

  // ---------------------------------------------------------------- test play

  const frame = useRef<HTMLIFrameElement>(null);
  const sendToFrame = useCallback(() => frame.current?.contentWindow?.postMessage({ type: 'play', level: levelRef.current }, '*'), []);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.source === frame.current?.contentWindow && e.data?.retro && e.data.type === 'ready') sendToFrame();
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [sendToFrame]);

  // ---------------------------------------------------------------- custom art

  const [artFor, setArtFor] = useState<string | null>(null);
  const [draft, setDraft] = useState<PixelSprite | null>(null);
  const [library, setLibrary] = useState<Asset[] | null>(null);
  const openArt = (name: string) => {
    if (!game || !level) return;
    setArtFor(name);
    setDraft({ palette: { ...(level.skin?.colors ?? {}) }, rows: (level.skin?.sprites[name] ?? game.sprites[name]).slice() });
    if (!library) api<{ assets: Asset[] }>('/assets?scope=mine').then((r) => setLibrary(r.assets)).catch(() => setLibrary([]));
  };
  const saveArt = () => {
    if (!level || !game || !artFor || !draft) return;
    const same = draft.rows.join('\n') === game.sprites[artFor].join('\n');
    const spritesNext = { ...(level.skin?.sprites ?? {}) };
    if (same) delete spritesNext[artFor];
    else spritesNext[artFor] = draft.rows;
    // Keep only the custom colours some replaced sprite still uses.
    const used = new Set(Object.values(spritesNext).join(''));
    const colors = Object.fromEntries(Object.entries({ ...(level.skin?.colors ?? {}), ...draft.palette }).filter(([k]) => used.has(k) && !(k in game.palette)));
    const next = { ...level };
    if (Object.keys(spritesNext).length) next.skin = { sprites: spritesNext, ...(Object.keys(colors).length ? { colors } : {}) };
    else delete next.skin;
    change(next);
    setArtFor(null);
  };
  /** Bring a sprite from the creator's library into the art editor, mapping its colours onto free keys. */
  const applyAsset = (a: Asset) => {
    if (!game || !draft || !a.sprite) return;
    const w = draft.rows[0].length;
    const h = draft.rows.length;
    if (a.sprite.rows.length !== h || a.sprite.rows[0].length !== w) return say(`That sprite is ${a.sprite.rows[0].length}x${a.sprite.rows.length}; this one must be ${w}x${h}.`);
    const palette = { ...draft.palette };
    const all = () => ({ ...game.palette, ...palette });
    const map: Record<string, string> = { '.': '.' };
    const keys = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    for (const [k, hex] of Object.entries(a.sprite.palette)) {
      const found = Object.entries(all()).find(([, c]) => c.toLowerCase() === hex.toLowerCase());
      if (found) map[k] = found[0];
      else {
        const free = [...keys].find((c) => !(c in all()));
        if (!free) return say('Too many colours for one level.');
        palette[free] = hex.toLowerCase();
        map[k] = free;
      }
    }
    setDraft({ palette, rows: a.sprite.rows.map((r) => [...r].map((c) => map[c] ?? '.').join('')) });
  };

  // ---------------------------------------------------------------- render

  if (loadError) return <p className="center-note">{loadError} <Link to="/studio">Back to the studio</Link></p>;
  if (!level || !game) return <p className="center-note">Loading the level...</p>;

  const size = game.levelSize;
  const canW = (size.minW ?? size.w) !== (size.maxW ?? size.w);
  const canH = (size.minH ?? size.h) !== (size.maxH ?? size.h);
  const props = knownProps(game);
  const toolBtn = (t: Tool, label: string, key: string) => (
    <button className={`btn small ${tool === t ? 'on' : 'ghost'}`} onClick={() => setTool(t)} title={`${label} (${key})`}>{label}</button>
  );
  const skinned = Object.keys(level.skin?.sprites ?? {});
  // Whether Publish sends this level to a moderator first, and the creator's other level that is with one already.
  const waits = publishing.data?.free === false;
  const otherWaiting = publishing.data?.waiting && publishing.data.waiting.id !== savedId ? publishing.data.waiting : null;

  return (
    <div className="editor">
      <aside>
        <h4>{game.name}</h4>
        <div className="tiles">
          {game.tiles.map((t) => (
            <button key={t.ch} className={`tile-btn ${tile === t.ch ? 'active' : ''}`} onClick={() => { setTile(t.ch); if (tool === 'pick') setTool('draw'); }}>
              <TileSwatch game={game} tile={t} skin={level.skin} />
              <span>{t.name}{t.hint && <small>{t.hint}</small>}</span>
            </button>
          ))}
        </div>
        {Object.keys(props).length > 0 && (
          <>
            <h4>Level settings</h4>
            <div className="stack" style={{ gap: 8 }}>
              {Object.entries(props).map(([k, example]) => (
                <label className="field" key={k}>{k}
                  <input
                    type={typeof example === 'number' ? 'number' : 'text'}
                    value={level.props?.[k] ?? ''}
                    placeholder={String(example)}
                    onChange={(e) => {
                      const next = { ...(level.props ?? {}) };
                      if (e.target.value === '') delete next[k];
                      else next[k] = typeof example === 'number' ? Number(e.target.value) : e.target.value;
                      const lv = { ...level };
                      if (Object.keys(next).length) lv.props = next;
                      else delete lv.props;
                      change(lv);
                    }}
                  />
                </label>
              ))}
            </div>
          </>
        )}
        <h4>Size</h4>
        <div className="stack" style={{ gap: 8 }}>
          <div className="size-ctl"><span className="small dim" style={{ width: 20 }}>W</span>
            <button className="btn small ghost" disabled={!canW} onClick={() => resize(level.w - 1, level.h)}>-</button><b>{level.w}</b>
            <button className="btn small ghost" disabled={!canW} onClick={() => resize(level.w + 1, level.h)}>+</button>
            <button className="btn small ghost" disabled={!canW} onClick={() => resize(level.w + 10, level.h)}>+10</button>
          </div>
          <div className="size-ctl"><span className="small dim" style={{ width: 20 }}>H</span>
            <button className="btn small ghost" disabled={!canH} onClick={() => resize(level.w, level.h - 1)}>-</button><b>{level.h}</b>
            <button className="btn small ghost" disabled={!canH} onClick={() => resize(level.w, level.h + 1)}>+</button>
            <button className="btn small ghost" disabled={!canH} onClick={() => resize(level.w, level.h + 10)}>+10</button>
          </div>
          {canH && <label className="check"><input type="checkbox" checked={growTop} onChange={(e) => setGrowTop(e.target.checked)} />Add and remove rows at the top</label>}
          {!canW && !canH && <span className="small dim">This game uses a fixed {size.w}x{size.h} field.</span>}
        </div>
      </aside>

      <div className="stage">
        <div className="toolbar">
          {looking
            ? <Link to="/admin?tab=levels&show=waiting" className="btn small ghost">&lt; Waiting levels</Link>
            : <Link to="/studio" className="btn small ghost" onClick={(e) => { if (dirty && !window.confirm('Leave without saving your changes?')) e.preventDefault(); }}>&lt; Studio</Link>}
          <input className="name" value={level.name} maxLength={40} aria-label="Level name" onChange={(e) => change({ ...level, name: e.target.value }, false)} />
          <span className="sep" />
          {toolBtn('draw', 'Brush', 'B')}{toolBtn('fill', 'Fill', 'F')}{toolBtn('rect', 'Box', 'R')}{toolBtn('pick', 'Pick', 'I')}
          <span className="sep" />
          <button className="btn small ghost" onClick={undo} title="Undo (Ctrl+Z)">Undo</button>
          <button className="btn small ghost" onClick={redo} title="Redo (Shift+Ctrl+Z)">Redo</button>
          <button className="btn small ghost" onClick={() => window.confirm('Clear the whole level?') && change({ ...level, tiles: level.tiles.map(() => game.tiles[0].ch.repeat(level.w)) })}>Clear</button>
          <span className="sep" />
          <button className="btn small ghost" onClick={() => setZoom(Math.max(1, zoom - 1))} aria-label="Zoom out">-</button>
          <span className="small dim">{zoom}x</span>
          <button className="btn small ghost" onClick={() => setZoom(Math.min(4, zoom + 1))} aria-label="Zoom in">+</button>
          <span className="grow" />
          <span className="small dim">{hover ? `${hover[0]}, ${hover[1]}` : `${level.w}x${level.h}`}</span>
          <span className={`tag ${problems.length ? 'coral' : 'green'}`}>{problems.length ? `${problems.length} to fix` : 'Playable'}</span>
          {looking
            ? <span className="tag gold" title="Nothing you change here is saved.">By {looking.creator}</span>
            : <button className="btn small" onClick={() => void save()} disabled={busy === 'save'}>{dirty ? 'Save' : 'Saved'}</button>}
        </div>
        <div className="board">
          <canvas ref={canvas} className="px" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={() => setHover(null)} onContextMenu={(e) => e.preventDefault()} />
        </div>
      </div>

      <aside className="right">
        <div className="tabs">
          {(['check', 'make', 'play', 'art', 'save'] as Panel[]).map((p) => (
            <button key={p} className={panel === p ? 'active' : ''} onClick={() => setPanel(p)}>{{ check: 'Check', make: 'Generate', play: 'Play', art: 'Art', save: looking ? 'Decide' : 'Publish' }[p]}</button>
          ))}
        </div>

        {panel === 'check' && (
          <div className="stack">
            {problems.length === 0
              ? <div className="notice good">This level passes every check for {game.name}. Try it in the Play tab, then publish.</div>
              : <ul className="problems">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
            <div className="card flat">
              <div className="small dim" style={{ marginBottom: 6 }}>{game.genre} · {game.coop ? 'co-op' : 'versus'} · {game.minPlayers}-{game.maxPlayers} players</div>
              <div className="small">{game.howTo.join(' · ')}</div>
            </div>
            <p className="small dim">Right-click or Alt-click a tile on the canvas to pick it up.</p>
          </div>
        )}

        {panel === 'make' && (
          <div className="stack">
            <label className="field">Difficulty: {difficulty} of 5
              <input type="range" min={1} max={5} value={difficulty} onChange={(e) => setDifficulty(Number(e.target.value))} />
            </label>
            {/* Only where the server offers the AI generators. It does not unless they are switched on. */}
            {ai?.offered && (
              <div className="card flat stack">
                <b>Describe a level</b>
                <textarea rows={4} value={prompt} maxLength={600} placeholder="A river splits the map, two bridges, steel bunkers around the tower" onChange={(e) => setPrompt(e.target.value)} />
                <button className="btn" onClick={askAi} disabled={busy === 'ai' || prompt.trim().length < 3}>{busy === 'ai' ? 'Drawing your level...' : 'Generate with AI'}</button>
                <AiLeft status={ai} />
                {aiNote && <div className="notice warn">{aiNote}</div>}
              </div>
            )}
            <div className="card flat stack">
              <b>{ai?.offered ? 'Or roll the dice' : 'Roll the dice'}</b>
              <span className="small dim">The game's own generator makes a fresh layout that always passes the checks.</span>
              <button className="btn ghost" onClick={roll}>Roll a new layout</button>
            </div>
            <label className="field">Start from a built-in level
              <select value="" onChange={(e) => e.target.value && change({ ...clone(game.levels[Number(e.target.value)]), name: level.name })}>
                <option value="">Choose...</option>
                {game.levels.map((l, i) => <option key={i} value={i}>{l.name}</option>)}
              </select>
            </label>
            <p className="small dim">Generating replaces the tiles on the canvas. Undo brings them back.</p>
          </div>
        )}

        {panel === 'play' && (
          <div className="stack">
            <iframe ref={frame} className="play-frame" src="/play/?embed=1" title="Test play" />
            <button className="btn ghost" onClick={sendToFrame}>Restart with the current level</button>
            <p className="small dim">Click the game first. Arrow keys or WASD move{game.buttons.a ? `, Z is A (${game.buttons.a.does.toLowerCase()})` : ''}{game.buttons.b ? `, X is B (${game.buttons.b.does.toLowerCase()})` : ''}. {game.coop ? '' : 'Computer players fill the other seats.'}</p>
          </div>
        )}

        {panel === 'art' && (
          <div className="stack">
            <p className="small dim">Replace any of the game's sprites for this level only. Your art must stay the same size as the original.</p>
            <p className="small dim">{[game.buttons.a?.icon, game.buttons.b?.icon].filter(Boolean).join(' and ')} {game.buttons.a && game.buttons.b ? 'are the drawings' : 'is the drawing'} on the players' action buttons. The phone shows only the shape, in one dark colour, so draw something that reads as a silhouette.</p>
            <div className="grid tight" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(68px, 1fr))', gap: 8 }}>
              {Object.keys(game.sprites).map((name) => {
                const rows = level.skin?.sprites[name] ?? game.sprites[name];
                const scale = Math.max(1, Math.floor(40 / Math.max(rows.length, rows[0].length)));
                return (
                  <button key={name} className={`tile-btn ${skinned.includes(name) ? 'active' : ''}`} style={{ flexDirection: 'column', gap: 4, padding: 6 }} onClick={() => openArt(name)} title={name}>
                    <span style={{ height: 44, display: 'grid', placeItems: 'center' }}><Sprite rows={rows} palette={{ ...game.palette, ...(level.skin?.colors ?? {}) }} scale={scale} /></span>
                    <small style={{ maxWidth: 60, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</small>
                  </button>
                );
              })}
            </div>
            {skinned.length > 0 && <button className="btn small ghost" onClick={() => { const lv = { ...level }; delete lv.skin; change(lv); }}>Remove all custom art</button>}
          </div>
        )}

        {panel === 'save' && looking && (
          <div className="stack">
            <div className="row"><span className={`tag ${STATUS_TAG[status][1]}`}>{STATUS_TAG[status][0]}</span></div>
            <p className="small" style={{ margin: 0 }}>This level is by <Link to={`/c/${looking.username}`}>{looking.creator}</Link>. You opened it as an admin to look at it. Play it in the Play tab and see its own drawings in the Art tab. Nothing you change here is saved.</p>
            {status === 'pending' && savedId !== null
              ? <div className="row"><Decide level={{ id: savedId, name: level.name }} say={say} onDone={() => nav('/admin?tab=levels&show=waiting')} /></div>
              : <p className="small dim" style={{ margin: 0 }}>It is not waiting for approval, so there is nothing to decide here.</p>}
          </div>
        )}
        {panel === 'save' && !looking && (
          <div className="stack">
            <div className="row"><span className={`tag ${STATUS_TAG[status][1]}`}>{STATUS_TAG[status][0]}</span>{dirty && <span className="small dim">Unsaved changes</span>}</div>
            {status === 'refused' && <div className="notice bad" style={{ overflowWrap: 'anywhere' }}><b>A moderator did not approve this level.</b><br />{reviewNote || 'No reason was given.'}<br />Change it and send it again.</div>}
            {status === 'pending' && <div className="notice warn">A moderator will look at this level before it goes live. You can keep working on it meanwhile, as long as it stays playable.</div>}
            <button className="btn ghost" onClick={() => void save()} disabled={busy !== ''}>{status === 'draft' || status === 'refused' ? 'Save draft' : 'Save'}</button>
            {status === 'draft' || status === 'refused'
              ? <button className="btn" onClick={publish} disabled={busy !== '' || problems.length > 0 || (waits && otherWaiting !== null)}>{!waits ? 'Publish to the app' : status === 'refused' ? 'Send again for approval' : 'Send for approval'}</button>
              : <button className="btn ghost" onClick={unpublish}>{status === 'pending' ? 'Take back' : 'Unpublish'}</button>}
            {problems.length > 0 && <div className="notice bad">Fix the {problems.length} {problems.length === 1 ? 'problem' : 'problems'} in the Check tab before publishing.</div>}
            {waits && otherWaiting !== null && status !== 'pending' && <div className="notice warn">&quot;{otherWaiting.name}&quot; is already waiting for approval. You can send this one once that has been looked at.</div>}
            {waits && status !== 'pending' && otherWaiting === null && <p className="small dim">{FIRST_LEVEL_NOTE}</p>}
            <p className="small dim">Published levels appear under Community levels when a host sets up a room for {game.name}.</p>
          </div>
        )}
      </aside>

      {artFor && draft && (
        <Modal onClose={() => setArtFor(null)} wide>
          <div className="spread" style={{ marginBottom: 14 }}>
            <h3>Custom art: {artFor}</h3>
            <span className="small dim">{draft.rows[0].length}x{draft.rows.length}</span>
          </div>
          <PixelEditor value={draft} onChange={setDraft} locked={game.palette} fixedSize maxColors={Object.keys(game.palette).length + 40} />
          {!!library?.length && (
            <>
              <h4 style={{ margin: '16px 0 8px' }} className="small dim">From your sprite library</h4>
              <div className="row">
                {library.filter((a) => a.sprite && a.sprite.rows.length === draft.rows.length && a.sprite.rows[0].length === draft.rows[0].length).slice(0, 12).map((a) => (
                  <button key={a.id} className="tile-btn" onClick={() => applyAsset(a)} title={a.name}><img className="px" src={a.imageUrl} alt={a.name} width={32} height={32} /></button>
                ))}
              </div>
            </>
          )}
          <div className="row" style={{ marginTop: 18 }}>
            <button className="btn" onClick={saveArt}>Use this art</button>
            <button className="btn ghost" onClick={() => setDraft({ palette: draft.palette, rows: game.sprites[artFor].slice() })}>Back to the original</button>
            <button className="btn ghost" onClick={() => setArtFor(null)}>Cancel</button>
          </div>
        </Modal>
      )}
      {toast}
    </div>
  );
}
