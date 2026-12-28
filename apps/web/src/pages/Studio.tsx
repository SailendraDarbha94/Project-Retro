import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GAMES } from '@retro/engine';
import { api, errText, timeAgo, type LevelCard, type Tip } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { LevelCardView, Modal, useLoad, useToast } from '../ui/bits.tsx';
import { GameIcon, PixelText } from '../ui/pixel.tsx';
import { FIRST_LEVEL_NOTE, SENT_FOR_APPROVAL, usePublishing } from '../ui/review.tsx';

interface Tips { tips: Tip[]; totalCents: number; currency: string; enabled: boolean; paypalEmail: string }

export function Studio() {
  const { user } = useAuth();
  const publishing = usePublishing();
  const nav = useNavigate();
  const [toast, say] = useToast();
  const [renaming, setRenaming] = useState<LevelCard | null>(null);
  const [picking, setPicking] = useState(false);
  const levels = useLoad(() => api<{ levels: LevelCard[] }>('/levels/mine'));
  const tips = useLoad(() => api<Tips>('/tips/received'));

  /** Does one thing to a level and says `done`, or what `fn` answers when that is a sentence of its own. */
  const act = async (fn: () => Promise<unknown>, done: string) => {
    try {
      const said = await fn();
      say(typeof said === 'string' ? said : done);
      levels.reload();
      publishing.reload();
    } catch (e) {
      say(errText(e));
    }
  };

  const mine = levels.data?.levels ?? [];
  const published = mine.filter((l) => l.status === 'published');
  // A new creator's first level waits for a moderator. The server decides and says which happened.
  const publish = (l: LevelCard) => act(async () => (await api<{ status: string }>(`/levels/${l.id}/publish`, { method: 'POST' })).status === 'pending' && SENT_FOR_APPROVAL, 'Published');
  const waits = publishing.data?.free === false;
  return (
    <div className="wrap">
      <div className="page-head spread">
        <div>
          <PixelText text="CREATOR STUDIO" px={4} color="var(--gold)" />
          <p className="dim" style={{ marginTop: 10 }}>Hello {user?.displayName}. Build levels, draw sprites, and shape your public page.</p>
        </div>
        <div className="row">
          <button className="btn" onClick={() => setPicking(true)}>New level</button>
          <Link className="btn teal" to="/studio/sprites">Sprite editor</Link>
          <Link className="btn ghost" to="/studio/profile">Edit profile</Link>
          <Link className="btn ghost" to={`/c/${user?.username}`}>View my page</Link>
        </div>
      </div>

      {user?.email && !user.emailConfirmed && (
        // Mostly seen straight after signing up with an address: the email with the link is on its way.
        <div className="notice warn" role="status" style={{ marginBottom: 22 }}>
          <b>Confirm your email address.</b> We sent a link to {user.email}. Until you open it, a forgotten password cannot be reset.{' '}
          <Link to="/studio/profile">Send it again or change the address</Link>
        </div>
      )}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 30 }}>
        <div className="card stat"><div className="n">{mine.length}</div><div className="l">Levels</div></div>
        <div className="card stat"><div className="n">{published.length}</div><div className="l">Published</div></div>
        <div className="card stat"><div className="n">{published.reduce((n, l) => n + l.plays, 0)}</div><div className="l">Plays</div></div>
        <div className="card stat"><div className="n">{published.reduce((n, l) => n + l.likes, 0)}</div><div className="l">Likes</div></div>
        <div className="card stat"><div className="n">{tips.data ? `${(tips.data.totalCents / 100).toFixed(2)}` : '-'}</div><div className="l">Tips ({tips.data?.currency ?? ''})</div></div>
      </div>

      <h2 style={{ marginBottom: 14 }}>Your levels</h2>
      {waits && mine.length > 0 && (
        <div className="notice warn" style={{ marginBottom: 14 }}>
          {publishing.data?.waiting ? <>&quot;{publishing.data.waiting.name}&quot; is waiting for approval. </> : null}{FIRST_LEVEL_NOTE}
        </div>
      )}
      {levels.error && <p className="error">{levels.error}</p>}
      {!levels.loading && mine.length === 0 && (
        <div className="card">
          <p>You have not made a level yet. Pick a game and the editor opens with a starting layout you can repaint.</p>
          <button className="btn" onClick={() => setPicking(true)}>Make your first level</button>
        </div>
      )}
      <div className="grid">
        {mine.map((l) => (
          <LevelCardView key={l.id} level={l}>
            <Link className="btn small" to={`/studio/level/${l.id}`}>Edit</Link>
            <button className="btn small ghost" onClick={() => setRenaming(l)}>Rename</button>
            {l.status === 'published'
              ? <button className="btn small ghost" onClick={() => act(() => api(`/levels/${l.id}/unpublish`, { method: 'POST' }), 'Moved back to drafts')}>Unpublish</button>
              : l.status === 'pending'
                ? <button className="btn small ghost" onClick={() => act(() => api(`/levels/${l.id}/unpublish`, { method: 'POST' }), 'Moved back to drafts')}>Take back</button>
                : <button className="btn small teal" onClick={() => publish(l)}>{!waits ? 'Publish' : l.status === 'refused' ? 'Send again' : 'Send for approval'}</button>}
            <button className="btn small ghost" onClick={() => window.confirm(`Delete "${l.name}"? This cannot be undone.`) && act(() => api(`/levels/${l.id}`, { method: 'DELETE' }), 'Deleted')}>Delete</button>
          </LevelCardView>
        ))}
      </div>

      <h2 style={{ margin: '40px 0 14px' }}>Tips</h2>
      <div className="card">
        {!tips.data ? <p className="dim">Loading...</p>
          : !tips.data.enabled ? <p className="dim" style={{ margin: 0 }}>Tips are not switched on for this server yet. Once PayPal is connected, supporters can tip you from your public page.</p>
          : !tips.data.paypalEmail ? <p style={{ margin: 0 }}>Add your PayPal email in <Link to="/studio/profile">your profile</Link> to accept tips. They are paid straight to your PayPal account.</p>
          : tips.data.tips.length === 0 ? <p className="dim" style={{ margin: 0 }}>No tips yet. Your public page has a tip button now.</p>
          : (
            <div className="table-scroll">
              <table className="tbl">
                <thead><tr><th>From</th><th>Amount</th><th>Note</th><th>When</th></tr></thead>
                <tbody>{tips.data.tips.map((t) => <tr key={t.id}><td>{t.from}</td><td>{t.amountText} {t.currency}</td><td>{t.note}</td><td className="dim">{timeAgo(t.capturedAt ?? t.createdAt)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
      </div>

      {picking && (
        <Modal onClose={() => setPicking(false)} wide>
          <h3 style={{ marginBottom: 14 }}>Which game is the level for?</h3>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
            {GAMES.map((g) => (
              <button key={g.id} className="tile-btn" style={{ padding: 10 }} onClick={() => nav(`/studio/level/new?game=${g.id}`)}>
                <span style={{ flex: 'none' }}><GameIcon game={g} scale={2} /></span>
                <span><b>{g.name}</b><small>{g.genre} · {g.coop ? 'co-op' : 'versus'}</small></span>
              </button>
            ))}
          </div>
        </Modal>
      )}
      {renaming && (
        <RenameModal
          level={renaming}
          onClose={() => setRenaming(null)}
          onDone={(name) => {
            setRenaming(null);
            say(`Renamed to "${name}"`);
            levels.reload();
          }}
        />
      )}
      {toast}
    </div>
  );
}

/** A small dialog that changes a level's name and nothing else, so a creator need not open the editor for it. */
function RenameModal({ level, onClose, onDone }: { level: LevelCard; onClose(): void; onDone(name: string): void }) {
  const [name, setName] = useState(level.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ name: string }>(`/levels/${level.id}`, { method: 'PATCH', body: { name } });
      onDone(r.name);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  const unchanged = name.trim() === level.name;
  return (
    <Modal onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!busy && name.trim() && !unchanged) void save(); }}>
        <h3>Rename level</h3>
        <label className="field">Level name ({name.length}/40)
          <input value={name} maxLength={40} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
        </label>
        {level.status === 'published' && <p className="small dim" style={{ margin: 0 }}>It stays published and keeps its plays and likes. Players see the new name from now on.</p>}
        {error && <p className="error small" role="alert" style={{ margin: 0 }}>{error}</p>}
        <div className="row">
          <button className="btn" type="submit" disabled={busy || !name.trim() || unchanged}>{busy ? 'Saving...' : 'Rename'}</button>
          <button className="btn ghost" type="button" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
