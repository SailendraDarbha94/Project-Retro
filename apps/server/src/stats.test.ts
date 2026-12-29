/**
 * The totals behind the admin pages' Analytics tab: what a day counts, that no total names a player, the
 * fullest and busiest minutes, and what the page is told about players, games and the server.
 */
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import { GAMES, TICK_MS, type S2C } from '@retro/engine';
import { FakeSocket, PASSWORD, call, codeOf, enter, ok, person, type Person } from './testkit.ts';

// After the test kit, which points the server at a database in memory.
const { all, db, run } = await import('./db.ts');
const { endAllRooms, roomStats, takeMost } = await import('./rooms.ts');
const { ESTIMATE_FROM, LIMITS, WHAT, dayOf, report, roomFor, sample, stateOf, tally } = await import('./stats.ts');
type Analytics = ReturnType<typeof report>;

const DAY = 86_400_000;
const HOUR = 3_600_000;
const QUIET = { cpu: 10, late: 0, memory: 100 };

/**
 * Every test happens at noon on a day of its own, a year after the one before, so that what one test counts
 * and whoever it leaves behind is never in another's week, month or quarter. Returns that moment.
 */
let year = 2030;
function onItsOwnDay(t: TestContext, apis: ('Date' | 'setInterval' | 'setTimeout')[] = ['Date']): number {
  const at = Date.UTC(++year, 5, 15, 12);
  t.mock.timers.enable({ apis, now: at });
  return at;
}

/** Let a room's match run without waiting for it: the clock is moved by hand, one tick of the game at a time. */
function fastClock(t: TestContext, apis: ('setInterval' | 'setTimeout')[] = ['setInterval']): (ticks: number) => void {
  onItsOwnDay(t, ['Date', ...apis]);
  return (ticks) => {
    for (let i = 0; i < ticks; i++) t.mock.timers.tick(TICK_MS);
  };
}

const got = <Y extends S2C['y']>(ws: FakeSocket, y: Y) => ws.got.filter((m): m is Extract<S2C, { y: Y }> => m.y === y);
const game = (a: Analytics, id: string) => a.games.find((g) => g.id === id)!;
const boss = person({ admin: true });
const page = (days = 7): Promise<Analytics> => ok(boss, 'GET', `/admin/analytics?days=${days}`);

// A room left open by one test would be in the next one's counts.
afterEach(() => void endAllRooms('THE TEST IS OVER.'));

// ---------------------------------------------------------------- what a day counts

test('before anything has happened there is nothing, and every day of the period is there all the same', async (t) => {
  const noon = onItsOwnDay(t);
  const a = await page();
  assert.equal(a.since, null);
  assert.equal(a.today, dayOf(noon));
  assert.deepEqual(a.perDay.map((d) => d.day), [6, 5, 4, 3, 2, 1, 0].map((ago) => a.today - ago));
  assert.deepEqual(a.totals, { profiles: 0, accounts: 0, deleted: 0, rooms: 0, nights: 0, matches: 0, finished: 0, people: 0, cpus: 0, seconds: 0 });
  // Every game has its line, played or not.
  assert.deepEqual(a.games.map((g) => g.id).sort(), GAMES.map((g) => g.id).sort());
  assert.ok(a.games.every((g) => g.matches === 0 && g.seconds === 0));
  // The server has not been measured yet, which is not the same as a quiet server.
  assert.ok(a.perDay.every((d) => d.cpu === null && d.late === null && d.memory === null));
  assert.deepEqual([a.server.state, a.server.roomFor, a.server.most, a.server.worst], [null, null, { inRooms: null, atOnce: null }, { cpu: null, late: null }]);
  // The page says in words where busy begins and what an estimate needs, so it is told both.
  assert.deepEqual([a.server.limits, a.server.estimateFrom], [LIMITS, ESTIMATE_FROM]);
});

