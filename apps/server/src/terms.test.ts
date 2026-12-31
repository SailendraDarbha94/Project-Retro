/**
 * Agreeing to the terms. An account agrees when it is made. A guest profile is made without a question
 * and has to agree before it shows or tells other players anything of its own: a name, a voice, a level.
 *
 * The app asks a guest as soon as it opens and shows nothing else until then, so its players have always
 * agreed. These are the server's own rules, which hold whatever is on the other end.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAMES, VOICE_FRAME, VoiceEncoder } from '@retro/engine';
import { FakeSocket, PASSWORD, call, codeOf, enter, ok, person, type Person } from './testkit.ts';

const { roomPlayer } = await import('./auth.ts');
const { one } = await import('./db.ts');
const { handleSocket } = await import('./rooms.ts');
const [frame] = new VoiceEncoder().push(new Int16Array(VOICE_FRAME).fill(900));

const termsAt = (who: Person): number => one<{ terms_at: number }>('SELECT terms_at FROM users WHERE id = ?', who.id)!.terms_at;
const agreed = async (who: Person): Promise<boolean> => (await ok(who, 'GET', '/me')).user.agreedToTerms;

/** A guest profile exactly as the app gets one when it first opens, before its owner has answered the notice. */
async function newGuest(): Promise<Person> {
  const r = await ok(null, 'POST', '/auth/guest', {});
  return { id: r.user.id, username: r.user.username, token: r.token };
}

async function refused(asking: ReturnType<typeof call>): Promise<void> {
  const r = await asking;
  assert.deepEqual([r.status, r.body.error], [403, 'Agree to the terms first.']);
}

const sprite = { palette: { a: '#ffffff' }, rows: ['a'] };
const level = () => ({ ...GAMES[0].generate(7, 2), name: 'Test level' });

test('to the server a new guest may play at once, and is held back only from choosing a name until it agrees', async () => {
  const guest = await newGuest();
  const made = (await ok(guest, 'GET', '/me')).user;
  assert.deepEqual([made.isGuest, made.agreedToTerms, termsAt(guest)], [true, false, 0]);
  assert.match(made.displayName, /^Player \d{4}$/);

  // Everything that is not the guest's own words still works: rooms, friends, a colour, stars, reports.
  const friend = person();
  const room = enter(guest);
  assert.equal(room.room()!.players[0].id, guest.id);
  assert.equal((await ok(guest, 'POST', '/friends/request', { username: friend.username })).status, 'pending');
  assert.equal((await ok(guest, 'PATCH', '/me', { accent: '#3ec6b8' })).user.accent, '#3ec6b8');
  await ok(guest, 'POST', '/bookmarks', { game: GAMES[0].id });
  await ok(guest, 'POST', `/users/${friend.id}/report`, { reason: 'Rude in a room' });
  await ok(guest, 'POST', '/blocks', { userId: friend.id });

  await refused(call(guest, 'PATCH', '/me', { displayName: 'Zed' }));
  assert.equal((await ok(guest, 'GET', '/me')).user.displayName, made.displayName);

  const after = (await ok(guest, 'POST', '/me/terms', {})).user;
  assert.deepEqual([after.isGuest, after.agreedToTerms], [true, true]);
  assert.equal((await ok(guest, 'PATCH', '/me', { displayName: 'Zed' })).user.displayName, 'Zed');
  room.say({ y: 'leave' });
});

test('the same goes for everything else other players would see: a text, links, a picture, levels and sprites', async () => {
  const guest = person({ guest: true });
  await refused(call(guest, 'PATCH', '/me', { bio: 'Hello' }));
  await refused(call(guest, 'PATCH', '/me', { links: [{ site: 'github', handle: 'zed' }] }));
  await refused(call(guest, 'PATCH', '/me', { avatar: sprite }));
  // A colour sent along with a name is not saved either: the whole change is refused.
  await refused(call(guest, 'PATCH', '/me', { accent: '#3ec6b8', displayName: 'Zed' }));
  assert.notEqual((await ok(guest, 'GET', '/me')).user.accent, '#3ec6b8');
  await refused(call(guest, 'POST', '/levels', { level: level() }));
  await refused(call(guest, 'POST', '/assets', { name: 'Hat', sprite }));
  assert.equal(one<{ n: number }>('SELECT (SELECT COUNT(*) FROM levels WHERE creator_id = ?) + (SELECT COUNT(*) FROM assets WHERE creator_id = ?) AS n', guest.id, guest.id)!.n, 0);

  await ok(guest, 'POST', '/me/terms', {});
  assert.equal((await ok(guest, 'PATCH', '/me', { bio: 'Hello' })).user.bio, 'Hello');
  const { id } = await ok(guest, 'POST', '/levels', { level: level() });
  await ok(guest, 'PUT', `/levels/${id}`, { level: level() });
  await ok(guest, 'POST', `/levels/${id}/publish`, {});
  const hat = await ok(guest, 'POST', '/assets', { name: 'Hat', sprite });
  await ok(guest, 'PUT', `/assets/${hat.id}`, { name: 'Cap', sprite });
});

