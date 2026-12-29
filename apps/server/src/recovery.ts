/**
 * Getting back into an account whose password was forgotten, by a link sent to its email address.
 *
 * - An address is optional and is used for nothing else. It is private: no other player and no page shows it.
 * - Nothing but the confirmation is sent to an address until its owner has followed that confirmation's
 *   link. A mistyped or made-up address therefore never gets a reset link.
 * - A link carries a long random secret. Only a scrambled copy of it is stored, so the database, or a
 *   backup of it, cannot be used to make a working link.
 * - A reset link works once, for an hour, and only while the account still has the address it was sent to.
 * - Asking for a reset link always gets the same answer, whether or not anything was sent, so the form
 *   cannot be used to find out who has an account or which address belongs to it.
 */
import { createHash } from 'node:crypto';
import { APP_NAME, WORDMARK } from '@retro/engine';
import type { UserRow } from './auth.ts';
import { all, now, one, run, tx } from './db.ts';
import { env } from './env.ts';
import { isAddress, mailReady, sendMail } from './mail.ts';
import { HttpError, bad, hashPassword, newId, underLimit } from './util.ts';

const HOUR_MS = 60 * 60_000;
/** How long a reset link works. */
export const RESET_LINK_MS = HOUR_MS;
/** How long a link that confirms an address works. */
export const CONFIRM_LINK_MS = 24 * HOUR_MS;
/** One account is sent at most this many reset links in an hour, however often they are asked for. */
const RESETS_AN_HOUR = 3;
/** One address can be on several accounts. An email about them lists at most this many. */
const ACCOUNTS_IN_ONE_EMAIL = 5;

export const NO_MAIL = `Email is not set up on this copy of ${APP_NAME}.`;
const DEAD_LINK = 'This link has run out or was already used. Ask for a new one.';

/** An address as it was typed, checked and in lower case. */
export function readEmail(v: unknown): string {
  if (typeof v !== 'string') throw bad('Email address must be text');
  const email = v.trim().toLowerCase();
  if (!isAddress(email)) throw bad('That does not look like an email address');
  return email;
}

// ---------------------------------------------------------------- links

type Kind = 'reset' | 'confirm';

const scrambled = (secret: string): string => createHash('sha256').update(secret).digest('hex');

/** Makes a link for an account and returns its secret, which goes into the email and is not kept. */
function newLink(u: UserRow, kind: Kind, lastsMs: number): string {
  const secret = newId(32);
  run('DELETE FROM mail_links WHERE expires_at <= ?', now());
  run('INSERT INTO mail_links (hash, user_id, kind, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)', scrambled(secret), u.id, kind, u.email, now(), now() + lastsMs);
  return secret;
}

/** The account a link is for, while the link is good: not run out, and sent to the address the account has now. */
function accountOf(secret: unknown, kind: Kind): UserRow {
  const u = typeof secret === 'string' && secret.length > 0 && secret.length <= 100
    ? one<UserRow>('SELECT u.* FROM mail_links l JOIN users u ON u.id = l.user_id WHERE l.hash = ? AND l.kind = ? AND l.expires_at > ? AND l.email = u.email', scrambled(secret), kind, now())
    : undefined;
  if (!u) throw bad(DEAD_LINK);
  return u;
}

/** The website's page for a link. The secret comes after a #, which browsers keep to themselves: it reaches no server and no log on the way. */
const page = (path: string, secret?: string): string => `${env.webOrigin}${path}${secret ? `#${secret}` : ''}`;

// ---------------------------------------------------------------- writing an email

type Part = string | { label: string; url: string };

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * The app's name at the top of an email, drawn as it is everywhere: the word, then a tile for each letter of
 * the second one. In one colour and without pictures, which is what every mail program shows.
 */
const MARK = '<p style="margin:0 0 18px;font:700 13px monospace;letter-spacing:0.1em">'
  + `${esc(WORDMARK.word.toUpperCase())} `
  + [...WORDMARK.code].map((letter) => `<span style="display:inline-block;width:1.5em;margin-right:2px;line-height:1.6;background:#1b1d2a;color:#ffffff;text-align:center;letter-spacing:0">${esc(letter)}</span>`).join('')
  + '</p>';

