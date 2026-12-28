/**
 * A new creator's first level waits for an admin's approval before anyone else can see or play it.
 *
 * - Whoever has had a level approved publishes freely from then on. So does an admin, and so does everyone
 *   who had a level published before this rule: db.ts approves them when it first meets the rule.
 * - Until then, publishing puts the level on the waiting list. One level of a creator waits at a time.
 * - An admin approves it, which publishes it and approves its creator, or refuses it with a reason the
 *   creator can read. A refusal approves nobody, so the next level they send waits as well.
 * - An admin can also approve a creator by hand or take the approval back, under Users.
 * - Sharing a sprite with the community opens together with publishing freely. It has no list of its own.
 *
 * The routes are in api.ts.
 */
import { getGame, validateLevel } from '@retro/engine';
import { waitingAlert } from './alerts.ts';
import { now, one, run, tx } from './db.ts';
import { HttpError, bad, rateLimit } from './util.ts';

/** The most times in a day that one creator can send a level for approval. Each one tells the moderators' chat. */
const ASKS_A_DAY = 5;

/** For a WHERE over `levels l JOIN users u`: the levels an admin has to look at. A suspended creator's are left out. */
export const WAITING = "l.status = 'pending' AND u.banned = 0";

interface Level {
  id: number;
  game: string;
  creator_id: string;
  name: string;
  data: string;
  status: string;
}

const isApproved = (userId: string): boolean => !!one('SELECT 1 FROM approved_creators WHERE user_id = ?', userId);

/** Whether this person's levels go live the moment they publish them. */
export const publishesFreely = (u: { id: string; is_admin: number }): boolean => !!u.is_admin || isApproved(u.id);

/** Approve a creator, or take that back. Their published levels stay as they are either way. */
export function setApproved(userId: string, on: boolean): void {
  if (on) run('INSERT OR IGNORE INTO approved_creators (user_id, approved_at) VALUES (?, ?)', userId, now());
  else run('DELETE FROM approved_creators WHERE user_id = ?', userId);
}

/** The level of this creator that is on the waiting list, if one is. */
export function waitingLevelOf(userId: string): { id: number; name: string } | null {
  return one<{ id: number; name: string }>("SELECT id, name FROM levels WHERE creator_id = ? AND status = 'pending'", userId) ?? null;
}

export function waitingCount(): number {
  return one<{ n: number }>(`SELECT COUNT(*) AS n FROM levels l JOIN users u ON u.id = l.creator_id WHERE ${WAITING}`)!.n;
}

/** Put a level in the gallery. Whoever made it is approved from here on and gets the creator badge. */
function goLive(level: Level): void {
  tx(() => {
    run("UPDATE levels SET status = 'published', review_note = '', updated_at = ? WHERE id = ?", now(), level.id);
    run('UPDATE users SET is_creator = 1 WHERE id = ?', level.creator_id);
    setApproved(level.creator_id, true);
  });
}

/**
 * What pressing Publish does, for a level that has already passed its game's checks. It is live at once when
 * its creator publishes freely or an admin presses it. Otherwise it joins the waiting list, and the answer says which.
 */
export function publishOrAsk(level: Level, by: { id: string; username: string; is_admin: number }): 'published' | 'pending' {
  if (by.is_admin || isApproved(level.creator_id)) {
    goLive(level);
    return 'published';
  }
  if (level.status === 'pending') return 'pending';
  const waiting = waitingLevelOf(level.creator_id);
  if (waiting) throw bad(`"${waiting.name}" is already waiting for approval. You can send another level once it has been looked at.`);
  try {
    rateLimit(`ask:${level.creator_id}`, ASKS_A_DAY, 86_400_000);
  } catch {
    throw new HttpError(429, 'You have sent levels for approval several times today. Try again tomorrow.');
  }
  run("UPDATE levels SET status = 'pending', asked_at = ?, review_note = '', updated_at = ? WHERE id = ?", now(), now(), level.id);
  waitingAlert(level.name, getGame(level.game)?.name ?? level.game, by.username);
  return 'pending';
}

/** The level an admin is deciding about. Its creator may have taken it back, or another admin may have decided, a moment ago. */
function waitingLevel(id: number): Level {
  const level = one<Level>('SELECT id, game, creator_id, name, data, status FROM levels WHERE id = ?', id);
  if (!level || level.status === 'removed') throw new HttpError(404, 'Level not found.');
  if (level.status !== 'pending') throw bad('That level is no longer waiting for approval.');
  return level;
}

/** An admin's OK: the level is published and its creator publishes freely from now on. */
export function approve(levelId: number): void {
  const level = waitingLevel(levelId);
  const game = getGame(level.game);
  // It passed when it was sent and has had to stay playable since. This is for a game whose rules changed meanwhile.
  const errors = game ? validateLevel(game, JSON.parse(level.data)) : ['its game no longer exists'];
  if (errors.length) throw bad(`This level does not pass its checks any more, so it cannot go live: ${errors[0]}`);
  goLive(level);
}

/** An admin's no. The level goes back to its creator with the reason, and they can change it and send it again. */
export function refuse(levelId: number, reason: string): void {
  const level = waitingLevel(levelId);
  run("UPDATE levels SET status = 'refused', review_note = ?, updated_at = ? WHERE id = ?", reason, now(), level.id);
}
