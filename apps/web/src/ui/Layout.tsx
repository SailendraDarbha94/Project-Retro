import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth.tsx';
import { PixelText } from './pixel.tsx';

export function Layout() {
  const { user, signOut } = useAuth();
  const loc = useLocation();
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
            {user?.isAdmin && <NavLink to="/admin">Admin</NavLink>}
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
            </span>
          </div>
        </footer>
      )}
    </>
  );
}
