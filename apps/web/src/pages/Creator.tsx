import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, errText, type LevelCard, type User } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { LevelCardView, Modal, useLoad } from '../ui/bits.tsx';

interface Page { user: User; levels: LevelCard[]; assets: { id: number; name: string; imageUrl: string }[]; stats: { levels: number; plays: number; likes: number } }
interface TipConfig { enabled: boolean; currency: string; sandbox: boolean; minCents: number; maxCents: number; presets: number[] }

function TipModal({ creator, onClose }: { creator: User; onClose(): void }) {
  const cfg = useLoad(() => api<TipConfig>('/tips/config'));
  const [amount, setAmount] = useState(500);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const r = await api<{ approveUrl: string }>('/tips', { body: { creator: creator.username, amountCents: amount, note } });
      // PayPal takes over from here; the supporter approves the payment on PayPal's own page.
      window.location.href = r.approveUrl;
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  const c = cfg.data;
  return (
    <Modal onClose={onClose}>
      <h3 style={{ marginBottom: 6 }}>Tip {creator.displayName}</h3>
      <p className="small dim">The tip goes straight to {creator.displayName}'s PayPal account. You confirm the amount on PayPal before anything is charged.</p>
      {c && (
        <div className="stack">
          <div className="row">
            {c.presets.map((p) => <button key={p} className={`btn small ${amount === p ? 'on' : 'ghost'}`} onClick={() => setAmount(p)}>{(p / 100).toFixed(0)} {c.currency}</button>)}
            <label className="row small dim" style={{ gap: 6 }}>Other
              <input type="number" style={{ width: 90 }} min={c.minCents / 100} max={c.maxCents / 100} step="1" value={amount / 100} onChange={(e) => setAmount(Math.round(Number(e.target.value) * 100))} />
            </label>
          </div>
          <label className="field">Add a note (optional)<input value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} /></label>
          {c.sandbox && <div className="notice warn">PayPal is in sandbox mode on this server: no real money moves.</div>}
          {error && <p className="error small" role="alert">{error}</p>}
          <div className="row">
            <button className="btn" onClick={send} disabled={busy || amount < c.minCents || amount > c.maxCents}>{busy ? 'Opening PayPal...' : `Continue to PayPal (${(amount / 100).toFixed(2)} ${c.currency})`}</button>
            <button className="btn ghost" onClick={onClose}>Cancel</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function Creator() {
  const { username } = useParams();
  const [params] = useSearchParams();
  const { user: me } = useAuth();
  const page = useLoad(() => api<Page>(`/users/${encodeURIComponent(username ?? '')}`), [username]);
  const [tipping, setTipping] = useState(false);

  if (page.error) return <p className="center-note">{page.error}</p>;
  if (!page.data) return <p className="center-note">Loading...</p>;
  const { user, levels, assets, stats } = page.data;
  const own = me?.id === user.id;

  return (
    <>
      <div className="profile-band" style={{ background: user.accent }} />
      <div className="wrap">
        <div className="profile-head">
          <img className="avatar" src={user.avatarUrl} alt="" />
          <div className="grow">
            <h1 style={{ color: user.accent, fontSize: 30 }}>{user.displayName}</h1>
            <div className="dim small">@{user.username}{user.isCreator ? ' · creator' : ''} · joined {new Date(user.joinedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div>
            {user.bio && <p style={{ margin: '10px 0 0', maxWidth: '60ch' }}>{user.bio}</p>}
            {user.links.length > 0 && <div className="row" style={{ marginTop: 10 }}>{user.links.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer noopener nofollow" className="tag">{l.label}</a>)}</div>}
          </div>
          <div className="stack" style={{ alignItems: 'flex-end' }}>
            {own ? <Link className="btn ghost" to="/studio/profile">Edit profile</Link>
              : user.tipsEnabled && <button className="btn" onClick={() => setTipping(true)}>Send a tip</button>}
          </div>
        </div>
        {params.get('tip') === 'cancelled' && <div className="notice" style={{ marginBottom: 18 }}>The tip was cancelled. Nothing was charged.</div>}

        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', marginBottom: 30 }}>
          <div className="card stat"><div className="n" style={{ color: user.accent }}>{stats.levels}</div><div className="l">Levels</div></div>
          <div className="card stat"><div className="n" style={{ color: user.accent }}>{stats.plays}</div><div className="l">Plays</div></div>
          <div className="card stat"><div className="n" style={{ color: user.accent }}>{stats.likes}</div><div className="l">Likes</div></div>
        </div>

        <h2 style={{ marginBottom: 14 }}>Levels</h2>
        {levels.length === 0 && <p className="dim">No published levels yet.</p>}
        <div className="grid">{levels.map((l) => <LevelCardView key={l.id} level={l} />)}</div>

        {assets.length > 0 && (
          <>
            <h2 style={{ margin: '36px 0 14px' }}>Sprites</h2>
            <div className="grid tight">
              {assets.map((a) => <div key={a.id} className="card asset-card"><div className="pic"><img src={a.imageUrl} alt={a.name} loading="lazy" /></div><div className="small">{a.name}</div></div>)}
            </div>
          </>
        )}
      </div>
      {tipping && <TipModal creator={user} onClose={() => setTipping(false)} />}
    </>
  );
}
