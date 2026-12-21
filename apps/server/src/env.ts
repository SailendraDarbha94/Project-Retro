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
  webOrigin: process.env.WEB_ORIGIN || 'http://localhost:5173',
  allowGuests: process.env.ALLOW_GUESTS !== '0',
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  /** Where to post a line about each new report, such as a Slack or Discord incoming webhook. Empty for none. */
  reportWebhook: (process.env.REPORT_WEBHOOK_URL || '').trim(),
  paypal: {
    env: process.env.PAYPAL_ENV === 'live' ? 'live' : 'sandbox',
    clientId: process.env.PAYPAL_CLIENT_ID || '',
    secret: process.env.PAYPAL_CLIENT_SECRET || '',
    currency: process.env.PAYPAL_CURRENCY || 'USD',
  },
};
