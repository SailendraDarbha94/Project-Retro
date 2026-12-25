/** Changing a password, through the real API and real rooms. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAMES } from '@retro/engine';
import { PASSWORD, call, codeOf, enter, ok, person, rowsIn, type Person } from './testkit.ts';

const { one } = await import('./db.ts');

const NEXT = 'another test password';
const hashOf = (who: Person): string => one<{ pass_hash: string }>('SELECT pass_hash FROM users WHERE id = ?', who.id)!.pass_hash;
// To the server every test comes from one address, which may sign in 20 times a minute. This file stays under that.
const signIn = (who: Person, password: string) => call(null, 'POST', '/auth/login', { username: who.username, password });
const change = (who: Person | null, current: unknown, next: unknown) => call(who, 'POST', '/me/password', { current, next });

/** The same account signed in on one more device. */
async function another(who: Person, password = PASSWORD): Promise<Person> {
  const r = await signIn(who, password);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ...who, token: r.body.token };
}

test('a wrong current password is refused and changes nothing', async () => {
  const me = person();
  const laptop = await another(me);
  const before = hashOf(me);

  const wrong = await change(me, 'not the password', NEXT);
  assert.deepEqual([wrong.status, wrong.body.error], [403, 'That password is not right.']);
  // Word for word what deleting an account answers.
  const deleting = await call(me, 'POST', '/me/delete', { password: 'not the password' });
  assert.deepEqual([wrong.status, wrong.body], [deleting.status, deleting.body]);
  assert.equal((await change(me, undefined, NEXT)).status, 400);
  assert.equal((await call(me, 'POST', '/me/password')).status, 400);
  assert.equal((await change(null, PASSWORD, NEXT)).status, 401);

  assert.equal(hashOf(me), before);
  assert.equal(rowsIn('sessions', 'user_id = ?', me.id), 2);
  for (const who of [me, laptop]) assert.equal((await call(who, 'GET', '/me')).status, 200);
  assert.equal((await signIn(me, NEXT)).status, 401);
  assert.equal((await signIn(me, PASSWORD)).status, 200);
});

test('the new password follows the sign-up rule and has to be a new one', async () => {
  const me = person();
  const before = hashOf(me);
  const tooShort = await change(me, PASSWORD, '1234567');
  assert.deepEqual([tooShort.status, tooShort.body.error], [400, 'New password must be at least 8 characters']);
  const same = await change(me, PASSWORD, PASSWORD);
  assert.deepEqual([same.status, same.body.error], [400, 'The new password must be different from the current one.']);
  // Spaces around a password are dropped when signing up and signing in, so they do not make it a new one, or a longer one.
  for (const next of ['', '  1234567  ', ` ${PASSWORD} `, 'x'.repeat(201), undefined, 12345678]) {
    assert.equal((await change(me, PASSWORD, next)).status, 400, JSON.stringify(next));
  }
  assert.equal(hashOf(me), before);
  assert.equal((await signIn(me, PASSWORD)).status, 200);

  // Signing up draws the line in the same two places.
  for (const password of ['1234567', 'x'.repeat(201)]) {
    assert.equal((await call(null, 'POST', '/auth/register', { username: 'someone_new', password })).status, 400);
  }
  await ok(me, 'POST', '/me/password', { current: PASSWORD, next: '12345678' });
  await ok(me, 'POST', '/me/password', { current: '12345678', next: 'x'.repeat(200) });
  assert.equal((await signIn(me, 'x'.repeat(200))).status, 200);
});

test('a guest has no password to change and is pointed to saving the account', async () => {
  const guest = person({ guest: true });
  const before = hashOf(guest);
  const r = await change(guest, PASSWORD, NEXT);
  assert.deepEqual([r.status, r.body.error], [400, 'A guest profile has no password yet. Save your account first to choose one.']);
  assert.equal(hashOf(guest), before);
  // Once saved, it is an account like any other.
  await ok(guest, 'POST', '/auth/claim', { username: 'saved_at_last', password: PASSWORD });
  assert.deepEqual(await ok(guest, 'POST', '/me/password', { current: PASSWORD, next: NEXT }), { ok: true, signedOutElsewhere: 0 });
});

