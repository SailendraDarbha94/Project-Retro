import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { APP_NAME } from '@retro/engine';
import { api } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { useCreatorsOpen } from '../site.tsx';
import { Wordmark } from './pixel.tsx';

/** Fired by the admin page after it acts on something, so the count beside the Admin link keeps up. */
export const REPORTS_CHANGED = 'reports-changed';

/** What waits for an admin, open reports and levels to approve: asked on every page change, once a minute, and after an admin acts. */
function useAdminWork(isAdmin: boolean, path: string): { reports: number; waiting: number } {
  const [work, setWork] = useState({ reports: 0, waiting: 0 });
  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    const load = () => void api<{ open: number; waiting: number }>('/admin/reports/count').then((r) => live && setWork({ reports: r.open, waiting: r.waiting }), () => {});
    load();
    const timer = setInterval(load, 60_000);
    window.addEventListener(REPORTS_CHANGED, load);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener(REPORTS_CHANGED, load);
    };
  }, [isAdmin, path]);
  return isAdmin ? work : { reports: 0, waiting: 0 };
}

export function Layout() {
  const { user, signOut } = useAuth();
  const loc = useLocation();
  // With the creator side switched off, the website promotes the app: nothing here leads to the studio, the
  // levels or a creator's page, and nothing asks a visitor to sign in. Until the server has said which it is,
  // the bar shows only what is there either way.
  const creators = useCreatorsOpen();
  const signedIn = !!user && !user.isGuest;
  const { reports, waiting } = useAdminWork(!!user?.isAdmin, loc.pathname);
  // Said in full for a screen reader and when the pointer rests on the number.
  const work = [reports ? `${reports} open ${reports === 1 ? 'report' : 'reports'}` : '', waiting ? `${waiting} ${waiting === 1 ? 'level' : 'levels'} waiting for approval` : ''].filter(Boolean).join(', ');
  // The level editor fills the window, so it gets no footer.
  const full = loc.pathname.startsWith('/studio/level/');
  return (
    <>
      <header className="nav">
        <div className="wrap">
          <NavLink to="/" className="logo" aria-label={`${APP_NAME} home`}>
            <Wordmark px={2} />
          </NavLink>
          <nav className="links">
            {creators && <NavLink to="/levels">Levels</NavLink>}
            {creators && <NavLink to="/studio" end>Studio</NavLink>}
            {creators && signedIn && <NavLink to="/studio/sprites">Sprites</NavLink>}
            {/* Places on the front page. On a narrow screen they give way to the button beside them. */}
            {creators === false && <Link className="jump" to="/#games">Games</Link>}
            {creators === false && <Link className="jump" to="/#how">How it works</Link>}
            {user?.isAdmin && (
              <NavLink to={reports ? '/admin?tab=reports' : waiting ? '/admin?tab=levels&show=waiting' : '/admin'}>
                Admin{work ? <span className="count" title={work}><span aria-hidden="true">{reports + waiting}</span><span className="sr">, {work}</span></span> : null}
              </NavLink>
            )}
          </nav>
          {signedIn ? (
            <div className="who">
              <NavLink to={creators ? `/c/${user.username}` : '/account'} title={creators ? 'Your public profile' : 'Your account'} className="row" style={{ gap: 8 }}>
                <img className="px" src={`${user.avatarUrl}?v=${user.avatar ? user.avatar.rows.join('').length : 0}`} alt="" />
                <span className="small">{user.displayName}</span>
              </NavLink>
              <button className="btn ghost small" onClick={signOut}>Sign out</button>
            </div>
          ) : creators ? (
            <NavLink to="/login" className="btn small">Sign in</NavLink>
          ) : creators === false ? (
            <Link to="/#get" className="btn small">Get the app</Link>
          ) : null}
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      {!full && (
        <footer className="foot">
          <div className="wrap spread">
            <span>{APP_NAME}. Original 8-bit party games, played together by room code.</span>
            <span className="row">
              {creators && <NavLink to="/levels">Community levels</NavLink>}
              {creators && <NavLink to="/studio">Creator studio</NavLink>}
              <NavLink to="/delete-account">Delete account</NavLink>
              <NavLink to="/privacy">Privacy</NavLink>
              <NavLink to="/terms">Terms</NavLink>
              <NavLink to="/contact">Contact</NavLink>
            </span>
          </div>
        </footer>
      )}
    </>
  );
}
