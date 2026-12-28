/** Computer players: seats in a room that the host fills, played by the server. */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { TICK_MS, VOICE_FRAME, VoiceEncoder, type PartyState, type S2C } from '@retro/engine';
import { FakeSocket, codeOf, enter, ok, person, rowsIn } from './testkit.ts';

// After the test kit, which points the server at a database in memory.
const { roomByCode } = await import('./rooms.ts');

/** Who sits where, as the room tells it: people by the letter given here, computer players by their name. */
const seats = (ws: FakeSocket, people: Record<string, FakeSocket>) => {
  const ids = new Map(Object.entries(people).map(([letter, p]) => [got(p, 'welcome')[0].id, letter]));
  return ws.room()!.players.map((p) => `${p.slot}:${ids.get(p.id) ?? p.name}`).join(' ');
};
const nameOf = (ws: FakeSocket) => got(ws, 'welcome')[0].name;
const got = <Y extends S2C['y']>(ws: FakeSocket, y: Y) => ws.got.filter((m): m is Extract<S2C, { y: Y }> => m.y === y);
const errors = (ws: FakeSocket) => got(ws, 'err').map((m) => m.msg);

/** Let a room's match run without waiting for it: the clock is moved by hand, one tick of the game at a time. */
function fastClock(t: TestContext): (ticks: number) => void {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  return (ticks) => {
    for (let i = 0; i < ticks; i++) t.mock.timers.tick(TICK_MS);
  };
}

test('the host fills an empty seat with a computer player and takes it out again', () => {
  const host = enter();
  host.say({ y: 'bot', slot: 2, on: true });
  assert.deepEqual(host.room()!.players[1], { id: 'bot:1', name: 'CPU 1', slot: 2, on: true, guest: true, bot: true });
  assert.equal(host.room()!.players[0].bot, false);
  host.say({ y: 'bot', slot: 1, on: true });
  host.say({ y: 'bot', slot: 3, on: true });
  assert.equal(seats(host, { host }), '0:host 2:CPU 1 1:CPU 2 3:CPU 3');
  // A number that has come free is used again, so the names stay CPU 1 to 3.
  host.say({ y: 'bot', slot: 1, on: false });
  assert.equal(seats(host, { host }), '0:host 2:CPU 1 3:CPU 3');
  host.say({ y: 'bot', slot: 1, on: true });
  assert.equal(seats(host, { host }), '0:host 2:CPU 1 3:CPU 3 1:CPU 2');
  assert.equal(host.room()!.host, host.room()!.players[0].id);
  host.say({ y: 'leave' });
});

test('only the host can, only into an empty seat, and only between matches', (t) => {
  const run = fastClock(t);
  const host = enter();
  const friend = enter(person(), codeOf(host));
  friend.say({ y: 'bot', slot: 2, on: true });
  assert.equal(host.room()!.players.length, 2);
  // Seats that are taken, seats that do not exist, and things that are not seats at all.
  for (const slot of [0, 1, 4, -1, 1.5, '2x', null, undefined, {}]) host.say({ y: 'bot', slot, on: true });
  assert.equal(host.room()!.players.length, 2);
  // A person is not removed this way, by anyone.
  host.say({ y: 'bot', slot: 1, on: false });
  assert.equal(host.room()!.players.length, 2);
  host.say({ y: 'bot', slot: 2, on: true });
  friend.say({ y: 'bot', slot: 2, on: false });
  assert.equal(seats(host, { host, friend }), '0:host 1:friend 2:CPU 1');

  host.say({ y: 'start' });
  run(5);
  assert.equal(host.room()!.phase, 'play');
  host.say({ y: 'bot', slot: 3, on: true });
  host.say({ y: 'bot', slot: 2, on: false });
  assert.equal(seats(host, { host, friend }), '0:host 1:friend 2:CPU 1');
  // Back in the lobby the computer player is still there, and the seats can change again.
  host.say({ y: 'lobby' });
  assert.equal(seats(host, { host, friend }), '0:host 1:friend 2:CPU 1');
  host.say({ y: 'bot', slot: 3, on: true });
  assert.equal(host.room()!.players.length, 4);
  for (const ws of [host, friend]) ws.say({ y: 'leave' });
});

