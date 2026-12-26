/** Party night in a room: several games in a row, points that add up, one winner. Real rooms, real matches. */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { BTN, GAMES, PARTY_SIZE, getGame, partyAward, partyStandings, type PartyState, type S2C } from '@retro/engine';
import { PASSWORD, codeOf, enter, ok, person, rowsIn, type FakeSocket } from './testkit.ts';

const { PartyNight } = await import('./party.ts');

type Over = Extract<S2C, { y: 'over' }>;
const night = (ws: FakeSocket): PartyState => ws.room()!.party!;
const list = (ws: FakeSocket): string[] => night(ws).games.map((p) => p.game);
const overs = (ws: FakeSocket): Over[] => ws.got.filter((m): m is Over => m.y === 'over');
const notes = (ws: FakeSocket): string[] => ws.got.flatMap((m) => (m.y === 'err' && !m.fatal ? [m.msg] : []));
const points = (ws: FakeSocket, id: string) => night(ws).table.find((r) => r.id === id);
/** Games that everyone loses or draws within a minute or two when nobody plays, which keeps these tests short. */
const QUICK = ['tanks', 'neon', 'lift'];

/** Turn the host's room into a night of exactly these games, in this order. */
function plan(host: FakeSocket, games: string[]): void {
  host.say({ y: 'party', do: 'on' });
  host.say({ y: 'party', do: 'size', n: games.length });
  games.forEach((game, i) => host.say({ y: 'party', do: 'put', i, game }));
  assert.deepEqual(list(host), games);
}

/**
 * Let the match that is running play itself out and return how it ended. Nobody has to press anything:
 * every game ends sooner or later. `press` can hold buttons for one player along the way.
 */
function playOut(t: TestContext, host: FakeSocket, all: FakeSocket[], press?: (step: number) => void): Over {
  const before = overs(host).length;
  for (let i = 0; i < 20_000 && host.room()!.phase === 'play'; i++) {
    press?.(i);
    t.mock.timers.tick(400);
    // Pictures of the match pile up fast, and nothing here reads them.
    for (const ws of all) ws.got = ws.got.filter((m) => m.y !== 'snap');
  }
  assert.equal(host.room()!.phase, 'results');
  assert.equal(overs(host).length, before + 1);
  return overs(host).at(-1)!;
}

test('the host turns the room into a party night and chooses its games; nobody else can', () => {
  const a = enter();
  const b = enter(person(), codeOf(a));
  b.say({ y: 'party', do: 'on' });
  assert.equal(a.room()!.party, undefined);

  a.say({ y: 'party', do: 'on' });
  for (const ws of [a, b]) {
    assert.equal(night(ws).games.length, PARTY_SIZE);
    assert.equal(night(ws).done, 0);
    assert.deepEqual(night(ws).table, []);
  }
  a.say({ y: 'party', do: 'size', n: 3 });
  assert.equal(list(b).length, 3);
  for (const junk of [4, 0, -1, 'x', null]) a.say({ y: 'party', do: 'size', n: junk });
  assert.equal(list(b).length, 3);
  a.say({ y: 'party', do: 'shuffle' });
  assert.equal(new Set(list(b)).size, 3);

  // A game that is not in the list takes the place; one that is in it swaps places.
  const [first, second] = list(a);
  const other = GAMES.find((g) => !list(a).includes(g.id))!.id;
  a.say({ y: 'party', do: 'put', i: 0, game: other });
  assert.deepEqual(list(b).slice(0, 2), [other, second]);
  a.say({ y: 'party', do: 'put', i: 1, game: other });
  assert.deepEqual(list(b).slice(0, 2), [second, other]);
  assert.ok(!list(b).includes(first));
  const before = list(a);
  for (const [i, game] of [[9, other], [-1, other], [0.5, other], [0, 'no such game'], ['0', null]]) a.say({ y: 'party', do: 'put', i, game });
  b.say({ y: 'party', do: 'put', i: 0, game: first });
  b.say({ y: 'party', do: 'shuffle' });
  b.say({ y: 'party', do: 'off' });
  assert.deepEqual(list(a), before);

  // The games of a night come from its list: picking one game for the room waits until the night is off.
  const game = a.room()!.game;
  const pick = GAMES.find((g) => g.id !== game)!.id;
  a.say({ y: 'pick', game: pick, pick: { kind: 'builtin', index: 0 } });
  assert.equal(a.room()!.game, game);
  a.say({ y: 'party', do: 'off' });
  assert.equal(b.room()!.party, undefined);
  a.say({ y: 'pick', game: pick, pick: { kind: 'builtin', index: 0 } });
  assert.equal(b.room()!.game, pick);
  for (const ws of [a, b]) ws.say({ y: 'leave' });
});

