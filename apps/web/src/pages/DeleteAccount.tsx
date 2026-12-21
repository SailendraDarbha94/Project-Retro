import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, errText } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { PixelText } from '../ui/pixel.tsx';

/** Open to everyone, because app stores ask for a public page that explains how to delete an account. */
export function DeleteAccount() {
  const { user, signOut } = useAuth();
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/me/delete', { body: { password } });
      setDone(true);
      signOut();
    } catch (err) {
      setError(errText(err));
    }
    setBusy(false);
  };

  return (
    <div className="wrap">
      <div className="card narrow stack">
        <PixelText text="DELETE ACCOUNT" px={4} color="var(--gold)" />
        {done ? (
          <div className="notice good" role="status">Your account was deleted. A phone that was signed in to it goes back to a guest profile.</div>
        ) : (
          <>
            <div>
              <p>Deleting a Project Retro account removes, for good and at once: your name, picture and creator page, friends, scores, invites, the list of tips you received, and every level and sprite you made, including published ones.</p>
              <p className="dim small" style={{ margin: 0 }}>Reports you sent about other people are kept without your name. Money already paid to your PayPal account is not affected.</p>
            </div>
            {user === undefined ? <p className="dim">Loading...</p> : user && !user.isGuest ? (
              <form className="stack" onSubmit={submit}>
                <div>Signed in as <b>@{user.username}</b>.</div>
                <label className="field">Your password
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required maxLength={200} />
                </label>
                <label className="check"><input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />I understand this cannot be undone</label>
                {error && <p className="error small" role="alert" style={{ margin: 0 }}>{error}</p>}
                <button className="btn danger" disabled={busy || !sure || !password}>{busy ? 'Deleting...' : 'Delete my account'}</button>
              </form>
            ) : (
              <>
                <Link className="btn" to="/login?next=%2Fdelete-account">Sign in to delete your account</Link>
                <p className="dim small" style={{ margin: 0 }}>In the app: tap your picture at the top right, then Delete my account. That is also the way to delete a guest profile, which has no password.</p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
