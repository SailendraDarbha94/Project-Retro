/** Tells the moderators' chat about each new report and each level that starts waiting for approval, when REPORT_WEBHOOK_URL is set. */
import { APP_NAME } from '@retro/engine';
import { env } from './env.ts';

const TIMEOUT_MS = 5000;
let warned = '';

/** The address to post to, or null when none is set or it is not an https address. */
function target(): URL | null {
  const raw = env.reportWebhook;
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol === 'https:') return url;
  } catch {
    // Falls through to the warning.
  }
  // Said once per value, and without the address itself, which is as good as a password.
  if (warned !== raw) console.warn('REPORT_WEBHOOK_URL is not an https address, so report alerts are off.');
  warned = raw;
  return null;
}

/**
 * Posts a few lines to the chat. They may hold text a player typed. Returns at once: a slow or broken chat
 * service must never hold up or fail what the alert is about.
 */
function post(line: string, what: string): void {
  const url = target();
  if (!url) return;
  const body = JSON.stringify({
    // Slack reads `text`. Escaping its three special characters stops a player's words from pinging a channel.
    text: line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    // Discord reads `content` (2000 characters at most) and is told to ping nobody.
    content: line.slice(0, 2000),
    allowed_mentions: { parse: [] },
  });
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) }).then(
    (res) => {
      if (!res.ok) console.warn(`${what} was not delivered: the chat service answered ${res.status}.`);
    },
    (err) => console.warn(`${what} was not delivered: ${err instanceof Error ? err.name : 'error'}.`),
  );
}

/** One line about a new report. It never says who sent it. */
export function reportAlert(about: string, reason: string): void {
  post(`New report on ${APP_NAME} about ${about}.\nReason: ${reason}\nReview: ${env.webOrigin}/admin?tab=reports`, 'Report alert');
}

/** One line about a level that a new creator sent for approval: see review.ts. */
export function waitingAlert(level: string, game: string, creator: string): void {
  post(`A new creator's level is waiting for approval on ${APP_NAME}: "${level}" for ${game}, by @${creator}.\nReview: ${env.webOrigin}/admin?tab=levels&show=waiting`, 'Waiting level alert');
}