/** One email from its paragraphs. A link is a button with its address spelled out underneath, for mail programs that show neither. */
function write(to: string, subject: string, parts: Part[]): void {
  const why = `You are getting this email because this address is on a ${APP_NAME} account. ${env.webOrigin}`;
  const text = [...parts.map((p) => (typeof p === 'string' ? p : `${p.label}:\n${p.url}`)), why].join('\n\n');
  const html = [
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f1f1f4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1b1d2a">',
    '<div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border:2px solid #1b1d2a">',
    MARK,
    ...parts.map((p) =>
      typeof p === 'string'
        ? `<p style="margin:0 0 14px">${esc(p)}</p>`
        : `<p style="margin:0 0 6px"><a href="${esc(p.url)}" style="display:inline-block;padding:11px 16px;background:#f2c14e;border:2px solid #1b1d2a;color:#1b1d2a;font-weight:700;text-decoration:none">${esc(p.label)}</a></p>`
          + `<p style="margin:0 0 14px;font-size:12px;color:#5b5f73;overflow-wrap:anywhere">${esc(p.url)}</p>`),
    `<p style="margin:18px 0 0;padding-top:12px;border-top:1px solid #d6d7de;font-size:12px;color:#5b5f73">${esc(why)}</p>`,
    '</div></body></html>',
  ].join('\n');
  sendMail({ to, subject, text, html });
}

// ---------------------------------------------------------------- the address on an account

/** Sends the link that confirms the address an account has. Until it is followed, nothing else goes to that address. */
export function sendConfirmLink(u: UserRow): void {
  if (!u.email || u.email_confirmed_at || !mailReady()) return;
  write(u.email, `Confirm your email address for ${APP_NAME}`, [
    `This address was added to the ${APP_NAME} account @${u.username}. It is used for one thing: sending a link when the account's password has been forgotten.`,
    { label: 'Confirm this address', url: page('/confirm-email', newLink(u, 'confirm', CONFIRM_LINK_MS)) },
    'The link works for 24 hours. If you did not add this address, ignore this email: an address that is not confirmed is never written to again.',
  ]);
}

/**
 * Give an account an address, change it or, with an empty one, take it away. The caller has checked the
 * account's password: whoever sets the address can take the account over with a reset link.
 */
export function setEmail(u: UserRow, next: string): void {
  if (next === u.email) return sendConfirmLink(u);
  if (next && !mailReady()) throw bad(`${NO_MAIL} An address cannot be added.`);
  tx(() => {
    run('UPDATE users SET email = ?, email_confirmed_at = 0 WHERE id = ?', next, u.id);
    // Links sent to the old address stop working with it.
    run('DELETE FROM mail_links WHERE user_id = ?', u.id);
  });
  if (u.email && u.email_confirmed_at) {
    // The owner of the old address hears of it, in case it was not them. The new address is not named.
    write(u.email, `The email address of your ${APP_NAME} account was ${next ? 'changed' : 'removed'}`, [
      `This address was ${next ? 'replaced by another one' : 'removed'} on the ${APP_NAME} account @${u.username}. Links to reset its password are no longer sent here.`,
      'If that was you, there is nothing to do.',
      `If it was not, someone who knows the account's password did it. Sign in, change the password and put your address back under Profile. If you can no longer sign in, write to us: ${page('/contact')}`,
    ]);
  }
  if (next) sendConfirmLink({ ...u, email: next, email_confirmed_at: 0 });
}

/** Follow a confirmation link. Following it twice is fine: a mail program that opens links before its owner does must not spoil it. */
export function confirmEmail(secret: unknown): { username: string; email: string } {
  const u = accountOf(secret, 'confirm');
  if (!u.email_confirmed_at) run('UPDATE users SET email_confirmed_at = ? WHERE id = ?', now(), u.id);
  return { username: u.username, email: u.email };
}

