/** Loads apps/server/.env (if present) before anything else reads process.env. Import this first. */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (existsSync(file)) process.loadEnvFile(file);
// An empty key would hide other ways of signing in (such as an `ant auth login` profile).
if (process.env.ANTHROPIC_API_KEY === '') delete process.env.ANTHROPIC_API_KEY;

/**
 * A setting that is an amount: a number of zero or more. Unset or empty gives the default. Anything else
 * that is not such a number counts as zero and is reported, because these settings cap what is spent and
 * zero is the reading that spends nothing.
 */
export function amount(name: string, raw: string | undefined, fallback: number, whole = false): number {
  const text = raw?.trim();
  if (!text) return fallback;
  const n = Number(text);
  if (Number.isFinite(n) && n >= 0 && (!whole || Number.isInteger(n))) return n;
  console.error(`${name} is set to "${text}", which is not a ${whole ? 'whole number' : 'number'} of zero or more. It counts as 0 until it is fixed, so Claude is not asked.`);
  return 0;
}

/**
 * A setting that switches something on. Unset, empty or a plain word for off leaves it off. Anything else
 * that is not a plain word for on leaves it off too and is reported, because off is the reading that
 * shows and spends nothing.
 */
export function switchedOn(name: string, raw: string | undefined): boolean {
  const text = raw?.trim() ?? '';
  const word = text.toLowerCase();
  if (['1', 'on', 'true', 'yes'].includes(word)) return true;
  if (!['', '0', 'off', 'false', 'no'].includes(word)) console.error(`${name} is set to "${text}", which says neither on nor off. It counts as off until it is fixed.`);
  return false;
}

// The creator side is asked about first, because the AI generators live in its studio and are off with it.
const creatorsOpen = switchedOn('CREATORS', process.env.CREATORS);
const aiAsked = switchedOn('AI_GENERATORS', process.env.AI_GENERATORS);

export const env = {
  port: Number(process.env.PORT) || 4000,
  /** True on a hosted server, where NODE_ENV is production. */
  production: process.env.NODE_ENV?.trim().toLowerCase() === 'production',
  /** The website's public address, without a slash at the end, as links are built by adding a path to it. */
  webOrigin: (process.env.WEB_ORIGIN?.trim() || 'http://localhost:5173').replace(/\/+$/, ''),
  allowGuests: process.env.ALLOW_GUESTS !== '0',
  /**
   * The creator side: the website's studio with its level and sprite editors, the list of community levels
   * there, a public page for every creator, and signing up on the website. Off unless CREATORS is on. Off,
   * the website only promotes the app and the server refuses what belongs to the creator side (api.ts).
   * Nothing is deleted by switching it off, and levels published before stay playable in the app.
   */
  creators: {
    open: creatorsOpen,
  },
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  /** The AI generators: whether the server offers them at all, and what they may cost. A limit at zero keeps Claude from being asked. See ai-limits.ts. */
  ai: {
    /**
     * Whether making a level or a sprite from a typed description is offered at all. Off unless AI_GENERATORS
     * is on: the website then shows nothing of it and the server refuses requests for it. They are part of
     * the creator studio, so they are also off wherever the creator side is.
     */
    offered: creatorsOpen && aiAsked,
    /** What AI_GENERATORS itself says. Only the line the server prints at its start reads this. */
    asked: aiAsked,
    /** How many AI generations one account gets in any 24 hours. */
    dailyLimit: amount('AI_DAILY_LIMIT', process.env.AI_DAILY_LIMIT, 5, true),
    /** What all accounts together may spend on Claude in a calendar month, in millionths of a US dollar. */
    monthlyBudgetMicros: Math.round(amount('AI_MONTHLY_BUDGET_USD', process.env.AI_MONTHLY_BUDGET_USD, 10) * 1_000_000),
  },
  /** Where to post a line about each new report, such as a Slack or Discord incoming webhook. Empty for none. */
  reportWebhook: (process.env.REPORT_WEBHOOK_URL || '').trim(),
  /** What sends the emails that confirm an address and reset a forgotten password. Both empty for none. See mail.ts. */
  mail: {
    resendKey: (process.env.RESEND_API_KEY || '').trim(),
    from: (process.env.MAIL_FROM || '').trim(),
  },
  /** What lets an invite link open the app, and where the app can be got. All empty until the store accounts exist. See app-links.ts. */
  app: {
    appleTeamId: (process.env.APPLE_TEAM_ID || '').trim(),
    androidCerts: (process.env.ANDROID_CERT_SHA256 || '').trim(),
    appStoreUrl: (process.env.APP_STORE_URL || '').trim(),
    playStoreUrl: (process.env.PLAY_STORE_URL || '').trim(),
  },
};
