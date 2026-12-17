import * as Haptics from 'expo-haptics';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { ApiError, api, errText, loadToken, saveToken, type Friend, type Invite, type Me } from './api';

interface Session {
  user: Me | null;
  /** Set when the app could not reach the server or create a profile. */
  error: string | null;
  retry(): void;
  /** Sign in to an existing account. The guest profile on this phone is left behind. */
  signIn(username: string, password: string): Promise<void>;
  /** Give the current guest profile a username and password, keeping friends and scores. */
  claim(username: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  update(patch: { displayName?: string; accent?: string }): Promise<void>;
}

const Ctx = createContext<Session | null>(null);

async function newGuest(): Promise<Me> {
  await saveToken(null);
  const g = await api<{ token: string; user: Me }>('/auth/guest', { body: {} });
  await saveToken(g.token);
  return g.user;
}

/** The player's profile: the saved session if the server still knows it, otherwise a fresh guest. */
async function resolveSession(): Promise<Me> {
  if (await loadToken()) {
    try {
      return (await api<{ user: Me }>('/me')).user;
    } catch (e) {
      // A token the server no longer knows: start again as a guest. Anything else is a real failure.
      if (!(e instanceof ApiError) || e.status !== 401) throw e;
    }
  }
  return newGuest();
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    resolveSession().then(
      (u) => {
        if (!stale) setUser(u);
      },
      (e) => {
        if (!stale) setError(errText(e));
      },
    );
    return () => {
      stale = true;
    };
  }, [attempt]);

  const value: Session = {
    user,
    error,
    retry: () => {
      setError(null);
      setAttempt((n) => n + 1);
    },
    async signIn(username, password) {
      const r = await api<{ token: string; user: Me }>('/auth/login', { body: { username, password } });
      await saveToken(r.token);
      setUser(r.user);
    },
    async claim(username, password) {
      setUser((await api<{ user: Me }>('/auth/claim', { body: { username, password } })).user);
    },
    async signOut() {
      await api('/auth/logout', { body: {} }).catch(() => undefined);
      setUser(null);
      try {
        setUser(await newGuest());
      } catch (e) {
        setError(errText(e));
      }
    },
    async update(patch) {
      setUser((await api<{ user: Me }>('/me', { method: 'PATCH', body: patch })).user);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

// ---------------------------------------------------------------- friends and invites, shared by Home, Social and the tab badges

interface Inbox {
  friends: Friend[];
  incoming: Friend[];
  outgoing: Friend[];
  invites: Invite[];
  loaded: boolean;
  refresh(): Promise<void>;
}

type InboxData = Omit<Inbox, 'refresh'>;
const EMPTY: InboxData = { friends: [], incoming: [], outgoing: [], invites: [], loaded: false };

const InboxCtx = createContext<Inbox | null>(null);

async function fetchInbox(): Promise<InboxData> {
  const [f, i] = await Promise.all([
    api<{ friends: Friend[]; incoming: Friend[]; outgoing: Friend[] }>('/friends'),
    api<{ invites: Invite[] }>('/invites'),
  ]);
  return { ...f, invites: i.invites, loaded: true };
}
const POLL_MS = 8000;

export function InboxProvider({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const userId = user?.id;
  // What was last fetched, and for whom: after a change of account the old lists simply stop applying.
  const [fetched, setFetched] = useState<{ userId: string; data: InboxData } | null>(null);
  const state = fetched && fetched.userId === userId ? fetched.data : EMPTY;

  const seen = useRef<Set<number> | null>(null);

  const refresh = useCallback((): Promise<void> => {
    if (!userId) return Promise.resolve();
    return fetchInbox().then(
      (data) => {
        // A new invite is worth a nudge (but not the ones already waiting when the app opened).
        const known = seen.current;
        if (known && data.invites.some((x) => !known.has(x.id))) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
        }
        seen.current = new Set(data.invites.map((x) => x.id));
        setFetched({ userId, data });
      },
      () => undefined, // Keep showing what we had; the next poll tries again.
    );
  }, [userId]);

  useEffect(() => {
    seen.current = null;
    if (!userId) return;
    void refresh();
    let timer: ReturnType<typeof setInterval> | null = setInterval(refresh, POLL_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (timer) clearInterval(timer);
      timer = null;
      if (s === 'active') {
        void refresh();
        timer = setInterval(refresh, POLL_MS);
      }
    });
    return () => {
      if (timer) clearInterval(timer);
      sub.remove();
    };
  }, [userId, refresh]);

  return <InboxCtx.Provider value={{ ...state, refresh }}>{children}</InboxCtx.Provider>;
}

export function useInbox(): Inbox {
  const s = useContext(InboxCtx);
  if (!s) throw new Error('useInbox outside InboxProvider');
  return s;
}
