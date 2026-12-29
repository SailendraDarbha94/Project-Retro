/**
 * What the server says about itself before anyone signs in (GET /app), asked once when the website opens
 * and shared by every page: where the app can be got, whether email is set up, and the creator side.
 *
 * The creator side is the studio with its level and sprite editors, the list of community levels, the
 * creators' public pages and signing up here. The server offers it only where its CREATORS setting is on.
 * Otherwise the website shows none of it and promotes the app, and the server refuses requests for it.
 */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api.ts';

/** Where the app can be got. A store it is not in yet is null. */
export interface Stores {
  ios: string | null;
  android: string | null;
}

interface Site {
  stores: Stores;
  email: boolean;
  creators: {
    /** Whether the creator side is offered. */
    open: boolean;
    /** Whether anything made there is stored. Always true while it is open, and afterwards for as long as any of it is left. */
    kept: boolean;
  };
}

/** `said` is undefined until the server has answered. `failed` is true when it could not be asked. */
const Ctx = createContext<{ said?: Site; failed: boolean }>({ failed: false });

export function SiteProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ said?: Site; failed: boolean }>({ failed: false });
  useEffect(() => {
    let live = true;
    api<Site>('/app').then(
      (said) => void (live && setState({ said, failed: false })),
      () => void (live && setState({ failed: true })),
    );
    return () => {
      live = false;
    };
  }, []);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

/** Undefined until the server has answered. If it cannot say, what is true without it: no store to point to. */
export function useStores(): Stores | undefined {
  const { said, failed } = useContext(Ctx);
  return said?.stores ?? (failed ? { ios: null, android: null } : undefined);
}

/**
 * Whether this server can send email. Only then is an email address asked for and a forgotten password
 * can be reset. Undefined until the server has answered; false if it cannot say.
 */
export function useEmailOn(): boolean | undefined {
  const { said, failed } = useContext(Ctx);
  return said ? !!said.email : failed ? false : undefined;
}

/**
 * Whether the creator side is offered, for whatever shows it or links to it. Undefined until the server
 * has answered; false if it cannot say, so that nothing is shown that may not be there.
 */
export function useCreatorsOpen(): boolean | undefined {
  const { said, failed } = useContext(Ctx);
  return said ? !!said.creators?.open : failed ? false : undefined;
}

/**
 * What a text such as the privacy policy has to say about levels, sprites and creator pages:
 * - 'made': they can be made here, so the text describes them in full. Also the answer when the server
 *   cannot be asked, because such a text may say too much but never too little.
 * - 'kept': the creator side is closed, but the server still stores some of what was made while it was open.
 * - 'none': it is closed and nothing of it is stored, so there is nothing to describe.
 * Undefined until the server has answered.
 */
export function useCreatorWork(): 'made' | 'kept' | 'none' | undefined {
  const { said, failed } = useContext(Ctx);
  if (!said) return failed ? 'made' : undefined;
  return said.creators?.open ? 'made' : said.creators?.kept ? 'kept' : 'none';
}

export function NotFound() {
  return <p className="center-note">That page does not exist.</p>;
}

/** Gate for the pages of the creator side. Where it is switched off they are not there, like any address the website does not have. */
export function CreatorSide({ children }: { children: ReactNode }) {
  const open = useCreatorsOpen();
  if (open === undefined) return <p className="center-note">Loading...</p>;
  return open ? <>{children}</> : <NotFound />;
}
