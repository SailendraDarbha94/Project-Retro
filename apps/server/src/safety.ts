/** Blocking players and deleting accounts: the parts shared by the REST API and the rooms. */
import { all, now, one, run, tx } from './db.ts';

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
 * Delete an account for good. Sessions, friends, scores, levels, sprites, blocks and tips received all
 * belong to the user row and go with it, as does the record of which community levels the person played,
 * liked and saved, so those levels count one fewer. Reports this person sent stay for the moderators,
 * without their name.
 */
export function deleteAccount(userId: string): void {
  tx(() => {
    run('UPDATE levels SET likes = MAX(0, likes - 1) WHERE id IN (SELECT level_id FROM level_likes WHERE user_id = ?)', userId);
    run('UPDATE levels SET plays = MAX(0, plays - 1) WHERE id IN (SELECT level_id FROM level_plays WHERE user_id = ?)', userId);
    // A tip this person gave stays on the creator's list as an amount from "a supporter".
    run("UPDATE payments SET payer_id = NULL, note = '' WHERE payer_id = ?", userId);
    run('DELETE FROM users WHERE id = ?', userId);
  });
}
