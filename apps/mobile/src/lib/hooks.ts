import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { api, errText } from './api';

/**
 * Load something when the screen comes into focus and whenever `key` changes.
 * Pass `key = null` to hold off (for example until the player's profile exists).
 */
export function useLoad<T>(fn: () => Promise<T>, key: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(fn);
  const run = useRef(0);
  useEffect(() => {
    latest.current = fn;
  });

  const reload = useCallback(async () => {
    const mine = ++run.current;
    try {
      const d = await latest.current();
      if (mine !== run.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (mine === run.current) setError(errText(e));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (key !== null) void reload();
    }, [key, reload]),
  );

  const pull = useCallback(async () => {
    setRefreshing(true);
    await reload();
    setRefreshing(false);
  }, [reload]);

  return { data, error, reload, refreshing, pull, setData };
}

/**
 * Whether the server can send email. Only then is an email address asked for and a forgotten password
 * can be reset. Undefined until the server has answered; false if it cannot say.
 */
export function useEmailOn(): boolean | undefined {
  const app = useLoad(() => api<{ email?: boolean }>('/app'), 'app');
  return app.data ? !!app.data.email : app.error ? false : undefined;
}

/**
 * Said wherever someone waits for one of our emails. A mailbox that has never had mail from this
 * domain often files the first one under junk, and the email is then taken for not sent.
 */
export const JUNK_HINT = 'Not in your inbox? Look in your junk or spam folder.';

/**
 * Whether the server offers the creator side: the studio on the website where people make levels and
 * sprites and set up a page of their own. Only then does the app point to it. Undefined until the server
 * has answered; false if it cannot say, so that the app never sends anyone to a page that is not there.
 */
export function useCreatorsOpen(): boolean | undefined {
  const app = useLoad(() => api<{ creators?: { open?: boolean } }>('/app'), 'app');
  return app.data ? !!app.data.creators?.open : app.error ? false : undefined;
}