test('a day counts the profiles that were made, saved as accounts and deleted', async (t) => {
  onItsOwnDay(t);
  const as = (r: { token: string; user: { id: string; username: string } }): Person => ({ id: r.user.id, username: r.user.username, token: r.token });
  const first = as(await ok(null, 'POST', '/auth/guest'));
  const second = as(await ok(null, 'POST', '/auth/guest'));
  let a = await page();
  assert.deepEqual([a.totals.profiles, a.totals.accounts, a.totals.deleted], [2, 0, 0]);

  // A guest profile saved as an account is one more account and no new profile. An account made on the website is both.
  await ok(first, 'POST', '/auth/claim', { username: 'saved_in_the_app', password: PASSWORD });
  await ok(null, 'POST', '/auth/register', { username: 'made_on_the_site', password: PASSWORD });
  a = await page();
  assert.deepEqual([a.totals.profiles, a.totals.accounts, a.totals.deleted], [3, 2, 0]);

  // Deleted by its owner, and deleted by an admin for someone who wrote in.
  await ok(second, 'POST', '/me/delete', {});
  await ok(boss, 'DELETE', `/admin/users/${first.id}`);
  a = await page();
  // What was counted when the profiles were made stays: a total never said whose it was.
  assert.deepEqual([a.totals.profiles, a.totals.accounts, a.totals.deleted], [3, 2, 2]);
  const today = a.perDay.at(-1)!;
  assert.deepEqual([today.profiles, today.accounts, today.deleted], [3, 2, 2]);
  assert.ok(a.perDay.slice(0, -1).every((d) => d.profiles === 0 && d.accounts === 0 && d.deleted === 0));
  assert.equal(a.since, a.today);
});

test('days are UTC days, and what happens around midnight lands on the day it happened', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(++year, 5, 15, 23, 59, 30) });
  tally('rooms');
  t.mock.timers.setTime(Date.UTC(year, 5, 16, 0, 0, 30));
  tally('rooms');
  tally('rooms');
  // Nothing has been written in between: what is still in memory keeps the day it was counted on.
  const a = await page();
  assert.equal(a.today, dayOf(Date.UTC(year, 5, 16)));
  assert.deepEqual(a.perDay.slice(-3).map((d) => d.rooms), [0, 1, 2]);
  assert.equal(a.totals.rooms, 3);
});

test('the page gets 7, 30 or 90 days, and 30 when asked for anything else', async (t) => {
  onItsOwnDay(t);
  for (const [asked, days] of [[7, 7], [30, 30], [90, 90], [5, 30], [365, 30], ['x', 30], ['', 30]] as const) {
    const a = await ok(boss, 'GET', `/admin/analytics?days=${asked}`);
    assert.deepEqual([a.days, a.perDay.length], [days, days], `asked for ${asked}`);
  }
  assert.equal((await ok(boss, 'GET', '/admin/analytics')).days, 30);
});

test('only an admin is shown any of it', async (t) => {
  onItsOwnDay(t);
  assert.equal((await call(null, 'GET', '/admin/analytics')).status, 401);
  assert.equal((await call(person(), 'GET', '/admin/analytics')).status, 403);
  assert.equal((await call(person({ guest: true }), 'GET', '/admin/analytics')).status, 403);
});

// ---------------------------------------------------------------- matches

test('a match is counted when it starts, with who is in it, and again when it is played to the end', async (t) => {
  const play = fastClock(t);
  const host = enter();
  const friend = enter(person(), codeOf(host));
  const noProfile = enter('no account', codeOf(host));
  host.say({ y: 'pick', game: 'neon', pick: { kind: 'builtin', index: 0 } });
  host.say({ y: 'bot', slot: 3, on: true });
  host.say({ y: 'start' });
  let a = await page();
  // Three people, one of them without a profile, and a computer player.
  assert.deepEqual(game(a, 'neon'), { id: 'neon', name: 'Neon Trails', matches: 1, finished: 0, people: 3, cpus: 1, seconds: 0 });
  assert.deepEqual([a.totals.matches, a.totals.finished, a.totals.rooms], [1, 0, 1]);
  assert.equal(a.games[0].id, 'neon', 'the most played game comes first');

  // Nobody steers, so the match is over within three minutes of its own time.
  for (let i = 0; i < 30 && !got(host, 'over').length; i++) play(600);
  assert.ok(got(host, 'over').length, 'the match did not end');
  a = await page();
  const length = game(a, 'neon').seconds;
  assert.deepEqual([game(a, 'neon').matches, game(a, 'neon').finished], [1, 1]);
  assert.ok(length >= 1 && length <= 180, `the match is said to have run ${length} seconds`);
  assert.deepEqual([a.perDay.at(-1)!.matches, a.perDay.at(-1)!.finished, a.perDay.at(-1)!.seconds], [1, 1, length]);
  // Leaving the results for the lobby does not count the finished match's time once more.
  host.say({ y: 'lobby' });
  a = await page();
  assert.deepEqual([game(a, 'neon').finished, game(a, 'neon').seconds], [1, length]);

  // The next one is left for the lobby after two seconds: started, but not played to the end.
  host.say({ y: 'start' });
  play(120);
  host.say({ y: 'lobby' });
  // Going back to the lobby twice counts nothing twice.
  host.say({ y: 'lobby' });
  a = await page();
  assert.deepEqual(game(a, 'neon'), { id: 'neon', name: 'Neon Trails', matches: 2, finished: 1, people: 6, cpus: 2, seconds: length + 2 });

  // The Overview counts matches the same way.
  const overview = await ok(boss, 'GET', '/admin/stats');
  assert.equal(overview.matchesToday, 2);
  assert.ok(overview.matches >= 2);
  for (const ws of [host, friend, noProfile]) ws.say({ y: 'leave' });
});

