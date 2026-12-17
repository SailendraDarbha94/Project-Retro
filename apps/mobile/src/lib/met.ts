import { useSyncExternalStore } from 'react';

import { kv } from './kv';

/** Someone who was in the same room lately. Kept so they can still be added, blocked or reported afterwards. */
export interface Met {
  id: string;
  name: string;
  at: number;
}

const KEY = 'met';
const MAX = 12;
/** The list belongs to one account, so switching accounts on this phone does not mix them up. */
interface Store {
  owner: string;
  people: Met[];
}

function load(): Store {
  try {
    const raw = JSON.parse(kv.get(KEY) ?? '{}');
    return { owner: String(raw?.owner ?? ''), people: Array.isArray(raw?.people) ? raw.people : [] };
  } catch {
    return { owner: '', people: [] };
  }
}

let current = load();
const listeners = new Set<() => void>();

function save(next: Store): void {
  current = next;
  listeners.forEach((fn) => fn());
  try {
    kv.set(KEY, JSON.stringify(next));
  } catch {
    // Storage full or unavailable: the list still holds until the app closes.
  }
}

export function rememberMet(owner: string, people: { id: string; name: string }[]): void {
  const at = Date.now();
  const old = current.owner === owner ? current.people : [];
  // A room reports who is in it many times over; only write when that says something new.
  if (people.every((p) => old.some((o) => o.id === p.id && o.name === p.name && at - o.at < 60_000))) return;
  const now = people.map(({ id, name }) => ({ id, name, at }));
  save({ owner, people: [...now, ...old.filter((o) => !people.some((p) => p.id === o.id))].slice(0, MAX) });
}

export function forgetMet(): void {
  save({ owner: '', people: [] });
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const NOBODY: Met[] = [];
export function useMet(owner: string | undefined): Met[] {
  const store = useSyncExternalStore(subscribe, () => current, () => current);
  return store.owner === owner ? store.people : NOBODY;
}