test('a computer player counts as a player of the game, so one person can play a game that needs two', (t) => {
  const run = fastClock(t);
  const host = enter();
  host.say({ y: 'pick', game: 'neon', pick: { kind: 'builtin', index: 0 } });
  host.say({ y: 'start' });
  assert.deepEqual(errors(host), ['NEEDS 2+ PLAYERS.']);
  host.say({ y: 'bot', slot: 1, on: true });
  host.say({ y: 'start' });
  const [start] = got(host, 'start');
  assert.deepEqual([start.game, start.players, start.slot], ['neon', 2, 0]);
  // Nobody sends buttons for the second seat, and yet its dart turns: the server plays it. The buttons a
  // snapshot carries cannot show that: a turn is a press of one tick, a snapshot goes out every third tick,
  // and every match starts differently, so in one match out of 25 no snapshot catches one. Where the dart
  // points is in every snapshot, and the dart of the seat nobody steers keeps to the way it set off.
  run(600);
  const snaps = got(host, 'snap');
  const ways = (seat: number) => new Set(snaps.map((m) => m.s.riders[seat].d));
  assert.ok(ways(1).size > 1, 'the computer player\'s dart never turned');
  assert.equal(ways(0).size, 1, 'the dart nobody steers turned');
  assert.ok(snaps.every((m) => m.in[0] === 0));
  host.say({ y: 'leave' });
});

test('a match with computer players is played to its end, and only the person gets a score on the leaderboard', async (t) => {
  const run = fastClock(t);
  const who = person();
  const host = enter(who);
  for (const slot of [1, 2, 3]) host.say({ y: 'bot', slot, on: true });
  host.say({ y: 'start' });
  assert.equal(got(host, 'start')[0].players, 4);
  // The first level of the tank game takes the computer players about half a minute. The person presses nothing.
  for (let i = 0; i < 60 && !got(host, 'over').length; i++) run(600);
  const [over] = got(host, 'over');
  assert.ok(over, 'the match did not end within ten minutes of play');
  assert.deepEqual(over.names, [nameOf(host), 'CPU 1', 'CPU 2', 'CPU 3']);
  assert.equal(over.scores.length, 4);
  assert.equal(host.room()!.phase, 'results');
  assert.equal(rowsIn('scores', 'user_id = ?', who.id), 1);
  assert.equal(rowsIn('scores', "user_id LIKE 'bot:%'"), 0);
  assert.equal(rowsIn('scores', '1 = 1'), 1);
  const board = await ok(null, 'GET', '/leaderboard?game=tanks');
  assert.deepEqual(board.entries.map((e: { user: { id: string } }) => e.user.id), [who.id]);
  // Playing again keeps the same computer players in their seats.
  host.say({ y: 'start' });
  assert.equal(got(host, 'start').length, 2);
  assert.equal(seats(host, { host }), '0:host 1:CPU 1 2:CPU 2 3:CPU 3');
  host.say({ y: 'leave' });
});

test('a person who joins a full room takes the seat of a computer player, and a room full of people stays full', () => {
  const host = enter();
  for (const slot of [1, 2, 3]) host.say({ y: 'bot', slot, on: true });
  const second = enter(person(), codeOf(host));
  assert.equal(second.fatal(), undefined);
  assert.equal(seats(host, { host, second }), '0:host 1:CPU 1 2:CPU 2 3:second');
  const third = enter(person(), codeOf(host));
  const fourth = enter(person(), codeOf(host));
  assert.equal(seats(host, { host, second, third, fourth }), '0:host 3:second 2:third 1:fourth');
  const fifth = enter(person(), codeOf(host));
  assert.equal(fifth.fatal(), 'ROOM IS FULL.');
  for (const ws of [host, second, third, fourth]) ws.say({ y: 'leave' });
});

