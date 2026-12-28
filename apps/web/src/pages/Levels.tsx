import { useState } from 'react';
import { GAMES } from '@retro/engine';
import { api, errText, type LevelCard } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { LevelCardView, useLoad, useToast } from '../ui/bits.tsx';
import { PixelText } from '../ui/pixel.tsx';

type View = 'popular' | 'top' | 'new' | 'saved';

export function Levels() {
  const { user } = useAuth();
  const [toast, say] = useToast();
  const [game, setGame] = useState('');
  const [picked, setView] = useState<View>('popular');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const signedIn = !!user && !user.isGuest;
  // The saved list belongs to an account, so it is gone from the choices the moment the person signs out.
  const view = picked === 'saved' && !signedIn ? 'popular' : picked;
  const list = useLoad(
    () => api<{ levels: LevelCard[] }>(`/levels?limit=60${game ? `&game=${game}` : ''}${view === 'saved' ? '&saved=1' : view === 'popular' ? '' : `&sort=${view}`}${query ? `&q=${encodeURIComponent(query)}` : ''}`),
    [game, view, query],
  );
  // What the server answered to a Like or a Save on this page. The cards show it without the list being
  // fetched again, which would move them about under the pointer.
  const [answers, setAnswers] = useState<Record<number, Partial<LevelCard>>>({});

  const like = async (l: LevelCard) => {
    try {
      const r = await api<{ liked: boolean; likes: number }>(`/levels/${l.id}/like`, { body: { on: !l.liked } });
      setAnswers((a) => ({ ...a, [l.id]: { ...a[l.id], ...r } }));
    } catch (e) {
      // A like has to wait until the level was played once, and the server says so.
      say(errText(e));
    }
  };
  const save = async (l: LevelCard) => {
    try {
      const r = await api<{ saved: boolean }>(`/levels/${l.id}/save`, { body: { on: !l.saved } });
      setAnswers((a) => ({ ...a, [l.id]: { ...a[l.id], ...r } }));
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
        <p className="dim" style={{ marginTop: 10 }}>Levels built by players. To play one, open a room in the app, pick the game and choose it under Community levels. Once you have played a level you can like it, here or in the app.</p>
      </div>
      <form className="row" style={{ marginBottom: 22 }} onSubmit={(e) => { e.preventDefault(); setQuery(q.trim()); }}>
        <select value={game} onChange={(e) => setGame(e.target.value)} style={{ width: 200 }} aria-label="Game">
          <option value="">All games</option>
          {GAMES.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select value={view} onChange={(e) => setView(e.target.value as View)} style={{ width: 190 }} aria-label="Which levels, in which order">
          <option value="popular">Popular now</option>
          <option value="top">Top of all time</option>
          <option value="new">Newest</option>
          {signedIn && <option value="saved">My saved levels</option>}
        </select>
        <input className="grow" style={{ width: 'auto', minWidth: 160 }} placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn ghost">Search</button>
      </form>
      {list.error && <p className="error">{list.error}</p>}
      {list.data?.levels.length === 0 && (
        <p className="dim">{view === 'saved' ? 'No saved levels here yet. Press Save on a level to keep it in this list.' : 'No levels match. Try another game, or make the first one in the studio.'}</p>
      )}
      <div className="grid">
        {list.data?.levels.map((from) => {
          const l = { ...from, ...answers[from.id] };
          return (
            <LevelCardView key={l.id} level={l}>
              {/* Nobody can like their own level. */}
              {signedIn && l.creatorId !== user.id && <button className={`btn small ${l.liked ? 'on' : 'ghost'}`} aria-pressed={l.liked} onClick={() => like(l)}>{l.liked ? 'Liked' : 'Like'}</button>}
              {signedIn && <button className={`btn small ${l.saved ? 'on' : 'ghost'}`} aria-pressed={l.saved} onClick={() => save(l)}>{l.saved ? 'Saved' : 'Save'}</button>}
              {signedIn && <button className="btn small ghost" onClick={() => report(l)}>Report</button>}
            </LevelCardView>
          );
        })}
      </div>
      {toast}
    </div>
  );
}
