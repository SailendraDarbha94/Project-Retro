/** The community gallery: what counts as a play, who may like, saved levels and the order of the list. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAMES } from '@retro/engine';
import { PASSWORD, call, codeOf, enter, ok, person, rowsIn, type FakeSocket, type Person } from './testkit.ts';

// After the test kit, which points the server at a database in memory.
const { one, run } = await import('./db.ts');
const { MAX_SAVED, RECENT_MS, WORTH, recordPlays } = await import('./gallery.ts');

const GAME = GAMES[0];
const DAY = 24 * 3600_000;

async function publish(who: Person, name: string): Promise<number> {
  const { id } = await ok(who, 'POST', '/levels', { level: { ...GAME.generate(7, 2), name } });
  await ok(who, 'POST', `/levels/${id}/publish`, {});
  return id;
}

/** Start a match on a community level in a room and go straight back to the lobby. */
function play(host: FakeSocket, level: number): void {
  host.say({ y: 'pick', game: GAME.id, pick: { kind: 'community', id: level } });
  host.say({ y: 'start' });
  assert.equal(host.room()!.phase, 'play');
  host.say({ y: 'lobby' });
}

const counts = (level: number) => ({ ...one<{ plays: number; likes: number }>('SELECT plays, likes FROM levels WHERE id = ?', level)! });
/** The names of the levels a list shows, in its order. Every test names its levels with a word of its own. */
const names = async (who: Person | null, query: string, word: string): Promise<string[]> =>
  (await ok(who, 'GET', `/levels?limit=100&${query}`)).levels.map((l: { name: string }) => l.name).filter((n: string) => n.startsWith(word));
/** Make a like, a save or a play look as if it happened this many days ago. */
const age = (table: 'level_likes' | 'level_saves' | 'level_plays', level: number, days: number) =>
  run(`UPDATE ${table} SET ${table === 'level_plays' ? 'last_at' : 'created_at'} = ? WHERE level_id = ?`, Date.now() - days * DAY, level);

test('a play is one player\'s first match on a level, and the creator, computer players and people without a profile add none', () => {
  const creator = person();
  const level = run("INSERT INTO levels (game, creator_id, name, data, status, created_at, updated_at) VALUES (?, ?, 'Counted', ?, 'published', 1, 1)",
    GAME.id, creator.id, JSON.stringify(GAME.generate(7, 2))).id;
  const [ann, ben] = [person(), person({ guest: true })];

  // The same player three times over is one play.
  const host = enter(ann);
  for (let i = 0; i < 3; i++) play(host, level);
  assert.equal(counts(level).plays, 1);
  assert.equal(rowsIn('level_plays', 'user_id = ?', ann.id), 1);

  // A second player in the room adds one. A guest profile is a profile like any other.
  const friend = enter(ben, codeOf(host));
  play(host, level);
  assert.equal(counts(level).plays, 2);

  // A computer player and someone who joined without a profile sit in the match and are not counted.
  host.say({ y: 'bot', slot: 2, on: true });
  const stranger = enter('no account', codeOf(host));
  assert.equal(host.room()!.players.length, 4);
  play(host, level);
  assert.equal(counts(level).plays, 2);
  assert.equal(rowsIn('level_plays', 'level_id = ?', String(level)), 2);
  for (const ws of [host, friend, stranger]) ws.say({ y: 'leave' });

  // The creator can play their own level all day. With a friend along, only the friend counts.
  const own = enter(creator);
  play(own, level);
  assert.equal(counts(level).plays, 2);
  const cat = person();
  const guest = enter(cat, codeOf(own));
  play(own, level);
  assert.equal(counts(level).plays, 3);
  assert.equal(rowsIn('level_plays', 'user_id = ?', creator.id), 0);
  for (const ws of [own, guest]) ws.say({ y: 'leave' });
});

