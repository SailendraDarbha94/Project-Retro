/** What a hosted server needs: the health check, the website beside the API, the start check, backups, the first admin and stopping. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP_NAME, GAMES } from '@retro/engine';
import { call, codeOf, enter, fetchFrom, ok, person } from './testkit.ts';

const { makeAdmin } = await import('./admin.ts');
const { createApp } = await import('./app.ts');
const { backup } = await import('./backup.ts');
const { db } = await import('./db.ts');
const { endAllRooms } = await import('./rooms.ts');
const { webOriginProblem } = await import('./start-check.ts');

// Stand-ins for the two builds, in a folder of their own that is removed at the end.
const tmp = mkdtempSync(join(tmpdir(), 'retro-hosting-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const PAGE = '<!doctype html><title>stand-in website</title><div id="root"></div>';
const PLAY = '<!doctype html><title>stand-in play page</title>';
const webDir = join(tmp, 'web');
const playDir = join(tmp, 'play');
mkdirSync(join(webDir, 'assets'), { recursive: true });
mkdirSync(playDir);
writeFileSync(join(webDir, 'index.html'), PAGE);
writeFileSync(join(webDir, 'assets', 'index-Bu4Abcau.js'), 'console.log("website")');
writeFileSync(join(webDir, 'favicon.ico'), 'stand-in tab icon');
writeFileSync(join(playDir, 'index.html'), PLAY);
writeFileSync(join(playDir, 'runtime.js'), 'console.log("play")');

const hosted = createApp({ webDir, runtimeDir: playDir });
const noWebsite = createApp({ webDir: join(tmp, 'never-built'), runtimeDir: playDir });

/** Runs one of the server's scripts the way npm does, with the settings given. Output comes back as text. */
function script(file: string, args: string[], settings: Record<string, string>) {
  const path = fileURLToPath(new URL(file, import.meta.url));
  return spawnSync(process.execPath, ['--import', 'tsx', path, ...args], { env: { ...process.env, ...settings }, encoding: 'utf8', timeout: 20_000 });
}

// ---------------------------------------------------------------- health check

test('the health check answers without a sign-in and tells nothing private', async () => {
  for (const app of [hosted, noWebsite]) {
    const r = await fetchFrom(app, '/healthz');
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(r.text), { ok: true });
    assert.equal(r.headers['cache-control'], 'no-store');
  }
});

// ---------------------------------------------------------------- the website beside the API

test('any page of the website can be opened directly or refreshed, and is never kept by the browser', async () => {
  for (const path of ['/', '/admin?tab=reports', '/delete-account', '/privacy', '/terms', '/contact', '/c/pixel_pat', '/studio/level/12', '/studio/profile?saved=1', '/no/such/page']) {
    const r = await fetchFrom(hosted, path);
    assert.equal(r.status, 200, path);
    assert.equal(r.text, PAGE, path);
    assert.match(String(r.headers['content-type']), /^text\/html/, path);
    assert.equal(r.headers['cache-control'], 'no-cache', path);
  }
});