test('a match that everyone walks out of, or that the server stops, counts as not played to the end', async (t) => {
  const play = fastClock(t, ['setInterval', 'setTimeout']);
  const host = enter();
  const friend = enter(person(), codeOf(host));
  host.say({ y: 'start' });
  play(180);
  // Both connections drop. The room waits 45 seconds for them, then closes with its match.
  host.close();
  friend.close();
  let a = await page();
  assert.deepEqual([game(a, 'tanks').matches, game(a, 'tanks').finished, game(a, 'tanks').seconds], [1, 0, 0]);
  t.mock.timers.tick(46_000);
  a = await page();
  assert.deepEqual([game(a, 'tanks').matches, game(a, 'tanks').finished], [1, 0]);
  assert.ok(game(a, 'tanks').seconds >= 3, 'the time it ran is counted all the same');
  assert.equal(roomStats().rooms, 0);

  const again = enter();
  again.say({ y: 'start' });
  play(300);
  endAllRooms('THE SERVER IS RESTARTING.');
  a = await page();
  assert.deepEqual([game(a, 'tanks').matches, game(a, 'tanks').finished, game(a, 'tanks').people], [2, 0, 3]);
  assert.equal(a.totals.rooms, 2);
});

test('a party night is counted once, however many of its games are started', async (t) => {
  const play = fastClock(t);
  const host = enter();
  const friend = enter(person(), codeOf(host));
  host.say({ y: 'party', do: 'on' });
  let a = await page();
  assert.equal(a.totals.nights, 0, 'a night that was only set up has not begun');
  host.say({ y: 'start' });
  play(30);
  host.say({ y: 'lobby' });
  host.say({ y: 'start' });
  play(30);
  host.say({ y: 'lobby' });
  a = await page();
  assert.deepEqual([a.totals.nights, a.totals.matches, a.perDay.at(-1)!.nights], [1, 2, 1]);
  // A new night in the same room is another night.
  host.say({ y: 'party', do: 'new' });
  host.say({ y: 'start' });
  a = await page();
  assert.deepEqual([a.totals.nights, a.totals.matches], [2, 3]);
  for (const ws of [host, friend]) ws.say({ y: 'leave' });
});

// ---------------------------------------------------------------- nothing names a player

test('no total says who was counted', async (t) => {
  onItsOwnDay(t);
  const who = person();
  const host = enter(who);
  host.say({ y: 'start' });
  await ok(null, 'POST', '/auth/guest');
  sample(takeMost(), QUIET);
  await page();

  // A row is a day, a thing that is counted, a game and a number. There is no room in it for anything else.
  const columns = (db.prepare('PRAGMA table_info(day_totals)').all() as { name: string }[]).map((c) => c.name);
  assert.deepEqual(columns, ['day', 'what', 'game', 'n']);
  const rows = all<{ day: number; what: string; game: string; n: number }>('SELECT * FROM day_totals');
  assert.ok(rows.length > 20, 'the tests before this one counted something');
  const games = new Set(['', ...GAMES.map((g) => g.id)]);
  for (const r of rows) {
    assert.ok(WHAT.includes(r.what), `"${r.what}" is not one of the things that are counted`);
    assert.ok(games.has(r.game), `"${r.game}" is not a game`);
    assert.ok(Number.isInteger(r.day) && Number.isInteger(r.n) && r.n >= 0);
  }
  // And nothing the page is sent names anyone either.
  const sent = JSON.stringify(await page(90));
  for (const p of all<{ id: string; username: string; display_name: string }>('SELECT id, username, display_name FROM users')) {
    for (const name of [p.id, p.username, p.display_name]) assert.ok(!sent.includes(name), `the page was sent "${name}"`);
  }
  host.say({ y: 'leave' });
});

// ---------------------------------------------------------------- the fullest and the busiest minute