test('coming back to a level moves the date it was last played and nothing else', () => {
  const [creator, ann] = [person(), person()];
  const level = run("INSERT INTO levels (game, creator_id, name, data, status, created_at, updated_at) VALUES (?, ?, 'Again', ?, 'published', 1, 1)",
    GAME.id, creator.id, JSON.stringify(GAME.generate(7, 2))).id;
  recordPlays(level, [ann.id]);
  run('UPDATE level_plays SET first_at = 5, last_at = 5 WHERE level_id = ?', level);
  recordPlays(level, [ann.id, ann.id]);
  const row = one<{ first_at: number; last_at: number }>('SELECT first_at, last_at FROM level_plays WHERE level_id = ?', level)!;
  assert.equal(row.first_at, 5);
  assert.ok(row.last_at > 5);
  assert.equal(counts(level).plays, 1);
  // An account that no longer exists, and a level that no longer exists, are passed over.
  recordPlays(level, ['nobody']);
  recordPlays(999_999, [ann.id]);
  assert.equal(counts(level).plays, 1);
});

test('a like needs a play first, cannot go to your own level, and can always be taken back', async () => {
  const [creator, ann] = [person(), person()];
  const level = await publish(creator, 'Liked');

  const early = await call(ann, 'POST', `/levels/${level}/like`, { on: true });
  assert.deepEqual([early.status, early.body.error], [403, 'Play this level once, then you can like it.']);
  const own = await call(creator, 'POST', `/levels/${level}/like`, { on: true });
  assert.deepEqual([own.status, own.body.error], [400, 'You cannot like your own level.']);
  assert.equal((await call(null, 'POST', `/levels/${level}/like`, { on: true })).status, 401);
  assert.equal(counts(level).likes, 0);

  recordPlays(level, [ann.id]);
  assert.deepEqual(await ok(ann, 'POST', `/levels/${level}/like`, { on: true }), { liked: true, likes: 1 });
  // Asking for the same thing twice changes nothing, so a screen that is out of date cannot undo a like by accident.
  assert.deepEqual(await ok(ann, 'POST', `/levels/${level}/like`, { on: true }), { liked: true, likes: 1 });
  assert.deepEqual(await ok(ann, 'POST', `/levels/${level}/like`, { on: false }), { liked: false, likes: 0 });
  assert.deepEqual(await ok(ann, 'POST', `/levels/${level}/like`, { on: false }), { liked: false, likes: 0 });
  // Without `on` the call flips what is there.
  assert.deepEqual(await ok(ann, 'POST', `/levels/${level}/like`, {}), { liked: true, likes: 1 });
  assert.deepEqual(await ok(ann, 'POST', `/levels/${level}/like`, {}), { liked: false, likes: 0 });

  // A level that was taken down can no longer be liked, but a like that is there can still be taken back.
  await ok(ann, 'POST', `/levels/${level}/like`, { on: true });
  await ok(creator, 'POST', `/levels/${level}/unpublish`, {});
  assert.deepEqual(await ok(ann, 'POST', `/levels/${level}/like`, { on: false }), { liked: false, likes: 0 });
  assert.equal((await call(ann, 'POST', `/levels/${level}/like`, { on: true })).status, 404);
  assert.equal((await call(ann, 'POST', '/levels/999999/like', { on: true })).status, 404);
});

test('a level tells the person asking whether they liked, saved and played it', async () => {
  const [creator, ann, ben] = [person(), person(), person()];
  const level = await publish(creator, 'Flags one');
  const other = await publish(creator, 'Flags two');
  recordPlays(level, [ann.id]);
  await ok(ann, 'POST', `/levels/${level}/like`, { on: true });
  await ok(ann, 'POST', `/levels/${other}/save`, { on: true });

  const seen = async (who: Person | null) =>
    Object.fromEntries((await ok(who, 'GET', '/levels?limit=100&sort=new')).levels.filter((l: { name: string }) => l.name.startsWith('Flags'))
      .map((l: { name: string; liked: boolean; saved: boolean; played: boolean }) => [l.name, [l.liked, l.saved, l.played]]));
  assert.deepEqual(await seen(ann), { 'Flags one': [true, false, true], 'Flags two': [false, true, false] });
  assert.deepEqual(await seen(ben), { 'Flags one': [false, false, false], 'Flags two': [false, false, false] });
  assert.deepEqual(await seen(null), { 'Flags one': [false, false, false], 'Flags two': [false, false, false] });

  const one = (await ok(ann, 'GET', `/levels/${level}`)).level;
  assert.deepEqual([one.liked, one.saved, one.played, one.mine], [true, false, true, false]);
  const mine = (await ok(creator, 'GET', `/levels/${level}`)).level;
  assert.deepEqual([mine.liked, mine.saved, mine.played, mine.mine], [false, false, false, true]);
});

