/**
 * Room invites: the four-letter code, and the link that carries it to a friend's phone.
 *
 * The link is an ordinary web address on the site, https://<site>/join/<CODE>. Tapped on a phone that has
 * the app, once the site has vouched for the app (apps/server/src/app-links.ts), it opens the app in that
 * room. Anywhere else it opens the website's page for the code, which leads on to the app or to the store.
 *
 * All this needs from the rest of the engine is the app's name, so the phone app can use it by itself.
 */
import { APP_NAME } from './name.ts';

/** The start of the app's own addresses, such as yaarcode://join/KZPW. Same word as "scheme" in apps/mobile/app.json. */
export const APP_SCHEME = 'yaarcode';

/** A room code as someone typed it or as it arrived in a link, tidied. Null when it cannot be one. */
export function roomCode(raw: unknown): string | null {
  const code = String(raw ?? '').trim().toUpperCase();
  return /^[A-Z]{4}$/.test(code) ? code : null;
}

/** Where a room's invite lives on the website. The app has a screen at the same path, which joins the room. */
export const invitePath = (code: string): string => `/join/${code}`;

/**
 * The host of a site that invite links can be made for, or null. A link can only open an app from an
 * https address on a real domain with nothing after it: no port, no folder. A development computer's
 * address fails on purpose, since it would mean nothing on a friend's phone.
 * apps/mobile/app.config.ts applies the same rule when the app is built.
 */
export function inviteHost(site: string): string | null {
  return /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/?$/i.exec(String(site ?? '').trim())?.[1].toLowerCase() ?? null;
}

/** The link to share for a room, or null when the site is not one that links can be made for. */
export function inviteLink(site: string, code: string): string | null {
  const host = inviteHost(site);
  return host ? `https://${host}${invitePath(code)}` : null;
}

/** The app's own address for a room. Only the app answers it, so it does nothing on a phone without the app. */
export const appLink = (code: string): string => `${APP_SCHEME}:/${invitePath(code)}`;

/** What the Share button sends. Without a link it is the code alone, as it was before there were links. */
export function inviteMessage(code: string, link: string | null): string {
  return link ? `Join my ${APP_NAME} room. Tap ${link} or type the code ${code} in the app.` : `Join my ${APP_NAME} room. The code is ${code}`;
}
