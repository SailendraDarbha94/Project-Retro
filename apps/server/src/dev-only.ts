/**
 * Stops a development-only script when the settings look like a real deployment.
 * Import it straight after env.ts and before db.ts, so a refused run never opens the database.
 */
import { env } from './env.ts';

/** This computer, or an address on the local network (used when testing on a real phone). */
function isLocal(origin: string): boolean {
  let host: string;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }
  return /^(localhost|\[::1\]|127\.[\d.]+|10\.[\d.]+|192\.168\.[\d.]+|172\.(1[6-9]|2\d|3[01])\.[\d.]+)$/.test(host)
    || /\.(localhost|local|test)$/.test(host);
}

const reasons: string[] = [];
if (process.env.NODE_ENV?.trim().toLowerCase() === 'production') reasons.push('NODE_ENV is production');
if (!isLocal(env.webOrigin)) reasons.push(`WEB_ORIGIN is not a local address (${env.webOrigin})`);
if (env.paypal.env === 'live') reasons.push('PAYPAL_ENV is live');

if (reasons.length) {
  console.error(`Refusing to run: this looks like a real deployment.\n${reasons.map((r) => `  - ${r}`).join('\n')}`);
  console.error('This script creates demo accounts, including an admin, whose passwords are public. Nothing was changed.');
  process.exit(1);
}
