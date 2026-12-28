import { useState } from 'react';
import { api, errText, type Asset, type PixelSprite } from '../api.ts';
import { AiLeft, useAiStatus, type AiStatus } from '../ui/ai.tsx';
import { useLoad, useToast } from '../ui/bits.tsx';
import { PixelEditor, blankSprite } from '../ui/PixelEditor.tsx';
import { PixelText, Sprite } from '../ui/pixel.tsx';
import { usePublishing } from '../ui/review.tsx';

export function Sprites() {
  const [toast, say] = useToast();
  const [sprite, setSprite] = useState<PixelSprite>(() => blankSprite());
  const [name, setName] = useState('New sprite');
  const [isPublic, setIsPublic] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [prompt, setPrompt] = useState('');
  const [aiSize, setAiSize] = useState(16);
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState('');
  const [ai, setAi] = useAiStatus();
  const mine = useLoad(() => api<{ assets: Asset[] }>('/assets?scope=mine'));
  const shared = useLoad(() => api<{ assets: Asset[] }>('/assets'));
  // Sharing opens once a moderator has approved the creator's first level. A sprite that is shared already can stay so.
  const mayShare = usePublishing().data?.free !== false;

  const load = (a: Asset, copy: boolean) => {
    if (!a.sprite) return;
    setSprite({ palette: { ...a.sprite.palette }, rows: a.sprite.rows.slice() });
    setName(copy ? `${a.name} copy`.slice(0, 40) : a.name);
    setIsPublic(copy ? false : a.isPublic);
    setEditing(copy ? null : a.id);
    setNote('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const fresh = () => {
    setSprite(blankSprite());
    setName('New sprite');
    setIsPublic(false);
    setEditing(null);
    setNote('');
  };
  const save = async () => {
    if (!sprite.rows.some((r) => /[^.]/.test(r))) return say('Draw something first');
    setBusy('save');
    try {
      // Only colours that are used get stored.
      const used = new Set(sprite.rows.join(''));
      const clean = { rows: sprite.rows, palette: Object.fromEntries(Object.entries(sprite.palette).filter(([k]) => used.has(k))) };
      if (editing === null) setEditing((await api<{ id: number }>('/assets', { body: { name, sprite: clean, isPublic } })).id);
      else await api(`/assets/${editing}`, { method: 'PUT', body: { name, sprite: clean, isPublic } });
      say('Saved to your library');
      mine.reload();
      shared.reload();
    } catch (e) {
      say(errText(e));
    } finally {
      setBusy('');
    }
  };
  const remove = async () => {
    if (editing === null || !window.confirm(`Delete "${name}"?`)) return;
    await api(`/assets/${editing}`, { method: 'DELETE' }).then(() => { fresh(); mine.reload(); shared.reload(); say('Deleted'); }).catch((e) => say(errText(e)));
  };
  const generate = async () => {
    setBusy('ai');
    setNote('');
    try {
      const r = await api<{ name: string; sprite: PixelSprite; source: string; note: string | null; ai: AiStatus }>('/ai/sprite', { body: { prompt, w: aiSize, h: aiSize } });
      setAi(r.ai);
      setSprite(r.sprite);
      setName(r.name);
      setEditing(null);
      setNote(r.note ?? 'Drawn by the AI from your description. Touch it up, then save it.');
    } catch (e) {
      setNote(errText(e));
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="wrap">
      <div className="page-head">
        <PixelText text="SPRITE EDITOR" px={4} color="var(--gold)" />
        <p className="dim" style={{ marginTop: 10 }}>Draw pixel art for your levels and your avatar. Sprites here use the same format as the games, so they drop straight into a level's custom art.</p>
      </div>

      <div className="card" style={{ display: 'grid', gap: 18 }}>
        <div className="row">
          <label className="field grow">Name<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} /></label>
          <label className="check" style={{ alignSelf: 'flex-end', paddingBottom: 10 }}><input type="checkbox" checked={isPublic} disabled={!mayShare && !isPublic} onChange={(e) => setIsPublic(e.target.checked)} />Share with the community</label>
        </div>
        {!mayShare && <p className="small dim" style={{ margin: '-8px 0 0' }}>You can share sprites with the community once your first level has been approved. Until then they stay in your library and work in your own levels.</p>}
        <PixelEditor value={sprite} onChange={setSprite} />
        <div className="row">
          <button className="btn" onClick={save} disabled={busy === 'save'}>{editing === null ? 'Save to library' : 'Save changes'}</button>
          <button className="btn ghost" onClick={fresh}>New sprite</button>
          {editing !== null && <button className="btn ghost" onClick={remove}>Delete</button>}
          <span className="grow" />
          <span className="small dim">Preview</span>
          <Sprite rows={sprite.rows} palette={sprite.palette} scale={2} />
          <Sprite rows={sprite.rows} palette={sprite.palette} scale={1} />
        </div>
      </div>

      {/* Only where the server offers the AI generators. It does not unless they are switched on. */}
      {ai?.offered && (
        <div className="card" style={{ marginTop: 22 }}>
          <h3 style={{ marginBottom: 10 }}>Draw it with AI</h3>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <label className="field grow">Describe the sprite<input value={prompt} maxLength={400} placeholder="A grumpy green slime with a tiny crown" onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && prompt.trim().length >= 3 && generate()} /></label>
            <label className="field" style={{ width: 90 }}>Size<select value={aiSize} onChange={(e) => setAiSize(Number(e.target.value))}>{[8, 16, 24, 32].map((s) => <option key={s} value={s}>{s}x{s}</option>)}</select></label>
            <button className="btn teal" onClick={generate} disabled={busy === 'ai' || prompt.trim().length < 3}>{busy === 'ai' ? 'Drawing...' : 'Generate'}</button>
          </div>
          <div style={{ marginTop: 8 }}><AiLeft status={ai} /></div>
          {note && <div className="notice warn" style={{ marginTop: 12 }}>{note}</div>}
        </div>
      )}

      <h2 style={{ margin: '36px 0 14px' }}>Your library</h2>
      {mine.data?.assets.length === 0 && <p className="dim">Nothing saved yet.</p>}
      <div className="grid tight">
        {mine.data?.assets.map((a) => (
          <button key={a.id} className="card asset-card" style={{ cursor: 'pointer', color: 'inherit', font: 'inherit' }} onClick={() => load(a, false)}>
            <div className="pic"><img src={a.imageUrl} alt={a.name} /></div>
            <div className="small">{a.name}</div>
            <div className="small dim">{a.isPublic ? 'Shared' : 'Private'}</div>
          </button>
        ))}
      </div>

      <h2 style={{ margin: '36px 0 14px' }}>Shared by the community</h2>
      {shared.data?.assets.length === 0 && <p className="dim">No shared sprites yet. Be the first.</p>}
      <div className="grid tight">
        {shared.data?.assets.map((a) => (
          <button key={a.id} className="card asset-card" style={{ cursor: 'pointer', color: 'inherit', font: 'inherit' }} onClick={() => load(a, true)} title="Open a copy in the editor">
            <div className="pic"><img src={a.imageUrl} alt={a.name} /></div>
            <div className="small">{a.name}</div>
            <div className="small dim">by {a.creator}</div>
          </button>
        ))}
      </div>
      {toast}
    </div>
  );
}
