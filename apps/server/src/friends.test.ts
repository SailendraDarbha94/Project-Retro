/** What a friend request shows of the other player, before and after it is accepted. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, codeOf, enter, ok, person } from './testkit.ts';

/** All that a request still waiting for its answer may carry: who it is. */
const WHO = ['accent', 'avatarUrl', 'displayName', 'id', 'username'];

const lists = (who: Parameters<typeof ok>[0]) => ok(who, 'GET', '/friends');

test('a friend request that is still waiting shows neither side whether the other is online or which room they are in', async () => {
  const [asker, asked] = [person(), person()];
  const room = enter(asked);
  await ok(asker, 'POST', '/friends/request', { username: asked.username });

  const [sent] = (await lists(asker)).outgoing;
  const [got] = (await lists(asked)).incoming;
  assert.deepEqual([sent.id, got.id], [asked.id, asker.id]);
  // Both have just used the app and one is in a room, so there would be something to show.
  for (const card of [sent, got]) assert.deepEqual(Object.keys(card).sort(), WHO);
  assert.ok(!JSON.stringify(await lists(asker)).includes(codeOf(room)), 'the room code reached someone who only asked');
  assert.deepEqual([(await lists(asker)).friends, (await lists(asked)).friends], [[], []]);
  room.say({ y: 'leave' });
});

test('asking by id, as for someone just met in a room, shows no more than asking by username', async () => {
  const [asker, asked] = [person(), person()];
  const room = enter(asked);
  assert.equal((await ok(asker, 'POST', '/friends/request', { userId: asked.id })).status, 'pending');
  const [sent] = (await lists(asker)).outgoing;
  assert.deepEqual(Object.keys(sent).sort(), WHO);
  room.say({ y: 'leave' });
});

test('once the request is accepted, each friend sees whether the other is online and the room they are in', async () => {
  const [asker, asked] = [person(), person()];
  const room = enter(asked);
  await ok(asker, 'POST', '/friends/request', { username: asked.username });
  await ok(asked, 'POST', '/friends/accept', { userId: asker.id });

  const mine = await lists(asker);
  assert.deepEqual([mine.outgoing, mine.incoming], [[], []]);
  assert.deepEqual([mine.friends[0].id, mine.friends[0].online, mine.friends[0].room.code], [asked.id, true, codeOf(room)]);
  const theirs = (await lists(asked)).friends[0];
  assert.deepEqual([theirs.id, theirs.online, theirs.room], [asker.id, true, null]);
  room.say({ y: 'leave' });
});

test('ending the friendship takes that view away again, and a new request does not bring it back', async () => {
  const [me, other] = [person(), person()];
  const room = enter(me);
  await ok(other, 'POST', '/friends/request', { username: me.username });
  await ok(me, 'POST', '/friends/accept', { userId: other.id });
  assert.equal((await lists(other)).friends[0].room.code, codeOf(room));

  await ok(me, 'DELETE', `/friends/${other.id}`);
  await ok(other, 'POST', '/friends/request', { username: me.username });
  const again = await lists(other);
  assert.deepEqual(again.friends, []);
  assert.deepEqual(Object.keys(again.outgoing[0]).sort(), WHO);
  assert.ok(!JSON.stringify(again).includes(codeOf(room)));
  // Declining leaves nothing behind for either of them.
  await ok(me, 'DELETE', `/friends/${other.id}`);
  assert.deepEqual([(await lists(me)).incoming, (await lists(other)).outgoing], [[], []]);
  assert.equal((await call(null, 'GET', '/friends')).status, 401);
  room.say({ y: 'leave' });
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
