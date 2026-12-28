/** Small client for the Project Retro server API. The session token lives in localStorage. */
import type { BannerId, LevelData, LevelOrderId } from '@retro/engine';

const TOKEN_KEY = 'retro.token';
export const getToken = (): string => localStorage.getItem(TOKEN_KEY) ?? '';
export function setToken(t: string): void {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly errors?: string[],
  ) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers: {
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is it running?');
  }
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error ?? `Request failed (${res.status})`, json.errors);
  return json as T;
}

export const errText = (e: unknown): string => (e instanceof Error ? e.message : 'Something went wrong.');

export interface PixelSprite {
  palette: Record<string, string>;
  rows: string[];
}

export interface User {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  accent: string;
  /** Their pages on other sites: the site, their name there as it is shown, and the address the server built from the two. */
  links: { site: string; name: string; handle: string; text: string; url: string }[];
  banner: BannerId;
  levelOrder: LevelOrderId;
  isCreator: boolean;
  avatarUrl: string;
  joinedAt: number;
}

export interface Me extends User {
  isGuest: boolean;
  /** Where a link to reset a forgotten password is sent. Empty when the account has none. Only the account itself is told it. */
  email: string;
  /** False until the address's owner has followed the link in the confirmation email. No reset link is sent before. */
  emailConfirmed: boolean;
  isAdmin: boolean;
  /** The level kept first on their page, or 0. */
  pinnedLevel: number;
  avatar: PixelSprite | null;
  support: SupportLink[];
}

/** A place where a creator can be given money: the site, the creator's name there and the address the server built from the two. */
export interface SupportLink {
  site: string;
  name: string;
  handle: string;
  url: string;
}

export interface LevelCard {
  id: number;
  game: string;
  gameName: string;
  name: string;
  /** `pending` is a new creator's level waiting for an admin's approval, and `refused` one an admin said no to. */
  status: 'draft' | 'pending' | 'refused' | 'published' | 'removed';
  /** When a waiting level was sent, and what the admin wrote about a refused one. Only its creator and admins get them. */
  askedAt?: number;
  reviewNote?: string;
  featured: boolean;
  /** Only on a creator's own page: true for the level they keep first. */
  pinned?: boolean;
  plays: number;
  likes: number;
  creator: string;
  creatorUsername: string;
  creatorId: string;
  thumbUrl: string;
  createdAt: number;
  updatedAt: number;
  /** Whether the person signed in has liked it, saved it, and played it in the app at least once. */
  liked: boolean;
  saved: boolean;
  played: boolean;
}

export interface LevelFull extends LevelCard {
  mine: boolean;
  data: LevelData;
}

export interface Asset {
  id: number;
  name: string;
  isPublic: boolean;
  creator: string;
  imageUrl: string;
  createdAt: number;
  sprite?: PixelSprite;
}

export interface NewsItem {
  id: number;
  kind: 'news' | 'announcement' | 'promo';
  title: string;
  body: string;
  link: string;
  pinned: number;
  createdAt?: number;
  created_at?: number;
}

export function timeAgo(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 90) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(ms).toLocaleDateString();
}
