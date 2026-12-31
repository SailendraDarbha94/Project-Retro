import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { ApiError, api, errText, getToken, loadToken, saveToken, type Friend, type Invite, type Me, type Person } from './api';
import { feel } from './feel';
import { forgetMet } from './met';

interface Session {
  /**
   * The player's profile, once the app may be used with it: an account's at once, a guest's from the
   * moment the guest has agreed to the terms. Until then it is null, exactly as while the profile is still
   * being fetched, so no screen shows or does anything for someone who has not agreed.
   */
  user: Me | null;
  /** True while a guest profile is there and has not agreed yet: the app then shows the notice that asks, and nothing else. */
  mustAgree: boolean;
  /** Set when the app could not reach the server or create a profile. */
  error: string | null;
  retry(): void;
  /** Sign in to an existing account. The guest profile on this phone is left behind. */
  signIn(username: string, password: string): Promise<void>;
  /** Give the current guest profile a username and password, keeping friends and scores. An email address is optional. */
  claim(username: string, password: string, email?: string): Promise<void>;
  signOut(): Promise<void>;
  /** Delete this account for good, then start over as a fresh guest. Guests have no password to give. */
  deleteAccount(password?: string): Promise<void>;
  /** Change this account's password. Everywhere else it was signed in is signed out; resolves to how many sign-ins that was. */
  changePassword(current: string, next: string): Promise<number>;
  /**
   * Give this account an email address for resetting a forgotten password, change it or, with an empty
   * one, remove it. The server asks for the password again and sends the new address a link to confirm it.
   */
  setEmail(email: string, password: string): Promise<Me>;
  /** Send the confirmation again to an address that is still waiting for it. */
  sendConfirmation(): Promise<void>;
  /** Ask the server for the profile again: the address is confirmed in a browser, outside the app. */
  refresh(): Promise<void>;
  /** The server stopped accepting this session: the account was deleted, suspended or signed out elsewhere. */
  expired(): void;
  update(patch: { displayName?: string; accent?: string }): Promise<void>;
  /** Record that this player agrees to the terms, and with that is old enough. A guest is asked the first time the app opens. */
  agreeToTerms(): Promise<void>;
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
  // Whoever this phone is signed in as, agreed to the terms or not. The rest of the app is handed it as `user` once they have.
  const [profile, setProfile] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  /** True while changing accounts, when a late "please sign in" answer for the old one means nothing. */
  const changing = useRef(false);
  const expired = useCallback(() => {
    if (!changing.current) setAttempt((n) => n + 1);
  }, []);
  const refresh = useCallback(async () => {
    const asked = getToken();
    try {
      const { user: now } = await api<{ user: Me }>('/me');
      // Not if the phone changed accounts while the answer was on its way.
      if (asked === getToken()) setProfile(now);
    } catch {
      // What is shown stays as it was. If the sign-in has ended, the next poll for invites notices.
    }
  }, []);

  const startOver = async () => {
    setProfile(null);
    try {
      setProfile(await newGuest());
    } catch (e) {
      setError(errText(e));
    }
  };
  const change = async (fn: () => Promise<void>) => {
    changing.current = true;
    await fn().finally(() => {
      changing.current = false;
    });
  };

  useEffect(() => {
    let stale = false;
    resolveSession().then(
      (u) => {
        if (!stale) setProfile(u);
      },
      (e) => {
        if (!stale) setError(errText(e));
      },
    );
    return () => {
      stale = true;
    };
  }, [attempt]);

  const mustAgree = !!profile && !profile.agreedToTerms;
  const value: Session = {
    user: mustAgree ? null : profile,
    mustAgree,
    error,
    retry: () => {
      setError(null);
      setAttempt((n) => n + 1);
    },
    async signIn(username, password) {
      const r = await api<{ token: string; user: Me }>('/auth/login', { body: { username, password } });
      await saveToken(r.token);
      setProfile(r.user);
    },
    async claim(username, password, email) {
      setProfile((await api<{ user: Me }>('/auth/claim', { body: { username, password, email: email || undefined } })).user);
    },
    signOut: () =>
      change(async () => {
        await api('/auth/logout', { body: {} }).catch(() => undefined);
        await startOver();
      }),
    deleteAccount: (password) =>
      change(async () => {
        await api('/me/delete', { body: { password } });
        forgetMet();
        await startOver();
      }),
    async changePassword(current, next) {
      // This phone keeps its session, so there is nothing to save again.
      return (await api<{ signedOutElsewhere: number }>('/me/password', { body: { current, next } })).signedOutElsewhere;
    },
    async setEmail(email, password) {
      const { user: now } = await api<{ user: Me }>('/me/email', { body: { email, password } });
      setProfile(now);
      return now;
    },
    async sendConfirmation() {
      await api('/me/email/confirmation', { body: {} });
    },
    refresh,
    expired,
    async update(patch) {
      setProfile((await api<{ user: Me }>('/me', { method: 'PATCH', body: patch })).user);
    },
    async agreeToTerms() {
      try {
        setProfile((await api<{ user: Me }>('/me/terms', { body: {} })).user);
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 401) throw e;
        // The server no longer knows this profile, so there is nothing to agree for. Start again, which asks again.
        expired();
      }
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
  /** Requests waiting for an answer. Until one is accepted, neither side is told whether the other is online or where. */
  incoming: Person[];
  outgoing: Person[];
  invites: Invite[];
  /** Ids of the players this player has blocked. */
  blocked: string[];
  loaded: boolean;
  refresh(): Promise<void>;
}

type InboxData = Omit<Inbox, 'refresh'>;
const EMPTY: InboxData = { friends: [], incoming: [], outgoing: [], invites: [], blocked: [], loaded: false };

const InboxCtx = createContext<Inbox | null>(null);

async function fetchInbox(): Promise<InboxData> {
  const [f, i] = await Promise.all([
    api<{ friends: Friend[]; incoming: Person[]; outgoing: Person[]; blocked: string[] }>('/friends'),
    api<{ invites: Invite[] }>('/invites'),
  ]);
  return { ...f, invites: i.invites, loaded: true };
}
const POLL_MS = 8000;

export function InboxProvider({ children }: { children: ReactNode }) {
  const { user, expired } = useSession();
  const userId = user?.id;
  // What was last fetched, and for whom: after a change of account the old lists simply stop applying.
  const [fetched, setFetched] = useState<{ userId: string; data: InboxData } | null>(null);
  const state = fetched && fetched.userId === userId ? fetched.data : EMPTY;

  const seen = useRef<Set<number> | null>(null);

  const refresh = useCallback((): Promise<void> => {
    if (!userId) return Promise.resolve();
    const token = getToken();
    return fetchInbox().then(
      (data) => {
        // A new invite is worth a nudge (but not the ones already waiting when the app opened).
        const known = seen.current;
        if (known && data.invites.some((x) => !known.has(x.id))) feel('good');
        seen.current = new Set(data.invites.map((x) => x.id));
        setFetched({ userId, data });
      },
      (e) => {
        // Otherwise keep showing what we had; the next poll tries again.
        if (e instanceof ApiError && e.status === 401 && token === getToken()) expired();
      },
    );
  }, [userId, expired]);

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
