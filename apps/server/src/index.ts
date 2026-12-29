import './env.ts';
import './start-check.ts';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { APP_NAME, GAMES } from '@retro/engine';
import { createApp } from './app.ts';
import { readAppLinks } from './app-links.ts';
import { roomPlayer } from './auth.ts';
import { db } from './db.ts';
import { env } from './env.ts';
import { readMailSettings } from './mail.ts';
import { endAllRooms, handleSocket, takeMost } from './rooms.ts';
import { startCounting } from './stats.ts';

const app = createApp();
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
let stopping = false;
// Once a minute from now on: the day's totals for the admin pages' Analytics tab. See stats.ts.
const stopCounting = startCounting(takeMost);

server.on('upgrade', (req, socket, head) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (path !== '/ws' || stopping) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) =>
    handleSocket(ws, { allowGuests: env.allowGuests, userForToken: roomPlayer }),
  );
});

server.listen(env.port, () => {
  const { play, website } = app.locals.serves as { play: boolean; website: boolean };
  console.log(`${APP_NAME} server on http://localhost:${env.port}  (${GAMES.length} games)`);
  if (!play) console.log('The play page is not built, so rooms cannot be opened yet. Run: npm run build');
  if (!website) console.log('The website is not built, so only the API and the play page are served. Run: npm run build');
  // Said either way, because it decides what the whole website is: a creator site, or a page that promotes the app.
  console.log(env.creators.open
    ? 'The creator side is switched on (CREATORS): the website has its studio, community levels and creator pages.'
    : 'The creator side is switched off: the website promotes the app, and making levels, sprites and creator pages is refused. CREATORS=on switches it on.');
  // Said when it is on, since it can cost money, and when a setting for it is waiting for a switch that is off.
  if (env.ai.offered) console.log('The AI generators are switched on (AI_GENERATORS).');
  else if (env.ai.asked) console.log('AI_GENERATORS is on, but the generators are part of the creator side, which is switched off, so they are off too.');
  else if (env.anthropicKey) console.log('ANTHROPIC_API_KEY is set, but the AI generators are switched off, so nothing uses it. AI_GENERATORS=on switches them on.');
  // Which phones an invite link opens the app on. Said on a hosted server, and anywhere a setting for it is wrong.
  const links = readAppLinks(env.app);
  for (const problem of links.problems) console.error(problem);
  if (env.production) {
    console.log(links.on.length
      ? `Invite links can open the app on: ${links.on.join(', ')}.`
      : 'Invite links open the website only. Set APPLE_TEAM_ID and ANDROID_CERT_SHA256 once the store accounts exist. See "Invite links" in README.md.');
  }
  // Whether a forgotten password can be reset by email. Said the same way: on a hosted server, and anywhere a setting is wrong.
  const mail = readMailSettings(env.mail);
  for (const problem of mail.problems) console.error(problem);
  if (env.production) {
    console.log(mail.ready
      ? 'Email is on: accounts can add an address and reset a forgotten password by a link sent to it.'
      : 'Email is off, so no account can add an address or reset a forgotten password. Set RESEND_API_KEY and MAIL_FROM. See "Email" in README.md.');
  }
});

// ---------------------------------------------------------------- stopping

/** A stop may take this long at most. Hosts wait only a few seconds after asking before they kill the process. */
const STOP_LIMIT_MS = 4000;
/** How long players' connections get to close by themselves once they have been told. */
const SOCKET_GRACE_MS = 1000;

/**
 * Asked to stop, by the host for a new version or by Ctrl-C: take no new connections, tell players in rooms,
 * let requests that are already running finish, then close the database and leave.
 */
function stop(signal: string): void {
  if (stopping) return;
  stopping = true;
  console.log(`${signal} received, shutting down.`);
  const leave = (code: number) => {
    try {
      db.close();
    } catch (e) {
      console.error('The database did not close cleanly.', e);
    }
    process.exit(code);
  };
  setTimeout(() => {
    console.error(`Still busy after ${STOP_LIMIT_MS / 1000} seconds, leaving anyway.`);
    leave(1);
  }, STOP_LIMIT_MS).unref();

  server.close(() => {
    console.log('Stopped.');
    leave(0);
  });
  // A connection is closed as soon as it has nothing running, which for some is only once their request is answered.
  setInterval(() => server.closeIdleConnections(), 100).unref();
  const told = endAllRooms('THE SERVER IS RESTARTING. TRY AGAIN IN A MINUTE.');
  if (told) console.log(`Told ${told} ${told === 1 ? 'player' : 'players'} in rooms that the server is restarting.`);
  // After the rooms, so that the matches this stop has cut short are in the day's totals.
  stopCounting();
  // A phone that has gone quiet never answers the goodbye, and the server cannot finish closing without it.
  setTimeout(() => {
    for (const ws of wss.clients) ws.terminate();
  }, SOCKET_GRACE_MS).unref();
}

process.on('SIGTERM', () => stop('SIGTERM'));
process.on('SIGINT', () => stop('SIGINT'));
