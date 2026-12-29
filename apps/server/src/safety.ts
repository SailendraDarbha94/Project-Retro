/** Blocking players and deleting accounts: the parts shared by the REST API and the rooms. */
import { all, now, one, run, tx } from './db.ts';
import { tally } from './stats.ts';

/** Block someone. It also ends the friendship, if there was one, and withdraws invites in both directions. */
export function block(userId: string, otherId: string): void {
  tx(() => {
    run('INSERT OR IGNORE INTO blocks (user_id, blocked_id, created_at) VALUES (?, ?, ?)', userId, otherId, now());
    run('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)', userId, otherId, otherId, userId);
    run('DELETE FROM invites WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)', userId, otherId, otherId, userId);
  });
}

export function unblock(userId: string, otherId: string): void {
  run('DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?', userId, otherId);
}

export function hasBlocked(userId: string, otherId: string): boolean {
  return !!one('SELECT 1 FROM blocks WHERE user_id = ? AND blocked_id = ?', userId, otherId);
}

export const pairKey = (a: string, b: string): string => `${a} ${b}`;

/** Every pair in a group where one has blocked the other, listed both ways round. */
export function blockedPairs(ids: string[]): Set<string> {
  const marks = ids.map(() => '?').join(',');
  const rows = all<{ user_id: string; blocked_id: string }>(`SELECT user_id, blocked_id FROM blocks WHERE user_id IN (${marks}) AND blocked_id IN (${marks})`, ...ids, ...ids);
  return new Set(rows.flatMap((r) => [pairKey(r.user_id, r.blocked_id), pairKey(r.blocked_id, r.user_id)]));
}

/**
 * Delete an account for good. Sessions, friends, scores, levels, sprites and blocks all
 * belong to the user row and go with it, as does the record of which community levels the person played,
 * liked and saved, so those levels count one fewer. Reports this person sent stay for the moderators,
 * without their name.
 */
export function deleteAccount(userId: string): void {
  const gone = tx(() => {
    run('UPDATE levels SET likes = MAX(0, likes - 1) WHERE id IN (SELECT level_id FROM level_likes WHERE user_id = ?)', userId);
    run('UPDATE levels SET plays = MAX(0, plays - 1) WHERE id IN (SELECT level_id FROM level_plays WHERE user_id = ?)', userId);
    return run('DELETE FROM users WHERE id = ?', userId).changes > 0;
  });
  // The day's totals count one more deleted profile. They never said whose the profiles were: see stats.ts.
  if (gone) tally('deleted');
}
