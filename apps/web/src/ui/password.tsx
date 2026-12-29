/** Changing the password of the account that is signed in: on the profile page of the studio, and on the account page. */
import { useState, type FormEvent } from 'react';
import { api, errText } from '../api.ts';

/** The server's rule for a password. It drops spaces at either end, so they do not count here either. */
const MIN = 8;

function signedOut(n: number): string {
  if (n === 0) return 'This account was not signed in anywhere else.';
  return `This account was signed out everywhere else: ${n} other ${n === 1 ? 'sign-in' : 'sign-ins'}. Use the new password to sign in there again.`;
}

/** A form of its own: nothing here is saved with whatever is beside it. */
export function ChangePassword({ username }: { username: string }) {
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
