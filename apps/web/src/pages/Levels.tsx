import { useState } from 'react';
import { GAMES } from '@retro/engine';
import { api, errText, type LevelCard } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { LevelCardView, useLoad, useToast } from '../ui/bits.tsx';
import { PixelText } from '../ui/pixel.tsx';

export function Levels() {
  const { user } = useAuth();
  const [toast, say] = useToast();
  const [game, setGame] = useState('');
  const [sort, setSort] = useState('top');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const list = useLoad(
    () => api<{ levels: LevelCard[] }>(`/levels?limit=60${game ? `&game=${game}` : ''}${sort === 'new' ? '&sort=new' : ''}${query ? `&q=${encodeURIComponent(query)}` : ''}`),
    [game, sort, query],
  );
  const signedIn = !!user && !user.isGuest;

  const like = async (l: LevelCard) => {
    try {
      const r = await api<{ liked: boolean }>(`/levels/${l.id}/like`, { method: 'POST' });
      say(r.liked ? 'Liked' : 'Like removed');
      list.reload();
    } catch (e) {
      say(errText(e));
    }
  };
  const report = async (l: LevelCard) => {
    const reason = window.prompt(`What is wrong with "${l.name}"?`);
    if (!reason?.trim()) return;
    await api(`/levels/${l.id}/report`, { body: { reason: reason.trim().slice(0, 300) } }).then(() => say('Thanks. A moderator will take a look.')).catch((e) => say(errText(e)));
  };

  return (
    <div className="wrap">
      <div className="page-head">
        <PixelText text="COMMUNITY LEVELS" px={4} color="var(--gold)" />
        <p className="dim" style={{ marginTop: 10 }}>Levels built by players. To play one, open a room in the app, pick the game and choose it under Community levels.</p>
      </div>
      <form className="row" style={{ marginBottom: 22 }} onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
        <select value={game} onChange={(e) => setGame(e.target.value)} style={{ width: 200 }} aria-label="Game">
          <option value="">All games</option>
          {GAMES.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ width: 150 }} aria-label="Sort">
          <option value="top">Most played</option>
          <option value="new">Newest</option>
        </select>
        <input className="grow" style={{ width: 'auto', minWidth: 160 }} placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn ghost">Search</button>
      </form>
      {list.error && <p className="error">{list.error}</p>}
      {list.data?.levels.length === 0 && <p className="dim">No levels match. Try another game, or make the first one in the studio.</p>}
      <div className="grid">
        {list.data?.levels.map((l) => (
          <LevelCardView key={l.id} level={l}>
            {signedIn && <button className="btn small ghost" onClick={() => like(l)}>Like</button>}
            {signedIn && <button className="btn small ghost" onClick={() => report(l)}>Report</button>}
          </LevelCardView>
        ))}
      </div>
      {toast}
    </div>
  );
}