test('someone who takes a computer player\'s seat during a match watches, and the computer plays that seat to the end', (t) => {
  const run = fastClock(t);
  const who = person();
  const late = person();
  const host = enter(who);
  for (const slot of [1, 2, 3]) host.say({ y: 'bot', slot, on: true });
  host.say({ y: 'start' });
  run(120);
  const joined = enter(late, codeOf(host));
  assert.equal(joined.fatal(), undefined);
  assert.equal(seats(host, { host, joined }), '0:host 1:CPU 1 2:CPU 2 3:joined');
  // They are shown the match from the side: seat -1 is nobody's.
  assert.deepEqual(got(joined, 'start').map((m) => [m.players, m.slot]), [[4, -1]]);
  joined.say({ y: 'in', t: 0, i: 63, q: 1 });
  const before = got(host, 'snap').length;
  run(120);
  const later = got(host, 'snap').slice(before);
  assert.ok(later.length > 30 && later.every((m) => m.in[3] !== 63), 'the buttons of someone watching reached the seat');
  assert.ok(new Set(got(host, 'snap').map((m) => m.in[3])).size > 1, 'the seat stood still');
  for (let i = 0; i < 60 && !got(host, 'over').length; i++) run(600);
  const [over] = got(host, 'over');
  assert.deepEqual(over.names, [nameOf(host), 'CPU 1', 'CPU 2', 'CPU 3']);
  assert.deepEqual(got(joined, 'over'), [over]);
  assert.equal(rowsIn('scores', 'user_id = ?', late.id), 0);
  assert.equal(rowsIn('scores', 'user_id = ?', who.id), 1);
  // The next match seats the person where the computer player was.
  host.say({ y: 'start' });
  assert.deepEqual(got(joined, 'start').map((m) => [m.players, m.slot]), [[4, -1], [4, 3]]);
  for (const ws of [host, joined]) ws.say({ y: 'leave' });
});

test('a computer player is nobody: it is never the host, is not counted among the people in the room and hears nothing', async () => {
  const [frame] = new VoiceEncoder().push(new Int16Array(VOICE_FRAME).fill(900));
  const host = enter();
  const friend = enter(person(), codeOf(host));
  const code = codeOf(host);
  host.say({ y: 'bot', slot: 2, on: true });
  host.say({ y: 'bot', slot: 3, on: true });
  assert.equal(roomByCode(code)!.players, 2);
  assert.equal((await ok(null, 'GET', `/rooms/${code}`)).room.players, 2);
  host.say({ y: 'v', d: frame });
  assert.equal(friend.voices().length, 1);
  // The host leaves: the room goes to the other person, who can now change the seats.
  host.say({ y: 'leave' });
  assert.equal(friend.room()!.host, friend.room()!.players[0].id);
  assert.equal(seats(friend, { friend }), '1:friend 2:CPU 1 3:CPU 2');
  friend.say({ y: 'bot', slot: 3, on: false });
  assert.equal(seats(friend, { friend }), '1:friend 2:CPU 1');
  friend.say({ y: 'leave' });
});

test('computer players do not keep a room open once the people have gone', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const host = enter();
  const code = codeOf(host);
  for (const slot of [1, 2, 3]) host.say({ y: 'bot', slot, on: true });
  host.say({ y: 'leave' });
  // An empty room waits a while for its people to come back, with or without computer players.
  assert.equal(roomByCode(code)!.players, 0);
  t.mock.timers.tick(60_000);
  assert.equal(roomByCode(code), null);
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));

