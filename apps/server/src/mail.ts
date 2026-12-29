/**
 * Gets the server's emails delivered. recovery.ts writes them: the link that confirms an address, the link
 * that resets a forgotten password, and two notices.
 *
 * The server cannot deliver mail by itself. Hosts close the mail ports (DigitalOcean does on every
 * server), and mail from an unknown machine is taken for spam. So one company, Resend, is asked over
 * HTTPS to send each email, the way the chat for report alerts is reached. Two settings switch it on:
 * RESEND_API_KEY and MAIL_FROM. Without them a hosted server sends nothing, says so when it starts, and
 * everything that needs email is switched off. A development server prints each email where it runs
 * instead, so its link can be opened from there.
 */
import { APP_NAME } from '@retro/engine';
import { env } from './env.ts';
import { underLimit } from './util.ts';

export interface Mail {
  to: string;
  subject: string;
  /** The whole message as plain text. */
  text: string;
  /** The same message for mail programs that show pages. */
  html: string;
}

/** Delivers one email or throws. What it throws is printed, so it must not hold the address. */
export type Sender = (mail: Mail) => Promise<void>;

/** One address: letters without accents, digits and the usual signs, then a domain with a dot in it. */
const ADDRESS = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
export const isAddress = (lowerCase: string): boolean => lowerCase.length <= 254 && ADDRESS.test(lowerCase);

// ---------------------------------------------------------------- settings

export interface MailSettings {
  /** RESEND_API_KEY: the key Resend gives the account that sends. */
  resendKey: string;
  /** MAIL_FROM: who the emails come from, such as `Yaar Code <no-reply@mail.example.com>`. */
  from: string;
}

/** Whether the two settings can send, and what is wrong with them when one was filled in and they cannot. */
export function readMailSettings(s: MailSettings): { ready: boolean; problems: string[] } {
  const problems: string[] = [];
  if (!s.resendKey && !s.from) return { ready: false, problems };
  if (!s.resendKey) problems.push('MAIL_FROM is set but RESEND_API_KEY is not, so no email is sent.');
  if (!s.from) problems.push('RESEND_API_KEY is set but MAIL_FROM is not, so no email is sent.');
  // Either the address alone, or a name with the address in angle brackets after it.
  const named = /^[^<>"\r\n]{1,60}<([^<>\s]+)>$/.exec(s.from);
  if (s.from && !isAddress((named ? named[1] : s.from).toLowerCase())) {
    problems.push(`MAIL_FROM is not an address such as "${APP_NAME} <no-reply@mail.example.com>", so no email is sent.`);
  }
  return { ready: problems.length === 0, problems };
}

// ---------------------------------------------------------------- senders

const RESEND = 'https://api.resend.com/emails';
const TIMEOUT_MS = 10_000;
/** How long to wait before the second and the third try, when Resend was too busy or could not be reached. */
const RETRY_AFTER_MS = [1000, 4000];
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** What Resend calls a refusal, such as `daily_quota_exceeded`. Its longer message is left out: it can quote the address. */
async function refusal(res: Response): Promise<string> {
  const body: unknown = await res.json().catch(() => null);
  const name = body && typeof body === 'object' ? (body as { name?: unknown }).name : null;
  return typeof name === 'string' && /^[a-z_]{1,60}$/.test(name) ? `${res.status}, ${name}` : String(res.status);
}

const viaResend: Sender = async (mail) => {
  const body = JSON.stringify({ from: env.mail.from, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html });
  const headers = {
    authorization: `Bearer ${env.mail.resendKey}`,
    'content-type': 'application/json',
    // Resend turns away a request that does not say what is calling.
    'user-agent': 'project-retro-server',
    // The same key on every try, so that a try whose answer was lost is not sent a second time.
    'idempotency-key': crypto.randomUUID(),
  };
  for (let attempt = 0; ; attempt++) {
    let failed: string;
    let again: boolean;
    try {
      const res = await fetch(RESEND, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (res.ok) return;
      failed = `Resend answered ${await refusal(res)}`;
      // Worth another try: Resend was busy, or was asked too fast. Not: a used-up allowance, a wrong key, an unverified domain.
      again = res.status >= 500 || failed.endsWith('rate_limit_exceeded');
    } catch (err) {
      failed = `Resend could not be reached (${err instanceof Error ? err.name : 'error'})`;
      again = true;
    }
    if (!again || attempt >= RETRY_AFTER_MS.length) throw new Error(failed);
    await pause(RETRY_AFTER_MS[attempt]);
  }
};

/** Development only: the email is printed where the server runs, so its link can be opened from there. */
const toConsole: Sender = async (mail) => {
  console.log(`\n--- An email, printed and not sent (no RESEND_API_KEY on this development server) ---\nTo: ${mail.to}\nSubject: ${mail.subject}\n\n${mail.text}\n---\n`);
};

/** What the tests put in place of both. Undefined leaves the choice to the settings. */
let standIn: Sender | null | undefined;

/** For tests: every email goes to `sender` instead, or nowhere for null, as on a hosted server without the settings. */
export function useSender(sender: Sender | null | undefined): void {
  standIn = sender;
}

function sender(): Sender | null {
  if (standIn !== undefined) return standIn;
  if (readMailSettings(env.mail).ready) return viaResend;
  return env.production ? null : toConsole;
}

/** Whether an email handed to sendMail would go anywhere. While false, nothing that needs email is offered. */
export const mailReady = (): boolean => sender() !== null;

/** No address gets more than this many emails within an hour, whoever asks and whatever for. */
const PER_ADDRESS = 6;
const HOUR_MS = 60 * 60_000;

/**
 * Sends one email. Returns at once: a slow or failing mail company must never hold up what the player
 * was doing, and how long an answer takes must not tell whether an email went out.
 */
export function sendMail(mail: Mail): void {
  const send = sender();
  if (!send) return;
  // Said without the address: what the server prints is kept by the host.
  if (!underLimit(`mail:${mail.to}`, PER_ADDRESS, HOUR_MS)) {
    return void console.warn('An email was not sent: that address has had as many as one address may get in an hour.');
  }
  send(mail).catch((err) => console.warn(`An email was not delivered: ${err instanceof Error ? err.message : 'error'}.`));
}
