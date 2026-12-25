/**
 * Stops the server from starting as a real deployment while WEB_ORIGIN still points at the computer it
 * runs on. Links in report alerts and the pages PayPal sends supporters back to are built from it, so a
 * leftover development address would send people nowhere.
 * Import it straight after env.ts and before db.ts, so a refused start never opens the database.
 */
import { env } from './env.ts';

/** What is wrong with a website address for a real deployment, or null when it will do. */
export function webOriginProblem(origin: string): string | null {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return 'is not a web address';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'is not a web address';
  const host = url.hostname.toLowerCase();
  if (/^(localhost|\[::1\]|127\.[\d.]+|0\.0\.0\.0)$/.test(host) || host.endsWith('.localhost')) return 'still points at this computer';
  return null;
}

if (env.production) {
  const problem = webOriginProblem(env.webOrigin);
  if (problem) {
    console.error(`Refusing to start: NODE_ENV is production, but WEB_ORIGIN ${problem} (${env.webOrigin}).`);
    console.error('Set WEB_ORIGIN to the public address of the website, such as https://retro.example.com.');
    console.error('Links in report alerts and the pages PayPal returns supporters to are built from it. Nothing was started.');
    process.exit(1);
  }
}
