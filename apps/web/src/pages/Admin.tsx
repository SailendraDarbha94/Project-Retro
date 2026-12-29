import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { ReactNode } from 'react';
import { MIN_AGE } from '@retro/engine';
import { api, errText, timeAgo, type LevelCard, type NewsItem, type User } from '../api.ts';
import { useCreatorsOpen } from '../site.tsx';
import { useLoad, useToast } from '../ui/bits.tsx';
import { REPORTS_CHANGED } from '../ui/Layout.tsx';
import { Decide } from '../ui/review.tsx';
import { PixelText } from '../ui/pixel.tsx';
import { Analytics } from './AdminAnalytics.tsx';

type Tab = 'overview' | 'analytics' | 'users' | 'levels' | 'news' | 'reports';
/** Suspending a player or removing a level closes the reports about them, so the count in the top bar is asked again. */
const recount = () => window.dispatchEvent(new Event(REPORTS_CHANGED));

interface Stats { users: number; guests: number; creators: number; creatorsOpen: boolean; online: number; levelsPublished: number; levelsDraft: number; matches: number; matchesToday: number; openReports: number; ai: { offered: boolean; enabled: boolean; generations: number; spentMicros: number; budgetMicros: number; dailyLimit: number }; live: { rooms: number; players: number; playing: number } }
interface AdminUser extends User { isGuest: boolean; isAdmin: boolean; banned: boolean; lastSeen: number }
interface Report {
  id: number; reason: string; reporter: string; createdAt: number;
  level: { id: number; name: string; game: string; thumbUrl: string } | null;
  user: Pick<User, 'id' | 'username' | 'displayName' | 'avatarUrl'> & { seenName: string } | null;
}

/** Someone's name, leading to their public page where the website has such pages: only with the creator side switched on. */
function PageLink({ username, children }: { username: string; children: ReactNode }) {
  return useCreatorsOpen() ? <Link to={`/c/${username}`}>{children}</Link> : <>{children}</>;
}

/** Millionths of a dollar as dollars and cents. */
const dollars = (micros: number): string => (micros / 1_000_000).toFixed(2);

function Overview() {
  const s = useLoad(() => api<Stats>('/admin/stats'));
  if (s.error) return <p className="error">{s.error}</p>;
  if (!s.data) return <p className="dim">Loading...</p>;
  const d = s.data;
  const cells: [string, string | number][] = [
    ['Accounts', d.users - d.guests], ['Guests', d.guests], ['Creators', d.creators], ['Online now', d.online],
    ['Rooms open', d.live.rooms], ['Players in rooms', d.live.players], ['Matches running', d.live.playing], ['Matches today', d.matchesToday],
    ['Matches all time', d.matches], ['Published levels', d.levelsPublished], ['Draft levels', d.levelsDraft], ['Open reports', d.openReports],
  ];
  // Whether the website has its studio, community levels and creator pages, or promotes the app only (the server's CREATORS setting).
  cells.push(['Creator side', d.creatorsOpen ? 'On' : 'Off']);
  // Switched off and nothing spent this month: one word says it. Otherwise the month's count, and what Claude
  // has cost against the budget; no new AI generation starts once the cost reaches it.
  if (!d.ai.offered && d.ai.generations === 0) cells.push(['AI generators', 'Off']);
  else {
    const state = !d.ai.offered ? ' (switched off)' : d.ai.enabled ? '' : ' (Claude is not asked)';
    cells.push(['AI generations this month', d.ai.generations], [`AI cost this month, of $${dollars(d.ai.budgetMicros)}${state}`, `$${dollars(d.ai.spentMicros)}`]);
  }
  return (
    <>
      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))' }}>
        {cells.map(([l, n]) => <div className="card stat" key={l}><div className="n">{n}</div><div className="l">{l}</div></div>)}
      </div>
      <button className="btn small ghost" style={{ marginTop: 18 }} onClick={s.reload}>Refresh</button>
    </>
  );
}