test('a guest who has not agreed can listen in a room but not talk, and may talk from the moment it agrees', async () => {
  const guest = person({ guest: true });
  const host = enter();
  const ws = enter(guest, codeOf(host));
  // In the room it is a profile like any other, so the others can block and report it.
  assert.deepEqual(host.room()!.players.map((p) => p.guest), [false, false]);

  ws.say({ y: 'v', d: frame });
  host.say({ y: 'v', d: frame });
  assert.deepEqual([host.voices().length, ws.voices().length], [0, 1]);

  // No new connection and no new room: the answer reaches the seat the guest is already in.
  await ok(guest, 'POST', '/me/terms', {});
  ws.say({ y: 'v', d: frame });
  assert.deepEqual(host.voices(), [{ y: 'v', slot: 1, d: frame }]);
  for (const s of [host, ws]) s.say({ y: 'leave' });
});

test('agreeing reaches the seat the guest sits in, also after its connection has introduced itself again', async () => {
  const guest = person({ guest: true });
  const host = enter();
  const ws = enter(guest, codeOf(host));
  // The page says hello once per connection, but nothing stops a connection from saying it twice.
  ws.say({ y: 'hello', token: guest.token });
  await ok(guest, 'POST', '/me/terms', {});
  ws.say({ y: 'v', d: frame });
  assert.equal(host.voices().length, 1);

  // A second phone that takes over the seat afterwards may talk too.
  const second = enter(guest, codeOf(host));
  assert.equal(ws.fatal(), 'YOU JOINED FROM ANOTHER DEVICE.');
  second.say({ y: 'v', d: frame });
  assert.equal(host.voices().length, 2);
  for (const s of [host, second]) s.say({ y: 'leave' });
});

test('creating an account, or saving a guest profile as one, counts as agreeing', async () => {
  const made = await ok(null, 'POST', '/auth/register', { username: 'fresh_account', password: PASSWORD });
  const account: Person = { id: made.user.id, username: made.user.username, token: made.token };
  assert.equal(made.user.agreedToTerms, true);
  assert.ok(termsAt(account) > 0);
  assert.equal((await ok(account, 'PATCH', '/me', { displayName: 'Fresh' })).user.displayName, 'Fresh');

  const guest = person({ guest: true });
  assert.equal(await agreed(guest), false);
  const saved = (await ok(guest, 'POST', '/auth/claim', { username: 'saved_guest', password: PASSWORD })).user;
  assert.deepEqual([saved.isGuest, saved.agreedToTerms], [false, true]);
  assert.ok(termsAt(guest) > 0);
});

test('the date of agreeing is written once and kept', async () => {
  const guest = person({ guest: true });
  await ok(guest, 'POST', '/me/terms', {});
  const first = termsAt(guest);
  assert.ok(first > 0);
  await new Promise((done) => setTimeout(done, 5));
  await ok(guest, 'POST', '/me/terms', {});
  assert.equal(termsAt(guest), first);
  // Saving the account later does not move it either.
  await ok(guest, 'POST', '/auth/claim', { username: 'kept_the_date', password: PASSWORD });
  assert.equal(termsAt(guest), first);
  assert.equal((await call(null, 'POST', '/me/terms', {})).status, 401);
});

test('an account from before the date was recorded is not asked again', async () => {
  const old = person();
  assert.equal(termsAt(old), 0);
  assert.equal(await agreed(old), true);
  assert.equal((await ok(old, 'PATCH', '/me', { displayName: 'Old hand' })).user.displayName, 'Old hand');
  const host = enter();
  const ws = enter(old, codeOf(host));
  ws.say({ y: 'v', d: frame });
  assert.equal(host.voices().length, 1);
  for (const s of [host, ws]) s.say({ y: 'leave' });
});

test('a server that turns away players without a profile still lets the app\'s guest profile in', () => {
  // ALLOW_GUESTS=0. The app always has a profile, so only the play page opened in a browser is refused.
  const hello = (msg: Record<string, unknown>) => {
    const ws = new FakeSocket();
    handleSocket(ws as never, { allowGuests: false, userForToken: roomPlayer });
    ws.say({ y: 'hello', ...msg });
    ws.say({ y: 'create' });
    return ws;
  };
  const guest = person({ guest: true });
  const inApp = hello({ token: guest.token });
  assert.deepEqual([inApp.fatal(), inApp.room()?.players[0].id], [undefined, guest.id]);
  const inBrowser = hello({ guest: 'SOMEONE', gid: 'abc' });
  assert.deepEqual([inBrowser.fatal(), inBrowser.room()], ['SIGN IN TO PLAY.', undefined]);
  inApp.say({ y: 'leave' });
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
