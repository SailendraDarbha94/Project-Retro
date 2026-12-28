import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, errText } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { PixelText } from '../ui/pixel.tsx';
import { useLinkSecret } from '../ui/email.tsx';

/** The server's rule for a password. It drops spaces at either end, so they do not count here either. */
const MIN = 8;

/**
 * Where the link in a reset email leads: /reset-password#<secret>. Open to everyone, since the person
 * here is by definition not signed in. The page first asks the server whose password the link is for,
 * which uses nothing up, and only then shows the form.
 */
export function ResetPassword() {
  const secret = useLinkSecret();
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  /** The username the link is for, '' while asking, or null when the link is no good. */
  const [username, setUsername] = useState<string | null>(secret ? '' : null);
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<number | null>(null);

  useEffect(() => {
    if (!secret) return;
    let live = true;
    api<{ username: string }>('/auth/reset/check', { body: { token: secret } }).then(
      (r) => void (live && setUsername(r.username)),
      () => void (live && setUsername(null)),
    );
    return () => {
      live = false;
    };
  }, [secret]);

  const fresh = next.trim();
  const hint =
    fresh.length < MIN ? (again ? `The new password needs at least ${MIN} characters.` : '')
    : again !== next && !next.startsWith(again) ? 'The two passwords do not match.'
    : '';
  const ready = fresh.length >= MIN && again === next;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api<{ signedOut: number }>('/auth/reset', { body: { token: secret, password: next } });
      setDone(r.signedOut);
      // This browser's own sign-in to that account ended with all the others.
      if (user?.username === username) signOut();
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };

  return (
    <div className="wrap">
      <div className="card narrow stack">
        <PixelText text="NEW PASSWORD" px={4} color="var(--gold)" />
        {done !== null ? (
          <>
            <div className="notice good" role="status">
              The password of <b>@{username}</b> was changed. {done === 0
                ? 'The account was not signed in anywhere.'
                : `The account was signed out everywhere: ${done} ${done === 1 ? 'sign-in' : 'sign-ins'}.`} Sign in with the new password, here and in the app.
            </div>
            <button className="btn block" type="button" onClick={() => nav('/login')}>Sign in</button>
          </>
        ) : username === null ? (
          <>
            <div className="notice bad" role="status">
              {secret ? 'This link has run out or was already used. A reset link works once, for one hour.' : 'This page opens from the link in a reset email, and that link is missing here. Part of it may have been cut off.'}
            </div>
            <Link className="btn block" to="/forgot-password">Ask for a new link</Link>
          </>
        ) : username === '' ? <p className="dim">Checking the link...</p> : (
          <form className="stack" onSubmit={submit}>
            <p style={{ margin: 0 }}>Choose a new password for <b>@{username}</b>. Every phone and browser signed in to the account is then signed out.</p>
            {/* Never shown: it tells a password manager which saved sign-in to update. */}
            <input type="text" name="username" autoComplete="username" value={username} readOnly style={{ display: 'none' }} />
            <label className="field">New password
              <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required minLength={MIN} maxLength={200} placeholder={`At least ${MIN} characters`} />
            </label>
            <label className="field">New password again
              <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" required maxLength={200} />
            </label>
            {hint && <p className="small dim" style={{ margin: 0 }}>{hint}</p>}
            {error && <p className="error small" role="alert" style={{ margin: 0 }}>{error}</p>}
            <button className="btn block" disabled={busy || !ready}>{busy ? 'Changing...' : 'Change password'}</button>
          </form>
        )}
      </div>
    </div>
  );
}
