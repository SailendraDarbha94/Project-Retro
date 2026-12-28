/**
 * What keeps the AI generators' bill bounded. The generators are offered only where AI_GENERATORS is on
 * (env.ts, api.ts). Where they are, each call to Claude costs money, so there are two limits, both
 * changeable in the server's settings:
 *
 * - AI_DAILY_LIMIT: how many AI generations one account gets in any 24 hours.
 * - AI_MONTHLY_BUDGET_USD: what all accounts together may spend in a calendar month (UTC). Once the
 *   month's spend reaches it, no new generation starts until the next month.
 *
 * When either is reached the built-in generators answer instead (api.ts). With either at 0 Claude is
 * never asked and the built-in generators answer every time.
 *
 * The record behind both is the ai_usage table: one row for each generation that reached Claude, with
 * when it was, whether it was a level or a sprite, and what it cost. A row names the account only for
 * its first 24 hours, which is all the daily limit needs. After that, when the account is deleted, and
 * while the generators are switched off, the row stays without it, so the month's spend still adds up.
 */
import { all, now, one, run } from './db.ts';
import { env } from './env.ts';

const DAY = 86_400_000;

/**
 * What a generation counts as while it is running and its real cost is not known yet. Without this,
 * many requests arriving together would all see the same spend and all start. One generation costs a
 * few cents in most cases and about 60 cents at the very most (three answers of 16,000 tokens each).
 * A generation that was never closed, because the server stopped half way through it, keeps this figure.
 */
export const HELD_MICROS = 250_000;

export type AiKind = 'level' | 'sprite';

/** The first moment of the calendar month, in UTC, that `t` falls in, or of a month further on. */
export function monthStart(t: number, monthsOn = 0): number {
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + monthsOn, 1);
}

/** What has been spent on Claude in the current month, counting generations that are still running at HELD_MICROS. */
export function spentThisMonth(): number {
  return one<{ n: number }>('SELECT COALESCE(SUM(micros), 0) AS n FROM ai_usage WHERE created_at >= ?', monthStart(now()))!.n;
}

/** How many generations reached Claude in the current month. */
export function generationsThisMonth(): number {
  return one<{ n: number }>('SELECT COUNT(*) AS n FROM ai_usage WHERE created_at >= ?', monthStart(now()))!.n;
}

/** False when a limit at zero keeps every request away from Claude. */
export const limitsAllowAi = (): boolean => env.ai.dailyLimit > 0 && env.ai.monthlyBudgetMicros > 0;

export const budgetLeft = (): boolean => spentThisMonth() < env.ai.monthlyBudgetMicros;

/** When this account's generations of the last 24 hours were started, oldest first. */
function recent(userId: string): number[] {
  return all<{ created_at: number }>('SELECT created_at FROM ai_usage WHERE user_id = ? AND created_at > ? ORDER BY created_at', userId, now() - DAY).map((r) => r.created_at);
}

export interface Allowance {
  /** How many AI generations an account gets in any 24 hours. */
  limit: number;
  /** How many of them this account has left. */
  left: number;
  /** When the next one comes back, if none is left. */
  nextAt: number | null;
}

export function allowance(userId: string): Allowance {
  const limit = env.ai.dailyLimit;
  const used = recent(userId);
  const left = Math.max(0, limit - used.length);
  // With none left, the next one comes back when the oldest of the last `limit` is a day old.
  return { limit, left, nextAt: left === 0 && limit > 0 ? used[used.length - limit] + DAY : null };
}

/**
 * Start a generation for this account: takes one of its generations for the day and holds part of the
 * month's budget. Returns the id to pass to `finish`, or which limit stands in the way. Nothing here
 * waits, so two requests can never both take the last one.
 */
export function start(userId: string, kind: AiKind): number | 'budget' | 'daily' {
  if (!budgetLeft()) return 'budget';
  if (allowance(userId).left === 0) return 'daily';
  return run('INSERT INTO ai_usage (user_id, kind, micros, created_at) VALUES (?, ?, ?, ?)', userId, kind, HELD_MICROS, now()).id;
}

/**
 * Close a generation with what it cost in millionths of a dollar. `null` means Claude was never reached,
 * so nothing was charged: the generation is given back and leaves no record.
 */
export function finish(id: number, micros: number | null): void {
  if (micros === null) run('DELETE FROM ai_usage WHERE id = ?', id);
  else run('UPDATE ai_usage SET micros = ? WHERE id = ?', micros, id);
}

/**
 * Take the account off every record that is more than a day old: the daily limit no longer needs it.
 * While the generators are switched off there is no daily limit to count, so it comes off every record.
 * Returns how many it changed.
 */
export function forgetOldAccounts(): number {
  if (!env.ai.offered) return run('UPDATE ai_usage SET user_id = NULL WHERE user_id IS NOT NULL').changes;
  return run('UPDATE ai_usage SET user_id = NULL WHERE user_id IS NOT NULL AND created_at <= ?', now() - DAY).changes;
}
forgetOldAccounts();
setInterval(forgetOldAccounts, 3_600_000).unref();
