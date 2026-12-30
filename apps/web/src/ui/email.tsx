/** What the website's pages share about an account's email address and the links sent to it. */
import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { APP_NAME } from '@retro/engine';
import { api, errText, type Me } from '../api.ts';
import { useEmailOn } from '../site.tsx';

export { useEmailOn };

/**
 * Said wherever someone waits for one of our emails. A mailbox that has never had mail from this
 * domain often files the first one under junk, and the email is then taken for not sent.
 */
export const JUNK_HINT = 'Not in your inbox? Look in your junk or spam folder.';

/**
 * The secret of a link from an email, which follows the # in the page's address. A browser keeps that
 * part to itself, so the secret reaches no server on the way here. It is read once and then taken out of
 * the address bar, so that it does not stay in the browser's history or get copied along with the address.
 */
export function useLinkSecret(): string {
  const [secret] = useState(() => window.location.hash.slice(1));
  const nav = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    if (window.location.hash) nav(pathname, { replace: true });
  }, [nav, pathname]);
  return secret;
}

/**
 * The address a reset link goes to when the password is forgotten. A form of its own, with the password
 * asked again: whoever sets this address can get into the account, so a browser left open is not enough.
 */
export function RecoveryEmail({ me, onChange }: { me: Me; onChange(u: Me): void }) {
  const emailOn = useEmailOn();
  const [email, setEmail] = useState(me.email);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  const typed = email.trim();
  const save = async (next: string, said: (u: Me) => string) => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      const r = await api<{ user: Me }>('/me/email', { body: { email: next, password } });
      onChange(r.user);
      setEmail(r.user.email);
      setPassword('');
      setDone(said(r.user));
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void save(typed, (u) => (u.emailConfirmed ? 'Nothing changed: that address is already confirmed.' : `We sent an email to ${u.email}. Open the link in it to confirm the address. The link works for 24 hours. ${JUNK_HINT}`));
  };
  const sendAgain = async () => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      await api('/me/email/confirmation', { method: 'POST' });
      setDone(`We sent the email to ${me.email} again.`);
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <div className="small dim" style={{ textTransform: 'uppercase', letterSpacing: '0.06em' }}>Email for a forgotten password</div>
      {!me.email ? (
        <p className="small dim" style={{ margin: 0 }}>This account has no email address, so a forgotten password cannot be reset. Add one and a link to choose a new password can be sent to it.</p>
      ) : me.emailConfirmed ? (
        <div className="notice good"><b>{me.email}</b> is confirmed. If you forget your password, a reset link can be sent to it.</div>
      ) : (
        <div className="notice warn">
          <b>{me.email}</b> is waiting to be confirmed. Open the link in the email we sent to it. Until then no reset link is sent there. {JUNK_HINT}
          {emailOn && <div style={{ marginTop: 8 }}><button type="button" className="btn small ghost" onClick={sendAgain} disabled={busy}>Send the email again</button></div>}
        </div>
      )}
      {emailOn === false && <div className="notice">This copy of {APP_NAME} cannot send email, so an address cannot be added{me.email ? ' or changed. It can be removed' : ''}.</div>}
      {(emailOn || me.email) && (
        <>
          {emailOn && (
            <label className="field">Email address
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254} />
            </label>
          )}
          <label className="field">Your password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" maxLength={200} />
          </label>
          {error && <p className="error small" role="alert" style={{ margin: 0 }}>{error}</p>}
          {done && <div className="notice good" role="status">{done}</div>}
          <div className="row">
            {emailOn && <button className="btn" disabled={busy || !password || !typed || (typed.toLowerCase() === me.email && me.emailConfirmed)}>{busy ? 'Saving...' : me.email ? 'Change address' : 'Add address'}</button>}
            {me.email && <button type="button" className="btn ghost" disabled={busy || !password} onClick={() => void save('', () => 'The address was removed.')}>Remove address</button>}
          </div>
          <p className="small dim" style={{ margin: 0 }}>Only you see this address, and it is used for nothing but emails about your password and this address.</p>
        </>
      )}
    </form>
  );
}
