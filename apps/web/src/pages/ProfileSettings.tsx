import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BANNERS, LEVEL_ORDERS, MAX_LINKS, SOCIAL_SITES, socialSite, type ProfileLink } from '@retro/engine';
import { api, errText, type LevelCard, type Me, type PixelSprite } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Modal, useLoad, useToast } from '../ui/bits.tsx';
import { PixelEditor, blankSprite } from '../ui/PixelEditor.tsx';
import { RecoveryEmail } from '../ui/email.tsx';
import { PixelText, Sprite } from '../ui/pixel.tsx';
import { Banner } from '../ui/banner.tsx';

interface SupportSite { id: string; name: string; at: string }
/** What is in each site's box: the name this creator has there, or nothing. */
const supportNames = (me: Me): Record<string, string> => Object.fromEntries(me.support.map((s) => [s.site, s.handle]));

const ACCENTS = ['#f2c14e', '#3ec6b8', '#ef6f6c', '#63c74d', '#6fb3ff', '#ff77a8', '#9a5bd9', '#ef8a3c'];

/** The form's rows of links: what is saved, or one empty row to start from. */
const linkRows = (me: Me): ProfileLink[] => (me.links.length ? me.links.map(({ site, handle }) => ({ site, handle })) : [{ site: SOCIAL_SITES[0].id, handle: '' }]);
const HEADING = { textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 } as const;

