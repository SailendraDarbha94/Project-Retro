import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { api } from '../api.ts';
import { useAuth } from '../auth.tsx';
import { PixelText } from './pixel.tsx';

/** Fired by the admin page after it acts on something, so the count beside the Admin link keeps up. */
export const REPORTS_CHANGED = 'reports-changed';

/** How many reports wait for an admin: asked on every page change, once a minute, and after an admin acts. */
function useOpenReports(isAdmin: boolean, path: string): number {
  const [open, setOpen] = useState(0);
  useEffect(() => {
    if (!isAdmin) return;
    let live = true;
    const load = () => void api<{ open: number }>('/admin/reports/count').then((r) => live && setOpen(r.open), () => {});
    load();
    const timer = setInterval(load, 60_000);
    window.addEventListener(REPORTS_CHANGED, load);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener(REPORTS_CHANGED, load);
    };
  }, [isAdmin, path]);
  return isAdmin ? open : 0;
}

export function Layout() {
  const { user, signOut } = useAuth();
  const loc = useLocation();
  const reports = useOpenReports(!!user?.isAdmin, loc.pathname);
  // The level editor fills the window, so it gets no footer.
  const full = loc.pathname.startsWith('/studio/level/');
  return (
    <>
      <header className="nav">
        <div className="wrap">
          <NavLink to="/" className="logo" aria-label="Project Retro home">
            <PixelText text="PROJECT RETRO" px={2} />
          </NavLink>
          <nav className="links">
            <NavLink to="/levels">Levels</NavLink>
            <NavLink to="/studio" end>Studio</NavLink>
            {user && !user.isGuest && <NavLink to="/studio/sprites">Sprites</NavLink>}
            {user?.isAdmin && (
              <NavLink to={reports ? '/admin?tab=reports' : '/admin'}>
                Admin{reports ? <span className="count" title={`${reports} open ${reports === 1 ? 'report' : 'reports'}`}><span className="sr">, </span>{reports}<span className="sr"> open {reports === 1 ? 'report' : 'reports'}</span></span> : null}
              </NavLink>
            )}
          </nav>
          {user && !user.isGuest ? (
            <div className="who">
              <NavLink to={`/c/${user.username}`} title="Your public profile" className="row" style={{ gap: 8 }}>
                <img className="px" src={`${user.avatarUrl}?v=${user.avatar ? user.avatar.rows.join('').length : 0}`} alt="" />
                <span className="small">{user.displayName}</span>
              </NavLink>
              <button className="btn ghost small" onClick={signOut}>Sign out</button>
            </div>
          ) : (
            <NavLink to="/login" className="btn small">Sign in</NavLink>
          )}
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      {!full && (
        <footer className="foot">
          <div className="wrap spread">
            <span>Project Retro. Original 8-bit party games, played together by room code.</span>
            <span className="row">
              <NavLink to="/levels">Community levels</NavLink>
              <NavLink to="/studio">Creator studio</NavLink>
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
