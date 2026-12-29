import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { APP_NAME } from '@retro/engine';
import { api, errText } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { useCreatorWork } from '../site.tsx';
import { SupportEmail } from '../ui/legal.tsx';
import { PixelText } from '../ui/pixel.tsx';

/**
 * Open to everyone, because app stores ask for a public page where an account can be deleted without
 * going back to the app. An account signs in and deletes itself here. A guest profile has no password to
 * sign in with, so the page also gives the address to write to, and an admin then deletes it under Admin, Users.
 */
export function DeleteAccount() {
  const { user, signOut } = useAuth();
  // What an account can have beyond its name and scores: levels, sprites and a page, where the creator side is open or left some behind.
  const work = useCreatorWork();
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
              <p>
                Deleting a {APP_NAME} account removes, for good and at once:{' '}
                {work === 'made' || work === 'kept'
                  ? 'your name, picture and creator page, friends, scores, invites, and every level and sprite you made, including published ones.'
                  : 'your name, friends, scores and invites.'}
              </p>
              <p className="dim small" style={{ margin: 0 }}>Reports you sent about other people are kept without your name.</p>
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
                <p className="dim small" style={{ margin: 0 }}>In the app: tap your picture at the top right, then Delete my account. For a guest profile the button reads Delete this profile.</p>
              </>
            )}
            <div className="notice by-mail">
              <b>A guest profile, or you cannot sign in?</b>
              <p>
                A guest profile has no password, so you cannot sign in to it here. Write to <SupportEmail /> and we will delete it for you. Tell us
                its name: the one that starts with @ under your picture in the app, for example @player_123456.
              </p>
              <p>The same address is for an account whose password you have lost and cannot <Link to="/forgot-password">reset</Link>, because it has no confirmed email address.</p>
              <p className="dim small">We write back when it is done. We may ask a question first, to be sure the profile is yours.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
