/** Deleting an account, blocking and reporting, through the real API and real rooms. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAMES, VOICE_FRAME, VoiceEncoder } from '@retro/engine';
import { PASSWORD, call, codeOf, enter, ok, person, rowsIn, type Person } from './testkit.ts';

const { one, run } = await import('./db.ts');
const { recordPlays } = await import('./gallery.ts');
const [frame] = new VoiceEncoder().push(new Int16Array(VOICE_FRAME).fill(900));

async function befriend(a: Person, b: Person): Promise<void> {
  await ok(a, 'POST', '/friends/request', { username: b.username });
  await ok(b, 'POST', '/friends/accept', { userId: a.id });
}

async function publish(who: Person, name = 'Test level'): Promise<number> {
  const level = { ...GAMES[0].generate(7, 2), name };
  const { id } = await ok(who, 'POST', '/levels', { level });
  await ok(who, 'POST', `/levels/${id}/publish`, {});
  return id;
}

const score = (who: Person, n: number) =>
  run("INSERT INTO scores (user_id, game, level_key, score, players, won, created_at) VALUES (?, ?, 'b0', ?, 1, 1, 1)", who.id, GAMES[0].id, n);

// ---------------------------------------------------------------- deleting an account

test('deleting an account removes everything that belonged to it and nothing else', async () => {
  const [me, friend] = [person(), person()];
  await befriend(me, friend);
  const mine = await publish(me);
  const theirs = await publish(friend);
  // A like needs a play first: each has played the other's level.
  recordPlays(mine, [friend.id]);
  recordPlays(theirs, [me.id]);
  await ok(friend, 'POST', `/levels/${mine}/like`, {});
  await ok(me, 'POST', `/levels/${theirs}/like`, {});
  await ok(me, 'POST', `/levels/${theirs}/save`, {});
  await ok(me, 'POST', '/bookmarks', { game: GAMES[0].id });
  await ok(me, 'POST', '/assets', { name: 'Hat', sprite: { palette: { a: '#ffffff' }, rows: ['a'] } });
  await ok(me, 'POST', `/levels/${theirs}/report`, { reason: 'Broken' });
  score(me, 10);
  score(friend, 20);
  const pay = "INSERT INTO payments (order_id, payer_id, creator_id, amount_cents, currency, status, note, created_at, captured_at) VALUES (?, ?, ?, 500, 'USD', 'COMPLETED', 'hello from me', 1, 1)";
  run(pay, 'given', me.id, friend.id);
  run(pay, 'received', friend.id, me.id);

  await ok(me, 'POST', '/me/delete', { password: PASSWORD });

  assert.equal((await call(me, 'GET', '/me')).status, 401);
  for (const [table, column] of [['users', 'id'], ['sessions', 'user_id'], ['friends', 'user_id'], ['friends', 'friend_id'], ['levels', 'creator_id'], ['level_likes', 'user_id'],
    ['level_plays', 'user_id'], ['level_saves', 'user_id'], ['bookmarks', 'user_id'], ['scores', 'user_id'], ['assets', 'creator_id'], ['payments', 'creator_id'], ['payments', 'payer_id'], ['reports', 'reporter_id']]) {
    assert.equal(rowsIn(table, `${column} = ?`, me.id), 0, `${table}.${column}`);
  }
  // The friend keeps what is theirs, the play and the like are taken back, and the report still reaches the moderators.
  assert.equal(rowsIn('scores', 'user_id = ?', friend.id), 1);
  assert.deepEqual({ ...one<object>('SELECT plays, likes FROM levels WHERE id = ?', theirs) }, { plays: 0, likes: 0 });
  assert.equal(rowsIn('reports', 'level_id = ? AND reporter_id IS NULL', String(theirs)), 1);
  assert.deepEqual({ ...one<object>("SELECT payer_id, note, amount_cents FROM payments WHERE order_id = 'given'") }, { payer_id: null, note: '', amount_cents: 500 });
  assert.deepEqual((await ok(friend, 'GET', '/friends')).friends, []);
  // The username is free again.
  assert.equal((await ok(null, 'POST', '/auth/register', { username: me.username, password: PASSWORD })).user.username, me.username);
});

test('a real account needs its password to be deleted; a guest only has to ask', async () => {
  const me = person();
  assert.equal((await call(me, 'POST', '/me/delete', {})).status, 400);
  const wrong = await call(me, 'POST', '/me/delete', { password: 'not the password' });
  assert.deepEqual([wrong.status, wrong.body.error], [403, 'That password is not right.']);
  assert.equal((await call(null, 'POST', '/me/delete', { password: PASSWORD })).status, 401);
  assert.equal(rowsIn('users', 'id = ?', me.id), 1);
  const guest = person({ guest: true });
  await ok(guest, 'POST', '/me/delete', {});
  assert.equal(rowsIn('users', 'id = ?', guest.id), 0);
});

test('the only admin cannot leave the platform without one', async () => {
  const first = person({ admin: true });
  assert.equal((await call(first, 'POST', '/me/delete', { password: PASSWORD })).status, 400);
  const second = person({ admin: true });
  await ok(first, 'POST', '/me/delete', { password: PASSWORD });
  run('UPDATE users SET is_admin = 0 WHERE id = ?', second.id);
});

test('an admin can delete an account for someone who wrote in, such as a guest who has no password to sign in with', async () => {
  const [admin, other, guest, friend] = [person({ admin: true }), person({ admin: true }), person({ guest: true }), person()];
  // The name the app shows a guest, next to two that differ only where the underscore is.
  run("UPDATE users SET username = 'player_480215' WHERE id = ?", guest.id);
  run("UPDATE users SET username = 'playerx480215' WHERE id = ?", friend.id);
  run("UPDATE users SET username = 'player480215' WHERE id = ?", other.id);
  await befriend(guest, { ...friend, username: 'playerx480215' });
  score(guest, 5);
  const theirs = await publish(friend);
  await ok(guest, 'POST', `/levels/${theirs}/report`, { reason: 'Broken' });
  await ok(friend, 'POST', `/users/${guest.id}/report`, { reason: 'Rude name' });
  const ws = enter(guest);

  // The admin finds the profile by that name, typed with or without its @, and nobody else with it.
  const find = async (q: string) => (await ok(admin, 'GET', `/admin/users?q=${encodeURIComponent(q)}`)).users.map((u: { id: string }) => u.id);
  assert.deepEqual(await find('@player_480215'), [guest.id]);
  assert.deepEqual(await find(' player_480215 '), [guest.id]);
  assert.deepEqual((await find('480215')).sort(), [guest.id, friend.id, other.id].sort());
  assert.deepEqual(await find('100%'), []);

  // Only an admin may, never on themselves and not on another admin.
  assert.equal((await call(null, 'DELETE', `/admin/users/${guest.id}`)).status, 401);
  assert.equal((await call(friend, 'DELETE', `/admin/users/${guest.id}`)).status, 403);
  assert.deepEqual(await call(admin, 'DELETE', `/admin/users/${admin.id}`), { status: 400, body: { error: 'Delete your own account under Profile, where it asks for your password.' } });
  assert.deepEqual(await call(admin, 'DELETE', `/admin/users/${other.id}`), { status: 400, body: { error: 'Remove their admin access first.' } });
  assert.equal((await call(admin, 'DELETE', '/admin/users/nobody')).status, 404);
  assert.equal(rowsIn('users', 'id IN (?, ?, ?)', admin.id, other.id, guest.id), 3);

  // It removes what deleting it yourself removes, and puts the player out of their room.
  await ok(admin, 'DELETE', `/admin/users/${guest.id}`);
  assert.equal(ws.fatal(), 'THIS ACCOUNT WAS DELETED.');
  assert.equal((await call(guest, 'GET', '/me')).status, 401);
  for (const [table, column] of [['users', 'id'], ['sessions', 'user_id'], ['friends', 'user_id'], ['friends', 'friend_id'], ['scores', 'user_id'], ['reports', 'reporter_id'], ['reports', 'user_id']]) {
    assert.equal(rowsIn(table, `${column} = ?`, guest.id), 0, `${table}.${column}`);
  }
  assert.equal(rowsIn('reports', 'level_id = ? AND reporter_id IS NULL', String(theirs)), 1);
  assert.deepEqual((await ok(friend, 'GET', '/friends')).friends, []);
  assert.deepEqual(await find('player_480215'), []);
  assert.equal((await call(admin, 'DELETE', `/admin/users/${guest.id}`)).status, 404);
  run('UPDATE users SET is_admin = 0 WHERE id IN (?, ?)', admin.id, other.id);
});

test('deleting an account in the middle of a match takes that player out and leaves the match running', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const [host, gone] = [person(), person()];
  const a = enter(host);
  const b = enter(gone, codeOf(a));
  const coop = GAMES.find((g) => g.coop && g.maxPlayers >= 2)!;
  a.say({ y: 'pick', game: coop.id, pick: { kind: 'builtin', index: 0 } });
  a.say({ y: 'start' });
  assert.equal(a.room()!.phase, 'play');
  // Dropped out, so the seat is held for them: the case where the account is deleted on another device.
  b.close();
  await ok(gone, 'POST', '/me/delete', { password: PASSWORD });
  assert.deepEqual(a.room()!.players.map((p) => p.id), [host.id]);
  // Nobody plays, so the match is lost sooner or later. Finishing it must not trip over the missing account.
  for (let i = 0; i < 200_000 && a.room()!.phase === 'play'; i++) t.mock.timers.tick(100);
  assert.equal(a.room()!.phase, 'results');
  assert.equal(rowsIn('scores', 'user_id = ?', host.id), 1);
  a.say({ y: 'leave' });
});

test('a deleted account is put out of its room and cannot open another on the same connection', async () => {
  const me = person();
  const a = enter(me);
  const b = enter(person(), codeOf(a));
  await ok(me, 'POST', '/me/delete', { password: PASSWORD });
  assert.equal(a.fatal(), 'THIS ACCOUNT WAS DELETED.');
  assert.deepEqual(b.room()!.players.length, 1);
  assert.equal(b.room()!.host, b.room()!.players[0].id);
  const before = a.got.length;
  a.say({ y: 'create' });
  a.say({ y: 'v', d: frame });
  assert.equal(a.got.length, before);
  b.say({ y: 'leave' });
});

// ---------------------------------------------------------------- blocking

test('blocking ends the friendship and keeps the two apart', async () => {
  const [me, pest] = [person(), person()];
  await befriend(me, pest);
  const room = enter(pest);
  await ok(pest, 'POST', '/invites', { userId: me.id, code: codeOf(room) });
  assert.equal((await ok(me, 'GET', '/invites')).invites.length, 1);

  await ok(me, 'POST', '/blocks', { userId: pest.id });
  await ok(me, 'POST', '/blocks', { userId: pest.id }); // twice is harmless
  assert.deepEqual((await ok(me, 'GET', '/blocks')).users.map((u: Person) => u.id), [pest.id]);
  assert.deepEqual((await ok(pest, 'GET', '/blocks')).users, []);
  assert.deepEqual([(await ok(me, 'GET', '/friends')).blocked, (await ok(pest, 'GET', '/friends')).blocked], [[pest.id], []]);
  for (const who of [me, pest]) assert.deepEqual((await ok(who, 'GET', '/friends')).friends, []);
  assert.deepEqual((await ok(me, 'GET', '/invites')).invites, []);

  // To the blocked person it looks exactly as if the other did not exist.
  const ask = await call(pest, 'POST', '/friends/request', { username: me.username });
  const nobody = await call(pest, 'POST', '/friends/request', { username: 'nobody_here' });
  assert.deepEqual([ask.status, ask.body], [nobody.status, nobody.body]);
  assert.equal((await call(pest, 'POST', '/friends/request', { userId: me.id })).status, 404);
  assert.deepEqual((await ok(pest, 'GET', `/users/search?q=${me.username}`)).users.filter((u: Person) => u.id === me.id), []);
  assert.deepEqual((await ok(me, 'GET', `/users/search?q=${pest.username}`)).users.filter((u: Person) => u.id === pest.id), []);
  assert.equal((await call(me, 'POST', '/friends/request', { username: pest.username })).status, 400);
  assert.equal((await call(pest, 'POST', '/invites', { userId: me.id, code: codeOf(room) })).status, 400);

  await ok(me, 'DELETE', `/blocks/${pest.id}`);
  assert.equal((await ok(pest, 'POST', '/friends/request', { userId: me.id })).status, 'pending');
  assert.equal((await call(me, 'POST', '/blocks', { userId: me.id })).status, 400);
  assert.equal((await call(me, 'POST', '/blocks', { userId: 'nobody' })).status, 404);
  room.say({ y: 'leave' });
});

test('levels and scores of a blocked player are hidden from the one who blocked them only', async () => {
  const [me, pest, other] = [person(), person(), person()];
  const id = await publish(pest, 'Hidden level');
  score(pest, 900_000);
  score(other, 800_000);
  score(me, 700_000);
  await ok(me, 'POST', '/blocks', { userId: pest.id });
  const has = async (who: Person | null) => (await ok(who, 'GET', '/levels?limit=100')).levels.some((l: { id: number }) => l.id === id);
  assert.deepEqual([await has(me), await has(other), await has(null)], [false, true, true]);
  const board = async (who: Person) => (await ok(who, 'GET', `/leaderboard?game=${GAMES[0].id}&limit=3`)).entries.map((e: any) => [e.rank, e.user.id]);
  assert.deepEqual(await board(me), [[2, other.id], [3, me.id]]);
  assert.deepEqual(await board(other), [[1, pest.id], [2, other.id], [3, me.id]]);
  assert.equal((await ok(me, 'GET', `/users/${pest.username}`)).blocked, true);
});

test('in a shared room a block cuts voices and emotes both ways, at once, and lets everyone else through', async () => {
  const [host, me, pest] = [person(), person(), person()];
  const h = enter(host);
  const a = enter(me, codeOf(h));
  const b = enter(pest, codeOf(h));
  b.say({ y: 'v', d: frame });
  assert.equal(a.voices().length, 1);

  await ok(me, 'POST', '/blocks', { userId: pest.id });
  for (const ws of [a, b]) {
    ws.say({ y: 'v', d: frame });
    ws.say({ y: 'vend' });
    ws.say({ y: 'emote', e: 0 });
  }
  assert.equal(a.voices().length, 1);
  assert.equal(b.voices().length, 0);
  assert.deepEqual(a.emotes(), [{ y: 'emote', slot: 1, e: 0 }]);
  assert.deepEqual(b.emotes(), [{ y: 'emote', slot: 2, e: 0 }]);
  assert.equal(h.voices().length, 5);
  assert.equal(h.emotes().length, 2);
  assert.equal(b.fatal(), undefined);

  // A dropped connection coming back does not undo it.
  b.close();
  const again = enter(pest, codeOf(h));
  again.say({ y: 'v', d: frame });
  assert.equal(a.voices().length, 1);
  await ok(me, 'DELETE', `/blocks/${pest.id}`);
  again.say({ y: 'v', d: frame });
  assert.equal(a.voices().length, 2);
  for (const ws of [h, a, again]) ws.say({ y: 'leave' });
});

test("a host who blocks someone puts them out, and the room then looks as if it did not exist", async () => {
  const [host, pest] = [person(), person()];
  const h = enter(host);
  const code = codeOf(h);
  const b = enter(pest, code);
  assert.equal((await call(pest, 'GET', `/rooms/${code}`)).status, 200);
  await ok(host, 'POST', '/blocks', { userId: pest.id });
  assert.equal(b.fatal(), 'YOU ARE NO LONGER IN THIS ROOM.');
  assert.deepEqual(h.room()!.players.map((p) => p.id), [host.id]);
  const missing = enter(pest, 'ZZZZ').fatal();
  assert.equal(enter(pest, code).fatal(), missing);
  const [a, z] = [await call(pest, 'GET', `/rooms/${code}`), await call(pest, 'GET', '/rooms/ZZZZ')];
  assert.deepEqual(a, z);
  assert.equal(enter(person(), code).fatal(), undefined);
  h.say({ y: 'leave' });
});

// ---------------------------------------------------------------- reporting

test('reports about players and levels reach the admins, who can act on them', async () => {
  const [admin, me, pest] = [person({ admin: true }), person({ guest: true }), person()];
  const id = await publish(pest, 'Rude level');
  run("UPDATE reports SET status = 'closed'");
  await ok(me, 'POST', `/users/${pest.id}/report`, { reason: 'Abusive voice chat. Shouting.' });
  run("UPDATE users SET display_name = 'Innocent' WHERE id = ?", pest.id);
  await ok(me, 'POST', `/levels/${id}/report`, { reason: 'Offensive' });
  assert.equal((await call(me, 'POST', `/users/${me.id}/report`, { reason: 'x' })).status, 400);
  assert.equal((await call(me, 'POST', `/users/${pest.id}/report`, {})).status, 400);
  assert.equal((await call(null, 'POST', `/users/${pest.id}/report`, { reason: 'x' })).status, 401);
  assert.equal((await call(me, 'GET', '/admin/reports')).status, 403);

  const open = async () => (await ok(admin, 'GET', '/admin/reports')).reports;
  const seen = await open();
  assert.equal(seen.length, 2);
  const about = seen.find((r: any) => r.user);
  assert.deepEqual([about.level, about.reporter, about.reason, about.user.displayName], [null, me.username, 'Abusive voice chat. Shouting.', 'Innocent']);
  assert.match(about.user.seenName, /^Person /);
  assert.equal(seen.find((r: any) => r.level).level.name, 'Rude level');

  await ok(admin, 'PATCH', `/admin/users/${pest.id}`, { resetProfile: true });
  assert.match(one('SELECT display_name FROM users WHERE id = ?', pest.id).display_name, /^Player \d{4}$/);

  // Suspending closes the reports about them, puts them out of their room and takes their levels down.
  const ws = enter(pest);
  await ok(admin, 'PATCH', `/admin/users/${pest.id}`, { banned: true });
  assert.equal(ws.fatal(), 'THIS ACCOUNT IS SUSPENDED.');
  assert.deepEqual((await open()).map((r: any) => !!r.user), [false]);
  assert.equal((await ok(me, 'GET', '/levels?limit=100')).levels.some((l: { id: number }) => l.id === id), false);
  run('UPDATE users SET is_admin = 0 WHERE id = ?', admin.id);
});

test('a database from before this feature keeps its reports', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { execFileSync } = await import('node:child_process');
  const dir = mkdtempSync(join(tmpdir(), 'retro-test-'));
  try {
    const file = join(dir, 'old.db');
    const script = `process.env.DB_FILE = ${JSON.stringify(file)}; await import(${JSON.stringify(new URL('./db.ts', import.meta.url).href)});`;
    const open = () => execFileSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script]);
    open();
    const old = new DatabaseSync(file);
    old.exec(`
      DROP TABLE reports; DROP TABLE blocks;
      CREATE TABLE reports (id INTEGER PRIMARY KEY AUTOINCREMENT, level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
        reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL);
      INSERT INTO users (id, username, pass_hash, display_name, created_at) VALUES ('u', 'u', 'x', 'U', 1);
      INSERT INTO levels (id, game, creator_id, name, data, created_at, updated_at) VALUES (4, 'tanks', 'u', 'L', '{}', 1, 1);
      INSERT INTO reports (id, level_id, reporter_id, reason, created_at) VALUES (9, 4, 'u', 'old one', 5);`);
    old.close();
    open();
    open(); // and again, now that there is nothing to change
    const db = new DatabaseSync(file);
    assert.deepEqual({ ...db.prepare('SELECT * FROM reports').get() }, { id: 9, level_id: 4, user_id: null, reporter_id: 'u', reason: 'old one', seen_name: '', status: 'open', created_at: 5 });
    db.prepare("INSERT INTO reports (user_id, reporter_id, reason, created_at) VALUES ('u', 'u', 'r', 1)").run();
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
