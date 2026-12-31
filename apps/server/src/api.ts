/** REST API: accounts, social, catalogue, levels, leaderboards, assets and admin. */
import { Router, type Request } from 'express';
import { GAMES, MAX_LINKS, gameInfo, getGame, isBanner, isLevelOrder, readHandle, socialSite, validateLevel, type GameDef, type LevelData, type LevelOrderId, type ProfileLink } from '@retro/engine';
import { aiConfigured, aiLevel, aiSprite, freeLevel, freeSprite, type AiResult } from './ai.ts';
import { allowance, budgetLeft, finish, generationsThisMonth, limitsAllowAi, monthStart, spentThisMonth, start, type AiKind } from './ai-limits.ts';
import { readAppLinks } from './app-links.ts';
import { admin, agreedToTerms, auth, maybeAuth, privateUser, profileLinks, publicUser, sessionToken, type UserRow } from './auth.ts';
import { all, now, one, run, tx } from './db.ts';
import { env } from './env.ts';
import { MAX_SAVED, RECENT_MS, TOP, hasPlayed, popular } from './gallery.ts';
import { agreedInRooms, blocksChanged, closedTo, removeFromRooms, roomByCode, roomOfUser, roomStats } from './rooms.ts';
import { reportAlert } from './alerts.ts';
import { WAITING, approve, publishOrAsk, publishesFreely, refuse, setApproved, waitingCount, waitingLevelOf } from './review.ts';
import { block, deleteAccount, hasBlocked, unblock } from './safety.ts';
import { PERIODS, matchesCounted, report, tally } from './stats.ts';
import { checkSupport, supportLinks, supportSites } from './support.ts';
import { Bitmap, HttpError, bad, checkPassword, cleanSprite, hashPassword, int, isColor, newId, optStr, rateLimit, str, wrap, type PixelSprite } from './util.ts';
import { clean, safeName } from './words.ts';
import { mailReady } from './mail.ts';
import { confirmEmail, forgetResetLinks, needMail, readEmail, resetAccount, resetPassword, sendConfirmLink, sendResetLinks, setEmail, tellPasswordChanged } from './recovery.ts';

export const api = Router();

const ONLINE_MS = 75_000;
const ip = (req: Request) => req.ip ?? 'unknown';

// ---------------------------------------------------------------- accounts

function checkUsername(v: unknown): string {
  const s = str(v, 'Username', 20, 3);
  if (!/^[a-zA-Z0-9_]+$/.test(s)) throw bad('Username may use letters, numbers and underscores only');
  return clean(s, 'username');
}

function newSession(userId: string): string {
  const token = newId(32);
  run('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)', token, userId, now());
  return token;
}

function getUser(id: string): UserRow {
  const u = one<UserRow>('SELECT * FROM users WHERE id = ?', id);
  if (!u) throw new HttpError(404, 'User not found.');
  return u;
}

/**
 * For whatever puts a player's own words, pictures or levels in front of other people. A guest profile
 * is made before its owner has been shown the terms, so it has to agree to them first. Rooms hold back
 * its voice for the same reason. The app asks as soon as it has the profile and shows nothing else until
 * then; this is the server's own line, which holds whatever is on the other end. Playing, listening,
 * adding friends, blocking and reporting are not held back here.
 */
function mayPost(me: UserRow): UserRow {
  if (!agreedToTerms(me)) throw new HttpError(403, 'Agree to the terms first.');
  return me;
}

// ---------------------------------------------------------------- the creator side

/**
 * The creator side is what people make for others on the website: levels and sprites in its studio, a
 * public page of their own with its picture, text, links and support links, and an account made there.
 * The server offers it only where CREATORS is on. Otherwise the website shows none of it and promotes
 * the app instead, and the requests for it are refused here as well, so that hiding the pages is not
 * the only thing in the way.
 *
 * Switching it off deletes nothing. A level that was published before is still listed in the app, can
 * be played, liked, saved and reported there, and an admin can still remove it. The admin routes are
 * not part of the creator side.
 */
const CREATORS_OFF = 'Making levels, sprites and creator pages is switched off on this server.';

/** Called first by every route that belongs to the creator side. */
function creatorSide(): void {
  if (!env.creators.open) throw new HttpError(403, CREATORS_OFF);
}

/** A profile that carries something only the creator side could have put there: something of a page, or the mark of a creator. */
const HAS_PAGE = "is_creator != 0 OR bio != '' OR avatar != '' OR links != '[]' OR support != '[]' OR banner != 'plain' OR level_order != 'popular' OR pinned_level != 0";

/** How long finding nothing is taken as the answer. */
const KEPT_RECHECK_MS = 60_000;
let nothingKeptAt = -Infinity;

/**
 * Whether anything made on the creator side is stored: a level, a sprite, or a profile with something of
 * a page or marked as a creator's. The privacy policy and the terms go by this while the creator side is
 * off: they leave out what they say about such things only where there are none.
 *
 * Every page of the website asks, and finding nothing means reading through every profile, so that
 * answer is kept for a minute. While the creator side is off nothing new can appear anyway.
 */
function creatorWorkKept(): boolean {
  if (Math.abs(now() - nothingKeptAt) < KEPT_RECHECK_MS) return false;
  const kept = !!one<{ kept: number }>(`SELECT (EXISTS (SELECT 1 FROM levels) OR EXISTS (SELECT 1 FROM assets) OR EXISTS (SELECT 1 FROM users WHERE ${HAS_PAGE})) AS kept`)!.kept;
  nothingKeptAt = kept ? -Infinity : now();
  return kept;
}

/**
 * The email address typed into a sign-up form, or empty when the field was left empty. Giving one sends
 * a confirmation to an address nobody has checked yet, so one visitor can only do that a few times an hour.
 */
function emailAtSignUp(req: Request): string {
  const typed = req.body?.email;
  if (typed === undefined || typed === null || typed === '') return '';
  const email = readEmail(typed);
  needMail();
  rateLimit(`newmail:${ip(req)}`, 5, 60 * 60_000);
  return email;
}

/**
 * An account made on the website. The app never asks for this: there a guest profile is saved as an
 * account (POST /auth/claim). So it belongs to the creator side, and is refused while that is off.
 */
