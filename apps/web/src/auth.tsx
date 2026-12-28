import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { api, getToken, setToken, type Me } from './api.ts';

interface AuthState {
  /** undefined while the saved session is being checked. */
  user: Me | null | undefined;
  signIn(username: string, password: string): Promise<void>;
  register(username: string, password: string, displayName: string, email: string): Promise<void>;
  signOut(): void;
  setUser(u: Me): void;
}

const Ctx = createContext<AuthState>(null!);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null | undefined>(getToken() ? undefined : null);

  useEffect(() => {
    if (!getToken()) return;
    api<{ user: Me }>('/me')
      .then((r) => setUser(r.user))
      .catch(() => {
        setToken('');
        setUser(null);
      });
  }, []);

  const signIn = useCallback(async (username: string, password: string) => {
    const r = await api<{ token: string; user: Me }>('/auth/login', { body: { username, password } });
    setToken(r.token);
    setUser(r.user);
  }, []);

  const register = useCallback(async (username: string, password: string, displayName: string, email: string) => {
    const r = await api<{ token: string; user: Me }>('/auth/register', { body: { username, password, displayName: displayName || undefined, email: email || undefined } });
    setToken(r.token);
    setUser(r.user);
  }, []);

  const signOut = useCallback(() => {
    api('/auth/logout', { method: 'POST' }).catch(() => {});
    setToken('');
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, signIn, register, signOut, setUser }), [user, signIn, register, signOut]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Gate for pages that need an account (and optionally admin rights). */
export function RequireUser({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { user } = useAuth();
  const loc = useLocation();
  if (user === undefined) return <p className="center-note">Loading...</p>;
  if (!user || user.isGuest) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  if (admin && !user.isAdmin) return <p className="center-note">This page is for admins.</p>;
  return <>{children}</>;
}
