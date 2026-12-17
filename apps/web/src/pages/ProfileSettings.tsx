import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errText, type Me, type PixelSprite } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { Modal, useToast } from '../ui/bits.tsx';
import { PixelEditor, blankSprite } from '../ui/PixelEditor.tsx';
import { PixelText, Sprite } from '../ui/pixel.tsx';

const ACCENTS = ['#f2c14e', '#3ec6b8', '#ef6f6c', '#63c74d', '#6fb3ff', '#ff77a8', '#9a5bd9', '#ef8a3c'];

export function ProfileSettings() {
  const { user, setUser } = useAuth();
  const me = user!;
  const [toast, say] = useToast();
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [accent, setAccent] = useState(me.accent);
  const [links, setLinks] = useState(me.links.length ? me.links : [{ label: '', url: '' }]);
  const [avatar, setAvatar] = useState<PixelSprite | null>(me.avatar);
  const [paypalEmail, setPaypalEmail] = useState(me.paypalEmail);
  const [drawing, setDrawing] = useState<PixelSprite | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ user: Me }>('/me', {
        method: 'PATCH',
        body: { displayName, bio, accent, avatar, paypalEmail, links: links.filter((l) => l.label.trim() && l.url.trim()) },
      });
      setUser(r.user);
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
            <div className="small dim" style={{ textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Accent colour</div>
            <div className="row" style={{ gap: 6 }}>
              {ACCENTS.map((c) => <button key={c} type="button" className={`swatch ${accent === c ? 'active' : ''}`} style={{ background: c, width: 30 }} onClick={() => setAccent(c)} aria-label={`Accent ${c}`} />)}
              <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} aria-label="Custom accent colour" />
            </div>
          </div>
          <div>
            <div className="small dim" style={{ textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>Links (up to six)</div>
            <div className="stack" style={{ gap: 6 }}>
              {links.map((l, i) => (
                <div className="row" key={i} style={{ gap: 6, flexWrap: 'nowrap' }}>
                  <input style={{ width: '34%' }} placeholder="Label" value={l.label} maxLength={30} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                  <input placeholder="https://" value={l.url} maxLength={200} onChange={(e) => setLinks(links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} />
                  <button type="button" className="btn small ghost" onClick={() => setLinks(links.filter((_, j) => j !== i))} aria-label="Remove link">x</button>
                </div>
              ))}
              {links.length < 6 && <button type="button" className="btn small ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setLinks([...links, { label: '', url: '' }])}>Add a link</button>}
            </div>
          </div>
          <label className="field">PayPal email for tips (never shown publicly)
            <input type="email" value={paypalEmail} maxLength={120} placeholder="Leave empty to keep tips off" onChange={(e) => setPaypalEmail(e.target.value)} />
          </label>
          <button className="btn" onClick={save} disabled={busy}>{busy ? 'Saving...' : 'Save profile'}</button>
        </div>

        <div className="card stack">
          <div className="small dim" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>Preview</div>
          <div style={{ border: '2px solid #000' }}>
            <div style={{ height: 10, background: accent, borderBottom: '2px solid #000' }} />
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
