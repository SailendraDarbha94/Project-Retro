import './env.ts';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocketServer } from 'ws';
import { GAMES } from '@retro/engine';
import { api } from './api.ts';
import { userForToken } from './auth.ts';
import { env } from './env.ts';
import { handleSocket } from './rooms.ts';
import { HttpError } from './util.ts';

const here = dirname(fileURLToPath(import.meta.url));
const runtimeDir = join(here, '..', '..', '..', 'packages', 'runtime', 'dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
// Auth is a bearer token, never a cookie, so any origin may call the API.
app.use(cors({ origin: true, maxAge: 600 }));
app.use(express.json({ limit: '300kb' }));

app.use('/api', api);
app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

// The game console (lobby + match), loaded by the mobile app's WebView and by the level editor.
if (existsSync(runtimeDir)) app.use('/play', express.static(runtimeDir, { maxAge: 0 }));
else app.use('/play', (_req, res) => res.status(503).send('Game runtime is not built. Run: npm run build:runtime'));

app.get('/', (_req, res) => res.json({ name: 'Project Retro server', games: GAMES.map((g) => g.id) }));

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if ((err as any)?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
  if ((err as any)?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.' });
});

const server = createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on('upgrade', (req, socket, head) => {
  const path = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (path !== '/ws') return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) =>
    handleSocket(ws, {
      allowGuests: env.allowGuests,
      userForToken: (token) => {
        const u = userForToken(token);
        return u ? { id: u.id, name: u.display_name } : null;
      },
    }),
  );
});

server.listen(env.port, () => {
  console.log(`Project Retro server on http://localhost:${env.port}  (${GAMES.length} games)`);
});
