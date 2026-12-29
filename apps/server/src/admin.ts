/**
 * Makes an existing account an admin. Run with `npm run admin -w @retro/server -- <username>`.
 *
 * A new database has no admin, and the demo accounts must never be created on a real server, so this is
 * how the first one is made: save an account in the app, or create one on the website where the creator
 * side is on, then name it here. After that, an admin can give or remove admin access under Admin, Users
 * on the website.
 */
import './env.ts';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { one, run } from './db.ts';

/** Returns a line saying what happened. Throws when the account cannot be an admin. */
export function makeAdmin(username: string): string {
  const u = one<{ id: string; username: string; is_guest: number; is_admin: number }>('SELECT id, username, is_guest, is_admin FROM users WHERE username = ?', username);
  if (!u) throw new Error(`There is no account called ${username}. Save one in the app first: tap your picture at the top right, then Save my account.`);
  if (u.is_guest) throw new Error(`${u.username} is a guest with no password of its own. Save the account first.`);
  if (u.is_admin) return `${u.username} is already an admin.`;
  run('UPDATE users SET is_admin = 1 WHERE id = ?', u.id);
  return `${u.username} is now an admin.`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [username, ...rest] = process.argv.slice(2);
  if (!username || rest.length) {
    console.error('Usage: npm run admin -w @retro/server -- <username>');
    process.exit(1);
  }
  try {
    console.log(makeAdmin(username));
  } catch (e) {
    console.error(`Nothing was changed. ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