test('saved levels are a list of your own, last saved first', async () => {
  const [creator, ann, ben] = [person(), person(), person({ guest: true })];
  const [a, b, c] = [await publish(creator, 'Kept A'), await publish(creator, 'Kept B'), await publish(creator, 'Kept C')];

  // No play is needed to save, and a guest profile can save too.
  assert.deepEqual(await ok(ann, 'POST', `/levels/${b}/save`, { on: true }), { saved: true });
  assert.deepEqual(await ok(ann, 'POST', `/levels/${b}/save`, { on: true }), { saved: true });
  await ok(ann, 'POST', `/levels/${a}/save`, {});
  await ok(ann, 'POST', `/levels/${c}/save`, { on: true });
  await ok(ben, 'POST', `/levels/${a}/save`, { on: true });
  run('UPDATE level_saves SET created_at = 10 WHERE user_id = ? AND level_id = ?', ann.id, b);
  run('UPDATE level_saves SET created_at = 30 WHERE user_id = ? AND level_id = ?', ann.id, a);
  run('UPDATE level_saves SET created_at = 20 WHERE user_id = ? AND level_id = ?', ann.id, c);
  assert.deepEqual(await names(ann, 'saved=1', 'Kept'), ['Kept A', 'Kept C', 'Kept B']);
  assert.deepEqual(await names(ben, 'saved=1', 'Kept'), ['Kept A']);
  assert.deepEqual(await names(creator, 'saved=1', 'Kept'), []);
  assert.equal((await call(null, 'GET', '/levels?saved=1')).status, 401);
  // The list can be narrowed to one game like any other.
  assert.deepEqual(await names(ann, `saved=1&game=${GAMES[1].id}`, 'Kept'), []);

  assert.deepEqual(await ok(ann, 'POST', `/levels/${c}/save`, { on: false }), { saved: false });
  assert.deepEqual(await ok(ann, 'POST', `/levels/${a}/save`, {}), { saved: false });
  assert.deepEqual(await names(ann, 'saved=1', 'Kept'), ['Kept B']);

  // A level its creator takes down drops out of the list, comes back if it is published again, and can be taken out meanwhile.
  await ok(creator, 'POST', `/levels/${b}/unpublish`, {});
  assert.deepEqual(await names(ann, 'saved=1', 'Kept'), []);
  assert.equal((await call(ben, 'POST', `/levels/${b}/save`, { on: true })).status, 404);
  await ok(creator, 'POST', `/levels/${b}/publish`, {});
  assert.deepEqual(await names(ann, 'saved=1', 'Kept'), ['Kept B']);
  await ok(creator, 'POST', `/levels/${b}/unpublish`, {});
  assert.deepEqual(await ok(ann, 'POST', `/levels/${b}/save`, { on: false }), { saved: false });
  // A deleted level takes its saves with it.
  await ok(creator, 'DELETE', `/levels/${a}`);
  assert.equal(rowsIn('level_saves', 'level_id = ?', String(a)), 0);
});

test('the levels of someone you blocked leave your saved list', async () => {
  const [creator, ann] = [person(), person()];
  const level = await publish(creator, 'Hidden');
  await ok(ann, 'POST', `/levels/${level}/save`, { on: true });
  assert.deepEqual(await names(ann, 'saved=1', 'Hidden'), ['Hidden']);
  await ok(ann, 'POST', '/blocks', { userId: creator.id });
  assert.deepEqual(await names(ann, 'saved=1', 'Hidden'), []);
});

test('there is a most to how many levels one profile can save', async () => {
  const [creator, ann] = [person(), person()];
  const level = await publish(creator, 'One too many');
  const filler = JSON.stringify(GAME.generate(7, 2));
  for (let i = 0; i < MAX_SAVED; i++) {
    const id = run("INSERT INTO levels (game, creator_id, name, data, status, created_at, updated_at) VALUES (?, ?, 'Filler', ?, 'draft', 1, 1)", GAME.id, creator.id, filler).id;
    run('INSERT INTO level_saves (user_id, level_id, created_at) VALUES (?, ?, 1)', ann.id, id);
  }
  const full = await call(ann, 'POST', `/levels/${level}/save`, { on: true });
  assert.equal(full.status, 400);
  assert.match(full.body.error, /^You have 300 saved levels/);
  run('DELETE FROM level_saves WHERE user_id = ? AND level_id = (SELECT MIN(level_id) FROM level_saves WHERE user_id = ?)', ann.id, ann.id);
  assert.deepEqual(await ok(ann, 'POST', `/levels/${level}/save`, { on: true }), { saved: true });
});