test('a night starts with two players or more', () => {
  const a = enter();
  plan(a, QUICK);
  a.say({ y: 'start' });
  assert.equal(a.room()!.phase, 'lobby');
  assert.deepEqual(notes(a), ['PARTY NIGHT NEEDS 2+ PLAYERS.']);
  const b = enter(person(), codeOf(a));
  a.say({ y: 'start' });
  assert.equal(a.room()!.phase, 'play');
  for (const ws of [a, b]) ws.say({ y: 'leave' });
});

test('a whole night: each game is played once, its points go on the table, and the table names the winner', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const people = [person(), person(), person()];
  const a = enter(people[0]);
  const [b, c] = [enter(people[1], codeOf(a)), enter(people[2], codeOf(a))];
  const all = [a, b, c];
  plan(a, QUICK);
  const games = night(a).games;
  const total = [0, 0, 0];
  const firsts = [0, 0, 0];

  for (let round = 0; round < games.length; round++) {
    // Only the host starts a game.
    b.say({ y: 'start' });
    assert.equal(a.room()!.phase, 'lobby');
    a.say({ y: 'start' });
    const room = c.room()!;
    assert.equal(room.phase, 'play');
    assert.equal(room.game, games[round].game);
    assert.deepEqual(room.pick, { kind: 'builtin', index: games[round].level });
    assert.equal(room.party!.done, round);

    // In the second game one player steers, so that the three do not all end level.
    const over = playOut(t, a, all, round === 1 ? (i) => c.say({ y: 'in', t: 0, i: [BTN.UP, BTN.LEFT, BTN.DOWN, BTN.RIGHT][i % 4], q: i + 1 }) : undefined);
    const game = getGame(games[round].game)!;
    // The points are the engine's rule applied to how the game ended, and nothing else.
    assert.deepEqual(over.party, partyAward(game.coop, over));
    assert.equal(over.canNext, false);
    for (const ws of all) assert.deepEqual(overs(ws).at(-1), over);
    over.party!.points.forEach((p, slot) => {
      total[slot] += p;
      if (over.party!.place[slot] === 1) firsts[slot]++;
    });
    const state = night(b);
    assert.equal(state.done, round + 1);
    people.forEach((p, slot) => {
      const row = state.table.find((r) => r.id === p.id)!;
      assert.equal(row.got[round], over.party!.points[slot]);
      assert.equal(row.points, total[slot]);
      assert.equal(row.wins, firsts[slot]);
    });

    // A game of a night is not played again, the list is fixed once the night is under way, and only the host moves on.
    a.say({ y: 'start' });
    a.say({ y: 'party', do: 'shuffle' });
    a.say({ y: 'party', do: 'off' });
    b.say({ y: round % 2 ? 'next' : 'lobby' });
    assert.equal(a.room()!.phase, 'results');
    a.say({ y: round % 2 ? 'next' : 'lobby' });
    assert.equal(c.room()!.phase, 'lobby');
    assert.equal(night(c).done, round + 1);
    for (const change of [{ do: 'shuffle' }, { do: 'size', n: 5 }, { do: 'put', i: 2, game: 'swarm' }]) a.say({ y: 'party', ...change });
    assert.deepEqual(night(c).games, games);
  }

  // The night is over: the table is in order, and there is nothing left to start.
  const table = night(c).table;
  assert.deepEqual(table, partyStandings(table));
  assert.deepEqual(table.map((r) => r.points).sort(), total.slice().sort());
  assert.equal(table[0].place, 1);
  assert.equal(table[0].points, Math.max(...total));
  const starts = a.got.filter((m) => m.y === 'start').length;
  a.say({ y: 'start' });
  assert.equal(a.room()!.phase, 'lobby');
  assert.equal(a.got.filter((m) => m.y === 'start').length, starts);
  assert.deepEqual(notes(a), []);
  // Each game was a match like any other on a fixed level, so it is on the leaderboard too.
  for (const p of people) assert.equal(rowsIn('scores', 'user_id = ?', p.id), games.length);

  // The host sets up the next night: as long as the last, nothing played, nobody on the table.
  b.say({ y: 'party', do: 'new' });
  assert.equal(night(a).done, games.length);
  a.say({ y: 'party', do: 'new' });
  assert.equal(night(b).done, 0);
  assert.equal(night(b).games.length, games.length);
  assert.deepEqual(night(b).table, []);
  for (const ws of all) ws.say({ y: 'leave' });
});