test('after a change the old password no longer signs in and the new one does', async () => {
  const [me, other] = [person(), person()];
  assert.deepEqual(await ok(me, 'POST', '/me/password', { current: PASSWORD, next: NEXT }), { ok: true, signedOutElsewhere: 0 });
  const old = await signIn(me, PASSWORD);
  assert.deepEqual([old.status, old.body.error], [401, 'Wrong username or password.']);
  const { body } = await signIn(me, NEXT);
  assert.equal(body.user.id, me.id);

  // From here on the new one is the current one: for changing it again and for deleting the account.
  assert.equal((await change(me, PASSWORD, 'a third test password')).status, 403);
  assert.equal((await call(me, 'POST', '/me/delete', { password: PASSWORD })).status, 403);
  assert.equal(rowsIn('users', 'id = ?', me.id), 1);
  // Nobody else's password moved, though every test account started with the same one.
  assert.equal((await signIn(other, PASSWORD)).status, 200);
  assert.equal((await signIn(other, NEXT)).status, 401);
  await ok(me, 'POST', '/me/delete', { password: NEXT });
});

test('every other sign-in to the account ends and the one that asked carries on', async () => {
  const [me, other] = [person(), person()];
  const phone = await another(me);
  const laptop = await another(me);
  const theirs = await another(other);

  assert.deepEqual(await ok(laptop, 'POST', '/me/password', { current: PASSWORD, next: NEXT }), { ok: true, signedOutElsewhere: 2 });
  for (const gone of [me, phone]) assert.equal((await call(gone, 'GET', '/me')).status, 401);
  assert.equal((await ok(laptop, 'GET', '/me')).user.id, me.id);
  assert.equal(rowsIn('sessions', 'user_id = ?', me.id), 1);
  for (const kept of [other, theirs]) assert.equal((await ok(kept, 'GET', '/me')).user.id, other.id);

  // A sign-in made afterwards is not one of the others any more until the next change.
  const tablet = await another(me, NEXT);
  assert.deepEqual(await ok(tablet, 'POST', '/me/password', { current: NEXT, next: PASSWORD }), { ok: true, signedOutElsewhere: 1 });
  assert.equal((await call(laptop, 'GET', '/me')).status, 401);
});

test('wrong guesses run out, here and when deleting the account, and come back after a while', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const [me, other] = [person(), person()];
  const before = hashOf(me);
  for (let i = 0; i < 10; i++) assert.equal((await change(me, `guess ${i}`, NEXT)).status, 403);
  const stopped = await change(me, 'one guess more', NEXT);
  assert.deepEqual([stopped.status, stopped.body.error], [429, 'Too many requests. Try again in a moment.']);
  // Now even the right password has to wait, and deleting the account is not a second place to guess.
  assert.equal((await change(me, PASSWORD, NEXT)).status, 429);
  assert.equal((await call(me, 'POST', '/me/delete', { password: 'one guess more' })).status, 429);
  assert.equal(hashOf(me), before);
  // The limit is kept for each account, so nobody else is held up.
  await ok(other, 'POST', '/me/password', { current: PASSWORD, next: NEXT });

  t.mock.timers.tick(10 * 60_000 + 1);
  await ok(me, 'POST', '/me/password', { current: PASSWORD, next: NEXT });
});

test('a device signed out by a password change plays on, and is turned away the next time it connects', async (t) => {
  // The match must not run by itself while the test looks at the room.
  t.mock.timers.enable({ apis: ['setInterval'] });
  const [me, friend] = [person(), person()];
  const laptop = await another(me);
  const mine = enter(me);
  const theirs = enter(friend, codeOf(mine));
  const coop = GAMES.find((g) => g.coop && g.maxPlayers >= 2)!;
  mine.say({ y: 'pick', game: coop.id, pick: { kind: 'builtin', index: 0 } });
  mine.say({ y: 'start' });
  assert.equal(mine.room()!.phase, 'play');
  const seats = () => theirs.room()!.players.map((p) => [p.id, p.on]);

  assert.equal((await ok(laptop, 'POST', '/me/password', { current: PASSWORD, next: NEXT })).signedOutElsewhere, 1);
  assert.equal((await call(me, 'GET', '/me')).status, 401);
  // The connection that was already open is left alone: still in the match, still reaching the others.
  assert.equal(mine.fatal(), undefined);
  assert.deepEqual(seats(), [[me.id, true], [friend.id, true]]);
  mine.say({ y: 'emote', e: 0 });
  assert.equal(theirs.emotes().length, 1);

  // Once it drops, the old sign-in cannot bring it back. The seat is held, as for anyone who drops mid-match...
  mine.close();
  assert.equal(enter(me, codeOf(theirs)).fatal(), 'PLEASE SIGN IN AGAIN.');
  assert.deepEqual(seats(), [[me.id, false], [friend.id, true]]);
  // ...and a device signed in to the account now can sit back down in it.
  const back = enter(laptop, codeOf(theirs));
  assert.equal(back.fatal(), undefined);
  assert.deepEqual(seats(), [[me.id, true], [friend.id, true]]);
  for (const ws of [back, theirs]) ws.say({ y: 'leave' });
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