test('a minute keeps its fullest moment, and the next minute starts from how things stand', (t) => {
  onItsOwnDay(t);
  takeMost();
  assert.deepEqual(takeMost(), { rooms: 0, players: 0, playing: 0 });
  const a = enter();
  const b = enter(person(), codeOf(a));
  const c = enter(person(), codeOf(a));
  const other = enter();
  other.say({ y: 'start' });
  c.say({ y: 'leave' });
  other.say({ y: 'leave' });
  // Four people were in two rooms at one moment, with a match running, although only two are left in one.
  assert.deepEqual(roomStats().players, 2);
  assert.deepEqual(takeMost(), { rooms: 2, players: 4, playing: 1 });
  assert.equal(takeMost().players, 2);
  for (const ws of [a, b]) ws.say({ y: 'leave' });
});

test('a day keeps its fullest moment and its worst minute, and they say how busy the server is', async (t) => {
  const noon = onItsOwnDay(t);
  sample({ rooms: 4, players: 12, playing: 3 }, { cpu: 100, late: 2, memory: 180 });
  sample({ rooms: 9, players: 30, playing: 9 }, { cpu: 240, late: 4.4, memory: 200 });
  let a = await page();
  let today = a.perDay.at(-1)!;
  assert.deepEqual([today.inRooms, today.atOnce, today.cpu, today.late, today.memory], [30, 9, 240, 4, 200]);
  assert.equal(a.server.state, 'calm');
  // 30 people took 24% of the processor, so 80% of it is room for 100.
  assert.deepEqual(a.server.roomFor, { people: 100, from: { day: a.today, people: 30, cpu: 240 } });

  // As full once more in a busier minute: the busier minute is the one that goes with the fullest moment.
  sample({ rooms: 9, players: 30, playing: 2 }, { cpu: 300, late: 1, memory: 190 });
  // A busy minute with few people in rooms says nothing about what people cost, and leaves that pair alone.
  t.mock.timers.setTime(noon + 60_000);
  sample({ rooms: 2, players: 5, playing: 1 }, { cpu: 700, late: 30, memory: 150 });
  a = await page();
  today = a.perDay.at(-1)!;
  assert.deepEqual([today.inRooms, today.atOnce, today.cpu, today.late, today.memory], [30, 9, 700, 30, 200]);
  assert.deepEqual(a.server.roomFor, { people: 80, from: { day: a.today, people: 30, cpu: 300 } });
  assert.deepEqual(a.server.most, { inRooms: { n: 30, day: a.today }, atOnce: { n: 9, day: a.today } });
  assert.deepEqual(a.server.worst, { cpu: { n: 700, day: a.today }, late: { n: 30, day: a.today } });
  assert.equal(a.server.state, 'busy');
  // The tiles for "now" show the last minute as it was measured, and the rooms as they are.
  assert.deepEqual(a.server.now, { people: 0, rooms: 0, matches: 0, reading: { cpu: 700, late: 30, memory: 150, at: noon + 60_000 } });
  assert.ok(a.server.memoryTotal > 0 && a.server.startedAt > 0);

  // A fuller moment on a later day takes over, with the processor use of its own minute.
  t.mock.timers.setTime(noon + DAY);
  sample({ rooms: 12, players: 44, playing: 11 }, { cpu: 850, late: 12, memory: 210 });
  a = await page();
  assert.deepEqual(a.perDay.slice(-2).map((d) => [d.inRooms, d.cpu]), [[30, 700], [44, 850]]);
  // That minute was over the limit, so there is room for fewer than were there.
  assert.deepEqual(a.server.roomFor, { people: 41, from: { day: a.today, people: 44, cpu: 850 } });
  assert.equal(a.server.state, 'full');
  // Fuller still in a quieter minute of the same day: the estimate goes by that minute's own processor use,
  // while the day keeps the worst it has seen.
  sample({ rooms: 14, players: 50, playing: 12 }, { cpu: 500, late: 3, memory: 205 });
  a = await page();
  assert.deepEqual(a.server.roomFor, { people: 80, from: { day: a.today, people: 50, cpu: 500 } });
  today = a.perDay.at(-1)!;
  assert.deepEqual([today.inRooms, today.atOnce, today.cpu, today.late, today.memory], [50, 12, 850, 12, 210]);
  // The days before were not measured at all.
  assert.ok(a.perDay.slice(0, -2).every((d) => d.cpu === null && d.inRooms === 0));
});

test('whoever is in rooms right now is in today\'s numbers before the minute is over', async (t) => {
  onItsOwnDay(t);
  takeMost();
  const host = enter();
  const friend = enter(person(), codeOf(host));
  host.say({ y: 'start' });
  const a = await page();
  assert.deepEqual(a.server.now, { people: 2, rooms: 1, matches: 1, reading: a.server.now.reading });
  assert.deepEqual([a.perDay.at(-1)!.inRooms, a.perDay.at(-1)!.atOnce], [2, 1]);
  assert.deepEqual(a.server.most, { inRooms: { n: 2, day: a.today }, atOnce: { n: 1, day: a.today } });
  // But no estimate is made from a minute that has not been measured.
  assert.equal(a.server.roomFor, null);
  for (const ws of [host, friend]) ws.say({ y: 'leave' });
});

