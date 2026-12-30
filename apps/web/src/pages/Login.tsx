import { useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { MIN_AGE } from '@retro/engine';
import { errText } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { useCreatorsOpen } from '../site.tsx';
import { useEmailOn } from '../ui/email.tsx';
import { PixelText } from '../ui/pixel.tsx';

export function Login() {
  const { user, signIn, register } = useAuth();
  const [params] = useSearchParams();
  const [mode, setMode] = useState<'in' | 'new'>('in');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [display, setDisplay] = useState('');
  const [email, setEmail] = useState('');
  // An address is only asked for, and a forgotten password only offered a way back, where the server can send email.
  const emailOn = useEmailOn();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // With the creator side switched off there is no studio to sign in to and no account to be made here:
  // accounts come from the app. Signing in is still there for the account page, for deleting an account
  // and for the admins.
  const creators = useCreatorsOpen();

  if (creators === undefined) return <p className="center-note">Loading...</p>;
  if (user && !user.isGuest) return <Navigate to={params.get('next') || (creators ? '/studio' : user.isAdmin ? '/admin' : '/account')} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'in') await signIn(username.trim(), password);
      else await register(username.trim(), password, display.trim(), emailOn ? email.trim() : '');
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wrap">
      <div className="card narrow">
        <PixelText text={mode === 'in' ? 'SIGN IN' : 'NEW ACCOUNT'} px={4} color="var(--gold)" />
        <p className="dim small" style={{ margin: '12px 0 16px' }}>
          {creators
            ? 'One account works in the app and here in the creator studio.'
            : 'Sign in with the username and password you saved in the app. Here you can change your password, set the email address for a forgotten one, or delete your account.'}
        </p>
        {creators && (
          <div className="tabs">
            <button className={mode === 'in' ? 'active' : ''} onClick={() => setMode('in')} type="button">Sign in</button>
            <button className={mode === 'new' ? 'active' : ''} onClick={() => setMode('new')} type="button">Create account</button>
          </div>
        )}
        <form className="stack" onSubmit={submit}>
          <label className="field">Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required minLength={3} maxLength={20} pattern="[A-Za-z0-9_]+" title="Letters, numbers and underscores" />
          </label>
          {mode === 'new' && (
            <label className="field">Display name (optional)
              <input value={display} onChange={(e) => setDisplay(e.target.value)} maxLength={24} />
            </label>
          )}
          <label className="field">Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} required minLength={mode === 'new' ? 8 : 1} />
          </label>
          {mode === 'new' && emailOn && (
            <>
              <label className="field">Email address (optional)
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254} aria-describedby="email-why" />
              </label>
              {/* Beside the label and not inside it, so that a screen reader reads the field's name first and this after. */}
              <p id="email-why" className="dim small" style={{ margin: '-6px 0 0' }}>Only for sending you a link if you forget your password. Nobody else sees it. We send one email first, to confirm it is yours.</p>
            </>
          )}
          {error && <p className="error small" role="alert">{error}</p>}
          <button className="btn block" disabled={busy}>{busy ? 'One moment...' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
          {mode === 'in' && emailOn && <p className="small" style={{ margin: 0 }}><Link to="/forgot-password">Forgot your password?</Link></p>}
          {!creators && <p className="dim small" style={{ margin: 0 }}>No account yet? Accounts are made in the app: tap your picture at the top right, then Save my account.</p>}
          {mode === 'new' && (
            // Each opens in its own tab, so what was typed into the form is still there afterwards.
            <p className="dim small" style={{ margin: 0 }}>
              By creating an account you confirm that you are {MIN_AGE} or older and agree to the <Link to="/terms" target="_blank">terms</Link> and the <Link to="/privacy" target="_blank">privacy policy</Link>.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
