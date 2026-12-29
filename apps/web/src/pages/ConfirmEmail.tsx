import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { useCreatorsOpen } from '../site.tsx';
import { useLinkSecret } from '../ui/email.tsx';
import { PixelText } from '../ui/pixel.tsx';

/**
 * Where the link in a confirmation email leads: /confirm-email#<secret>. Open to everyone, because the
 * email is often opened on another device than the one that is signed in. Opening the page is the
 * confirmation; opening it a second time says the same again.
 */
export function ConfirmEmail() {
  const secret = useLinkSecret();
  const { user, setUser } = useAuth();
  // Where the profile with the address is: in the studio, or on the account page where the creator side is switched off.
  const creators = useCreatorsOpen();
  /** What the server confirmed, undefined while asking, or null when the link is no good. */
  const [confirmed, setConfirmed] = useState<{ username: string; email: string } | null | undefined>(secret ? undefined : null);

  useEffect(() => {
    if (!secret) return;
    let live = true;
    api<{ username: string; email: string }>('/auth/email/confirm', { body: { token: secret } }).then(
      (r) => void (live && setConfirmed(r)),
      () => void (live && setConfirmed(null)),
    );
    return () => {
      live = false;
    };
  }, [secret]);

  // A browser that is signed in to that account shows the address as confirmed at once.
  useEffect(() => {
    if (confirmed && user && user.username === confirmed.username && user.email === confirmed.email && !user.emailConfirmed) setUser({ ...user, emailConfirmed: true });
  }, [confirmed, user, setUser]);

  return (
    <div className="wrap">
      <div className="card narrow stack">
        <PixelText text="EMAIL ADDRESS" px={4} color="var(--gold)" />
        {confirmed === undefined ? <p className="dim">Checking the link...</p> : confirmed ? (
          <>
            <div className="notice good" role="status">
              <b>{confirmed.email}</b> is confirmed for the account <b>@{confirmed.username}</b>. If its password is ever forgotten, a link to choose a new one can be sent to this address.
            </div>
            <p className="dim small" style={{ margin: 0 }}>You can close this page. In the app, the profile shows the address as confirmed the next time it is opened.</p>
          </>
        ) : (
          <>
            <div className="notice bad" role="status">
              {secret ? 'This link has run out, or the account has another address by now. A confirmation link works for 24 hours.' : 'This page opens from the link in a confirmation email, and that link is missing here. Part of it may have been cut off.'}
            </div>
            <p className="dim small" style={{ margin: 0 }}>
              To get a new one, sign in and open your {creators ? 'profile: here under Studio, Edit profile' : 'account: here, with the button below'}, or in the app behind your picture at the top right, under Recovery email.
            </p>
            {creators !== undefined && <Link className="btn ghost" to={creators ? '/studio/profile' : '/account'}>{creators ? 'Open my profile' : 'Open my account'}</Link>}
          </>
        )}
      </div>
    </div>
  );
}
