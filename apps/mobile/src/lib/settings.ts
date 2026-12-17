import { DEFAULT_PREFS, cleanPrefs, type Prefs } from '@engine/prefs';
import { useSyncExternalStore } from 'react';

import { kv } from './kv';

export type Rotation = 'auto' | 'portrait' | 'landscape';

/** Everything on the settings screen: what the play screen needs (Prefs) plus what only the app cares about. */
export interface Settings extends Prefs {
  rotation: Rotation;
}

const KEY = 'settings';
const ROTATIONS: Rotation[] = ['auto', 'portrait', 'landscape'];
export const DEFAULTS: Settings = { ...DEFAULT_PREFS, rotation: 'auto' };

function load(): Settings {
  try {
    const raw = JSON.parse(kv.get(KEY) ?? '{}');
    return { ...cleanPrefs(raw), rotation: ROTATIONS.find((r) => r === raw?.rotation) ?? DEFAULTS.rotation };
  } catch {
    return DEFAULTS;
  }
}

let current = load();
const listeners = new Set<() => void>();

/** The settings right now, for code that runs outside a component. */
export const getSettings = (): Settings => current;

export function setSettings(patch: Partial<Settings>): void {
  current = { ...current, ...patch };
  listeners.forEach((fn) => fn());
  try {
    kv.set(KEY, JSON.stringify(current));
  } catch {
    // Storage full or unavailable: the choice still holds until the app closes.
  }
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const useSettings = (): Settings => useSyncExternalStore(subscribe, getSettings, getSettings);
