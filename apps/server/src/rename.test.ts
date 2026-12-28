/** Renaming a level from the studio list: what changes, what stays, and who may do it. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAMES } from '@retro/engine';
import { call, ok, person, type Person } from './testkit.ts';

const { one, run } = await import('./db.ts');

const GAME = GAMES[0];
const made = async (who: Person, name: string): Promise<number> => (await ok(who, 'POST', '/levels', { level: { ...GAME.generate(7, 2), name } })).id;
const rename = (who: Person | null, id: number, name: unknown) => call(who, 'PATCH', `/levels/${id}`, { name });
const stored = (id: number) => one<{ name: string; data: string; status: string; plays: number; likes: number; featured: number; updated_at: number }>('SELECT * FROM levels WHERE id = ?', id)!;

async function refused(r: Promise<{ status: number; body: any }>, status: number, error: string): Promise<void> {
  const got = await r;
  assert.deepEqual([got.status, got.body.error], [status, error]);
}

test('a draft is renamed in the list and inside the level, and nothing else about it changes', async () => {
  const me = person();
  const id = await made(me, 'First Try');
  const before = stored(id);

  assert.deepEqual(await ok(me, 'PATCH', `/levels/${id}`, { name: '  Second Thoughts  ' }), { id, name: 'Second Thoughts' });

  const after = stored(id);
  assert.equal(after.name, 'Second Thoughts');
  // The level carries its own name, which is what the editor and a room read. Only that field differs.
  assert.deepEqual(JSON.parse(after.data), { ...JSON.parse(before.data), name: 'Second Thoughts' });
  assert.deepEqual(Object.keys(JSON.parse(after.data)), Object.keys(JSON.parse(before.data)));
  assert.deepEqual([after.status, after.plays, after.likes, after.featured], [before.status, before.plays, before.likes, before.featured]);
  assert.ok(after.updated_at >= before.updated_at);

  // Every place that shows the level has the new name.
  assert.deepEqual((await ok(me, 'GET', '/levels/mine')).levels.map((l: { name: string }) => l.name), ['Second Thoughts']);
  const opened = (await ok(me, 'GET', `/levels/${id}`)).level;
  assert.deepEqual([opened.name, opened.data.name], ['Second Thoughts', 'Second Thoughts']);

  // Saving the same name again is not an error.
  assert.equal((await ok(me, 'PATCH', `/levels/${id}`, { name: 'Second Thoughts' })).name, 'Second Thoughts');
});

test('a published level keeps its place in the gallery, its plays and its likes under the new name', async () => {
  const me = person();
  const id = await made(me, 'Opening Night');
  await ok(me, 'POST', `/levels/${id}/publish`, {});
  run('UPDATE levels SET plays = 12, likes = 5, featured = 1 WHERE id = ?', id);

  await ok(me, 'PATCH', `/levels/${id}`, { name: 'Closing Night' });

  const row = stored(id);
  assert.deepEqual([row.name, row.status, row.plays, row.likes, row.featured], ['Closing Night', 'published', 12, 5, 1]);
  const shown = (await ok(null, 'GET', `/levels?game=${GAME.id}&limit=100`)).levels.find((l: { id: number }) => l.id === id);
  assert.deepEqual([shown.name, shown.plays, shown.likes], ['Closing Night', 12, 5]);
  assert.equal((await ok(null, 'GET', `/users/${me.username}`)).levels[0].name, 'Closing Night');
});

test('a name is held to the same rules as in the editor', async () => {
  const me = person();
  const id = await made(me, 'Kept Name');
  await refused(rename(me, id, ''), 400, 'Level name is required');
  await refused(rename(me, id, '   '), 400, 'Level name is required');
  await refused(rename(me, id, undefined), 400, 'Level name is required');
  await refused(rename(me, id, 42), 400, 'Level name is required');
  await refused(rename(me, id, 'x'.repeat(41)), 400, 'Level name must be at most 40 characters');
  await refused(rename(me, id, 'Shit Show'), 400, 'That level name is not allowed. Try another.');
  assert.equal((await ok(me, 'PATCH', `/levels/${id}`, { name: 'x'.repeat(40) })).name.length, 40);
  await ok(me, 'PATCH', `/levels/${id}`, { name: 'Kept Name' });

  // Anything else sent along is ignored: this changes the name and only the name.
  const before = stored(id);
  await ok(me, 'PATCH', `/levels/${id}`, { name: 'Still Mine', status: 'published', plays: 999, game: 'other', level: { tiles: [] } });
  const after = stored(id);
  assert.deepEqual([after.name, after.status, after.plays], ['Still Mine', 'draft', 0]);
  assert.deepEqual(JSON.parse(after.data), { ...JSON.parse(before.data), name: 'Still Mine' });
});

test('only the level\'s creator renames it, and an admin can', async () => {
  const [me, other, admin, guest] = [person(), person(), person({ admin: true }), person({ guest: true })];
  const id = await made(me, 'Mine Alone');

  await refused(rename(other, id, 'Taken Over'), 403, 'That is not your level.');
  await refused(rename(guest, id, 'Taken Over'), 403, 'That is not your level.');
  assert.equal((await rename(null, id, 'Taken Over')).status, 401);
  await refused(rename(me, 999_999, 'Nothing There'), 404, 'Level not found.');
  assert.equal(stored(id).name, 'Mine Alone');

  // An admin can fix a name without unpublishing the level.
  assert.equal((await ok(admin, 'PATCH', `/levels/${id}`, { name: 'Tidied Up' })).name, 'Tidied Up');
  assert.equal(stored(id).name, 'Tidied Up');

  // A deleted level cannot be renamed.
  await ok(me, 'DELETE', `/levels/${id}`);
  await refused(rename(me, id, 'Back Again'), 404, 'Level not found.');
});

test('a guest profile that has not agreed to the terms cannot rename', async () => {
  // Agreeing is what lets a guest make a level at all, so the level here dates from when they had.
  const guest = person({ guest: true });
  run('UPDATE users SET terms_at = 1 WHERE id = ?', guest.id);
  const id = await made(guest, 'Before Terms');
  run('UPDATE users SET terms_at = 0 WHERE id = ?', guest.id);
  await refused(rename(guest, id, 'After Terms'), 403, 'Agree to the terms first.');
  assert.equal(stored(id).name, 'Before Terms');
});