// ---------------------------------------------------------------- a forgotten password

/**
 * Someone typed a username or an email address into the forgot-password form. Sends a reset link to
 * every account it fits that has a confirmed address, and tells the caller nothing about whether it did.
 */
export function sendResetLinks(typed: string): void {
  // The apps show a username with an @ in front, so it may be typed that way.
  const login = typed.trim().replace(/^@/, '');
  const found = login.includes('@')
    ? all<UserRow>('SELECT * FROM users WHERE email = ? AND email_confirmed_at > 0 AND banned = 0 ORDER BY created_at LIMIT ?', login.toLowerCase(), ACCOUNTS_IN_ONE_EMAIL)
    : all<UserRow>("SELECT * FROM users WHERE username = ? AND email != '' AND email_confirmed_at > 0 AND banned = 0", login);
  const accounts = found.filter((u) => underLimit(`reset:${u.id}`, RESETS_AN_HOUR, HOUR_MS));
  if (!accounts.length) return;
  const links = accounts.map((u) => ({ label: accounts.length === 1 ? 'Choose a new password' : `Choose a new password for @${u.username}`, url: page('/reset-password', newLink(u, 'reset', RESET_LINK_MS)) }));
  const [first] = accounts;
  write(first.email, `Reset your ${APP_NAME} password`, [
    accounts.length === 1
      ? `Someone asked to reset the password of the ${APP_NAME} account @${first.username}. If that was you, choose a new one here.`
      : `Someone asked to reset the password of the ${APP_NAME} accounts that use this email address. If that was you, choose a new one for the account you want.`,
    ...links,
    `${accounts.length === 1 ? 'The link works' : 'Each link works'} once, for one hour. If you did not ask for it, ignore this email: the password stays as it is.`,
  ]);
}

/** Whose password a reset link would change, for the page that asks for the new one. Looking does not use the link up. */
export const resetAccount = (secret: unknown): UserRow => accountOf(secret, 'reset');

/**
 * Set a new password with a reset link. The link is used up, with any other reset link the account had,
 * and the account is signed out everywhere: whoever had got in with the old password is out.
 * Returns the account and how many sign-ins ended.
 */
export function resetPassword(secret: unknown, password: string): { user: UserRow; signedOut: number } {
  const hash = hashPassword(password);
  return tx(() => {
    // Looked up again inside, so that two requests with one link cannot both get through.
    const user = accountOf(secret, 'reset');
    run('UPDATE users SET pass_hash = ? WHERE id = ?', hash, user.id);
    run("DELETE FROM mail_links WHERE user_id = ? AND kind = 'reset'", user.id);
    return { user, signedOut: run('DELETE FROM sessions WHERE user_id = ?', user.id).changes };
  });
}

/** After a password was changed with the current one: reset links that are still out stop working. */
export function forgetResetLinks(userId: string): void {
  run("DELETE FROM mail_links WHERE user_id = ? AND kind = 'reset'", userId);
}

/** Tells the account's confirmed address that the password was changed, in case its owner did not do it. */
export function tellPasswordChanged(u: UserRow, how: 'link' | 'profile'): void {
  if (!u.email || !u.email_confirmed_at) return;
  write(u.email, `Your ${APP_NAME} password was changed`, [
    how === 'link'
      ? `The password of the ${APP_NAME} account @${u.username} was just changed with a reset link sent to this address. Every phone and browser signed in to the account was signed out.`
      : `The password of the ${APP_NAME} account @${u.username} was just changed in its profile. Every other phone and browser signed in to the account was signed out.`,
    'If that was you, there is nothing to do.',
    'If it was not, someone else has been in the account. Choose a new password now, which signs them out.',
    { label: 'Reset the password', url: page('/forgot-password') },
    `If that does not work, write to us: ${page('/contact')}`,
  ]);
}

/** For a request that would send an email: refused while there is nothing to send it with. */
export function needMail(): void {
  if (!mailReady()) throw new HttpError(503, NO_MAIL);
}