/** A row of the list below. `approved`: what this person publishes goes live without waiting. */
type ListedUser = AdminUser & { approved: boolean };

function Users({ say }: { say(m: string): void }) {
  const creators = useCreatorsOpen();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const list = useLoad(() => api<{ users: ListedUser[] }>(`/admin/users${query ? `?q=${encodeURIComponent(query)}` : ''}`), [query]);
  const set = async (u: AdminUser, body: object, done: string) => {
    await api(`/admin/users/${u.id}`, { method: 'PATCH', body }).then(() => { say(done); list.reload(); recount(); }).catch((e) => say(errText(e)));
  };
  // For someone who wrote to the support address: a guest profile cannot sign in on the website to delete itself.
  // Also for a profile of someone under the minimum age, which the terms and the privacy policy say is deleted.
  const remove = async (u: AdminUser) => {
    const sure = `Delete @${u.username} for good? Their name and picture, friends, scores, levels and sprites go at once, and nobody can bring them back. Do this only when the person asked for it, or when the profile belongs to someone under ${MIN_AGE}.`;
    if (!window.confirm(sure)) return;
    await api(`/admin/users/${u.id}`, { method: 'DELETE' }).then(() => { say(`@${u.username} was deleted`); list.reload(); recount(); }).catch((e) => say(errText(e)));
  };
  return (
    <>
      <form className="row" style={{ marginBottom: 14 }} onSubmit={(e: FormEvent) => { e.preventDefault(); setQuery(q.trim()); }}>
        <input style={{ maxWidth: 280 }} placeholder="Search by name or @username" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn small ghost">Search</button>
      </form>
      <div className="table-scroll">
        <table className="tbl">
          <thead><tr><th>User</th><th>Role</th><th>Last seen</th><th>Joined</th><th /></tr></thead>
          <tbody>
            {list.data?.users.map((u) => (
              <tr key={u.id} style={u.banned ? { opacity: 0.55 } : undefined}>
                <td><div className="row" style={{ gap: 8 }}><img className="px" src={u.avatarUrl} width={24} height={24} alt="" /><span><PageLink username={u.username}>{u.displayName}</PageLink> <span className="dim">@{u.username}</span></span></div></td>
                <td>{u.banned ? <span className="tag coral">Suspended</span> : u.isAdmin ? <span className="tag gold">Admin</span> : u.isCreator ? <span className="tag teal">Creator</span> : u.isGuest ? <span className="tag">Guest</span> : 'Player'}</td>
                <td className="dim">{u.lastSeen ? timeAgo(u.lastSeen) : 'never'}</td>
                <td className="dim">{new Date(u.joinedAt).toLocaleDateString()}</td>
                <td>
                  <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    {/* The creator badge and the approval of someone's levels mean something only where levels can be made. */}
                    {creators && <button className="btn small ghost" onClick={() => set(u, { isCreator: !u.isCreator }, u.isCreator ? 'Creator badge removed' : 'Marked as creator')}>{u.isCreator ? 'Uncreator' : 'Creator'}</button>}
                    {creators && !u.isAdmin && (
                      <button className="btn small ghost" title={u.approved ? 'Their levels go live without waiting. Press to make their next level wait for approval again.' : 'Their next level waits for approval. Press to let their levels go live without waiting.'}
                        onClick={() => set(u, { approved: !u.approved }, u.approved ? 'Their next level waits for approval again' : 'Their levels now go live without waiting')}>{u.approved ? 'Unapprove' : 'Approve'}</button>
                    )}
                    <button className="btn small ghost" onClick={() => window.confirm(`${u.isAdmin ? 'Remove admin access from' : 'Give admin access to'} ${u.username}?`) && set(u, { isAdmin: !u.isAdmin }, 'Admin access changed')}>{u.isAdmin ? 'Unadmin' : 'Admin'}</button>
                    <button className={`btn small ${u.banned ? 'ghost' : 'danger'}`} onClick={() => window.confirm(`${u.banned ? 'Restore' : 'Suspend'} ${u.username}?`) && set(u, { banned: !u.banned }, u.banned ? 'Account restored' : 'Account suspended')}>{u.banned ? 'Restore' : 'Suspend'}</button>
                    <button className="btn small danger" onClick={() => remove(u)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** The lists under Levels. `waiting` holds what new creators sent for approval; the server calls that state pending. */
const SHOWS = ['waiting', 'published', 'draft', 'refused', 'removed'] as const;
type Show = (typeof SHOWS)[number];

/** Levels that new creators sent for approval, oldest first. Each is opened in the editor to look at and play, then approved or refused. */
function Waiting({ say, onChange }: { say(m: string): void; onChange(): void }) {
  const creators = useCreatorsOpen();
  const list = useLoad(() => api<{ levels: LevelCard[] }>('/admin/levels?status=pending'));
  if (list.error) return <p className="error">{list.error}</p>;
  if (list.data?.levels.length === 0) return <p className="dim">No levels are waiting. {creators === false ? 'Nobody can send one while the creator side is switched off.' : 'A new creator\'s first level shows up here when they publish it.'}</p>;
  return (
    <div className="stack">
      {list.data?.levels.map((l) => (
        <div className="card flat row" key={l.id} style={{ alignItems: 'flex-start' }}>
          <img className="px" src={l.thumbUrl} alt={`Preview of ${l.name}`} style={{ width: 200, maxWidth: '100%', border: '2px solid #000' }} />
          {/* Wide enough to hold its buttons: on a narrow screen it moves below the picture instead of being squeezed beside it. */}
          <div className="grow" style={{ flexBasis: 260 }}>
            <b>{l.name}</b> <span className="dim small">({l.gameName})</span>
            <div className="dim small" style={{ margin: '4px 0 10px' }}>by <PageLink username={l.creatorUsername}>{l.creator}</PageLink> @{l.creatorUsername}, sent {timeAgo(l.askedAt ?? l.updatedAt)}</div>
            <div className="row">
              {/* The level editor is part of the creator side. Without it a waiting level can be decided on, but not opened. */}
              {creators && <Link className="btn small ghost" to={`/studio/level/${l.id}`}>Open and play</Link>}
              <Decide level={l} say={say} onDone={() => { list.reload(); onChange(); }} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function LevelsTab({ say }: { say(m: string): void }) {
  // Which list is open lives in the address, so the alert about a waiting level and the count in the top bar can open it directly.
  const [params, setParams] = useSearchParams();
  const status: Show = SHOWS.find((s) => s === params.get('show')) ?? 'published';
  const setStatus = (s: Show) => setParams(s === 'published' ? { tab: 'levels' } : { tab: 'levels', show: s }, { replace: true });
  const waiting = useLoad(() => api<{ waiting: number }>('/admin/reports/count'));
  const list = useLoad(() => (status === 'waiting' ? Promise.resolve({ levels: [] }) : api<{ levels: LevelCard[] }>(`/admin/levels?status=${status}`)), [status]);
  const set = async (l: LevelCard, body: object, done: string) => {
    await api(`/admin/levels/${l.id}`, { method: 'PATCH', body }).then(() => { say(done); list.reload(); recount(); }).catch((e) => say(errText(e)));
  };
  const lists = (
    <div className="row" style={{ marginBottom: 14 }}>
      {SHOWS.map((s) => <button key={s} className={`btn small ${status === s ? 'on' : 'ghost'}`} onClick={() => setStatus(s)}>{s}{s === 'waiting' && waiting.data?.waiting ? ` (${waiting.data.waiting})` : ''}</button>)}
    </div>
  );
  if (status === 'waiting') return <>{lists}<Waiting say={say} onChange={waiting.reload} /></>;
  return (
    <>
      {lists}
      <div className="table-scroll">
        <table className="tbl">
          <thead><tr><th>Level</th><th>Game</th><th>Creator</th><th>Plays</th><th>Likes</th><th>Updated</th><th /></tr></thead>
          <tbody>
            {list.data?.levels.map((l) => (
              <tr key={l.id}>
                <td>
                  <div className="row" style={{ gap: 10 }}><img className="px" src={l.thumbUrl} alt="" style={{ height: 36, maxWidth: 90, border: '1px solid #000' }} />{l.name} {l.featured && <span className="tag gold">Featured</span>}</div>
                  {status === 'refused' && <div className="small dim" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>Refused: {l.reviewNote || 'no reason given'}</div>}
                </td>
                <td>{l.gameName}</td>
                <td><PageLink username={l.creatorUsername}>{l.creator}</PageLink></td>
                <td>{l.plays}</td><td>{l.likes}</td>
                <td className="dim">{timeAgo(l.updatedAt)}</td>
                <td>
                  <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                    {status === 'published' && <button className="btn small ghost" onClick={() => set(l, { featured: !l.featured }, l.featured ? 'No longer featured' : 'Featured')}>{l.featured ? 'Unfeature' : 'Feature'}</button>}
                    {status !== 'removed'
                      ? <button className="btn small danger" onClick={() => window.confirm(`Remove "${l.name}" from the platform?`) && set(l, { status: 'removed' }, 'Level removed')}>Remove</button>
                      : <button className="btn small ghost" onClick={() => set(l, { status: 'draft' }, 'Restored as a draft')}>Restore</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.data?.levels.length === 0 && <p className="dim" style={{ marginTop: 14 }}>Nothing here.</p>}
    </>
  );
}

const EMPTY_NEWS = { kind: 'news', title: '', body: '', link: '', pinned: false };

function News({ say }: { say(m: string): void }) {
  const list = useLoad(() => api<{ news: NewsItem[] }>('/news'));
  const [form, setForm] = useState<typeof EMPTY_NEWS & { id?: number }>(EMPTY_NEWS);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (form.id) await api(`/admin/news/${form.id}`, { method: 'PUT', body: form });
      else await api('/admin/news', { body: form });
      say(form.id ? 'Updated' : 'Posted. It shows on the app home screen.');
      setForm(EMPTY_NEWS);
      list.reload();
    } catch (err) {
      say(errText(err));
    }
  };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.2fr)', gap: 22, alignItems: 'start' }} className="profile-grid">
      <form className="card stack" onSubmit={submit}>
        <h3>{form.id ? 'Edit post' : 'New post'}</h3>
        <label className="field">Kind
          <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            <option value="news">News</option><option value="announcement">Announcement</option><option value="promo">Promotion</option>
          </select>
        </label>
        <label className="field">Title<input value={form.title} maxLength={80} required onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
        <label className="field">Body<textarea rows={5} value={form.body} maxLength={1000} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
        <label className="field">Link (optional)<input value={form.link} maxLength={200} placeholder="https://" onChange={(e) => setForm({ ...form, link: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} />Pin to the top</label>
        <div className="row"><button className="btn">{form.id ? 'Save' : 'Post'}</button>{form.id && <button type="button" className="btn ghost" onClick={() => setForm(EMPTY_NEWS)}>Cancel</button>}</div>
      </form>
      <div className="stack">
        {list.data?.news.map((n) => (
          <div className="card flat" key={n.id}>
            <div className="spread">
              <div className="row" style={{ gap: 8 }}><span className={`tag ${n.kind === 'announcement' ? 'gold' : n.kind === 'promo' ? 'teal' : ''}`}>{n.kind}</span>{!!n.pinned && <span className="tag">Pinned</span>}</div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn small ghost" onClick={() => setForm({ id: n.id, kind: n.kind, title: n.title, body: n.body, link: n.link, pinned: !!n.pinned })}>Edit</button>
                <button className="btn small danger" onClick={() => window.confirm(`Delete "${n.title}"?`) && api(`/admin/news/${n.id}`, { method: 'DELETE' }).then(() => { say('Deleted'); list.reload(); }).catch((e) => say(errText(e)))}>Delete</button>
              </div>
            </div>
            <h3 style={{ margin: '8px 0 4px' }}>{n.title}</h3>
            <p className="small dim" style={{ margin: 0 }}>{n.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Reports({ say }: { say(m: string): void }) {
  const list = useLoad(() => api<{ reports: Report[] }>('/admin/reports'));
  const act = (path: string, body: object, done: string) => api(path, { method: 'PATCH', body }).then(() => { say(done); list.reload(); recount(); }).catch((e) => say(errText(e)));
  if (list.error) return <p className="error">{list.error}</p>;
  if (list.data?.reports.length === 0) return <p className="dim">No open reports.</p>;
  return (
    <div className="stack">
      {list.data?.reports.map((r) => {
        const { level, user } = r;
        return (
          <div className="card flat row" key={r.id} style={{ alignItems: 'flex-start' }}>
            {level && <img className="px" src={level.thumbUrl} alt="" style={{ width: 120, border: '2px solid #000' }} />}
            {user && <img className="px" src={user.avatarUrl} alt="" style={{ width: 64, border: '2px solid #000' }} />}
            <div className="grow">
              {level && <><b>{level.name}</b> <span className="dim small">({level.game})</span></>}
              {user && <><b><PageLink username={user.username}>{user.displayName}</PageLink></b> <span className="dim small">@{user.username}{user.seenName !== user.displayName ? `, called "${user.seenName}" when reported` : ''}</span></>}
              <span className="dim small"> reported by {r.reporter ? `@${r.reporter}` : 'a deleted account'}, {timeAgo(r.createdAt)}</span>
              <p style={{ margin: '6px 0 10px', overflowWrap: 'anywhere' }}>{r.reason}</p>
              <div className="row">
                {level && <button className="btn small danger" onClick={() => window.confirm(`Remove "${level.name}"?`) && act(`/admin/levels/${level.id}`, { status: 'removed' }, 'Level removed')}>Remove level</button>}
                {user && <button className="btn small danger" onClick={() => window.confirm(`Suspend @${user.username}? They are signed out everywhere and their levels are hidden. You can undo this under Users.`) && act(`/admin/users/${user.id}`, { banned: true }, 'Account suspended')}>Suspend</button>}
                {user && <button className="btn small ghost" onClick={() => window.confirm(`Reset the name, picture, bio and links of @${user.username}?`) && act(`/admin/users/${user.id}`, { resetProfile: true }, 'Name and picture reset')}>Reset name and picture</button>}
                <button className="btn small ghost" onClick={() => act(`/admin/reports/${r.id}`, {}, 'Report closed')}>Close report</button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Admin() {
  // The tab lives in the address, so the report alert and the count in the top bar can open Reports directly.
  const [params, setParams] = useSearchParams();
  const [toast, say] = useToast();
  const tabs: [Tab, string][] = [['overview', 'Overview'], ['analytics', 'Analytics'], ['users', 'Users'], ['levels', 'Levels'], ['news', 'News'], ['reports', 'Reports']];
  const tab = tabs.find(([t]) => t === params.get('tab'))?.[0] ?? 'overview';
  const setTab = (t: Tab) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true });
  return (
    <div className="wrap">
      <div className="page-head"><PixelText text="ADMIN" px={4} color="var(--gold)" /></div>
      <div className="tabs">{tabs.map(([t, label]) => <button key={t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>{label}</button>)}</div>
      {tab === 'overview' && <Overview />}
      {tab === 'analytics' && <Analytics />}
      {tab === 'users' && <Users say={say} />}
      {tab === 'levels' && <LevelsTab say={say} />}
      {tab === 'news' && <News say={say} />}
      {tab === 'reports' && <Reports say={say} />}
      {toast}
    </div>
  );
}