test('Top puts levels in the order of what players, likes and saves are worth over their whole life', async () => {
  assert.deepEqual(WORTH, { play: 1, like: 3, save: 4 });
  const creator = person();
  const fans = [person(), person(), person(), person(), person()];
  const [crowd, loved, kept, empty] = [await publish(creator, 'Top crowd'), await publish(creator, 'Top loved'), await publish(creator, 'Top kept'), await publish(creator, 'Top empty')];

  // Five players and nothing else: 5.
  recordPlays(crowd, fans.map((f) => f.id));
  // Two players who both liked it: 2 + 6 = 8.
  recordPlays(loved, [fans[0].id, fans[1].id]);
  for (const f of fans.slice(0, 2)) await ok(f, 'POST', `/levels/${loved}/like`, { on: true });
  // One player who liked and saved it: 1 + 3 + 4 = 8, and it is newer than the other 8, so it comes first of the two.
  recordPlays(kept, [fans[0].id]);
  await ok(fans[0], 'POST', `/levels/${kept}/like`, { on: true });
  await ok(fans[0], 'POST', `/levels/${kept}/save`, { on: true });
  // Saves from people who never played it are worth nothing, however many there are.
  for (const f of fans) await ok(f, 'POST', `/levels/${empty}/save`, { on: true });
  run('UPDATE levels SET created_at = ? WHERE id = ?', Date.now() + 1000, kept);

  assert.deepEqual(await names(null, 'sort=top', 'Top'), ['Top kept', 'Top loved', 'Top crowd', 'Top empty']);
  // Everything here is years old and Top does not care.
  for (const table of ['level_likes', 'level_saves', 'level_plays'] as const) for (const l of [crowd, loved, kept, empty]) age(table, l, 900);
  assert.deepEqual(await names(null, 'sort=top', 'Top'), ['Top kept', 'Top loved', 'Top crowd', 'Top empty']);
});

test('Popular counts the last two weeks, with featured levels ahead and a level\'s whole life to settle a draw', async () => {
  assert.equal(RECENT_MS, 14 * DAY);
  const [creator, admin] = [person(), person({ admin: true })];
  const fans = [person(), person(), person()];
  const [classic, fresh, quiet, pick] = [await publish(creator, 'Pop classic'), await publish(creator, 'Pop fresh'), await publish(creator, 'Pop quiet'), await publish(creator, 'Pop pick')];

  // An old favourite: three players and three likes, all of it months ago.
  recordPlays(classic, fans.map((f) => f.id));
  for (const f of fans) await ok(f, 'POST', `/levels/${classic}/like`, { on: true });
  age('level_plays', classic, 60);
  age('level_likes', classic, 60);
  // A new level with one player this week.
  recordPlays(fresh, [fans[0].id]);
  assert.deepEqual(await names(null, '', 'Pop'), ['Pop fresh', 'Pop classic', 'Pop pick', 'Pop quiet']);
  assert.deepEqual(await names(null, 'sort=popular', 'Pop'), ['Pop fresh', 'Pop classic', 'Pop pick', 'Pop quiet']);
  // Over its whole life the old favourite is far ahead.
  assert.deepEqual(await names(null, 'sort=top', 'Pop'), ['Pop classic', 'Pop fresh', 'Pop pick', 'Pop quiet']);

  // Someone comes back to the old favourite and it is level with the new one for these two weeks. Its past settles it.
  recordPlays(classic, [fans[1].id]);
  assert.deepEqual(await names(null, '', 'Pop'), ['Pop classic', 'Pop fresh', 'Pop pick', 'Pop quiet']);
  // A like and a save this week, from someone who played it, put the new one ahead again: 1 + 3 + 4 against 1.
  await ok(fans[0], 'POST', `/levels/${fresh}/like`, { on: true });
  await ok(fans[0], 'POST', `/levels/${fresh}/save`, { on: true });
  assert.deepEqual(await names(null, '', 'Pop'), ['Pop fresh', 'Pop classic', 'Pop pick', 'Pop quiet']);
  // Thirteen days ago still counts. Fifteen does not.
  for (const table of ['level_likes', 'level_saves', 'level_plays'] as const) age(table, fresh, 13);
  run('UPDATE level_plays SET last_at = ? WHERE level_id = ? AND user_id != ?', Date.now() - 60 * DAY, classic, fans[1].id);
  assert.deepEqual(await names(null, '', 'Pop'), ['Pop fresh', 'Pop classic', 'Pop pick', 'Pop quiet']);
  for (const table of ['level_likes', 'level_saves', 'level_plays'] as const) age(table, fresh, 15);
  assert.deepEqual(await names(null, '', 'Pop'), ['Pop classic', 'Pop fresh', 'Pop pick', 'Pop quiet']);

  // A level an admin features is ahead of all of them in Popular, and nowhere else.
  await ok(admin, 'PATCH', `/admin/levels/${pick}`, { featured: true });
  assert.deepEqual(await names(null, '', 'Pop'), ['Pop pick', 'Pop classic', 'Pop fresh', 'Pop quiet']);
  assert.deepEqual((await names(null, 'sort=top', 'Pop')).slice(0, 2), ['Pop classic', 'Pop fresh']);
  // Newest is the order they were made in, last first.
  for (const [i, l] of [classic, fresh, quiet, pick].entries()) run('UPDATE levels SET created_at = ? WHERE id = ?', 1000 + i, l);
  assert.deepEqual(await names(null, 'sort=new', 'Pop'), ['Pop pick', 'Pop quiet', 'Pop fresh', 'Pop classic']);
});

