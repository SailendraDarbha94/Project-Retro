import { useState, type FormEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, errText, type LevelCard, type User } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { LevelCardView, Modal, useLoad, useToast } from '../ui/bits.tsx';
import { Banner } from '../ui/banner.tsx';

interface Page { user: User; blocked: boolean; levels: LevelCard[]; assets: { id: number; name: string; imageUrl: string }[]; stats: { levels: number; plays: number; likes: number } }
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

const REASONS = ['Offensive name or picture', 'Bullying or threats', 'Copied from someone', 'Something else'];

function ReportModal({ person, onClose, onSent }: { person: User; onClose(): void; onSent(): void }) {
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/users/${person.id}/report`, { body: { reason: details.trim() ? `${reason}: ${details.trim()}` : reason } });
      onSent();
    } catch (err) {
      setError(errText(err));
      setBusy(false);
    }
  };
  return (
    <Modal onClose={onClose}>
      <h3 style={{ marginBottom: 14 }}>Report {person.displayName}</h3>
      <form className="stack" onSubmit={submit}>
        <label className="field">What is wrong?
          <select value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
        </label>
        <label className="field">What happened? (optional)<textarea rows={3} value={details} maxLength={240} onChange={(e) => setDetails(e.target.value)} /></label>
        {error && <p className="error small" role="alert" style={{ margin: 0 }}>{error}</p>}
        <div className="row"><button className="btn" disabled={busy}>Send report</button><button type="button" className="btn ghost" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  );
}

export function Creator() {
  const { username } = useParams();
  const [params] = useSearchParams();
  const { user: me } = useAuth();
  const page = useLoad(() => api<Page>(`/users/${encodeURIComponent(username ?? '')}`), [username]);
  const [tipping, setTipping] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [toast, say] = useToast();

  if (page.error) return <p className="center-note">{page.error}</p>;
  if (!page.data) return <p className="center-note">Loading...</p>;
  const { user, blocked, levels, assets, stats } = page.data;
  const own = me?.id === user.id;
  const signedIn = !!me && !me.isGuest;

  const setBlocked = async (on: boolean) => {
    if (on && !window.confirm(`Block ${user.displayName}? You will not hear each other in rooms, they cannot find you, invite you or tip you, and their levels and scores are hidden from you. If you are friends, that ends. They are not told.`)) return;
    try {
      if (on) await api('/blocks', { body: { userId: user.id } });
      else await api(`/blocks/${user.id}`, { method: 'DELETE' });
      say(on ? 'Blocked' : 'Unblocked');
      page.reload();
    } catch (e) {
      say(errText(e));
    }
  };

  return (
    <>
      <Banner kind={user.banner} color={user.accent} />
      <div className="wrap">
        <div className="profile-head">
          <img className="avatar" src={user.avatarUrl} alt="" />
          <div className="grow">
            <h1 style={{ color: user.accent, fontSize: 30 }}>{user.displayName}</h1>
            <div className="dim small">@{user.username}{user.isCreator ? ' · creator' : ''} · joined {new Date(user.joinedAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</div>
            {user.bio && <p style={{ margin: '10px 0 0', maxWidth: '60ch' }}>{user.bio}</p>}
            {/* Only the creator's own pages on the listed sites. Ways to pay a creator belong with Send a tip, in the column beside this one. */}
            {user.links.length > 0 && (
              <ul className="social-links" aria-label={`${user.displayName} on other sites`}>
                {user.links.map((l) => <li key={l.url}><a href={l.url} target="_blank" rel="noreferrer noopener nofollow"><b>{l.name}</b> {l.text}</a></li>)}
              </ul>
            )}
          </div>
          <div className="stack" style={{ alignItems: 'flex-end' }}>
            {own ? <Link className="btn ghost" to="/studio/profile">Edit profile</Link>
              : user.tipsEnabled && <button className="btn" onClick={() => setTipping(true)}>Send a tip</button>}
            {signedIn && !own && (
              <div className="row" style={{ gap: 8 }}>
                <button className="btn small ghost" onClick={() => setReporting(true)}>Report</button>
                <button className="btn small ghost" onClick={() => setBlocked(!blocked)}>{blocked ? 'Unblock' : 'Block'}</button>
              </div>
            )}
          </div>
        </div>
        {blocked && <div className="notice" style={{ marginBottom: 18 }}>You have blocked {user.displayName}.</div>}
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
      {reporting && <ReportModal person={user} onClose={() => setReporting(false)} onSent={() => { setReporting(false); say('Thanks. A moderator will take a look.'); }} />}
      {toast}
    </>
  );
}