test('computer players take part in a party night, and one that gives up its seat leaves the standings', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() });
  const night = (ws: FakeSocket): PartyState => ws.room()!.party!;
  const row = (ws: FakeSocket, id: string) => night(ws).table.find((r) => r.id === id);
  /** Let the running game play itself out, in jumps the server catches up on, and return how it ended. */
  const playOut = (host: FakeSocket, all: FakeSocket[]) => {
    for (let i = 0; i < 20_000 && host.room()!.phase === 'play'; i++) {
      t.mock.timers.tick(400);
      for (const ws of all) ws.got = ws.got.filter((m) => m.y !== 'snap');
    }
    assert.equal(host.room()!.phase, 'results');
    return got(host, 'over').at(-1)!;
  };

  const host = enter();
  const me = got(host, 'welcome')[0].id;
  host.say({ y: 'party', do: 'on' });
  host.say({ y: 'party', do: 'size', n: 3 });
  ['neon', 'tanks', 'lift'].forEach((game, i) => host.say({ y: 'party', do: 'put', i, game }));
  assert.deepEqual(night(host).games.map((g) => g.game), ['neon', 'tanks', 'lift']);

  // A night needs two players, and a computer player is one.
  host.say({ y: 'start' });
  assert.equal(host.room()!.phase, 'lobby');
  host.say({ y: 'bot', slot: 1, on: true });
  host.say({ y: 'bot', slot: 2, on: true });
  host.say({ y: 'start' });
  assert.equal(host.room()!.phase, 'play');
  const first = playOut(host, [host]);
  assert.deepEqual(first.names, [nameOf(host), 'CPU 1', 'CPU 2']);
  assert.equal(first.party!.place.every((place) => place > 0), true);

  // They are in the standings with what the game gave them, like the person.
  host.say({ y: 'lobby' });
  assert.equal(night(host).done, 1);
  assert.deepEqual(night(host).table.map((r) => r.id).sort(), ['bot:1', 'bot:2', me].sort());
  assert.equal(row(host, 'bot:1')!.name, 'CPU 1');
  for (const [slot, id] of [me, 'bot:1', 'bot:2'].entries()) assert.equal(row(host, id)!.points, first.party!.points[slot]);
  assert.ok(row(host, 'bot:1')!.points + row(host, 'bot:2')!.points > 0);

  // Taken out by the host it leaves the standings, and the next one to sit down starts from nothing.
  host.say({ y: 'bot', slot: 1, on: false });
  assert.equal(row(host, 'bot:1'), undefined);
  host.say({ y: 'bot', slot: 1, on: true });
  assert.deepEqual(row(host, 'bot:1')!.got, [null]);
  assert.equal(row(host, 'bot:1')!.points, 0);

  // A person takes a computer player's seat during a game: the game gives that seat nothing, and the points the
  // computer player had go with it, instead of staying behind as the line of someone who left.
  const friend = enter(person(), codeOf(host));
  assert.equal(seats(host, { host, friend }), '0:host 2:CPU 2 1:CPU 1 3:friend');
  assert.ok(row(host, 'bot:2')!.points > 0);
  host.say({ y: 'start' });
  assert.equal(host.room()!.phase, 'play');
  const late = enter(person(), codeOf(host));
  assert.equal(got(late, 'start')[0].slot, -1);
  const second = playOut(host, [host, friend, late]);
  assert.deepEqual(second.names, [nameOf(host), 'CPU 1', 'CPU 2', nameOf(friend)]);
  assert.deepEqual([second.party!.place[2], second.party!.points[2]], [0, 0]);
  host.say({ y: 'lobby' });
  assert.equal(night(host).done, 2);
  assert.equal(row(host, 'bot:2'), undefined);
  assert.equal(row(host, 'bot:1')!.points, second.party!.points[1]);
  const lateRow = row(host, got(late, 'welcome')[0].id)!;
  assert.deepEqual([lateRow.name, lateRow.points], [nameOf(late), 0]);
  assert.equal(seats(host, { host, friend, late }), '0:host 1:CPU 1 2:late 3:friend');
});
