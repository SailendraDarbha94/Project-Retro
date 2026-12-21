/** Tells the moderators' chat about each new report, when REPORT_WEBHOOK_URL is set. */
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
 * Posts one line about a new report. `about` and `reason` may hold text a player typed. Returns at once:
 * a slow or broken chat service must never hold up or fail the report itself.
 */
export function reportAlert(about: string, reason: string): void {
  const url = target();
  if (!url) return;
  const line = `New report on Project Retro about ${about}.\nReason: ${reason}\nReview: ${env.webOrigin}/admin?tab=reports`;
  const body = JSON.stringify({
    // Slack reads `text`. Escaping its three special characters stops a reason from pinging a channel.
    text: line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'),
    // Discord reads `content` (2000 characters at most) and is told to ping nobody.
    content: line.slice(0, 2000),
    allowed_mentions: { parse: [] },
  });
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) }).then(
    (res) => {
      if (!res.ok) console.warn(`Report alert was not delivered: the chat service answered ${res.status}.`);
    },
    (err) => console.warn(`Report alert was not delivered: ${err instanceof Error ? err.name : 'error'}.`),
  );
}