export function ProfileSettings() {
  const { user, setUser } = useAuth();
  const me = user!;
  const [toast, say] = useToast();
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [accent, setAccent] = useState(me.accent);
  const [links, setLinks] = useState(() => linkRows(me));
  const [banner, setBanner] = useState(me.banner);
  const [levelOrder, setLevelOrder] = useState(me.levelOrder);
  const [pinnedLevel, setPinnedLevel] = useState(me.pinnedLevel);
  const mine = useLoad(() => api<{ levels: LevelCard[] }>('/levels/mine'));
  const published = (mine.data?.levels ?? []).filter((l) => l.status === 'published');
  const [avatar, setAvatar] = useState<PixelSprite | null>(me.avatar);
  const sites = useLoad(() => api<{ sites: SupportSite[] }>('/support/sites'));
  const [support, setSupport] = useState(supportNames(me));
  const [drawing, setDrawing] = useState<PixelSprite | null>(null);
  const [busy, setBusy] = useState(false);

  // A pin on a level that was unpublished or deleted since is let go with the next save. Until the list of
  // levels has arrived the pin is not sent at all, which leaves it as it is.
  const pin = mine.data ? (published.some((l) => l.id === pinnedLevel) ? pinnedLevel : 0) : undefined;

  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ user: Me }>('/me', {
        method: 'PATCH',
        body: {
          displayName, bio, accent, avatar, banner, levelOrder, pinnedLevel: pin,
          links: links.filter((l) => l.handle.trim()),
          // Every site is sent with what is in its box, and an empty box takes that link off. Left out while the list of sites has not arrived.
          support: sites.data?.sites.map((s) => ({ site: s.id, handle: support[s.id] ?? '' })),
        },
      });
      setUser(r.user);
      // The server keeps only the name out of a pasted address, and the rows show what it kept.
      setLinks(linkRows(r.user));
      setPinnedLevel(r.user.pinnedLevel);
      // A whole address pasted into a box comes back as the name in it.
      setSupport(supportNames(r.user));
      say('Profile saved');
    } catch (e) {
      say(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wrap">
      <div className="page-head spread">
        <PixelText text="YOUR PUBLIC PAGE" px={4} color="var(--gold)" />
        <Link className="btn ghost" to={`/c/${me.username}`}>View it</Link>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.4fr) minmax(0, 1fr)', gap: 22, alignItems: 'start' }} className="profile-grid">
        <div className="card stack">
          <label className="field">Display name<input value={displayName} maxLength={24} onChange={(e) => setDisplayName(e.target.value)} /></label>
          <label className="field">About you ({bio.length}/280)<textarea rows={4} value={bio} maxLength={280} onChange={(e) => setBio(e.target.value)} /></label>
          <div>
            <div className="small dim" style={HEADING}>Accent colour</div>
            <div className="row" style={{ gap: 6 }}>
              {ACCENTS.map((c) => <button key={c} type="button" className={`swatch ${accent === c ? 'active' : ''}`} style={{ background: c, width: 30 }} onClick={() => setAccent(c)} aria-label={`Accent ${c}`} />)}
              <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} aria-label="Custom accent colour" />
            </div>
          </div>
          <div>
            <div className="small dim" style={HEADING}>Banner</div>
            <div className="banner-picks">
              {BANNERS.map((b) => (
                <button key={b.id} type="button" className={`banner-pick ${banner === b.id ? 'active' : ''}`} aria-pressed={banner === b.id} onClick={() => setBanner(b.id)}>
                  <Banner kind={b.id} color={accent} height={32} sample />
                  <span>{b.name}</span>
                </button>
              ))}
            </div>
          </div>
          <label className="field">Order of your levels
            <select value={levelOrder} onChange={(e) => setLevelOrder(e.target.value as typeof levelOrder)}>
              {LEVEL_ORDERS.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <label className="field">Pinned level, shown first
            <select value={pin ?? 0} onChange={(e) => setPinnedLevel(Number(e.target.value))} disabled={published.length === 0}>
              <option value={0}>{published.length === 0 ? 'Publish a level to pin one' : 'None'}</option>
              {published.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.gameName})</option>)}
            </select>
          </label>
          <div>
            <div className="small dim" style={HEADING}>Your pages on other sites (up to {MAX_LINKS})</div>
            <div className="stack" style={{ gap: 6 }}>
              {links.map((l, i) => (
                <div className="row" key={i} style={{ gap: 6, flexWrap: 'nowrap' }}>
                  <select style={{ width: '34%' }} value={l.site} aria-label="Site" onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, site: e.target.value } : x)))}>
                    {SOCIAL_SITES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                  <input placeholder={socialSite(l.site)?.example} value={l.handle} maxLength={300} aria-label={`Your name on ${socialSite(l.site)?.name}`} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, handle: e.target.value } : x)))} />
                  <button type="button" className="btn small ghost" onClick={() => setLinks(links.filter((_, j) => j !== i))} aria-label="Remove link">x</button>
                </div>
              ))}
              {links.length < MAX_LINKS && <button type="button" className="btn small ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setLinks([...links, { site: SOCIAL_SITES.find((s) => !links.some((l) => l.site === s.id))?.id ?? SOCIAL_SITES[0].id, handle: '' }])}>Add a link</button>}
            </div>
            <p className="small dim" style={{ margin: '8px 0 0' }}>Pick the site and type your name there. Pasting the address of your profile works too. Only these sites can be linked, and the link always leads to that name on that site.</p>
          </div>
          <div>
            <div className="small dim" style={{ textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Support links</div>
            <p className="small dim" style={{ margin: '0 0 8px' }}>
              Can people give you money on one of these sites? Type your name there, and your public page gets a Support button that opens your page on that site.
              Nothing is paid through Project Retro. Only add a page that is your own.
            </p>
            {sites.error && <p className="error small" role="alert" style={{ margin: 0 }}>{sites.error}</p>}
            <div className="support-form">
              {sites.data?.sites.map((s) => (
                <div className="site" key={s.id}>
                  <span className="small">{s.name}</span>
                  <span className="small dim at">{s.at}</span>
                  <input value={support[s.id] ?? ''} maxLength={200} placeholder="your name there" aria-label={`Your name on ${s.name}`} autoCapitalize="none" autoCorrect="off" spellCheck={false} onChange={(e) => setSupport({ ...support, [s.id]: e.target.value })} />
                </div>
              ))}
            </div>
          </div>
          <button className="btn" onClick={save} disabled={busy}>{busy ? 'Saving...' : 'Save profile'}</button>
        </div>

        <div className="stack" style={{ gap: 22 }}>
          <div className="card stack">
            <div className="small dim" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>Preview</div>
            <div style={{ border: '2px solid #000' }}>
              <div style={{ borderBottom: '2px solid #000' }}><Banner kind={banner} color={accent} height={32} /></div>
              <div className="row" style={{ padding: 14, background: 'var(--deep)' }}>
                <div style={{ border: '2px solid #000', background: 'var(--bg)' }}>
                  {avatar ? <Sprite rows={avatar.rows} palette={avatar.palette} scale={Math.floor(64 / avatar.rows.length)} /> : <img className="px" src={me.avatarUrl} width={64} height={64} alt="" />}
                </div>
                <div>
                  <b style={{ color: accent, fontSize: 17 }}>{displayName || me.username}</b>
                  <div className="small dim">@{me.username}</div>
                </div>
              </div>
            </div>
            <div className="row">
              <button className="btn teal small" onClick={() => setDrawing(avatar ?? blankSprite(16, 16))}>Draw avatar</button>
              {avatar && <button className="btn ghost small" onClick={() => setAvatar(null)}>Use the default</button>}
            </div>
            <p className="small dim" style={{ margin: 0 }}>Your avatar shows next to your name in rooms, on leaderboards and on your page.</p>
          </div>
          <ChangePassword username={me.username} />
          <RecoveryEmail me={me} onChange={setUser} />
        </div>
      </div>
      <p className="small dim" style={{ marginTop: 26 }}>Leaving Project Retro? <Link to="/delete-account">Delete your account</Link></p>

      {drawing && (
        <Modal onClose={() => setDrawing(null)} wide>
          <h3 style={{ marginBottom: 14 }}>Draw your avatar</h3>
          <PixelEditor value={drawing} onChange={setDrawing} />
          <div className="row" style={{ marginTop: 16 }}>
            <button className="btn" onClick={() => { const used = new Set(drawing.rows.join('')); setAvatar({ rows: drawing.rows, palette: Object.fromEntries(Object.entries(drawing.palette).filter(([k]) => used.has(k))) }); setDrawing(null); }}>Use this avatar</button>
            <button className="btn ghost" onClick={() => setDrawing(null)}>Cancel</button>
          </div>
        </Modal>
      )}
      {toast}
    </div>
  );
}

/** The server's rule for a password. It drops spaces at either end, so they do not count here either. */
const MIN = 8;

function signedOut(n: number): string {
  if (n === 0) return 'This account was not signed in anywhere else.';
  return `This account was signed out everywhere else: ${n} other ${n === 1 ? 'sign-in' : 'sign-ins'}. Use the new password to sign in there again.`;
}

/** A form of its own: nothing here is saved with the profile beside it. */
function ChangePassword({ username }: { username: string }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const fresh = next.trim();
  // What still stands in the way, said only once the person has got that far and not while they are typing towards it.
  const hint =
    fresh.length < MIN ? (again ? `The new password needs at least ${MIN} characters.` : '')
    : fresh === current.trim() ? 'The new password must be different from the current one.'
    : again !== next && !next.startsWith(again) ? 'The two new passwords do not match.'
    : '';
  const ready = current.trim().length > 0 && fresh.length >= MIN && fresh !== current.trim() && again === next;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setDone('');
    try {
      const r = await api<{ signedOutElsewhere: number }>('/me/password', { body: { current, next } });
      setCurrent('');
      setNext('');
      setAgain('');
      setDone(`Password changed. ${signedOut(r.signedOutElsewhere)}`);
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="small dim" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>Change password</div>
      <p className="small dim" style={{ margin: 0 }}>Every other phone and browser signed in to this account is signed out, and this browser stays signed in.</p>
      {/* Never shown: it tells a password manager which saved sign-in to update. */}
      <input type="text" name="username" autoComplete="username" value={username} readOnly style={{ display: 'none' }} />
      <label className="field">Current password
        <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required maxLength={200} />
      </label>
      <label className="field">New password
        <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required minLength={MIN} maxLength={200} placeholder={`At least ${MIN} characters`} />
      </label>
      <label className="field">New password again
        <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required maxLength={200} />
      </label>
      {hint && <p className="small dim" style={{ margin: 0 }}>{hint}</p>}
      {error && <p className="error small" role="alert" style={{ margin: 0 }}>{error}</p>}
      {done && <div className="notice good" role="status">{done}</div>}
      <button className="btn" disabled={busy || !ready}>{busy ? 'Changing...' : 'Change password'}</button>
    </form>
  );
}