test('someone who joins during the night starts with nothing, and someone who leaves keeps their points', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const [host, early, late] = [person(), person(), person()];
  const a = enter(host);
  let b = enter(early, codeOf(a));
  plan(a, QUICK);
  a.say({ y: 'start' });
  // Arrives while the first game is running, and watches it.
  const c = enter(late, codeOf(a));
  const first = playOut(t, a, [a, b, c]);
  assert.equal(first.scores.length, 2);
  const watched = points(a, late.id)!;
  assert.deepEqual([watched.got, watched.points, watched.wins], [[null], 0, 0]);
  const had = points(a, early.id)!.points;
  assert.ok(had > 0);

  b.say({ y: 'leave' });
  assert.deepEqual(a.room()!.players.map((p) => p.id), [host.id, late.id]);
  assert.equal(points(a, early.id)!.points, had);
  a.say({ y: 'next' });
  a.say({ y: 'start' });
  playOut(t, a, [a, c]);
  assert.deepEqual(points(a, early.id)!.got, [had, null]);
  assert.equal(points(a, late.id)!.got[0], null);
  assert.ok(points(a, late.id)!.got[1]! > 0);

  // Back in the room, they pick up where they were.
  a.say({ y: 'next' });
  b = enter(early, codeOf(a));
  assert.equal(points(b, early.id)!.points, had);
  a.say({ y: 'start' });
  playOut(t, a, [a, b, c]);
  assert.ok(points(a, early.id)!.points > had);
  assert.equal(night(a).table.length, 3);
  for (const ws of [a, b, c]) ws.say({ y: 'leave' });
});

test('leaving the room during a game forfeits it, while a dropped connection does not', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const [host, leaver, dropped] = [person(), person(), person()];
  const a = enter(host);
  const [b, c] = [enter(leaver, codeOf(a)), enter(dropped, codeOf(a))];
  plan(a, QUICK);
  a.say({ y: 'start' });
  b.say({ y: 'leave' });
  c.close();
  const over = playOut(t, a, [a]);
  assert.equal(over.scores.length, 3);
  // The seat that was left holds no place: the two who stayed are placed as if it were not there.
  assert.deepEqual(over.party, partyAward(getGame(QUICK[0])!.coop, over, [true, false, true]));
  assert.equal(over.party!.points[1], 0);
  assert.ok(over.party!.points[2] > 0);
  assert.deepEqual(night(a).table.map((r) => r.id).sort(), [host.id, dropped.id].sort());

  // Whoever comes back during the results is shown what the game was worth.
  const again = enter(dropped, codeOf(a));
  assert.deepEqual(overs(again).at(-1), over);
  assert.equal(points(again, dropped.id)!.points, over.party!.points[2]);
  for (const ws of [a, again]) ws.say({ y: 'leave' });
});

