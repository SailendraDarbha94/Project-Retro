import type { Request } from 'express';
import { now, one, run } from './db.ts';
import { paypalEnabled } from './paypal.ts';
import { HttpError } from './util.ts';

export interface UserRow {
  id: string;
  username: string;
  pass_hash: string;
  /** Where a link to reset a forgotten password is sent, in lower case, or empty. Private. */
  email: string;
  /** When the owner of that address confirmed it, or 0. Nothing but the confirmation is sent to it before. */
  email_confirmed_at: number;
  display_name: string;
  bio: string;
  avatar: string;
  accent: string;
  links: string;
  is_guest: number;
  is_creator: number;
  is_admin: number;
  banned: number;
  last_seen: number;
  created_at: number;
  /** Where tips for this creator are paid. Private. */
  paypal_email: string;
  /** When this profile agreed to the terms, or 0. */
  terms_at: number;
}

function tokenOf(req: Request): string {
  const h = req.headers.authorization ?? '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

export function userForToken(token: string): UserRow | null {
  if (!token) return null;
  const u = one<UserRow>('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?', token);
  return u && !u.banned ? u : null;
}

/** The signed-in user, or null. Also refreshes their "last seen" time. */
export function maybeAuth(req: Request): UserRow | null {
  const u = userForToken(tokenOf(req));
  if (u && now() - u.last_seen > 15_000) run('UPDATE users SET last_seen = ? WHERE id = ?', now(), u.id);
  return u;
}

export function auth(req: Request): UserRow {
  const u = maybeAuth(req);
  if (!u) throw new HttpError(401, 'Please sign in.');
  return u;
}

export function admin(req: Request): UserRow {
  const u = auth(req);
  if (!u.is_admin) throw new HttpError(403, 'Admins only.');
  return u;
}

export function sessionToken(req: Request): string {
  return tokenOf(req);
}

/**
 * Whether this profile has agreed to the terms. An account agrees when it is made: the forms say so
 * under their button. A guest profile is made without a question, so that the app can open at once, and
 * is asked the first time it wants to show or tell other players something of its own.
 */
export const agreedToTerms = (u: UserRow): boolean => !u.is_guest || u.terms_at > 0;

/** The player behind a sign-in key as a room needs to know them, or null when the key is not known. */
export function roomPlayer(token: string): { id: string; name: string; canTalk: boolean } | null {
  const u = userForToken(token);
  return u && { id: u.id, name: u.display_name, canTalk: agreedToTerms(u) };
}

function safeLinks(json: string): { label: string; url: string }[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

/** What anyone may see about a user. */
export function publicUser(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    bio: u.bio,
    accent: u.accent,
    links: safeLinks(u.links),
    isCreator: !!u.is_creator,
    /** True when supporters can tip this creator. */
    tipsEnabled: paypalEnabled() && !!u.paypal_email && !u.is_guest,
    avatarUrl: `/api/users/${u.id}/avatar.png`,
    joinedAt: u.created_at,
  };
}

/** What a user may see about themselves. */
export function privateUser(u: UserRow) {
  let avatar: unknown = null;
  try {
    avatar = u.avatar ? JSON.parse(u.avatar) : null;
  } catch {
    avatar = null;
  }
  return {
    ...publicUser(u),
    isGuest: !!u.is_guest,
    isAdmin: !!u.is_admin,
    agreedToTerms: agreedToTerms(u),
    avatar,
    paypalEmail: u.paypal_email,
    /** For resetting a forgotten password. Empty when none was given. */
    email: u.email,
    emailConfirmed: u.email_confirmed_at > 0,
  };
}
