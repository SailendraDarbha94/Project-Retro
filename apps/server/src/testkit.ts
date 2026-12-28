/**
 * Helpers for the server tests: stand-in sockets for rooms, and the real REST API reached through an
 * in-memory connection. No port is opened and the database is in memory.
 */
process.env.DB_FILE = ':memory:';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer, request, type IncomingHttpHeaders, type Server } from 'node:http';
import { duplexPair } from 'node:stream';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { C2S, RoomState, S2C } from '@retro/engine';

const { useAiClient } = await import('./ai.ts');
const { api } = await import('./api.ts');
const { roomPlayer } = await import('./auth.ts');
const { env } = await import('./env.ts');
const { one, run } = await import('./db.ts');
const { useSender } = await import('./mail.ts');
const { handleSocket } = await import('./rooms.ts');
const { HttpError, hashPassword } = await import('./util.ts');

// A developer's own .env may hold the key of the company that sends email. Tests must never send one.
// A test about email puts its own stand-in here with useSender.
env.mail = { resendKey: '', from: '' };
useSender(null);
// A developer's own .env may name a real chat to alert about reports. Tests must never post there.
env.reportWebhook = '';
// Nor may they call Claude, which the developer's machine may be signed in to and which costs money. A test of
// the AI generators gives them a stand-in of its own with useAiClient (ai.test.ts).
useAiClient(null);
// And the AI generators are switched off, as on a server where nothing is set, whatever the developer's .env
// says. A test of them switches them on for itself.
env.ai.offered = false;
// The creator side is switched on, whatever the developer's .env says, although a server where nothing is set
// has it off: levels, sprites and creator pages are what most of these tests are about. The test of a server
// without it switches it off for itself (creators-off.test.ts).
env.creators.open = true;

// ---------------------------------------------------------------- accounts

export const PASSWORD = 'test only password';
const passHash = hashPassword(PASSWORD);
let count = 0;

export interface Person {
  id: string;
  username: string;
  token: string;
}

/**
 * Someone with a profile and a sign-in. They have had a level approved already, so what they publish is live
 * at once: most tests are not about that step. `newCreator` gives someone whose first level still has to wait.
 */
export function person(opts: { guest?: boolean; admin?: boolean; newCreator?: boolean } = {}): Person {
  const n = ++count;
  const p = { id: `id-${n}`, username: `user_${n}`, token: `token-${n}` };
  run('INSERT INTO users (id, username, pass_hash, display_name, is_guest, is_admin, created_at) VALUES (?, ?, ?, ?, ?, ?, 1)',
    p.id, p.username, passHash, `Person ${n}`, opts.guest ? 1 : 0, opts.admin ? 1 : 0);
  run('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, 1)', p.token, p.id);
  if (!opts.newCreator) run('INSERT INTO approved_creators (user_id, approved_at) VALUES (?, 1)', p.id);
  return p;
}

export const rowsIn = (table: string, where: string, ...params: string[]): number =>
  one<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, ...params)!.n;

// ---------------------------------------------------------------- REST

const app = express();
app.use(express.json());
app.use('/api', api);
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.status(err instanceof HttpError ? err.status : 500).json({ error: String((err as Error).message) });
});
const server = createServer(app);

export function call(who: Person | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  return new Promise((done, fail) => {
    const [near, far] = duplexPair();
    server.emit('connection', far);
    const text = body === undefined ? '' : JSON.stringify(body);
    const req = request({
      method,
      path: `/api${path}`,
      createConnection: () => near as never,
      headers: { ...(who ? { authorization: `Bearer ${who.token}` } : {}), ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}) },
    }, (res) => {
      let out = '';
      res.on('data', (d) => (out += d));
      res.on('end', () => done({ status: res.statusCode!, body: JSON.parse(out || 'null') }));
    });
    req.on('error', fail);
    req.end(text);
  });
}

/** A call that must succeed; returns the answer. */
export async function ok(who: Person | null, method: string, path: string, body?: unknown): Promise<any> {
  const r = await call(who, method, path, body);
  assert.equal(r.status, 200, `${method} ${path}: ${JSON.stringify(r.body)}`);
  return r.body;
}

// ---------------------------------------------------------------- any page or file

const servers = new WeakMap<Express, Server>();

/** One GET (or other) request to an express app, such as the one in app.ts, with the whole answer as text. No port is opened. */
export function fetchFrom(from: Express, path: string, method = 'GET'): Promise<{ status: number; headers: IncomingHttpHeaders; text: string }> {
  if (!servers.has(from)) servers.set(from, createServer(from));
  return new Promise((done, fail) => {
    const [near, far] = duplexPair();
    servers.get(from)!.emit('connection', far);
    const req = request({ method, path, createConnection: () => near as never }, (res) => {
      let text = '';
      res.on('data', (d) => (text += d));
      res.on('end', () => done({ status: res.statusCode!, headers: res.headers, text }));
    });
    req.on('error', fail);
    req.end();
  });
}

// ---------------------------------------------------------------- rooms

export class FakeSocket extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  got: S2C[] = [];
  send(text: string): void {
    this.got.push(JSON.parse(text));
  }
  close(): void {
    this.readyState = 3;
    this.emit('close');
  }
  say(msg: C2S | Record<string, unknown>): void {
    this.emit('message', Buffer.from(JSON.stringify(msg)), false);
  }
  voices = () => this.got.filter((m) => m.y === 'v' || m.y === 'vend');
  emotes = () => this.got.filter((m) => m.y === 'emote');
  room = (): RoomState | undefined => this.got.flatMap((m) => (m.y === 'room' ? [m.room] : [])).at(-1);
  /** The last message that ended this connection's stay, if any. */
  fatal = () => this.got.flatMap((m) => (m.y === 'err' && m.fatal ? [m.msg] : [])).at(-1);
}

/** Connect and open a room, or join one by its code. */
export function enter(who: Person | 'no account' = person(), code?: string, guestName = 'X'): FakeSocket {
  const ws = new FakeSocket();
  handleSocket(ws as never, { allowGuests: true, userForToken: roomPlayer });
  ws.say(who === 'no account' ? { y: 'hello', guest: guestName, gid: `g${++count}` } : { y: 'hello', token: who.token });
  ws.say(code ? { y: 'join', code } : { y: 'create' });
  return ws;
}
export const codeOf = (ws: FakeSocket): string => ws.room()!.code;
