import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GAMES } from '@retro/engine';
import { api, errText, type LevelCard } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { LevelCardView, Modal, useLoad, useToast } from '../ui/bits.tsx';
import { GameIcon, PixelText } from '../ui/pixel.tsx';

export function Studio() {
  const { user } = useAuth();
  const nav = useNavigate();
  const [toast, say] = useToast();
  const [picking, setPicking] = useState(false);
  const levels = useLoad(() => api<{ levels: LevelCard[] }>('/levels/mine'));

  const act = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      say(done);
      levels.reload();
    } catch (e) {
      say(errText(e));
    }
  };

  const mine = levels.data?.levels ?? [];
  const published = mine.filter((l) => l.status === 'published');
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

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', marginBottom: 30 }}>
        <div className="card stat"><div className="n">{mine.length}</div><div className="l">Levels</div></div>
        <div className="card stat"><div className="n">{published.length}</div><div className="l">Published</div></div>
        <div className="card stat"><div className="n">{published.reduce((n, l) => n + l.plays, 0)}</div><div className="l">Plays</div></div>
        <div className="card stat"><div className="n">{published.reduce((n, l) => n + l.likes, 0)}</div><div className="l">Likes</div></div>
      </div>

      <h2 style={{ marginBottom: 14 }}>Your levels</h2>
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
            {l.status === 'published'
              ? <button className="btn small ghost" onClick={() => act(() => api(`/levels/${l.id}/unpublish`, { method: 'POST' }), 'Moved back to drafts')}>Unpublish</button>
              : <button className="btn small teal" onClick={() => act(() => api(`/levels/${l.id}/publish`, { method: 'POST' }), 'Published')}>Publish</button>}
            <button className="btn small ghost" onClick={() => window.confirm(`Delete "${l.name}"? This cannot be undone.`) && act(() => api(`/levels/${l.id}`, { method: 'DELETE' }), 'Deleted')}>Delete</button>
          </LevelCardView>
        ))}
      </div>

      <h2 style={{ margin: '40px 0 14px' }}>Support</h2>
      <div className="card">
        {user && user.support.length > 0
          ? <p style={{ margin: 0 }}>Your public page has a Support button for {user.support.map((s) => s.name).join(', ')}. Each opens your own page on that site. Change them in <Link to="/studio/profile">your profile</Link>.</p>
          : <p style={{ margin: 0 }}>People who like your levels can give you something. Add your name on a site such as Buy Me a Coffee, Ko-fi or PayPal in <Link to="/studio/profile">your profile</Link>, and your public page gets a Support button that opens your page there. Nothing is paid through Project Retro.</p>}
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
      {toast}
    </div>
  );
}
