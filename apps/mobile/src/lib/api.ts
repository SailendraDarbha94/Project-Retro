import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

/** In development the phone reaches the servers on the computer that runs the bundler. */
function devOrigin(port: number): string {
  const host = Constants.expoConfig?.hostUri?.split(':')[0];
  return `http://${host || 'localhost'}:${port}`;
}

/** Game server (rooms, accounts, levels). Set EXPO_PUBLIC_API_URL for a hosted server. */
export const API = (process.env.EXPO_PUBLIC_API_URL || devOrigin(4000)).replace(/\/$/, '');
/** The website. Set EXPO_PUBLIC_WEB_URL for a hosted site. */
export const WEB = (process.env.EXPO_PUBLIC_WEB_URL || devOrigin(5173)).replace(/\/$/, '');

const TOKEN_KEY = 'retro.token';
let token: string | null = null;

export const getToken = (): string | null => token;

// The phone keeps the session in the system keychain. The browser build exists only for checking
// layouts during development, and falls back to the page's own storage.
const onWeb = Platform.OS === 'web';

export async function loadToken(): Promise<string | null> {
  token = onWeb ? globalThis.localStorage?.getItem(TOKEN_KEY) ?? null : await SecureStore.getItemAsync(TOKEN_KEY);
  return token;
}

export async function saveToken(next: string | null): Promise<void> {
  token = next;
  if (onWeb) {
    if (next) globalThis.localStorage?.setItem(TOKEN_KEY, next);
    else globalThis.localStorage?.removeItem(TOKEN_KEY);
  } else if (next) await SecureStore.setItemAsync(TOKEN_KEY, next);
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong.';
}

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const hasBody = opts.body !== undefined;
  let res: Response;
  try {
    res = await fetch(`${API}/api${path}`, {
      method: opts.method ?? (hasBody ? 'POST' : 'GET'),
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: hasBody ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the game server. Check your connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error || `Something went wrong (${res.status}).`);
  return data as T;
}

/** Full address of an image path the server handed out, optionally with extra query options. */
export function img(path: string, query = ''): string {
  if (!query) return `${API}${path}`;
  return `${API}${path}${path.includes('?') ? '&' : '?'}${query}`;
}

export const avatarOf = (userId: string): string => `/api/users/${userId}/avatar.png`;

export function timeAgo(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// ---------------------------------------------------------------- shapes the server returns

export interface Person {
  id: string;
  username: string;
  displayName: string;
  accent: string;
  avatarUrl: string;
}

export interface Me extends Person {
  bio: string;
  isGuest: boolean;
  isCreator: boolean;
  isAdmin: boolean;
  /** False only for a guest who has not agreed to the terms yet. Until then the app shows them the notice that asks and nothing else, and the server refuses their name and their voice. */
  agreedToTerms: boolean;
  /** Where a link to reset a forgotten password is sent. Empty when the account has none. Only the account itself is told it. */
  email: string;
  /** False until the address's owner has followed the link in the confirmation email. No reset link is sent before. */
  emailConfirmed: boolean;
}

export interface RoomSummary {
  code: string;
  game: string;
  gameName: string;
  phase: string;
  players: number;
}

export interface Friend extends Person {
  online: boolean;
  room: RoomSummary | null;
}

export interface Invite {
  id: number;
  from: Person;
  code: string;
  room: RoomSummary;
  createdAt: number;
}

export interface Game {
  id: string;
  name: string;
  tagline: string;
  genre: string;
  howTo: string[];
  minPlayers: number;
  maxPlayers: number;
  coop: boolean;
  levels: string[];
  iconUrl: string;
  bookmarked: boolean;
  best: number;
  communityLevels: number;
}

export interface LevelCard {
  id: number;
  game: string;
  gameName: string;
  name: string;
  featured: boolean;
  plays: number;
  likes: number;
  creator: string;
  creatorUsername: string;
  creatorId: string;
  thumbUrl: string;
  /** Whether the player asking has liked it, saved it, and played it at least once. */
  liked: boolean;
  saved: boolean;
  played: boolean;
}

export interface NewsItem {
  id: number;
  kind: string;
  title: string;
  body: string;
  link: string;
  pinned: number;
  createdAt: number;
}

export interface LeaderEntry {
  rank: number;
  user: Person;
  score: number;
  plays: number;
  me: boolean;
}
