/**
 * The community gallery: who counts as having played a level, and the order levels are listed in.
 *
 * A level's numbers are meant to say how many people it reached, not how often a button was pressed.
 * So a play is one player's first match on a level, a like can only come from someone who has played
 * it, and a level's own creator adds to neither.
 */
import { now, one, run, tx } from './db.ts';

/** What one player's play, like and save add to a level's place in the list. */
export const WORTH = { play: 1, like: 3, save: 4 } as const;

/** Popular looks at this much of the recent past. */
export const RECENT_MS = 14 * 24 * 3600_000;

/** The most levels one profile can keep saved. */
export const MAX_SAVED = 300;

/**
 * A match has started on a level with these profiles in its seats. Each of them counts once for the
 * level, however often they come back; coming back only moves the date they last played it. The level's
 * creator is left out, as are computer players and people without a profile, who never reach this.
 */
export function recordPlays(levelId: number, userIds: string[]): void {
  const level = one<{ creator_id: string }>('SELECT creator_id FROM levels WHERE id = ?', levelId);
  if (!level) return;
  const t = now();
  tx(() => {
    for (const id of new Set(userIds)) {
      if (id === level.creator_id) continue;
      if (hasPlayed(id, levelId)) {
        run('UPDATE level_plays SET last_at = ? WHERE user_id = ? AND level_id = ?', t, id, levelId);
        continue;
      }
      // Only for accounts that still exist: one can be deleted on another device while it sits in a room.
      const added = run('INSERT INTO level_plays (user_id, level_id, first_at, last_at) SELECT id, ?, ?, ? FROM users WHERE id = ?', levelId, t, t, id);
      if (added.changes) run('UPDATE levels SET plays = plays + 1 WHERE id = ?', levelId);
    }
  });
}

export function hasPlayed(userId: string, levelId: number): boolean {
  return !!one('SELECT 1 FROM level_plays WHERE user_id = ? AND level_id = ?', userId, levelId);
}

/** A save says something about a level only when it comes from someone who has played it. */
const SAVES = 'SELECT COUNT(*) FROM level_saves s WHERE s.level_id = l.id AND EXISTS (SELECT 1 FROM level_plays p WHERE p.level_id = s.level_id AND p.user_id = s.user_id)';

/** A level's weight over its whole life, as SQL over the levels table named `l`. */
export const TOP = `(l.plays * ${WORTH.play} + l.likes * ${WORTH.like} + (${SAVES}) * ${WORTH.save})`;

/** A level's weight for what happened since `since`, as SQL over the levels table named `l`, with the values it needs. */
export function popular(since: number): { sql: string; params: number[] } {
  return {
    sql: `((SELECT COUNT(*) FROM level_plays p WHERE p.level_id = l.id AND p.last_at >= ?) * ${WORTH.play}`
      + ` + (SELECT COUNT(*) FROM level_likes k WHERE k.level_id = l.id AND k.created_at >= ?) * ${WORTH.like}`
      + ` + (${SAVES} AND s.created_at >= ?) * ${WORTH.save})`,
    params: [since, since, since],
  };
}
