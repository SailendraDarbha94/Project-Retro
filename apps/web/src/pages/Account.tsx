import { Link, Navigate } from 'react-router-dom';
import { APP_NAME } from '@retro/engine';
import { useAuth } from '../auth.tsx';
import { useCreatorsOpen } from '../site.tsx';
import { RecoveryEmail } from '../ui/email.tsx';
import { ChangePassword } from '../ui/password.tsx';
import { PixelText } from '../ui/pixel.tsx';

/**
 * What an account can do on the website while the creator side is switched off: change its password, set
 * the email address for a forgotten one, and find the way to deleting it. Where the creator side is on,
 * the same forms are on the profile page of the studio, and this address leads there.
 */
export function Account() {
  const { user, setUser } = useAuth();
  const open = useCreatorsOpen();
  const me = user!;
  if (open === undefined) return <p className="center-note">Loading...</p>;
  if (open) return <Navigate to="/studio/profile" replace />;
  return (
    <div className="wrap">
      <div className="page-head">
        <PixelText text="YOUR ACCOUNT" px={4} color="var(--gold)" />
      </div>
      <div className="profile-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: 22, alignItems: 'start' }}>
        <div className="stack" style={{ gap: 22 }}>
          <div className="card stack">
            <div className="row">
              <img className="px" src={me.avatarUrl} width={64} height={64} alt="" style={{ border: '2px solid #000' }} />
              <div>
                <b style={{ color: me.accent, fontSize: 17 }}>{me.displayName}</b>
                <div className="small dim">@{me.username}</div>
              </div>
            </div>
            <p className="small dim" style={{ margin: 0 }}>This is the account you saved in the app. Your name and colour are changed there: tap your picture at the top right.</p>
          </div>
          <RecoveryEmail me={me} onChange={setUser} />
        </div>
        <ChangePassword username={me.username} />
      </div>
      <p className="small dim" style={{ marginTop: 26 }}>Leaving {APP_NAME}? <Link to="/delete-account">Delete your account</Link></p>
    </div>
  );
}