test('a file at the top of the website build, such as its tab icon, is served as itself and checked every time', async () => {
  const icon = await fetchFrom(hosted, '/favicon.ico');
  assert.equal(icon.status, 200);
  assert.equal(icon.text, 'stand-in tab icon');
  assert.match(String(icon.headers['content-type']), /^image\//);
  assert.equal(icon.headers['cache-control'], 'no-cache');
  // Without a website build there is no icon either, and the answer says so.
  assert.equal((await fetchFrom(noWebsite, '/favicon.ico')).status, 404);
});

test('files with a hash in their name may be kept for a year, and a missing one is not answered with the page', async () => {
  const found = await fetchFrom(hosted, '/assets/index-Bu4Abcau.js');
  assert.equal(found.status, 200);
  assert.equal(found.text, 'console.log("website")');
  assert.equal(found.headers['cache-control'], 'public, max-age=31536000, immutable');
  // What a browser still holding last week's page would ask for.
  const gone = await fetchFrom(hosted, '/assets/index-0ldBu1ld.js');
  assert.equal(gone.status, 404);
  assert.notEqual(gone.text, PAGE);
});

test('the API, the play page, the socket address and the health check are not taken over by the website', async () => {
  const unknown = await fetchFrom(hosted, '/api/no/such/thing');
  assert.equal(unknown.status, 404);
  assert.deepEqual(JSON.parse(unknown.text), { error: 'Not found.' });
  const games = await fetchFrom(hosted, '/api/games');
  assert.equal(games.status, 200);
  assert.equal(JSON.parse(games.text).games.length, GAMES.length);

  const play = await fetchFrom(hosted, '/play/');
  assert.equal(play.status, 200);
  assert.equal(play.text, PLAY);
  assert.equal(play.headers['cache-control'], 'public, max-age=0');
  assert.equal((await fetchFrom(hosted, '/play/runtime.js')).text, 'console.log("play")');

  for (const path of ['/play/missing.js', '/play/no/such/page', '/ws', '/healthz/more', '/apple-touch-icon.png', '/.env', '/robots.txt']) {
    const r = await fetchFrom(hosted, path);
    assert.equal(r.status, 404, path);
    assert.notEqual(r.text, PAGE, path);
  }
  // Only reading gets the page. Nothing is sent to a website address.
  assert.equal((await fetchFrom(hosted, '/delete-account', 'POST')).status, 404);
});

test('a page whose name merely starts like the API or the play page still belongs to the website', async () => {
  for (const path of ['/apiary', '/playground', '/wsx']) assert.equal((await fetchFrom(hosted, path)).text, PAGE, path);
});

test('without a website build the server still names itself at the front door, and has no pages', async () => {
  const front = await fetchFrom(noWebsite, '/');
  assert.equal(front.status, 200);
  assert.deepEqual(JSON.parse(front.text), { name: `${APP_NAME} server`, games: GAMES.map((g) => g.id) });
  assert.equal((await fetchFrom(noWebsite, '/delete-account')).status, 404);
  assert.equal((await fetchFrom(noWebsite, '/play/')).text, PLAY);
  assert.equal((await fetchFrom(noWebsite, '/api/no/such/thing')).status, 404);
});

// ---------------------------------------------------------------- the start check

test('only an address on the same computer, or none at all, counts as a leftover website address', () => {
  for (const left of ['http://localhost:5173', 'http://localhost', 'https://LOCALHOST:4000', 'http://127.0.0.1:5173', 'http://[::1]:5173', 'http://0.0.0.0:4000', 'http://retro.localhost', 'retro.example.com', 'ftp://retro.example.com', '']) {
    assert.ok(webOriginProblem(left), left);
  }
  for (const fine of ['https://retro.example.com', 'https://retro.example.com:8443', 'http://192.168.1.20:4000', 'https://localhost.example.com']) {
    assert.equal(webOriginProblem(fine), null, fine);
  }
});

test('a production server refuses to start while the website address is a leftover, before it opens the database', () => {
  const file = join(tmp, 'never-opened.db');
  const r = script('./index.ts', [], { NODE_ENV: 'production', WEB_ORIGIN: 'http://localhost:5173', DB_FILE: file });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /Refusing to start: NODE_ENV is production, but WEB_ORIGIN still points at this computer \(http:\/\/localhost:5173\)/);
  assert.match(r.stderr, /Set WEB_ORIGIN to the public address of the website/);
  assert.equal(r.stdout, '');
  assert.equal(existsSync(file), false);
});

// ---------------------------------------------------------------- backups

/** A database file like the live one: in WAL mode, with one thing saved and another still being written. */
function liveDatabase(name: string): { file: string; live: DatabaseSync } {
  const file = join(tmp, name);
  const live = new DatabaseSync(file);
  live.exec("PRAGMA journal_mode = WAL; CREATE TABLE notes (body TEXT); INSERT INTO notes VALUES ('saved')");
  live.exec("BEGIN IMMEDIATE; INSERT INTO notes VALUES ('half-written')");
  return { file, live };
}
const notesIn = (file: string): unknown[] => {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    assert.deepEqual({ ...copy.prepare('PRAGMA integrity_check').get() }, { integrity_check: 'ok' });
    return copy.prepare('SELECT body FROM notes ORDER BY rowid').all().map((row) => row.body);
  } finally {
    copy.close();
  }
};

test('a backup holds everything saved so far and nothing half-written, and leaves the live database alone', () => {
  const { file, live } = liveDatabase('live-1.db');
  const copy = join(tmp, 'copy-1.db');
  backup(file, copy);
  assert.deepEqual(notesIn(copy), ['saved']);
  // The write that was under way carries on as if nothing had happened.
  live.exec('COMMIT');
  assert.deepEqual(live.prepare('SELECT body FROM notes ORDER BY rowid').all().map((row) => row.body), ['saved', 'half-written']);
  live.close();
});

test('a backup is never written over a file that is already there', () => {
  const { file, live } = liveDatabase('live-2.db');
  const taken = join(tmp, 'taken.db');
  writeFileSync(taken, 'an earlier backup');
  assert.throws(() => backup(file, taken), /already exists/);
  assert.equal(readFileSync(taken, 'utf8'), 'an earlier backup');
  assert.throws(() => backup(join(tmp, 'no-such.db'), join(tmp, 'copy-2.db')), /There is no database at/);
  assert.throws(() => backup(':memory:', join(tmp, 'copy-2.db')), /no database file to copy/);
  assert.equal(existsSync(join(tmp, 'copy-2.db')), false);
  live.exec('ROLLBACK');
  live.close();
});