test('a game that needs two players gives its turn to another when only one player is left', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const a = enter();
  const b = enter(person(), codeOf(a));
  plan(a, ['tanks', 'neon', 'boom']);
  a.say({ y: 'start' });
  playOut(t, a, [a, b]);
  b.say({ y: 'leave' });
  a.say({ y: 'next' });

  for (const [round, needsTwo] of [[1, 'Neon Trails'], [2, 'Boom Room']] as const) {
    const said = notes(a).length;
    a.say({ y: 'start' });
    const room = a.room()!;
    assert.equal(room.phase, 'play');
    const game = getGame(room.game)!;
    assert.equal(game.minPlayers, 1);
    assert.equal(list(a)[round], game.id);
    assert.equal(new Set(list(a)).size, 3);
    // The play page shows every message in capitals.
    assert.deepEqual(notes(a).slice(said), [`${needsTwo} CANNOT BE PLAYED WITH 1 PLAYER. PLAYING ${game.name} INSTEAD.`]);
    playOut(t, a, [a]);
    a.say({ y: 'next' });
  }
  assert.equal(night(a).done, 3);
  a.say({ y: 'leave' });
});

test('with every game already in the night, one that cannot be played is dropped', () => {
  const full = new PartyNight(GAMES.length);
  full.put(0, 'neon');
  full.put(1, 'boom');
  const up = full.upNext(1);
  assert.equal(up.note, 'Neon Trails AND Boom Room CANNOT BE PLAYED WITH 1 PLAYER. SKIPPED.');
  assert.equal(up.game!.id, full.games[0].game);
  assert.equal(up.game!.minPlayers, 1);
  assert.equal(full.games.length, GAMES.length - 2);
  // With two players nothing has to give way.
  const two = new PartyNight(GAMES.length);
  two.put(0, 'neon');
  assert.equal(two.upNext(2).note, '');
  assert.equal(two.upNext(2).game!.id, 'neon');
  assert.equal(two.games.length, GAMES.length);

  // When the game that is dropped was the last one, the night is over.
  const last = new PartyNight(GAMES.length);
  last.put(GAMES.length - 1, 'neon');
  const seats = [{ id: 'a', name: 'A' }];
  while (last.done < GAMES.length - 1) last.score(getGame(last.games[last.done].game)!, { won: false, scores: [0] }, seats);
  assert.equal(last.over, false);
  const end = last.upNext(1);
  assert.equal(end.game, undefined);
  assert.equal(end.note, 'Neon Trails CANNOT BE PLAYED WITH 1 PLAYER. THE NIGHT IS OVER.');
  assert.equal(last.over, true);
  assert.equal(last.state(seats).table[0].got.length, GAMES.length - 1);
});

test('blocking by the host and deleting an account take the points off the table, also after leaving', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] });
  const [host, pest, left, gone] = [person(), person(), person(), person()];
  const a = enter(host);
  const [b, c, d] = [enter(pest, codeOf(a)), enter(left, codeOf(a)), enter(gone, codeOf(a))];
  plan(a, QUICK);
  a.say({ y: 'start' });
  playOut(t, a, [a, b, c, d]);
  assert.equal(night(a).table.length, 4);

  await ok(host, 'POST', '/blocks', { userId: pest.id });
  assert.equal(b.fatal(), 'YOU ARE NO LONGER IN THIS ROOM.');
  assert.deepEqual(night(a).table.map((r) => r.id).sort(), [host.id, left.id, gone.id].sort());

  // Someone who has left already stays on the table, until the host blocks them.
  c.say({ y: 'leave' });
  assert.equal(night(a).table.length, 3);
  await ok(host, 'POST', '/blocks', { userId: left.id });
  assert.deepEqual(night(d).table.map((r) => r.id).sort(), [host.id, gone.id].sort());

  // The same for an account deleted after its owner left the room.
  d.say({ y: 'leave' });
  await ok(gone, 'POST', '/me/delete', { password: PASSWORD });
  assert.deepEqual(night(a).table.map((r) => r.id), [host.id]);
  a.say({ y: 'leave' });
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