test('deleting an account takes its plays, likes and saves off the levels they were on', async () => {
  const [creator, ann, ben] = [person(), person(), person()];
  const level = await publish(creator, 'Left behind');
  recordPlays(level, [ann.id, ben.id]);
  for (const who of [ann, ben]) {
    await ok(who, 'POST', `/levels/${level}/like`, { on: true });
    await ok(who, 'POST', `/levels/${level}/save`, { on: true });
  }
  assert.deepEqual(counts(level), { plays: 2, likes: 2 });
  await ok(ann, 'POST', '/me/delete', { password: PASSWORD });
  assert.deepEqual(counts(level), { plays: 1, likes: 1 });
  for (const table of ['level_plays', 'level_likes', 'level_saves']) {
    assert.equal(rowsIn(table, 'user_id = ?', ann.id), 0, table);
    assert.equal(rowsIn(table, 'user_id = ?', ben.id), 1, table);
  }
});

test('a database from before these rules keeps its likes and counts, and gets the new lists', async () => {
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
    // Likes as they were kept before: who and which level, with no date. Plays were only a number on the level.
    old.exec(`
      DROP TABLE level_plays; DROP TABLE level_saves; DROP TABLE level_likes;
      CREATE TABLE level_likes (
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        level_id INTEGER NOT NULL REFERENCES levels(id) ON DELETE CASCADE,
        PRIMARY KEY (user_id, level_id)
      );
      INSERT INTO users (id, username, pass_hash, display_name, created_at) VALUES ('u', 'u', 'x', 'U', 1);
      INSERT INTO levels (id, game, creator_id, name, data, plays, likes, created_at, updated_at) VALUES (4, 'tanks', 'u', 'L', '{}', 12, 1, 1, 1);
      INSERT INTO level_likes (user_id, level_id) VALUES ('u', 4);`);
    old.close();
    open();
    open(); // and again, now that there is nothing to change
    const db = new DatabaseSync(file);
    assert.deepEqual({ ...db.prepare('SELECT * FROM level_likes').get() }, { user_id: 'u', level_id: 4, created_at: 0 });
    assert.deepEqual({ ...db.prepare('SELECT plays, likes FROM levels WHERE id = 4').get() }, { plays: 12, likes: 1 });
    db.prepare("INSERT INTO level_plays (user_id, level_id, first_at, last_at) VALUES ('u', 4, 1, 1)").run();
    db.prepare("INSERT INTO level_saves (user_id, level_id, created_at) VALUES ('u', 4, 1)").run();
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