test('where busy and near the limit begin, and how many people there is room for', () => {
  assert.equal(stateOf(0, 0), 'calm');
  assert.equal(stateOf(499, 19), 'calm');
  assert.equal(stateOf(500, 0), 'busy');
  assert.equal(stateOf(0, 20), 'busy');
  assert.equal(stateOf(799, 49), 'busy');
  assert.equal(stateOf(800, 0), 'full');
  assert.equal(stateOf(0, 50), 'full');

  // Too few people, or a processor that is hardly used: one minute like that says nothing.
  assert.equal(roomFor(7, 400), null);
  assert.equal(roomFor(30, 49), null);
  assert.equal(roomFor(0, 0), null);
  // The same share for everyone up to 80% of the processor, rounded down to two figures.
  assert.equal(roomFor(30, 300), 80);
  assert.equal(roomFor(8, 50), 120);
  assert.equal(roomFor(34, 120), 220);
  assert.equal(roomFor(1234, 100), 9800);
  // A minute below the limit shows room for at least the people who were there, whatever the rounding says.
  assert.equal(roomFor(123, 799), 123);
  // A minute at or over the limit had too many people in it.
  assert.equal(roomFor(123, 800), 120);
  assert.equal(roomFor(40, 950), 33);
});

// ---------------------------------------------------------------- players

test('how many profiles were seen today, this week and this month, and how many came back', async (t) => {
  const noon = onItsOwnDay(t);
  let n = 0;
  /** A profile made and last seen so long ago. */
  const profile = (madeAgo: number, seenAgo: number, admin = false) =>
    run('INSERT INTO users (id, username, pass_hash, display_name, is_guest, is_admin, created_at, last_seen) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
      `seen-${year}-${++n}`, `seen_${year}_${n}`, 'x', `Seen ${n}`, admin ? 1 : 0, noon - madeAgo, noon - seenAgo);
  profile(3 * DAY, HOUR); // came back, and was here today
  profile(3 * DAY, 3 * DAY - HOUR); // played for an hour on the first day and never again
  profile(3 * DAY, 3 * DAY - 11 * HOUR); // still the first evening: not half a day later
  profile(20 * DAY, 10 * DAY); // came back, last seen ten days ago
  profile(2 * HOUR, 0); // new today: too young to ask whether it came back
  profile(40 * DAY, 35 * DAY); // came back, long gone
  profile(3 * DAY, 0, true); // an admin, who is left out of all of it

  let a = await page(7);
  assert.deepEqual(a.players, { today: 2, week: 4, month: 5, made: 3, back: 1 });
  assert.equal(a.perDay.at(-1)!.active, 2);
  assert.deepEqual((await page(30)).players, { today: 2, week: 4, month: 5, made: 4, back: 2 });
  assert.deepEqual((await page(90)).players, { today: 2, week: 4, month: 5, made: 5, back: 3 });

  // The day keeps how many were seen on it, also once they have been seen again on a later day.
  sample(takeMost(), QUIET);
  t.mock.timers.setTime(noon + DAY);
  run('UPDATE users SET last_seen = ? WHERE username = ?', noon + DAY, `seen_${year}_1`);
  a = await page(7);
  assert.deepEqual(a.perDay.slice(-2).map((d) => d.active), [2, 1]);
  assert.equal(a.players.today, 1);
});

// ---------------------------------------------------------------- when writing fails

test('a total that cannot be written is said so and written the next time', async (t) => {
  onItsOwnDay(t);
  const said = t.mock.method(console, 'error', () => {});
  tally('rooms');
  tally('rooms');
  db.exec('ALTER TABLE day_totals RENAME TO day_totals_away');
  try {
    // Nothing is thrown at whoever was counting.
    sample(takeMost(), QUIET);
    tally('rooms');
  } finally {
    db.exec('ALTER TABLE day_totals_away RENAME TO day_totals');
  }
  assert.equal(said.mock.callCount(), 1);
  assert.match(String(said.mock.calls[0].arguments[0]), /could not be written/);
  assert.equal((await page()).totals.rooms, 3);
  assert.equal(said.mock.callCount(), 1);
});

// A room that has emptied lingers for a while, which would keep the test run waiting.
test.after(() => setImmediate(() => process.exit()));
