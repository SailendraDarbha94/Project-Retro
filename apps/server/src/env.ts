/** Loads apps/server/.env (if present) before anything else reads process.env. Import this first. */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', '.env');
if (existsSync(file)) process.loadEnvFile(file);
// An empty key would hide other ways of signing in (such as an `ant auth login` profile).
if (process.env.ANTHROPIC_API_KEY === '') delete process.env.ANTHROPIC_API_KEY;

export const env = {
  port: Number(process.env.PORT) || 4000,
  /** True on a hosted server, where NODE_ENV is production. */
  production: process.env.NODE_ENV?.trim().toLowerCase() === 'production',
  /** The website's public address, without a slash at the end, as links are built by adding a path to it. */
  webOrigin: (process.env.WEB_ORIGIN?.trim() || 'http://localhost:5173').replace(/\/+$/, ''),
  allowGuests: process.env.ALLOW_GUESTS !== '0',
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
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
  paypal: {
    env: process.env.PAYPAL_ENV === 'live' ? 'live' : 'sandbox',
    clientId: process.env.PAYPAL_CLIENT_ID || '',
    secret: process.env.PAYPAL_CLIENT_SECRET || '',
    currency: process.env.PAYPAL_CURRENCY || 'USD',
  },
};