test('the backup command copies the database named by DB_FILE, to a name taken from where it was typed', () => {
  const { file, live } = liveDatabase('live-3.db');
  const settings = { DB_FILE: file, INIT_CWD: tmp };
  const first = script('./backup.ts', ['nightly.db'], settings);
  assert.equal(first.status, 0, first.stderr);
  assert.ok(first.stdout.includes(`Backup written to ${join(tmp, 'nightly.db')}`), first.stdout);
  assert.deepEqual(notesIn(join(tmp, 'nightly.db')), ['saved']);

  const before = readFileSync(join(tmp, 'nightly.db'));
  const again = script('./backup.ts', ['nightly.db'], settings);
  assert.equal(again.status, 1);
  assert.match(again.stderr, /No backup was made\..*already exists/);
  assert.ok(readFileSync(join(tmp, 'nightly.db')).equals(before));

  const unnamed = script('./backup.ts', [], settings);
  assert.equal(unnamed.status, 1);
  assert.match(unnamed.stderr, /Usage: npm run backup -w @retro\/server -- <file>/);
  live.exec('ROLLBACK');
  live.close();
});

// ---------------------------------------------------------------- the first admin

test('an account named on the server becomes an admin, which a new database has no other way to get', async () => {
  const [owner, other] = [person(), person()];
  assert.equal((await call(owner, 'GET', '/admin/stats')).status, 403);
  assert.equal(makeAdmin(owner.username), `${owner.username} is now an admin.`);
  await ok(owner, 'GET', '/admin/stats');
  assert.equal(makeAdmin(owner.username.toUpperCase()), `${owner.username} is already an admin.`);
  // Nobody else gained anything.
  assert.equal((await call(other, 'GET', '/admin/stats')).status, 403);
});

test('a guest or a name that is not an account cannot be made an admin', async () => {
  const guest = person({ guest: true });
  assert.throws(() => makeAdmin(guest.username), /is a guest/);
  assert.throws(() => makeAdmin('nobody_by_this_name'), /There is no account called nobody_by_this_name/);
  assert.equal((await call(guest, 'GET', '/admin/stats')).status, 403);
});

// ---------------------------------------------------------------- stopping

test('when the server stops, everyone in a room is told why, matches end and every connection is closed', () => {
  const host = enter();
  const friend = enter(person(), codeOf(host));
  const alone = enter('no account');
  const code = codeOf(host);
  host.say({ y: 'start' });
  assert.equal(host.room()!.phase, 'play');

  assert.equal(endAllRooms('THE SERVER IS RESTARTING.'), 3);
  for (const ws of [host, friend, alone]) {
    assert.equal(ws.fatal(), 'THE SERVER IS RESTARTING.');
    assert.equal(ws.readyState, 3);
  }
  // The rooms are gone, not waiting for their players to come back.
  assert.equal(enter(person(), code).fatal(), 'ROOM NOT FOUND. CHECK THE CODE.');
  assert.equal(endAllRooms('AGAIN'), 0);
});

// ---------------------------------------------------------------- a server you run (compose.yaml)

test('compose.yaml hands the server every setting it reads, and its .env.example names each one', () => {
  const read = (file: string) => readFileSync(fileURLToPath(new URL(`../../../${file}`, import.meta.url)), 'utf8');
  const compose = read('compose.yaml');
  const example = read('.env.example');
  // What the server reads when it starts, and what the website's build is given. PORT and NODE_ENV are
  // left out: the image sets them.
  const settings = [...read('apps/server/src/env.ts').matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]);
  const forTheBuild = [...read('Dockerfile').matchAll(/^ARG ([A-Z][A-Z0-9_]*)/gm)].map((m) => m[1]);
  const names = [...new Set([...settings, ...forTheBuild])].filter((n) => n !== 'PORT' && n !== 'NODE_ENV');
  for (const sure of ['WEB_ORIGIN', 'REPORT_WEBHOOK_URL', 'ANTHROPIC_API_KEY', 'VITE_SUPPORT_EMAIL']) assert.ok(names.includes(sure), sure);
  for (const name of names) {
    assert.match(compose, new RegExp(`^ +${name}: \\$\\{${name}[:}]`, 'm'), `compose.yaml does not pass ${name} on`);
    assert.match(example, new RegExp(`^${name}=`, 'm'), `.env.example does not name ${name}`);
  }
  // The proxy and the server must be told the same address, or the certificate is for another site.
  assert.equal(compose.match(/^ +WEB_ORIGIN: \$\{WEB_ORIGIN:\?/gm)?.length, 2);
  assert.match(read('Caddyfile'), /^\{\$WEB_ORIGIN\} \{$/m);
});

// ---------------------------------------------------------------- when the database is gone

// Keep this one last: it closes the in-memory database for good, which is also the last step of a real stop.
test('the health check answers 503 once the database cannot be read', async () => {
  const realError = console.error;
  const said: string[] = [];
  console.error = (...a: unknown[]) => void said.push(a.join(' '));
  try {
    db.close();
    const r = await fetchFrom(hosted, '/healthz');
    assert.equal(r.status, 503);
    assert.deepEqual(JSON.parse(r.text), { ok: false });
    assert.equal(said.length, 1);
    assert.match(said[0], /^Health check failed: /);
  } finally {
    console.error = realError;
  }
});