api.post('/auth/register', wrap((req, res) => {
  if (!env.creators.open) throw new HttpError(403, 'Accounts are made in the app: tap your picture at the top right, then Save my account.');
  rateLimit(`reg:${ip(req)}`, 10, 60_000);
  const username = checkUsername(req.body.username);
  const password = str(req.body.password, 'Password', 200, 8);
  const display = clean(optStr(req.body.displayName, 'Display name', 24) || username);
  if (one('SELECT 1 FROM users WHERE username = ?', username)) throw bad('That username is taken.');
  const email = emailAtSignUp(req);
  const id = newId();
  // The form says under its button that creating an account means agreeing to the terms.
  run('INSERT INTO users (id, username, pass_hash, display_name, created_at, last_seen, terms_at, email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    id, username, hashPassword(password), display, now(), now(), now(), email);
  tally('profiles');
  tally('accounts');
  const user = getUser(id);
  sendConfirmLink(user);
  res.json({ token: newSession(id), user: privateUser(user) });
}));

api.post('/auth/login', wrap((req, res) => {
  rateLimit(`login:${ip(req)}`, 20, 60_000);
  const username = str(req.body.username, 'Username', 20);
  const password = str(req.body.password, 'Password', 200);
  const u = one<UserRow>('SELECT * FROM users WHERE username = ?', username);
  if (!u || !checkPassword(password, u.pass_hash)) throw new HttpError(401, 'Wrong username or password.');
  if (u.banned) throw new HttpError(403, 'This account is suspended.');
  res.json({ token: newSession(u.id), user: privateUser(u) });
}));

/**
 * Instant profile so a new player needs no account; they can set a name and password later. It has
 * not agreed to the terms yet, which is the first thing the app asks of it: see mayPost.
 */
api.post('/auth/guest', wrap((req, res) => {
  rateLimit(`guest:${ip(req)}`, 10, 60_000);
  const id = newId();
  let username = '';
  for (let i = 0; i < 20 && !username; i++) {
    const cand = `player_${Math.floor(100000 + Math.random() * 900000)}`;
    if (!one('SELECT 1 FROM users WHERE username = ?', cand)) username = cand;
  }
  if (!username) throw new HttpError(500, 'Could not create an account. Try again.');
  run('INSERT INTO users (id, username, pass_hash, display_name, is_guest, created_at, last_seen) VALUES (?, ?, ?, ?, 1, ?, ?)',
    id, username, hashPassword(newId(24)), `Player ${username.slice(-4)}`, now(), now());
  tally('profiles');
  res.json({ token: newSession(id), user: privateUser(getUser(id)) });
}));

/** Turn a guest account into a real one, keeping friends, scores and levels. */
api.post('/auth/claim', wrap((req, res) => {
  const me = auth(req);
  if (!me.is_guest) throw bad('This account already has a username and password.');
  const username = checkUsername(req.body.username);
  const password = str(req.body.password, 'Password', 200, 8);
  if (one('SELECT 1 FROM users WHERE username = ? AND id != ?', username, me.id)) throw bad('That username is taken.');
  const email = emailAtSignUp(req);
  const display = me.display_name.startsWith('Player ') ? username : me.display_name;
  // Saving an account means agreeing to the terms, as its form says. A guest who agreed earlier keeps that date.
  run('UPDATE users SET username = ?, pass_hash = ?, display_name = ?, is_guest = 0, terms_at = CASE WHEN terms_at = 0 THEN ? ELSE terms_at END, email = ? WHERE id = ?',
    username, hashPassword(password), display, now(), email, me.id);
  tally('accounts');
  const user = getUser(me.id);
  sendConfirmLink(user);
  res.json({ user: privateUser(user) });
}));

/**
 * Agree to the terms. The app asks a guest for this the first time it opens, before anything else.
 * Asking twice changes nothing: the first date stays.
 */
api.post('/me/terms', wrap((req, res) => {
  const me = auth(req);
  if (!me.terms_at) run('UPDATE users SET terms_at = ? WHERE id = ?', now(), me.id);
  agreedInRooms(me.id);
  res.json({ user: privateUser(getUser(me.id)) });
}));

api.post('/auth/logout', wrap((req, res) => {
  run('DELETE FROM sessions WHERE token = ?', sessionToken(req));
  res.json({ ok: true });
}));

api.get('/me', wrap((req, res) => {
  res.json({ user: privateUser(auth(req)) });
}));

api.patch('/me', wrap((req, res) => {
  const me = auth(req);
  const b = req.body ?? {};
  const display = optStr(b.displayName, 'Display name', 24);
  const bio = optStr(b.bio, 'Bio', 280);
  // The app changes a name and a colour. Everything else here is set on the website, for a creator's page.
  if (bio !== undefined || b.links !== undefined || b.banner !== undefined || b.levelOrder !== undefined || b.pinnedLevel !== undefined || b.support !== undefined || b.avatar !== undefined) creatorSide();
  // A colour says nothing; a name, a text, links and a picture do.
  if (display !== undefined || bio !== undefined || b.links !== undefined || b.avatar !== undefined) mayPost(me);
  // Only what is being changed is checked, so an older name does not get in the way of saving something else.
  if (display !== undefined) {
    if (!display) throw bad('Display name is required');
    if (display !== me.display_name) clean(display);
    run('UPDATE users SET display_name = ? WHERE id = ?', display, me.id);
  }
  if (bio !== undefined) {
    if (bio !== me.bio) clean(bio, 'bio');
    run('UPDATE users SET bio = ? WHERE id = ?', bio, me.id);
  }
  if (b.accent !== undefined) {
    if (!isColor(b.accent)) throw bad('Accent must be a colour like #f2c14e');
    run('UPDATE users SET accent = ? WHERE id = ?', b.accent.toLowerCase(), me.id);
  }
  if (b.links !== undefined) {
    if (!Array.isArray(b.links) || b.links.length > MAX_LINKS) throw bad(`Up to ${MAX_LINKS} links`);
    const key = (l: ProfileLink) => `${l.site} ${l.handle.toLowerCase()}`;
    const had = new Set(profileLinks(me.links).map(key));
    const links = new Map<string, ProfileLink>();
    for (const l of b.links) {
      // A link is a site from the list and the person's name there. The address is never taken from the client.
      const site = socialSite(l?.site);
      if (!site) throw bad('Pick a site from the list for each link');
      const handle = readHandle(site, str(l?.handle, `Your name on ${site.name}`, 300));
      if (!handle) throw bad(`That does not look like a name on ${site.name}. Type only your name there, like ${site.example}.`);
      const link = { site: site.id, handle };
      if (!had.has(key(link))) clean(handle, `${site.name} name`);
      links.set(key(link), link);
    }
    run('UPDATE users SET links = ? WHERE id = ?', JSON.stringify([...links.values()]), me.id);
  }
  if (b.banner !== undefined) {
    if (!isBanner(b.banner)) throw bad('Pick a banner from the list');
    run('UPDATE users SET banner = ? WHERE id = ?', b.banner, me.id);
  }
  if (b.levelOrder !== undefined) {
    if (!isLevelOrder(b.levelOrder)) throw bad('Pick an order from the list');
    run('UPDATE users SET level_order = ? WHERE id = ?', b.levelOrder, me.id);
  }
  if (b.pinnedLevel !== undefined) {
    // 0 or null takes the pin off.
    const id = b.pinnedLevel === null ? 0 : Number(b.pinnedLevel);
    if (!Number.isInteger(id) || id < 0) throw bad('Pick one of your levels to pin');
    if (id && !one("SELECT 1 FROM levels WHERE id = ? AND creator_id = ? AND status = 'published'", id, me.id)) throw bad('Only one of your own published levels can be pinned.');
    run('UPDATE users SET pinned_level = ? WHERE id = ?', id, me.id);
  }
  if (b.support !== undefined) {
    const support = checkSupport(b.support);
    // Asking for money is for accounts: they have agreed to the terms, which say what a support link is.
    if (support.length && me.is_guest) throw bad('Create an account before adding support links');
    run('UPDATE users SET support = ? WHERE id = ?', JSON.stringify(support), me.id);
  }
  if (b.avatar !== undefined) {
    const avatar = b.avatar === null ? '' : JSON.stringify(cleanSprite(b.avatar, 32));
    run('UPDATE users SET avatar = ? WHERE id = ?', avatar, me.id);
  }
  res.json({ user: privateUser(getUser(me.id)) });
}));

/**
 * Changing the password and deleting the account both ask for the current password. They share one
 * allowance for each account, so neither can be used to guess it.
 */
const passwordAsked = (me: UserRow) => rateLimit(`pass:${me.id}`, 10, 10 * 60_000);

/**
 * Change the password of the signed-in account. Every other sign-in to the account ends, so one that
 * was stolen stops working; the one that asked carries on. A room already open on another device is
 * left alone: rooms look at the sign-in only when a connection starts, so that device plays on and is
 * turned away the next time it connects.
 */
api.post('/me/password', wrap((req, res) => {
  const me = auth(req);
  if (me.is_guest) throw bad('A guest profile has no password yet. Save your account first to choose one.');
  passwordAsked(me);
  const current = str(req.body?.current, 'Current password', 200);
  if (!checkPassword(current, me.pass_hash)) throw new HttpError(403, 'That password is not right.');
  const next = str(req.body?.next, 'New password', 200, 8);
  if (next === current) throw bad('The new password must be different from the current one.');
  const hash = hashPassword(next);
  const signedOutElsewhere = tx(() => {
    run('UPDATE users SET pass_hash = ? WHERE id = ?', hash, me.id);
    forgetResetLinks(me.id);
    return run('DELETE FROM sessions WHERE user_id = ? AND token != ?', me.id, sessionToken(req)).changes;
  });
  tellPasswordChanged(me, 'profile');
  res.json({ ok: true, signedOutElsewhere });
}));

// ---------------------------------------------------------------- an email address, and a forgotten password

/**
 * Give the signed-in account an email address for resetting its password, change it or, with an empty
 * one, remove it. It asks for the password, like changing the password does: whoever chooses the address
 * can take the account over with a reset link, so a phone left unlocked must not be enough.
 */
api.post('/me/email', wrap((req, res) => {
  const me = auth(req);
  if (me.is_guest) throw bad('A guest profile has no password to reset. Save your account first.');
  passwordAsked(me);
  if (!checkPassword(str(req.body?.password, 'Password', 200), me.pass_hash)) throw new HttpError(403, 'That password is not right.');
  const typed = req.body?.email;
  setEmail(me, typed === undefined || typed === null || typed === '' ? '' : readEmail(typed));
  res.json({ user: privateUser(getUser(me.id)) });
}));

/** Send the confirmation again, for an address that is still waiting for it. */
api.post('/me/email/confirmation', wrap((req, res) => {
  const me = auth(req);
  if (!me.email) throw bad('This account has no email address.');
  if (me.email_confirmed_at) throw bad('That address is already confirmed.');
  needMail();
  rateLimit(`confirm:${me.id}`, 3, 60 * 60_000);
  sendConfirmLink(me);
  res.json({ ok: true });
}));

/** What the link in a confirmation email leads to. It needs no sign-in: the email may be opened on another device. */
api.post('/auth/email/confirm', wrap((req, res) => {
  rateLimit(`link:${ip(req)}`, 30, 60_000);
  res.json({ ok: true, ...confirmEmail(req.body?.token) });
}));

/**
 * Ask for a link to reset a forgotten password, by username or by email address. The answer is the same
 * whether or not an email went out, so this cannot be used to find out who has an account.
 */
api.post('/auth/forgot', wrap((req, res) => {
  rateLimit(`forgot:${ip(req)}`, 5, 15 * 60_000);
  needMail();
  sendResetLinks(str(req.body?.login, 'Username or email address', 254));
  res.json({ ok: true });
}));

/** Whose password a reset link is for, so that the page can say before it asks for a new one. */
api.post('/auth/reset/check', wrap((req, res) => {
  rateLimit(`link:${ip(req)}`, 30, 60_000);
  res.json({ username: resetAccount(req.body?.token).username });
}));

/**
 * Choose a new password with a reset link. Every sign-in to the account ends, on this device too: the
 * person signs in again with the new password.
 */
api.post('/auth/reset', wrap((req, res) => {
  rateLimit(`link:${ip(req)}`, 30, 60_000);
  // A link that is no good is said first, and a password that will not do leaves the link unused.
  resetAccount(req.body?.token);
  const { user, signedOut } = resetPassword(req.body?.token, str(req.body?.password, 'New password', 200, 8));
  tellPasswordChanged(user, 'link');
  res.json({ ok: true, username: user.username, signedOut });
}));

/**
 * Delete the signed-in account for good. A real account needs its password again, so a phone left
 * unlocked is not enough; a guest never had one to give.
 */
api.post('/me/delete', wrap((req, res) => {
  const me = auth(req);
  passwordAsked(me);
  if (!me.is_guest && !checkPassword(str(req.body?.password, 'Password', 200), me.pass_hash)) throw new HttpError(403, 'That password is not right.');
  if (me.is_admin && one<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1')!.n === 1) {
    throw bad('You are the only admin. Make someone else an admin first.');
  }
  deleteAccount(me.id);
  removeFromRooms(me.id, 'THIS ACCOUNT WAS DELETED.');
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- avatars and icons

function sendPng(res: any, bmp: Bitmap, maxAge = 300): void {
  res.setHeader('Content-Type', 'image/png');
  res.setHeader('Cache-Control', `public, max-age=${maxAge}`);
  res.end(bmp.png());
}

/** Symmetric 8x8 pattern derived from the user id, for accounts without a drawn avatar. */
function defaultAvatar(u: UserRow): PixelSprite {
  let h = 2166136261;
  for (const c of u.id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  const rows: string[] = [];
  for (let y = 0; y < 8; y++) {
    let half = '';
    for (let x = 0; x < 4; x++) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      half += (h >>> 28) % 3 === 0 ? '.' : (h >>> 24) % 4 === 0 ? 'b' : 'a';
    }
    rows.push(half + half.split('').reverse().join(''));
  }
  return { palette: { a: u.accent, b: '#ffffff' }, rows };
}

api.get('/users/:id/avatar.png', wrap((req, res) => {
  const u = getUser(req.params.id);
  let sprite: PixelSprite;
  try {
    sprite = u.avatar ? cleanSprite(JSON.parse(u.avatar), 32) : defaultAvatar(u);
  } catch {
    sprite = defaultAvatar(u);
  }
  const w = sprite.rows[0].length;
  // ?px= asks for a larger image so phones can show hard pixel edges without upscaling.
  const px = Math.max(32, Math.min(384, Number(req.query.px) || 96));
  const scale = Math.max(1, Math.floor(px / Math.max(w, sprite.rows.length)));
  const bmp = new Bitmap(w * scale, sprite.rows.length * scale, '#1b1d2a');
  bmp.stamp(sprite.rows, sprite.palette, 0, 0, scale);
  sendPng(res, bmp, 60);
}));

api.get('/games/:id/icon.png', wrap((req, res) => {
  const g = getGame(req.params.id);
  if (!g) throw new HttpError(404, 'Game not found.');
  const rows = g.sprites[g.icon];
  const scale = Math.max(1, Math.min(16, Number(req.query.s) || 6));
  const bmp = new Bitmap(rows[0].length * scale, rows.length * scale, '#1b1d2a');
  bmp.stamp(rows, g.palette, 0, 0, scale);
  sendPng(res, bmp, 3600);
}));

// ---------------------------------------------------------------- catalogue and bookmarks

api.get('/games', wrap((req, res) => {
  const me = maybeAuth(req);
  const marks = new Set(me ? all<{ game: string }>('SELECT game FROM bookmarks WHERE user_id = ?', me.id).map((r) => r.game) : []);
  const best = new Map<string, number>();
  if (me) for (const r of all<{ game: string; best: number }>('SELECT game, MAX(score) AS best FROM scores WHERE user_id = ? GROUP BY game', me.id)) best.set(r.game, r.best);
  const counts = new Map<string, number>();
  for (const r of all<{ game: string; n: number }>("SELECT game, COUNT(*) AS n FROM levels WHERE status = 'published' GROUP BY game")) counts.set(r.game, r.n);
  res.json({
    games: GAMES.map((g) => ({
      ...gameInfo(g),
      iconUrl: `/api/games/${g.id}/icon.png`,
      bookmarked: marks.has(g.id),
      best: best.get(g.id) ?? 0,
      communityLevels: counts.get(g.id) ?? 0,
    })),
  });
}));

api.post('/bookmarks', wrap((req, res) => {
  const me = auth(req);
  const g = getGame(str(req.body.game, 'Game', 40));
  if (!g) throw bad('Unknown game');
  run('INSERT OR IGNORE INTO bookmarks (user_id, game, created_at) VALUES (?, ?, ?)', me.id, g.id, now());
  res.json({ ok: true });
}));

api.delete('/bookmarks/:game', wrap((req, res) => {
  const me = auth(req);
  run('DELETE FROM bookmarks WHERE user_id = ? AND game = ?', me.id, req.params.game);
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- friends

/** Just enough to show someone in a list. */
function personCard(u: UserRow) {
  return { id: u.id, username: u.username, displayName: u.display_name, accent: u.accent, avatarUrl: `/api/users/${u.id}/avatar.png` };
}

/** For accepted friends only: it tells whether someone is online and which room they are in. */
function friendCard(u: UserRow) {
  const room = roomOfUser(u.id);
  return {
    ...personCard(u),
    online: !!room || now() - u.last_seen < ONLINE_MS,
    room,
  };
}

function areFriends(a: string, b: string): boolean {
  return !!one("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'accepted'", a, b);
}

api.get('/friends', wrap((req, res) => {
  const me = auth(req);
  const friends = all<UserRow>("SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND f.status = 'accepted' ORDER BY u.display_name", me.id);
  const incoming = all<UserRow>("SELECT u.* FROM friends f JOIN users u ON u.id = f.user_id WHERE f.friend_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC", me.id);
  const outgoing = all<UserRow>("SELECT u.* FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.user_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC", me.id);
  const cards = friends.map(friendCard).sort((a, b) => Number(b.online) - Number(a.online));
  const blocked = all<{ blocked_id: string }>('SELECT blocked_id FROM blocks WHERE user_id = ?', me.id).map((r) => r.blocked_id);
  // A request that is still waiting shows who it is and nothing else. Otherwise asking anyone at all
  // would be a way to see when they are online and to get the code of the room they are in.
  res.json({ friends: cards, incoming: incoming.map(personCard), outgoing: outgoing.map(personCard), blocked });
}));

api.post('/friends/request', wrap((req, res) => {
  const me = auth(req);
  rateLimit(`fr:${me.id}`, 30, 60_000);
  // By username when typed in, or by id for someone just met in a room.
  const byId = typeof req.body.userId === 'string';
  const other = byId
    ? one<UserRow>('SELECT * FROM users WHERE id = ?', req.body.userId)
    : one<UserRow>('SELECT * FROM users WHERE username = ?', str(req.body.username, 'Username', 20));
  // Someone who has blocked us looks the same as someone who does not exist.
  if (!other || other.banned || hasBlocked(other.id, me.id)) throw new HttpError(404, byId ? 'That player was not found.' : 'No player with that username.');
  if (other.id === me.id) throw bad('That is you.');
  if (hasBlocked(me.id, other.id)) throw bad('You have blocked this player. Unblock them first.');
  if (areFriends(me.id, other.id)) throw bad('You are already friends.');
  // If they already asked us, this is an acceptance.
  if (one("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'pending'", other.id, me.id)) {
    acceptFriend(me.id, other.id);
    return res.json({ status: 'accepted' });
  }
  run("INSERT OR IGNORE INTO friends (user_id, friend_id, status, created_at) VALUES (?, ?, 'pending', ?)", me.id, other.id, now());
  res.json({ status: 'pending' });
}));

function acceptFriend(meId: string, otherId: string): void {
  run("UPDATE friends SET status = 'accepted' WHERE user_id = ? AND friend_id = ?", otherId, meId);
  run("INSERT INTO friends (user_id, friend_id, status, created_at) VALUES (?, ?, 'accepted', ?) ON CONFLICT(user_id, friend_id) DO UPDATE SET status = 'accepted'", meId, otherId, now());
}

api.post('/friends/accept', wrap((req, res) => {
  const me = auth(req);
  const otherId = str(req.body.userId, 'User', 40);
  if (!one("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'pending'", otherId, me.id)) throw bad('No request from that player.');
  acceptFriend(me.id, otherId);
  res.json({ ok: true });
}));

/** Decline a request, cancel one you sent, or remove a friend. */
api.delete('/friends/:userId', wrap((req, res) => {
  const me = auth(req);
  run('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', me.id, req.params.userId, req.params.userId, me.id);
  res.json({ ok: true });
}));

api.get('/users/search', wrap((req, res) => {
  const me = auth(req);
  const q = str(req.query.q, 'Search', 20, 2).replace(/[%_]/g, '');
  const rows = all<UserRow>(
    `SELECT * FROM users u WHERE banned = 0 AND id != ? AND (username LIKE ? OR display_name LIKE ?)
     AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ? AND b.blocked_id = u.id) OR (b.user_id = u.id AND b.blocked_id = ?))
     ORDER BY username LIMIT 20`, me.id, `${q}%`, `%${q}%`, me.id, me.id);
  res.json({ users: rows.map(publicUser) });
}));

// ---------------------------------------------------------------- blocking and reporting

/** The people this player has blocked. Nobody is told that they are on someone's list. */
api.get('/blocks', wrap((req, res) => {
  const me = auth(req);
  res.json({ users: all<UserRow>('SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ? ORDER BY b.created_at DESC', me.id).map(personCard) });
}));

api.post('/blocks', wrap((req, res) => {
  const me = auth(req);
  rateLimit(`blk:${me.id}`, 30, 60_000);
  const other = getUser(str(req.body.userId, 'User', 40));
  if (other.id === me.id) throw bad('That is you.');
  block(me.id, other.id);
  blocksChanged(me.id, other.id);
  res.json({ ok: true });
}));

api.delete('/blocks/:userId', wrap((req, res) => {
  const me = auth(req);
  unblock(me.id, req.params.userId);
  blocksChanged(me.id, req.params.userId);
  res.json({ ok: true });
}));

/** Reports go to the moderators, who see them on the website's admin page. */
function sendReport(req: Request, about: { level: { id: number; name: string } } | { user: UserRow }): void {
  const me = auth(req);
  rateLimit(`rep:${me.id}`, 10, 60_000);
  rateLimit(`repday:${me.id}`, 40, 86_400_000);
  const reason = str(req.body.reason, 'Reason', 300);
  if ('level' in about) {
    run('INSERT INTO reports (level_id, reporter_id, reason, created_at) VALUES (?, ?, ?, ?)', about.level.id, me.id, reason, now());
    reportAlert(`the level "${about.level.name}"`, reason);
  } else {
    if (about.user.id === me.id) throw bad('That is you.');
    // The name as it was when reported, in case it is changed before anyone looks.
    run('INSERT INTO reports (user_id, reporter_id, reason, seen_name, created_at) VALUES (?, ?, ?, ?, ?)', about.user.id, me.id, reason, about.user.display_name, now());
    reportAlert(`the player @${about.user.username}`, reason);
  }
}

api.post('/users/:id/report', wrap((req, res) => {
  auth(req);
  sendReport(req, { user: getUser(req.params.id) });
  res.json({ ok: true });
}));

// ---------------------------------------------------------------- game invites

const INVITE_TTL = 30 * 60_000;

api.get('/invites', wrap((req, res) => {
  const me = auth(req);
  const rows = all<{ id: number; from_id: string; code: string; created_at: number }>(
    'SELECT id, from_id, code, created_at FROM invites WHERE to_id = ? AND created_at > ? ORDER BY created_at DESC LIMIT 20', me.id, now() - INVITE_TTL);
  const invites = [];
  for (const r of rows) {
    const room = roomByCode(r.code);
    if (!room) continue; // the room is gone, so the invite is stale
    invites.push({ id: r.id, from: publicUser(getUser(r.from_id)), code: r.code, room, createdAt: r.created_at });
  }
  res.json({ invites });
}));

api.post('/invites', wrap((req, res) => {
  const me = auth(req);
  rateLimit(`inv:${me.id}`, 30, 60_000);
  const to = str(req.body.userId, 'User', 40);
  const code = str(req.body.code, 'Room code', 4, 4).toUpperCase();
  if (!areFriends(me.id, to)) throw bad('You can only invite friends.');
  const room = roomByCode(code);
  if (!room) throw bad('That room is no longer open.');
  run('DELETE FROM invites WHERE from_id = ? AND to_id = ?', me.id, to);
  run('INSERT INTO invites (from_id, to_id, code, game, created_at) VALUES (?, ?, ?, ?, ?)', me.id, to, code, room.game, now());
  res.json({ ok: true });
}));

api.delete('/invites/:id', wrap((req, res) => {
  const me = auth(req);
  run('DELETE FROM invites WHERE id = ? AND to_id = ?', Number(req.params.id) || 0, me.id);
  res.json({ ok: true });
}));

api.get('/rooms/:code', wrap((req, res) => {
  const me = maybeAuth(req);
  const room = roomByCode(req.params.code);
  if (!room || (me && closedTo(room.code, me.id))) throw new HttpError(404, 'Room not found.');
  res.json({ room });
}));

/**
 * What the website and the app need to know about this server before anyone signs in: where the app can
 * be got (null for a store it is not in yet), whether the server can send email, which decides whether
 * they offer an email address and a forgot-password link at all, and the creator side. `open` says
 * whether it is offered, which decides what the website shows and whether the app points to it. `kept`
 * says whether anything made there is stored, as it always may be while it is open: only without any do
 * the privacy policy and the terms leave it out.
 */
api.get('/app', wrap((_req, res) => {
  res.json({ stores: readAppLinks(env.app).stores, email: mailReady(), creators: { open: env.creators.open, kept: env.creators.open || creatorWorkKept() } });
}));

// ---------------------------------------------------------------- levels

interface LevelRow {
  id: number;
  game: string;
  creator_id: string;
  name: string;
  data: string;
  status: string;
  /** When its creator last sent it for approval, and what an admin wrote when refusing it. See review.ts. */
  asked_at: number;
  review_note: string;
  featured: number;
  plays: number;
  likes: number;
  created_at: number;
  updated_at: number;
  creator_name?: string;
  creator_username?: string;
  /** What the person asking has done with the level. Only LEVEL_SELECT_FOR fills these in. */
  liked?: number;
  saved?: number;
  played?: number;
}

function levelCard(r: LevelRow) {
  return {
    id: r.id,
    game: r.game,
    gameName: getGame(r.game)?.name ?? r.game,
    name: r.name,
    status: r.status,
    // Only its creator and the admins ever get a level that is waiting or was refused.
    ...(r.status === 'pending' ? { askedAt: r.asked_at } : r.status === 'refused' ? { reviewNote: r.review_note } : {}),
    featured: !!r.featured,
    plays: r.plays,
    likes: r.likes,
    liked: !!r.liked,
    saved: !!r.saved,
    played: !!r.played,
    creator: r.creator_name ?? '',
    creatorUsername: r.creator_username ?? '',
    creatorId: r.creator_id,
    thumbUrl: `/api/levels/${r.id}/thumb.png?v=${r.updated_at}`,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const LEVEL_SELECT = 'SELECT l.*, u.display_name AS creator_name, u.username AS creator_username FROM levels l JOIN users u ON u.id = l.creator_id';

/**
 * The same, with whether the person asking has liked, saved and played each level. It takes their id
 * three times, ahead of every other value; with nobody signed in, pass VIEWER(undefined), which matches no one.
 */
const LEVEL_SELECT_FOR = `SELECT l.*, u.display_name AS creator_name, u.username AS creator_username,
  EXISTS (SELECT 1 FROM level_likes x WHERE x.level_id = l.id AND x.user_id = ?) AS liked,
  EXISTS (SELECT 1 FROM level_saves x WHERE x.level_id = l.id AND x.user_id = ?) AS saved,
  EXISTS (SELECT 1 FROM level_plays x WHERE x.level_id = l.id AND x.user_id = ?) AS played
  FROM levels l JOIN users u ON u.id = l.creator_id`;
const VIEWER = (me: UserRow | null | undefined): string[] => Array(3).fill(me?.id ?? '');

/** Parse and sanity-check a level sent by a client. Game rules are checked separately. */
function readLevel(body: any): { game: GameDef; level: LevelData } {
  const lv = body?.level;
  if (!lv || typeof lv !== 'object') throw bad('Level is missing');
  const game = getGame(String(lv.game));
  if (!game) throw bad('Unknown game');
  if (!Array.isArray(lv.tiles) || lv.tiles.length > 600 || lv.tiles.some((r: unknown) => typeof r !== 'string' || r.length > 600)) throw bad('Level tiles are malformed');
  if (JSON.stringify(lv).length > 200_000) throw bad('Level is too large');
  const level: LevelData = {
    game: game.id,
    name: clean(str(lv.name, 'Level name', 40), 'level name'),
    w: int(lv.w, 'Width', 1, 600),
    h: int(lv.h, 'Height', 1, 600),
    tiles: lv.tiles,
    ...(lv.props && typeof lv.props === 'object' ? { props: lv.props } : {}),
    ...(lv.skin && typeof lv.skin === 'object' ? { skin: lv.skin } : {}),
  };
  return { game, level };
}

function ownLevel(req: Request): { me: UserRow; row: LevelRow } {
  const me = auth(req);
  const row = one<LevelRow>('SELECT * FROM levels WHERE id = ?', Number(req.params.id) || 0);
  if (!row || row.status === 'removed') throw new HttpError(404, 'Level not found.');
  if (row.creator_id !== me.id && !me.is_admin) throw new HttpError(403, 'That is not your level.');
  return { me, row };
}

/**
 * The published levels. `sort` picks the order: Popular unless it says otherwise, which is what the last two
 * weeks brought a level, with the levels an admin featured ahead of the rest; `top` for a level's whole life;
 * `new` for the newest first. `saved` gives only the levels the person asking has saved, last saved first.
 * What a play, a like and a save are worth is in gallery.ts.
 */
api.get('/levels', wrap((req, res) => {
  const me = maybeAuth(req);
  const where = ["l.status = 'published'", 'u.banned = 0'];
  const params: (string | number)[] = [];
  const orderParams: (string | number)[] = [];
  if (me) {
    where.push('l.creator_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id = ?)');
    params.push(me.id);
  }
  if (req.query.game) {
    where.push('l.game = ?');
    params.push(String(req.query.game));
  }
  if (req.query.creator) {
    where.push('u.username = ?');
    params.push(String(req.query.creator));
  }
  if (req.query.featured) where.push('l.featured = 1');
  if (req.query.q) {
    where.push('l.name LIKE ?');
    params.push(`%${String(req.query.q).replace(/[%_]/g, '').slice(0, 40)}%`);
  }
  let order: string;
  if (req.query.saved) {
    if (!me) throw new HttpError(401, 'Please sign in.');
    where.push('l.id IN (SELECT level_id FROM level_saves WHERE user_id = ?)');
    params.push(me.id);
    order = '(SELECT created_at FROM level_saves WHERE user_id = ? AND level_id = l.id) DESC, l.id DESC';
    orderParams.push(me.id);
  } else if (req.query.sort === 'new') {
    order = 'l.created_at DESC, l.id DESC';
  } else if (req.query.sort === 'top') {
    order = `${TOP} DESC, l.created_at DESC, l.id DESC`;
  } else {
    const recent = popular(now() - RECENT_MS);
    order = `l.featured DESC, ${recent.sql} DESC, ${TOP} DESC, l.created_at DESC, l.id DESC`;
    orderParams.push(...recent.params);
  }
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 30));
  const rows = all<LevelRow>(`${LEVEL_SELECT_FOR} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${limit}`, ...VIEWER(me), ...params, ...orderParams);
  res.json({ levels: rows.map(levelCard) });
}));

/** What Publish will do for the person asking: `free` when their levels go live at once, and their level on the waiting list if one is there. */
api.get('/me/publishing', wrap((req, res) => {
  creatorSide();
  const me = auth(req);
  res.json({ free: publishesFreely(me), waiting: waitingLevelOf(me.id) });
}));

api.get('/levels/mine', wrap((req, res) => {
  creatorSide();
  const me = auth(req);
  const rows = all<LevelRow>(`${LEVEL_SELECT} WHERE l.creator_id = ? AND l.status != 'removed' ORDER BY l.updated_at DESC`, me.id);
  res.json({ levels: rows.map(levelCard) });
}));

api.post('/levels/validate', wrap((req, res) => {
  creatorSide();
  const { game, level } = readLevel(req.body);
  res.json({ errors: validateLevel(game, level) });
}));

api.post('/levels/generate', wrap((req, res) => {
  creatorSide();
  const game = getGame(str(req.body.game, 'Game', 40));
  if (!game) throw bad('Unknown game');
  const seed = Number.isInteger(req.body.seed) ? req.body.seed : Math.floor(Math.random() * 0x7fffffff);
  const difficulty = req.body.difficulty === undefined ? 2 : int(req.body.difficulty, 'Difficulty', 1, 5);
  res.json({ level: game.generate(seed, difficulty), seed });
}));

api.get('/levels/:id', wrap((req, res) => {
  const me = maybeAuth(req);
  const row = one<LevelRow>(`${LEVEL_SELECT_FOR} WHERE l.id = ?`, ...VIEWER(me), Number(req.params.id) || 0);
  if (!row || row.status === 'removed') throw new HttpError(404, 'Level not found.');
  if (row.status !== 'published' && row.creator_id !== me?.id && !me?.is_admin) throw new HttpError(404, 'Level not found.');
  res.json({ level: { ...levelCard(row), mine: row.creator_id === me?.id, data: JSON.parse(row.data) } });
}));

api.post('/levels', wrap((req, res) => {
  creatorSide();
  const me = mayPost(auth(req));
  rateLimit(`lvl:${me.id}`, 60, 60_000);
  const n = one<{ n: number }>("SELECT COUNT(*) AS n FROM levels WHERE creator_id = ? AND status != 'removed'", me.id)!.n;
  if (n >= 500) throw bad('You have reached the limit of 500 levels.');
  const { game, level } = readLevel(req.body);
  const r = run('INSERT INTO levels (game, creator_id, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    game.id, me.id, level.name, JSON.stringify(level), now(), now());
  res.json({ id: r.id, errors: validateLevel(game, level) });
}));

/**
 * Rename a level without opening it in the editor. The name is kept twice, in the list's own column and
 * inside the level, and both change. Nothing else about the level does: its layout, whether it is
 * published, and its plays and likes stay as they are.
 */
api.patch('/levels/:id', wrap((req, res) => {
  creatorSide();
  const { me, row } = ownLevel(req);
  mayPost(me);
  const name = clean(str(req.body?.name, 'Level name', 40), 'level name');
  run('UPDATE levels SET name = ?, data = ?, updated_at = ? WHERE id = ?', name, JSON.stringify({ ...JSON.parse(row.data), name }), now(), row.id);
  res.json({ id: row.id, name });
}));

api.put('/levels/:id', wrap((req, res) => {
  creatorSide();
  const { me, row } = ownLevel(req);
  mayPost(me);
  const { game, level } = readLevel(req.body);
  if (game.id !== row.game) throw bad('A level cannot move to another game.');
  const errors = validateLevel(game, level);
  // A published level must stay playable, and so must one an admin is about to look at; a draft may be saved half-finished.
  if (row.status === 'published' && errors.length) throw bad(`Published levels must stay playable: ${errors[0]}`);
  if (row.status === 'pending' && errors.length) throw bad(`A level that is waiting for approval must stay playable: ${errors[0]}`);
  run('UPDATE levels SET name = ?, data = ?, updated_at = ? WHERE id = ?', level.name, JSON.stringify(level), now(), row.id);
  res.json({ id: row.id, errors });
}));

/**
 * Publish a level. It is live at once for a creator who has had a level approved; a new creator's level
 * waits for an admin first. `status` in the answer says which happened: published or pending. See review.ts.
 */
api.post('/levels/:id/publish', wrap((req, res) => {
  creatorSide();
  const { me, row } = ownLevel(req);
  mayPost(me);
  const game = getGame(row.game);
  if (!game) throw bad('Unknown game');
  const errors = validateLevel(game, JSON.parse(row.data));
  if (errors.length) return res.status(400).json({ error: `Fix these before publishing: ${errors.join('; ')}`, errors });
  clean(row.name, 'level name');
  res.json({ ok: true, status: publishOrAsk(row, me) });
}));

/** Back to a draft: takes a published level out of the gallery, or a waiting one off the waiting list. */
api.post('/levels/:id/unpublish', wrap((req, res) => {
  creatorSide();
  const { row } = ownLevel(req);
  run("UPDATE levels SET status = 'draft', featured = 0, updated_at = ? WHERE id = ?", now(), row.id);
  res.json({ ok: true });
}));

api.delete('/levels/:id', wrap((req, res) => {
  creatorSide();
  const { row } = ownLevel(req);
  run('DELETE FROM levels WHERE id = ?', row.id);
  res.json({ ok: true });
}));

/**
 * The level a like or a save is about, and which way the call leaves it: `on` in the body says so, and without
 * it the call flips whatever is there. Only a published level can be liked or saved. A like or a save that is
 * already there can be taken back whatever has become of the level since.
 */
function likeOrSave(req: Request, table: 'level_likes' | 'level_saves', me: UserRow): { level: { id: number; creator_id: string }; has: boolean; want: boolean } {
  const level = one<{ id: number; creator_id: string; status: string }>('SELECT id, creator_id, status FROM levels WHERE id = ?', Number(req.params.id) || 0);
  if (!level || level.status === 'removed') throw new HttpError(404, 'Level not found.');
  const has = !!one(`SELECT 1 FROM ${table} WHERE user_id = ? AND level_id = ?`, me.id, level.id);
  const want = typeof req.body?.on === 'boolean' ? req.body.on : !has;
  if (want && level.status !== 'published') throw new HttpError(404, 'Level not found.');
  return { level, has, want };
}

/**
 * Like a level, or take the like back. A like has to come from someone who has played the level, and never
 * from its creator: see gallery.ts. Taking one back is always allowed.
 */
api.post('/levels/:id/like', wrap((req, res) => {
  const me = auth(req);
  rateLimit(`like:${me.id}`, 120, 10 * 60_000);
  const { level, has, want } = likeOrSave(req, 'level_likes', me);
  if (want && !has) {
    if (level.creator_id === me.id) throw bad('You cannot like your own level.');
    if (!hasPlayed(me.id, level.id)) throw new HttpError(403, 'Play this level once, then you can like it.');
    run('INSERT INTO level_likes (user_id, level_id, created_at) VALUES (?, ?, ?)', me.id, level.id, now());
  } else if (!want && has) {
    run('DELETE FROM level_likes WHERE user_id = ? AND level_id = ?', me.id, level.id);
  }
  run('UPDATE levels SET likes = (SELECT COUNT(*) FROM level_likes WHERE level_id = ?) WHERE id = ?', level.id, level.id);
  res.json({ liked: want, likes: one<{ likes: number }>('SELECT likes FROM levels WHERE id = ?', level.id)!.likes });
}));

/** Keep a level in the person's own list, or take it out again. Anyone with a profile can, before playing it too. */
api.post('/levels/:id/save', wrap((req, res) => {
  const me = auth(req);
  rateLimit(`save:${me.id}`, 120, 10 * 60_000);
  const { level, has, want } = likeOrSave(req, 'level_saves', me);
  if (want && !has) {
    const n = one<{ n: number }>('SELECT COUNT(*) AS n FROM level_saves WHERE user_id = ?', me.id)!.n;
    if (n >= MAX_SAVED) throw bad(`You have ${MAX_SAVED} saved levels, which is the most there can be. Take one out to save another.`);
    run('INSERT INTO level_saves (user_id, level_id, created_at) VALUES (?, ?, ?)', me.id, level.id, now());
  } else if (!want && has) {
    run('DELETE FROM level_saves WHERE user_id = ? AND level_id = ?', me.id, level.id);
  }
  res.json({ saved: want });
}));

api.post('/levels/:id/report', wrap((req, res) => {
  auth(req);
  const level = one<{ id: number; name: string }>("SELECT id, name FROM levels WHERE id = ? AND status = 'published'", Number(req.params.id) || 0);
  if (!level) throw new HttpError(404, 'Level not found.');
  sendReport(req, { level });
  res.json({ ok: true });
}));

api.get('/levels/:id/thumb.png', wrap((req, res) => {
  const row = one<LevelRow>('SELECT * FROM levels WHERE id = ?', Number(req.params.id) || 0);
  const game = row && getGame(row.game);
  if (!row || !game || row.status === 'removed') throw new HttpError(404, 'Level not found.');
  sendPng(res, levelBitmap(game, JSON.parse(row.data)), 3600);
}));

/** Picture of the first screen of a level, drawn from the game's tile legend. */
export function levelBitmap(game: GameDef, lv: LevelData): Bitmap {
  const legend = new Map(game.tiles.map((t) => [t.ch, t]));
  const first = game.tiles.find((t) => t.sprite && game.sprites[t.sprite]);
  const ts = first ? game.sprites[first.sprite!].length : 16;
  const cols = Math.min(lv.w, 24);
  const palette = lv.skin?.colors ? { ...game.palette, ...lv.skin.colors } : game.palette;
  const bmp = new Bitmap(cols * ts, lv.h * ts, legend.get('.')?.color ?? '#0c0d14');
  for (let y = 0; y < lv.h; y++) {
    const row = lv.tiles[y] ?? '';
    for (let x = 0; x < cols; x++) {
      const t = legend.get(row[x]);
      if (!t) continue;
      const rows = t.sprite ? lv.skin?.sprites?.[t.sprite] ?? game.sprites[t.sprite] : undefined;
      if (rows) bmp.stamp(rows, palette, x * ts, y * ts);
      else if (t.color && t.ch !== '.') bmp.fill(x * ts, y * ts, ts, ts, t.color);
    }
  }
  return bmp;
}

// ---------------------------------------------------------------- leaderboards

api.get('/leaderboard', wrap((req, res) => {
  const me = maybeAuth(req);
  const game = String(req.query.game ?? 'all');
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 50));
  let ids: string[] | null = null;
  if (req.query.scope === 'friends') {
    if (!me) throw new HttpError(401, 'Please sign in.');
    ids = [me.id, ...all<{ friend_id: string }>("SELECT friend_id FROM friends WHERE user_id = ? AND status = 'accepted'", me.id).map((r) => r.friend_id)];
  }
  const inList = ids ? ` AND s.user_id IN (${ids.map(() => '?').join(',')})` : '';
  let rows: { user_id: string; score: number; plays: number }[];
  if (game === 'all') {
    // Overall rank: the sum of each player's best score in every game.
    rows = all(
      `SELECT user_id, SUM(best) AS score, SUM(plays) AS plays FROM (
         SELECT s.user_id, s.game, MAX(s.score) AS best, COUNT(*) AS plays FROM scores s WHERE 1 = 1${inList} GROUP BY s.user_id, s.game
       ) GROUP BY user_id ORDER BY score DESC LIMIT ${limit}`, ...(ids ?? []));
  } else {
    if (!getGame(game)) throw bad('Unknown game');
    const level = req.query.level ? String(req.query.level) : '';
    rows = all(
      `SELECT s.user_id, MAX(s.score) AS score, COUNT(*) AS plays FROM scores s WHERE s.game = ?${level ? ' AND s.level_key = ?' : ''}${inList}
       GROUP BY s.user_id ORDER BY score DESC LIMIT ${limit}`, ...[game, ...(level ? [level] : []), ...(ids ?? [])]);
  }
  const hidden = new Set(me ? all<{ blocked_id: string }>('SELECT blocked_id FROM blocks WHERE user_id = ?', me.id).map((r) => r.blocked_id) : []);
  const entries = [];
  let rank = 0;
  for (const r of rows) {
    const u = one<UserRow>('SELECT * FROM users WHERE id = ?', r.user_id);
    if (!u || u.banned) continue;
    rank++;
    // People this player blocked are left out, but everyone else keeps their true place.
    if (hidden.has(u.id)) continue;
    entries.push({ rank, user: personCard(u), score: r.score, plays: r.plays, me: u.id === me?.id });
  }
  res.json({ entries });
}));

// ---------------------------------------------------------------- news

api.get('/news', wrap((req, res) => {
  const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 20));
  res.json({ news: all(`SELECT id, kind, title, body, link, pinned, created_at AS createdAt FROM news ORDER BY pinned DESC, created_at DESC LIMIT ${limit}`) });
}));

// ---------------------------------------------------------------- creator profiles

/** The sites a creator can be supported on, for the profile form. */
api.get('/support/sites', wrap((_req, res) => {
  creatorSide();
  res.json({ sites: supportSites() });
}));

api.get('/users/:username', wrap((req, res) => {
  creatorSide();
  const me = maybeAuth(req);
  const u = one<UserRow>('SELECT * FROM users WHERE username = ?', req.params.username);
  if (!u || u.banned) throw new HttpError(404, 'Creator not found.');
  // The level they pinned comes first, then the rest in the order they chose for their page.
  const orders: Record<LevelOrderId, string> = {
    popular: 'l.featured DESC, l.plays DESC, l.created_at DESC',
    new: 'l.created_at DESC, l.id DESC',
    name: 'l.name COLLATE NOCASE, l.id',
  };
  const order = orders[isLevelOrder(u.level_order) ? u.level_order : 'popular'];
  const levels = all<LevelRow>(`${LEVEL_SELECT} WHERE l.creator_id = ? AND l.status = 'published' ORDER BY l.id = ? DESC, ${order} LIMIT 60`, u.id, u.pinned_level);
  const totals = one<{ n: number; plays: number; likes: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(plays), 0) AS plays, COALESCE(SUM(likes), 0) AS likes FROM levels WHERE creator_id = ? AND status = 'published'", u.id)!;
  const assets = all<{ id: number; name: string }>('SELECT id, name FROM assets WHERE creator_id = ? AND is_public = 1 ORDER BY created_at DESC LIMIT 40', u.id);
  res.json({
    user: publicUser(u),
    // Only here, for the website's creator page. Nothing else that is sent about another player carries them.
    support: supportLinks(u.support),
    blocked: !!me && hasBlocked(me.id, u.id),
    // A pin only shows while the level is still theirs and published, because only those are listed here.
    levels: levels.map((l) => ({ ...levelCard(l), pinned: l.id === u.pinned_level })),
    assets: assets.map((a) => ({ ...a, imageUrl: `/api/assets/${a.id}/image.png` })),
    stats: { levels: totals.n, plays: totals.plays, likes: totals.likes },
  });
}));

// ---------------------------------------------------------------- assets (pixel sprites)

interface AssetRow { id: number; creator_id: string; name: string; data: string; is_public: number; created_at: number; creator_name?: string }

function assetCard(a: AssetRow, withData: boolean) {
  return {
    id: a.id,
    name: a.name,
    isPublic: !!a.is_public,
    creator: a.creator_name ?? '',
    imageUrl: `/api/assets/${a.id}/image.png?v=${a.created_at}`,
    createdAt: a.created_at,
    ...(withData ? { sprite: JSON.parse(a.data) } : {}),
  };
}

/** Showing a sprite to everyone opens once the creator's first level has been approved: see review.ts. */
function mayShare(me: UserRow): void {
  if (!publishesFreely(me)) throw new HttpError(403, 'You can share sprites with the community once your first level has been approved.');
}

api.get('/assets', wrap((req, res) => {
  creatorSide();
  const me = maybeAuth(req);
  const q = req.query.q ? `%${String(req.query.q).replace(/[%_]/g, '').slice(0, 30)}%` : null;
  let rows: AssetRow[];
  if (req.query.scope === 'mine') {
    if (!me) throw new HttpError(401, 'Please sign in.');
    rows = all(`SELECT a.*, u.display_name AS creator_name FROM assets a JOIN users u ON u.id = a.creator_id WHERE a.creator_id = ?${q ? ' AND a.name LIKE ?' : ''} ORDER BY a.created_at DESC LIMIT 200`, ...(q ? [me.id, q] : [me.id]));
  } else {
    rows = all(`SELECT a.*, u.display_name AS creator_name FROM assets a JOIN users u ON u.id = a.creator_id WHERE a.is_public = 1 AND u.banned = 0${q ? ' AND a.name LIKE ?' : ''} ORDER BY a.created_at DESC LIMIT 200`, ...(q ? [q] : []));
  }
  res.json({ assets: rows.map((a) => assetCard(a, true)) });
}));

api.post('/assets', wrap((req, res) => {
  creatorSide();
  const me = mayPost(auth(req));
  rateLimit(`asset:${me.id}`, 60, 60_000);
  const n = one<{ n: number }>('SELECT COUNT(*) AS n FROM assets WHERE creator_id = ?', me.id)!.n;
  if (n >= 500) throw bad('You have reached the limit of 500 sprites.');
  if (req.body.isPublic) mayShare(me);
  const sprite = cleanSprite(req.body.sprite);
  const r = run('INSERT INTO assets (creator_id, name, data, is_public, created_at) VALUES (?, ?, ?, ?, ?)',
    me.id, clean(str(req.body.name, 'Name', 40), 'sprite name'), JSON.stringify(sprite), req.body.isPublic ? 1 : 0, now());
  res.json({ id: r.id });
}));

api.put('/assets/:id', wrap((req, res) => {
  creatorSide();
  const me = mayPost(auth(req));
  const a = one<AssetRow>('SELECT * FROM assets WHERE id = ?', Number(req.params.id) || 0);
  if (!a || a.creator_id !== me.id) throw new HttpError(404, 'Sprite not found.');
  // A sprite that is shared already may stay shared.
  if (req.body.isPublic && !a.is_public) mayShare(me);
  const sprite = cleanSprite(req.body.sprite);
  run('UPDATE assets SET name = ?, data = ?, is_public = ?, created_at = ? WHERE id = ?', clean(str(req.body.name, 'Name', 40), 'sprite name'), JSON.stringify(sprite), req.body.isPublic ? 1 : 0, now(), a.id);
  res.json({ ok: true });
}));

api.delete('/assets/:id', wrap((req, res) => {
  creatorSide();
  const me = auth(req);
  const a = one<AssetRow>('SELECT * FROM assets WHERE id = ?', Number(req.params.id) || 0);
  if (!a || (a.creator_id !== me.id && !me.is_admin)) throw new HttpError(404, 'Sprite not found.');
  run('DELETE FROM assets WHERE id = ?', a.id);
  res.json({ ok: true });
}));

api.get('/assets/:id/image.png', wrap((req, res) => {
  creatorSide();
  const a = one<AssetRow>('SELECT * FROM assets WHERE id = ?', Number(req.params.id) || 0);
  if (!a) throw new HttpError(404, 'Sprite not found.');
  const sprite = cleanSprite(JSON.parse(a.data));
  const w = sprite.rows[0].length;
  const scale = Math.max(1, Math.floor(128 / Math.max(w, sprite.rows.length)));
  const bmp = new Bitmap(w * scale, sprite.rows.length * scale);
  bmp.stamp(sprite.rows, sprite.palette, 0, 0, scale);
  sendPng(res, bmp, 3600);
}));

// ---------------------------------------------------------------- AI generators

/**
 * Making a level or a sprite from a typed description. The server offers it only where AI_GENERATORS is on.
 * Otherwise the website shows nothing of it, and the requests are refused here as well, so that hiding the
 * page is not the only thing in the way. The built-in generators that take no description are not part of
 * this: POST /levels/generate works either way. The generators are part of the creator studio, so they are
 * off wherever the creator side is, whatever AI_GENERATORS says.
 */
const SWITCHED_OFF = 'The AI generators are switched off on this server.';
const aiOffered = (): boolean => env.creators.open && env.ai.offered;

/**
 * AI generation costs money per call, so it needs a real account. The rate limit here only slows a flood of
 * requests; what the generators may cost is capped by the limits in ai-limits.ts.
 */
function aiUser(req: Request): UserRow {
  if (!aiOffered()) throw new HttpError(403, SWITCHED_OFF);
  const me = auth(req);
  if (me.is_guest) throw new HttpError(403, 'Create an account to use the AI generators.');
  rateLimit(`ai:${me.id}`, 12, 10 * 60_000);
  return me;
}

/** Whether a request would be put to Claude at all: the generators are offered, Claude is set up, and no limit is at zero. */
const aiOn = (): boolean => aiOffered() && aiConfigured() && limitsAllowAi();

/**
 * What the website goes by: whether to show the generators at all (`offered`), whether Claude answers
 * them (`enabled`), and what this account has left today.
 */
function aiStatus(me: UserRow | null) {
  const mine = aiOffered() && me && !me.is_guest ? allowance(me.id) : null;
  return { offered: aiOffered(), enabled: aiOn(), limit: env.ai.dailyLimit, left: mine ? mine.left : null, nextAt: mine ? mine.nextAt : null, budgetLeft: budgetLeft() };
}

/** "5 minutes", "1 hour", "3 hours": a wait, rounded up. */
function wait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/**
 * One generation, kept inside the limits. Claude is asked only while the account has a generation left
 * today and the month's budget is not used up. Otherwise the built-in generator answers and says why.
 */
async function generate<T>(me: UserRow, kind: AiKind, ask: () => Promise<AiResult<T>>, builtin: (why: string) => AiResult<T>): Promise<AiResult<T>> {
  if (!aiConfigured()) return ask(); // It answers with the built-in generator and says that AI is not set up.
  if (!limitsAllowAi()) return builtin('AI generation is not available on this server.');
  const id = start(me.id, kind);
  if (id === 'budget') {
    const back = new Date(monthStart(now(), 1)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
    return builtin(`The AI generators have used up this month's budget on this server and are back on ${back}.`);
  }
  if (id === 'daily') {
    const { limit, nextAt } = allowance(me.id);
    return builtin(`You have used your ${limit} AI ${limit === 1 ? 'generation' : 'generations'} for today. The next one is free in about ${wait((nextAt ?? now()) - now())}.`);
  }
  let made: AiResult<T> | undefined;
  try {
    made = await ask();
    return made;
  } finally {
    // Counted once Claude has answered at all, also when its answer could not be used: that was paid for too.
    finish(id, made && made.answers > 0 ? made.micros : null);
  }
}

api.get('/ai/status', wrap((req, res) => {
  res.json(aiStatus(maybeAuth(req)));
}));

api.post('/ai/level', wrap(async (req, res) => {
  const me = aiUser(req);
  const game = getGame(str(req.body.game, 'Game', 40));
  if (!game) throw bad('Unknown game');
  const prompt = str(req.body.prompt, 'Description', 600, 3);
  const difficulty = req.body.difficulty === undefined ? 2 : int(req.body.difficulty, 'Difficulty', 1, 5);
  const r = await generate(me, 'level', () => aiLevel(game, prompt, difficulty), (why) => freeLevel(game, prompt, difficulty, why));
  res.json({ level: { ...r.value, name: safeName(r.value.name, 'New level') }, source: r.source, note: r.note ?? null, ai: aiStatus(me) });
}));

api.post('/ai/sprite', wrap(async (req, res) => {
  const me = aiUser(req);
  const prompt = str(req.body.prompt, 'Description', 400, 3);
  const w = req.body.w === undefined ? 16 : int(req.body.w, 'Width', 4, 32);
  const h = req.body.h === undefined ? 16 : int(req.body.h, 'Height', 4, 32);
  const r = await generate(me, 'sprite', () => aiSprite(prompt, w, h), (why) => freeSprite(prompt, w, h, why));
  res.json({ name: safeName(r.value.name, 'Sprite'), sprite: r.value.sprite, source: r.source, note: r.note ?? null, ai: aiStatus(me) });
}));

// ---------------------------------------------------------------- admin

api.get('/admin/stats', wrap((req, res) => {
  admin(req);
  const n = (sql: string, ...p: (string | number)[]) => one<{ n: number }>(sql, ...p)?.n ?? 0;
  // Matches as the Analytics tab counts them, so that the two pages agree: every match that was started,
  // today by the UTC day and all time since counting began. See stats.ts.
  const matches = matchesCounted();
  res.json({
    users: n('SELECT COUNT(*) AS n FROM users'),
    guests: n('SELECT COUNT(*) AS n FROM users WHERE is_guest = 1'),
    creators: n('SELECT COUNT(*) AS n FROM users WHERE is_creator = 1'),
    online: n('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', now() - ONLINE_MS),
    levelsPublished: n("SELECT COUNT(*) AS n FROM levels WHERE status = 'published'"),
    levelsDraft: n("SELECT COUNT(*) AS n FROM levels WHERE status = 'draft'"),
    matches: matches.ever,
    matchesToday: matches.today,
    openReports: n("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'"),
    // What the AI generators have cost this calendar month, in millionths of a dollar, against the month's budget.
    // Whether the creator side is offered at all: see creatorSide above.
    creatorsOpen: env.creators.open,
    ai: { offered: aiOffered(), enabled: aiOn(), generations: generationsThisMonth(), spentMicros: spentThisMonth(), budgetMicros: env.ai.monthlyBudgetMicros, dailyLimit: env.ai.dailyLimit },
    live: roomStats(),
  });
}));

/**
 * What the Analytics tab shows for the last 7, 30 or 90 days: players, games and how busy the server was.
 * All of it is totals that name nobody. See stats.ts.
 */
api.get('/admin/analytics', wrap((req, res) => {
  admin(req);
  const asked = Number(req.query.days);
  res.json(report(PERIODS.find((d) => d === asked) ?? PERIODS[1], roomStats()));
}));

api.get('/admin/users', wrap((req, res) => {
  admin(req);
  // A name is looked for as it was typed. The @ that the apps show before a username is left out, and an
  // underscore stands for itself: every guest is called player_ and six digits, and that is the name a
  // person gives when they write in about their profile.
  const typed = req.query.q ? String(req.query.q).trim().replace(/^@/, '').slice(0, 30) : '';
  const q = typed ? `%${typed.replace(/[!%_]/g, '!$&')}%` : null;
  const rows = all<UserRow>(`SELECT * FROM users${q ? " WHERE username LIKE ? ESCAPE '!' OR display_name LIKE ? ESCAPE '!'" : ''} ORDER BY created_at DESC LIMIT 100`, ...(q ? [q, q] : []));
  const approved = new Set(all<{ user_id: string }>('SELECT user_id FROM approved_creators').map((r) => r.user_id));
  res.json({ users: rows.map((u) => ({ ...publicUser(u), isGuest: !!u.is_guest, isAdmin: !!u.is_admin, banned: !!u.banned, lastSeen: u.last_seen, approved: approved.has(u.id) })) });
}));

api.patch('/admin/users/:id', wrap((req, res) => {
  const me = admin(req);
  const u = getUser(req.params.id);
  const b = req.body ?? {};
  if (u.id === me.id && (b.isAdmin === false || b.banned === true)) throw bad('You cannot remove your own admin access or suspend yourself.');
  if (typeof b.isCreator === 'boolean') run('UPDATE users SET is_creator = ? WHERE id = ?', b.isCreator ? 1 : 0, u.id);
  // Whether their levels go live without waiting for an admin. Levels that are published already stay.
  if (typeof b.approved === 'boolean') setApproved(u.id, b.approved);
  if (typeof b.isAdmin === 'boolean') run('UPDATE users SET is_admin = ? WHERE id = ?', b.isAdmin ? 1 : 0, u.id);
  if (typeof b.banned === 'boolean') {
    run('UPDATE users SET banned = ? WHERE id = ?', b.banned ? 1 : 0, u.id);
    if (b.banned) {
      run('DELETE FROM sessions WHERE user_id = ?', u.id);
      run("UPDATE reports SET status = 'closed' WHERE user_id = ?", u.id);
      removeFromRooms(u.id, 'THIS ACCOUNT IS SUSPENDED.');
    }
  }
  // For an offensive name or picture: wipes what the player wrote about themselves and leaves the account alone.
  if (b.resetProfile === true) {
    run("UPDATE users SET display_name = ?, bio = '', avatar = '', links = '[]', support = '[]' WHERE id = ?", `Player ${Math.floor(1000 + Math.random() * 9000)}`, u.id);
  }
  res.json({ ok: true });
}));

/**
 * Delete someone's account for them, after they asked for it at the support address. That is the way
 * out for a guest profile on a phone that no longer has the app, which has no password to sign in with
 * on the website, and for an account whose owner cannot sign in. It removes exactly what deleting it
 * yourself removes. It is also how a profile of someone under the minimum age (MIN_AGE in the engine)
 * is deleted, as the terms and the privacy policy say it will be.
 */
api.delete('/admin/users/:id', wrap((req, res) => {
  const me = admin(req);
  const u = getUser(req.params.id);
  if (u.id === me.id) throw bad('Delete your own account under Profile, where it asks for your password.');
  if (u.is_admin) throw bad('Remove their admin access first.');
  deleteAccount(u.id);
  removeFromRooms(u.id, 'THIS ACCOUNT WAS DELETED.');
  res.json({ ok: true });
}));

api.get('/admin/levels', wrap((req, res) => {
  admin(req);
  const status = ['draft', 'pending', 'refused', 'published', 'removed'].includes(String(req.query.status)) ? String(req.query.status) : 'published';
  // The waiting list is answered in the order the levels were sent, so that nobody waits behind a later one.
  const rows = status === 'pending'
    ? all<LevelRow>(`${LEVEL_SELECT} WHERE ${WAITING} ORDER BY l.asked_at, l.id LIMIT 200`)
    : all<LevelRow>(`${LEVEL_SELECT} WHERE l.status = ? ORDER BY l.updated_at DESC LIMIT 200`, status);
  res.json({ levels: rows.map(levelCard) });
}));

/** Say yes to a waiting level: it is published, and its creator publishes freely from now on. */
api.post('/admin/levels/:id/approve', wrap((req, res) => {
  admin(req);
  approve(Number(req.params.id) || 0);
  res.json({ ok: true });
}));

/** Say no to a waiting level. The creator sees the reason beside the level and can send it again. */
api.post('/admin/levels/:id/refuse', wrap((req, res) => {
  admin(req);
  refuse(Number(req.params.id) || 0, optStr(req.body?.reason, 'Reason', 300) ?? '');
  res.json({ ok: true });
}));

api.patch('/admin/levels/:id', wrap((req, res) => {
  admin(req);
  const id = Number(req.params.id) || 0;
  if (!one('SELECT 1 FROM levels WHERE id = ?', id)) throw new HttpError(404, 'Level not found.');
  const b = req.body ?? {};
  if (typeof b.featured === 'boolean') run('UPDATE levels SET featured = ? WHERE id = ?', b.featured ? 1 : 0, id);
  if (['draft', 'published', 'removed'].includes(b.status)) {
    run('UPDATE levels SET status = ?, featured = CASE WHEN ? = \'published\' THEN featured ELSE 0 END WHERE id = ?', b.status, b.status, id);
    if (b.status !== 'published') run("UPDATE reports SET status = 'closed' WHERE level_id = ?", id);
  }
  res.json({ ok: true });
}));

function readNews(b: any) {
  const kind = ['news', 'announcement', 'promo'].includes(b?.kind) ? b.kind : 'news';
  const link = optStr(b?.link, 'Link', 200) ?? '';
  if (link && !/^https?:\/\//i.test(link)) throw bad('Link must start with http:// or https://');
  return { kind, title: str(b?.title, 'Title', 80), body: optStr(b?.body, 'Body', 1000) ?? '', link, pinned: b?.pinned ? 1 : 0 };
}

api.post('/admin/news', wrap((req, res) => {
  admin(req);
  const n = readNews(req.body);
  const r = run('INSERT INTO news (kind, title, body, link, pinned, created_at) VALUES (?, ?, ?, ?, ?, ?)', n.kind, n.title, n.body, n.link, n.pinned, now());
  res.json({ id: r.id });
}));

api.put('/admin/news/:id', wrap((req, res) => {
  admin(req);
  const n = readNews(req.body);
  run('UPDATE news SET kind = ?, title = ?, body = ?, link = ?, pinned = ? WHERE id = ?', n.kind, n.title, n.body, n.link, n.pinned, Number(req.params.id) || 0);
  res.json({ ok: true });
}));

api.delete('/admin/news/:id', wrap((req, res) => {
  admin(req);
  run('DELETE FROM news WHERE id = ?', Number(req.params.id) || 0);
  res.json({ ok: true });
}));

api.get('/admin/reports', wrap((req, res) => {
  admin(req);
  const rows = all<{ id: number; level_id: number | null; user_id: string | null; reason: string; seen_name: string; created_at: number; level_name: string | null; game: string | null; reporter: string | null }>(
    `SELECT r.id, r.level_id, r.user_id, r.reason, r.seen_name, r.created_at, l.name AS level_name, l.game, u.username AS reporter
     FROM reports r LEFT JOIN levels l ON l.id = r.level_id LEFT JOIN users u ON u.id = r.reporter_id
     WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 200`);
  res.json({
    reports: rows.map((r) => ({
      id: r.id,
      reason: r.reason,
      /** Empty when the person who sent it has deleted their account since. */
      reporter: r.reporter ?? '',
      createdAt: r.created_at,
      level: r.level_id === null ? null : { id: r.level_id, name: r.level_name, game: r.game, thumbUrl: `/api/levels/${r.level_id}/thumb.png` },
      user: r.user_id === null ? null : { ...personCard(getUser(r.user_id)), seenName: r.seen_name },
    })),
  });
}));

/** For the count beside the Admin link, which every page asks for: open reports, and levels waiting for approval. */
api.get('/admin/reports/count', wrap((req, res) => {
  admin(req);
  res.json({ open: one<{ n: number }>("SELECT COUNT(*) AS n FROM reports WHERE status = 'open'")!.n, waiting: waitingCount() });
}));

api.patch('/admin/reports/:id', wrap((req, res) => {
  admin(req);
  run("UPDATE reports SET status = 'closed' WHERE id = ?", Number(req.params.id) || 0);
  res.json({ ok: true });
}));
