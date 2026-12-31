import type { Request } from 'express';
import { MAX_LINKS, SOCIAL_SITES, isBanner, isLevelOrder, readHandle, socialSite, type ProfileLink } from '@retro/engine';
import { now, one, run } from './db.ts';
import { supportLinks } from './support.ts';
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
  /** Where this creator can be given money: the sites picked and the name on each, as JSON. See support.ts. */
  support: string;
  /** When this profile agreed to the terms, or 0. */
  terms_at: number;
  /** The pattern of the band across the creator's page, the order of their levels there, and the level kept first, or 0. */
  banner: string;
  level_order: string;
  pinned_level: number;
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
 * under their button. A guest profile is made as the app first opens, and the app then asks before it
 * shows anything else (AgeNotice in apps/mobile/src/ui/terms.tsx). Whatever the app does, the server lets
 * a guest that has not agreed show or tell other players nothing of its own. Agreeing is also how someone
 * confirms that they are old enough (MIN_AGE in the engine): each of those places names the age, and
 * nothing here checks it or stores anything about it.
 */
export const agreedToTerms = (u: UserRow): boolean => !u.is_guest || u.terms_at > 0;

/** The player behind a sign-in key as a room needs to know them, or null when the key is not known. */
export function roomPlayer(token: string): { id: string; name: string; canTalk: boolean } | null {
  const u = userForToken(token);
  return u && { id: u.id, name: u.display_name, canTalk: agreedToTerms(u) };
}

/**
 * The links on a profile, as they are stored: a site from the fixed list and the person's name there.
 * A link from before that list was a label and any address. It is kept when the address is a profile on one
 * of the sites, and dropped otherwise.
 */
export function profileLinks(json: string): ProfileLink[] {
  let saved: unknown;
  try {
    saved = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) return [];
  const links: ProfileLink[] = [];
  for (const l of saved) {
    const site = socialSite(l?.site);
    if (site) {
      const handle = readHandle(site, String(l.handle ?? ''));
      if (handle) links.push({ site: site.id, handle });
    } else if (typeof l?.url === 'string' && l.url.includes('/')) {
      for (const s of SOCIAL_SITES) {
        const handle = readHandle(s, l.url);
        if (!handle) continue;
        links.push({ site: s.id, handle });
        break;
      }
    }
  }
  return links.slice(0, MAX_LINKS);
}

/** The same links as a page shows them: the site's name, the person's name there, and the address the two make. */
function shownLinks(json: string) {
  return profileLinks(json).map(({ site, handle }) => {
    const s = socialSite(site)!;
    return { site, name: s.name, handle, text: s.show(handle), url: s.url(handle) };
  });
}

/** What anyone may see about a user. */
export function publicUser(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    bio: u.bio,
    accent: u.accent,
    links: shownLinks(u.links),
    banner: isBanner(u.banner) ? u.banner : 'plain',
    levelOrder: isLevelOrder(u.level_order) ? u.level_order : 'popular',
    isCreator: !!u.is_creator,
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
    support: supportLinks(u.support),
    /** For resetting a forgotten password. Empty when none was given. */
    email: u.email,
    emailConfirmed: u.email_confirmed_at > 0,
    /** The level kept first on their page, 0 for none. Only they see it here; the page itself marks the card. */
    pinnedLevel: u.pinned_level,
  };
}
