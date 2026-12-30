import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { APP_NAME } from '@retro/engine';
import { api, errText } from '../api.ts';
import { useEmailOn } from '../ui/email.tsx';
import { SupportEmail } from '../ui/legal.tsx';
import { PixelText } from '../ui/pixel.tsx';

/**
 * Open to everyone: where someone who has forgotten their password asks for a link to choose a new one.
 * The app sends people here too. The server answers the same whether or not it sent anything, so this
 * page cannot say "no such account", and does not pretend to know.
 */
export function ForgotPassword() {
  const emailOn = useEmailOn();
  const [login, setLogin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asked, setAsked] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/forgot', { body: { login } });
      setAsked(true);
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };

  return (
    <div className="wrap">
      <div className="card narrow stack">
        <PixelText text="FORGOT PASSWORD" px={4} color="var(--gold)" />
        {emailOn === undefined ? <p className="dim">Loading...</p> : !emailOn ? (
          <div className="notice warn" role="status">This copy of {APP_NAME} cannot send email, so a forgotten password cannot be reset here.</div>
        ) : asked ? (
          <>
            <div className="notice good" role="status">
              If that is an account with a confirmed email address, a link to choose a new password is on its way to that address. The link works once, for one hour.
            </div>
            <p className="dim small" style={{ margin: 0 }}>Nothing after a few minutes? Look in your junk or spam folder, check the spelling, then ask again.</p>
            <button className="btn ghost" type="button" onClick={() => setAsked(false)}>Ask again</button>
          </>
        ) : (
          <form className="stack" onSubmit={submit}>
            <p style={{ margin: 0 }}>Type your username, or the email address on your account. We send a link to that address, and the link lets you choose a new password.</p>
            <label className="field">Username or email address
              <input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={254} />
            </label>
            {error && <p className="error small" role="alert" style={{ margin: 0 }}>{error}</p>}
            <button className="btn block" disabled={busy || !login.trim()}>{busy ? 'One moment...' : 'Send me a link'}</button>
          </form>
        )}
        <div className="notice by-mail">
          <b>No email address on the account?</b>
          <p>
            Then its password cannot be reset: nobody, our moderators included, can see a password or set one for you. You can start a new
            account. To have the old one deleted, write to <SupportEmail /> and tell us its username.
          </p>
        </div>
        <p className="small" style={{ margin: 0 }}><Link to="/login">Back to sign in</Link></p>
      </div>
    </div>
  );
}
