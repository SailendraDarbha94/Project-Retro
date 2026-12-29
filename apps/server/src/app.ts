/**
 * Everything the server answers over HTTP, as one express app: the API, the play page, the health check
 * and, once it has been built, the creator website. Nothing here listens on a port; index.ts does that,
 * and the tests call the app directly.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { APP_NAME, GAMES } from '@retro/engine';
import { api } from './api.ts';
import { readAppLinks } from './app-links.ts';
import { one } from './db.ts';
import { env } from './env.ts';
import { HttpError } from './util.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export interface AppOptions {
  /** The built play page. Defaults to packages/runtime/dist. */
  runtimeDir?: string;
  /** The built website. Defaults to apps/web/dist. */
  webDir?: string;
}

/** Paths the website must never answer for, whatever its own routes are. */
const NOT_THE_WEBSITE = /^\/(api|play|ws|healthz|\.well-known)(\/|$)/;

export function createApp(opts: AppOptions = {}): Express {
  const runtimeDir = opts.runtimeDir ?? join(root, 'packages', 'runtime', 'dist');
  const webDir = opts.webDir ?? join(root, 'apps', 'web', 'dist');
  const webIndex = join(webDir, 'index.html');
  const serves = { play: existsSync(runtimeDir), website: existsSync(webIndex) };

  const app = express();
  /** What was found on disk when the app was made, for the line index.ts prints at the start. */
  app.locals.serves = serves;
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  // Auth is a bearer token, never a cookie, so any origin may call the API.
  app.use(cors({ origin: true, maxAge: 600 }));
  app.use(express.json({ limit: '300kb' }));

  app.use('/api', api);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // For the host's health check. It needs no sign-in and tells nothing beyond whether the database answers.
  app.get('/healthz', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      one('SELECT 1');
      res.json({ ok: true });
    } catch (e) {
      console.error(`Health check failed: ${e instanceof Error ? e.message : e}`);
      res.status(503).json({ ok: false });
    }
  });

  // Apple and Google ask for these two before a phone lets an invite link open the app (see app-links.ts).
  // While the setting behind one is empty the answer is a plain "not found": never the website's page,
  // which either of them would take for a broken file. The settings are read each time, as tests change them.
  const vouch = (pick: 'apple' | 'android') => (_req: Request, res: Response) => {
    const file = readAppLinks(env.app)[pick];
    if (!file) return void res.status(404).json({ error: 'Not found.' });
    res.setHeader('Cache-Control', 'no-cache');
    res.json(file);
  };
  app.get('/.well-known/apple-app-site-association', vouch('apple'));
  app.get('/.well-known/assetlinks.json', vouch('android'));
  app.use('/.well-known', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // The game console (lobby + match), loaded by the mobile app's WebView and by the level editor.
  if (serves.play) app.use('/play', express.static(runtimeDir, { maxAge: 0 }));
  else app.use('/play', (_req, res) => res.status(503).send('Game runtime is not built. Run: npm run build:runtime'));

  if (serves.website) {
    // The build puts a hash of each file's contents in its name under assets/, so a browser may keep those
    // for good. A name that is not there is an old build's: say so, rather than hand back the page as a script.
    app.use('/assets', express.static(join(webDir, 'assets'), { index: false, immutable: true, maxAge: '1y' }));
    app.use('/assets', (_req, res) => res.status(404).type('text').send('Not found.'));
    // Any other file of the build keeps its name from one build to the next, so it is checked every time.
    const fresh = (res: Response) => void res.setHeader('Cache-Control', 'no-cache');
    app.use(express.static(webDir, { index: false, redirect: false, setHeaders: fresh }));
    // The website finds its own pages in the browser, so every other address gets the same page. That is
    // what lets /admin?tab=reports, /delete-account or /c/<username> be opened directly or refreshed.
    // An address ending like a file name (/robots.txt, /favicon.ico) is not one of its pages.
    app.get('*', (req, res, next) => {
      if (NOT_THE_WEBSITE.test(req.path) || /\.[^/]*$/.test(req.path) || !req.accepts('html')) return next();
      // An error after the answer has begun only means the browser went away.
      res.sendFile('index.html', { root: webDir, cacheControl: false, headers: { 'Cache-Control': 'no-cache' } }, (err) => {
        if (err && !res.headersSent) next(err);
      });
    });
  } else {
    app.get('/', (_req, res) => res.json({ name: `${APP_NAME} server`, games: GAMES.map((g) => g.id) }));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if ((err as any)?.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    if ((err as any)?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body is not valid JSON.' });
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
