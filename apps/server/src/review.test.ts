/** A new creator's first level waits for an admin: who waits, what waiting hides, approving, refusing, and what the moderators are told. */
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { APP_NAME, GAMES } from '@retro/engine';
import { call, codeOf, enter, ok, person, rowsIn, type Person } from './testkit.ts';

const { one, run } = await import('./db.ts');
const { env } = await import('./env.ts');

const GAME = GAMES[0];
const layout = (name: string) => ({ ...GAME.generate(11, 2), name });

/** Saves a level as a draft. */
async function draft(who: Person, name: string): Promise<number> {
  return (await ok(who, 'POST', '/levels', { level: layout(name) })).id;
}
/** Presses Publish. The answer says whether the level is live or waiting. */
const publish = async (who: Person, id: number): Promise<string> => (await ok(who, 'POST', `/levels/${id}/publish`, {})).status;
const statusOf = (id: number): string => one<{ status: string }>('SELECT status FROM levels WHERE id = ?', id)!.status;
const inGallery = async (who: Person | null, id: number): Promise<boolean> =>
  (await ok(who, 'GET', '/levels?limit=100&sort=new')).levels.some((l: { id: number }) => l.id === id);
const waitingList = async (boss: Person): Promise<{ id: number; name: string; status: string; askedAt: number; creatorUsername: string }[]> =>
  (await ok(boss, 'GET', '/admin/levels?status=pending')).levels;
const mine = async (who: Person, id: number) => (await ok(who, 'GET', '/levels/mine')).levels.find((l: { id: number }) => l.id === id);
const refused = async (answer: Promise<{ status: number; body: any }>, status: number, words: RegExp): Promise<void> => {
  const r = await answer;
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.match(r.body.error, words);
};

// ---------------------------------------------------------------- waiting

test("a new creator's first level waits, and until an admin says yes only its creator and the admins can reach it", async () => {
  const [maker, player, boss] = [person({ newCreator: true }), person(), person({ admin: true })];
  assert.deepEqual(await ok(maker, 'GET', '/me/publishing'), { free: false, waiting: null });
  const id = await draft(maker, 'First Try');

  assert.equal(await publish(maker, id), 'pending');
  assert.equal(statusOf(id), 'pending');
  assert.deepEqual(await ok(maker, 'GET', '/me/publishing'), { free: false, waiting: { id, name: 'First Try' } });

  // Not in the gallery, not on the creator's public page, and no way in by its number.
  for (const who of [null, player, maker]) assert.equal(await inGallery(who, id), false);
  assert.deepEqual((await ok(player, 'GET', `/users/${maker.username}`)).levels, []);
  assert.equal((await call(player, 'GET', `/levels/${id}`)).status, 404);
  assert.equal((await call(null, 'GET', `/levels/${id}`)).status, 404);
  assert.equal((await call(player, 'POST', `/levels/${id}/like`, {})).status, 404);
  assert.equal((await call(player, 'POST', `/levels/${id}/report`, { reason: 'Testing' })).status, 404);
  // Waiting does not make someone a creator yet.
  assert.equal((await ok(maker, 'GET', '/me')).user.isCreator, false);

  // Its creator sees it waiting, with when it was sent, and can still open it.
  const card = await mine(maker, id);
  assert.equal(card.status, 'pending');
  assert.ok(card.askedAt > 0);
  assert.equal('reviewNote' in card, false);
  assert.equal((await ok(maker, 'GET', `/levels/${id}`)).level.status, 'pending');
  // So can an admin, who has to look at it.
  assert.equal((await ok(boss, 'GET', `/levels/${id}`)).level.data.name, 'First Try');

  // In a room, as with a draft: its creator can play it with friends, and nobody else can pick it.
  const pick = { y: 'pick', game: GAME.id, pick: { kind: 'community', id } };
  const [theirs, own] = [enter(player), enter(maker)];
  theirs.say(pick);
  assert.deepEqual(theirs.got.at(-1), { y: 'err', msg: 'THAT LEVEL IS NOT AVAILABLE.' });
  own.say(pick);
  assert.equal(own.room()!.levelName, 'First Try');
  assert.ok(codeOf(own));

  // Pressing Publish again changes nothing and does not move it back in the queue.
  const asked = (await waitingList(boss)).find((l) => l.id === id)!.askedAt;
  assert.equal(await publish(maker, id), 'pending');
  assert.equal((await waitingList(boss)).find((l) => l.id === id)!.askedAt, asked);
});

test('an account from the sign-up form and a guest profile both start as new creators', async () => {
  const signedUp = await ok(null, 'POST', '/auth/register', { username: 'brand_new_maker', password: 'a long enough password' });
  const guest = await ok(null, 'POST', '/auth/guest', {});
  for (const made of [signedUp, guest]) {
    const who: Person = { id: made.user.id, username: made.user.username, token: made.token };
    await ok(who, 'POST', '/me/terms', {});
    assert.equal((await ok(who, 'GET', '/me/publishing')).free, false);
    const id = await draft(who, 'Hello World');
    assert.equal(await publish(who, id), 'pending');
    assert.equal(await inGallery(null, id), false);
  }
});

test('an approved level is published, and its creator publishes freely from then on', async () => {
  const [maker, player, boss] = [person({ newCreator: true }), person(), person({ admin: true })];
  const id = await draft(maker, 'Good One');
  await publish(maker, id);

  await ok(boss, 'POST', `/admin/levels/${id}/approve`, {});
  assert.equal(statusOf(id), 'published');
  assert.equal(await inGallery(player, id), true);
  assert.equal((await ok(player, 'GET', `/levels/${id}`)).level.name, 'Good One');
  assert.equal((await waitingList(boss)).some((l) => l.id === id), false);
  assert.deepEqual(await ok(maker, 'GET', '/me/publishing'), { free: true, waiting: null });
  assert.equal((await ok(maker, 'GET', '/me')).user.isCreator, true);

  // The next one is live at once, and so is the first one again after being taken down.
  const next = await draft(maker, 'Second One');
  assert.equal(await publish(maker, next), 'published');
  assert.equal(await inGallery(player, next), true);
  await ok(maker, 'POST', `/levels/${id}/unpublish`, {});
  assert.equal(await inGallery(player, id), false);
  assert.equal(await publish(maker, id), 'published');

  // Deciding twice is refused, as is deciding about a level that never waited.
  await refused(call(boss, 'POST', `/admin/levels/${id}/approve`, {}), 400, /no longer waiting/);
  await refused(call(boss, 'POST', `/admin/levels/${next}/refuse`, { reason: 'Too late' }), 400, /no longer waiting/);
  assert.equal(statusOf(next), 'published');
});

test('a refusal gives the creator the reason and approves nobody, so the next level they send waits too', async () => {
  const [maker, player, boss] = [person({ newCreator: true }), person(), person({ admin: true })];
  const id = await draft(maker, 'Empty Field');
  await publish(maker, id);

  await ok(boss, 'POST', `/admin/levels/${id}/refuse`, { reason: '  Nothing to do in it yet. Add some enemies.  ' });
  const card = await mine(maker, id);
  assert.equal(card.status, 'refused');
  assert.equal(card.reviewNote, 'Nothing to do in it yet. Add some enemies.');
  assert.equal('askedAt' in card, false);
  assert.equal((await ok(maker, 'GET', `/levels/${id}`)).level.reviewNote, 'Nothing to do in it yet. Add some enemies.');
  assert.equal(await inGallery(player, id), false);
  assert.equal((await call(player, 'GET', `/levels/${id}`)).status, 404);
  assert.equal((await waitingList(boss)).some((l) => l.id === id), false);
  assert.ok((await ok(boss, 'GET', '/admin/levels?status=refused')).levels.some((l: { id: number }) => l.id === id));
  assert.deepEqual(await ok(maker, 'GET', '/me/publishing'), { free: false, waiting: null });

  // Another level waits as the first did.
  const other = await draft(maker, 'Another Try');
  assert.equal(await publish(maker, other), 'pending');
  await ok(maker, 'POST', `/levels/${other}/unpublish`, {});

  // The refused one can be changed and sent again. The old reason goes when it is.
  await ok(maker, 'PUT', `/levels/${id}`, { level: layout('Busy Field') });
  assert.equal((await mine(maker, id)).status, 'refused');
  assert.equal(await publish(maker, id), 'pending');
  assert.equal('reviewNote' in (await mine(maker, id)), false);
  await ok(boss, 'POST', `/admin/levels/${id}/approve`, {});
  assert.equal(statusOf(id), 'published');
  assert.equal(rowsIn('levels', "id = ? AND review_note = ''", String(id)), 1);

  // A refusal needs no reason, and one that is too long is turned down.
  const quiet = person({ newCreator: true });
  const q = await draft(quiet, 'No Reason');
  await publish(quiet, q);
  await refused(call(boss, 'POST', `/admin/levels/${q}/refuse`, { reason: 'x'.repeat(301) }), 400, /at most 300/);
  await ok(boss, 'POST', `/admin/levels/${q}/refuse`, {});
  assert.equal((await mine(quiet, q)).reviewNote, '');
});

test('one level of a creator waits at a time, and a waiting level can be taken back', async () => {
  const [maker, boss] = [person({ newCreator: true }), person({ admin: true })];
  const [a, b] = [await draft(maker, 'Level A'), await draft(maker, 'Level B')];
  assert.equal(await publish(maker, a), 'pending');
  await refused(call(maker, 'POST', `/levels/${b}/publish`, {}), 400, /^"Level A" is already waiting for approval\. You can send another level once it has been looked at\.$/);
  assert.equal(statusOf(b), 'draft');

  // Taking it back makes it a draft again and frees the place.
  await ok(maker, 'POST', `/levels/${a}/unpublish`, {});
  assert.equal(statusOf(a), 'draft');
  assert.equal((await waitingList(boss)).some((l) => l.id === a), false);
  await refused(call(boss, 'POST', `/admin/levels/${a}/approve`, {}), 400, /no longer waiting/);
  assert.equal(await publish(maker, b), 'pending');

  // The list is in the order the levels were sent.
  const later = person({ newCreator: true });
  const c = await draft(later, 'Level C');
  run('UPDATE levels SET asked_at = 5 WHERE id = ?', b);
  await publish(later, c);
  const order = (await waitingList(boss)).map((l) => l.id);
  assert.ok(order.indexOf(b) < order.indexOf(c));

  // A level deleted while it waits is gone from the list.
  await ok(later, 'DELETE', `/levels/${c}`);
  assert.equal((await waitingList(boss)).some((l) => l.id === c), false);
});

test('a waiting level has to stay playable, and one that no longer is cannot be approved', async () => {
  const [maker, boss] = [person({ newCreator: true }), person({ admin: true })];
  const id = await draft(maker, 'Sound Level');
  const broken = { ...layout('Sound Level'), tiles: layout('x').tiles.map((r) => '.'.repeat(r.length)) };
  assert.ok((await ok(maker, 'POST', '/levels/validate', { level: broken })).errors.length > 0);
  // A draft may be saved half-finished, but it cannot be sent like that.
  await ok(maker, 'PUT', `/levels/${id}`, { level: broken });
  assert.equal((await call(maker, 'POST', `/levels/${id}/publish`, {})).status, 400);
  assert.equal(statusOf(id), 'draft');

  await ok(maker, 'PUT', `/levels/${id}`, { level: layout('Sound Level') });
  await publish(maker, id);
  await refused(call(maker, 'PUT', `/levels/${id}`, { level: broken }), 400, /^A level that is waiting for approval must stay playable: /);
  // A change that keeps it playable is fine, and the admin decides about the level as it then is.
  await ok(maker, 'PUT', `/levels/${id}`, { level: layout('Sound Level II') });
  assert.equal((await waitingList(boss)).find((l) => l.id === id)!.name, 'Sound Level II');

  // If a game's rules change while a level waits, approving it must not put an unplayable level in the gallery.
  run('UPDATE levels SET data = ? WHERE id = ?', JSON.stringify(broken), id);
  await refused(call(boss, 'POST', `/admin/levels/${id}/approve`, {}), 400, /does not pass its checks any more/);
  assert.equal(statusOf(id), 'pending');
  await ok(boss, 'POST', `/admin/levels/${id}/refuse`, { reason: 'Broken by an update. Please send it again.' });
});

// ---------------------------------------------------------------- who does not wait

test('an admin and anyone approved before publish at once, and nothing of theirs joins the waiting list', async () => {
  const [boss, regular] = [person({ admin: true }), person()];
  for (const who of [boss, regular]) {
    assert.equal((await ok(who, 'GET', '/me/publishing')).free, true);
    const id = await draft(who, 'Straight In');
    assert.equal(await publish(who, id), 'published');
    assert.equal(await inGallery(null, id), true);
    assert.equal((await waitingList(boss)).some((l) => l.id === id), false);
  }
  assert.equal((await call(null, 'GET', '/me/publishing')).status, 401);
});

test('an admin can approve a creator by hand and take it back, and published levels stay either way', async () => {
  const [maker, boss] = [person({ newCreator: true }), person({ admin: true })];
  const listed = async () => (await ok(boss, 'GET', `/admin/users?q=${maker.username}`)).users.find((u: { id: string }) => u.id === maker.id).approved;
  assert.equal(await listed(), false);
  assert.equal((await call(maker, 'PATCH', `/admin/users/${maker.id}`, { approved: true })).status, 403);

  await ok(boss, 'PATCH', `/admin/users/${maker.id}`, { approved: true });
  assert.equal(await listed(), true);
  const id = await draft(maker, 'Trusted');
  assert.equal(await publish(maker, id), 'published');

  await ok(boss, 'PATCH', `/admin/users/${maker.id}`, { approved: false });
  assert.equal(await listed(), false);
  assert.equal(statusOf(id), 'published');
  const next = await draft(maker, 'Held Again');
  assert.equal(await publish(maker, next), 'pending');
  // What was live stays live but, once taken down, has to wait like the rest.
  await ok(maker, 'POST', `/levels/${next}/unpublish`, {});
  await ok(maker, 'POST', `/levels/${id}/unpublish`, {});
  assert.equal(await publish(maker, id), 'pending');
});

test('only an admin sees the waiting list or decides, and a suspended creator is left off it', async () => {
  const [maker, player, boss] = [person({ newCreator: true }), person(), person({ admin: true })];
  const id = await draft(maker, 'Up For Review');
  await publish(maker, id);

  for (const who of [null, player, maker]) {
    const want = who ? 403 : 401;
    assert.equal((await call(who, 'GET', '/admin/levels?status=pending')).status, want);
    assert.equal((await call(who, 'POST', `/admin/levels/${id}/approve`, {})).status, want);
    assert.equal((await call(who, 'POST', `/admin/levels/${id}/refuse`, { reason: 'No' })).status, want);
  }
  assert.equal(statusOf(id), 'pending');
  assert.equal((await call(boss, 'POST', '/admin/levels/999999/approve', {})).status, 404);

  const waiting = async () => (await ok(boss, 'GET', '/admin/reports/count')).waiting as number;
  const before = await waiting();
  assert.ok((await waitingList(boss)).some((l) => l.id === id && l.creatorUsername === maker.username));
  await ok(boss, 'PATCH', `/admin/users/${maker.id}`, { banned: true });
  assert.equal((await waitingList(boss)).some((l) => l.id === id), false);
  assert.equal(await waiting(), before - 1);
  await ok(boss, 'PATCH', `/admin/users/${maker.id}`, { banned: false });
  assert.equal(await waiting(), before);

  // Deleting the account takes its waiting level and any approval with it.
  await ok(boss, 'PATCH', `/admin/users/${maker.id}`, { approved: true });
  await ok(boss, 'DELETE', `/admin/users/${maker.id}`);
  assert.equal(await waiting(), before - 1);
  assert.equal(rowsIn('approved_creators', 'user_id = ?', maker.id), 0);
});

test('a creator can send levels for approval five times a day', async () => {
  const maker = person({ newCreator: true });
  const id = await draft(maker, 'Round And Round');
  for (let i = 0; i < 5; i++) {
    assert.equal(await publish(maker, id), 'pending');
    await ok(maker, 'POST', `/levels/${id}/unpublish`, {});
  }
  await refused(call(maker, 'POST', `/levels/${id}/publish`, {}), 429, /^You have sent levels for approval several times today\. Try again tomorrow\.$/);
  assert.equal(statusOf(id), 'draft');
});

// ---------------------------------------------------------------- sprites

test('sharing a sprite with the community opens with the first approved level', async () => {
  const [maker, boss] = [person({ newCreator: true }), person({ admin: true })];
  const sprite = { palette: { a: '#ff0000' }, rows: ['a.', '.a'] };
  const shared = async () => (await ok(null, 'GET', '/assets')).assets.filter((a: { creator: string }) => a.creator === `Person ${maker.id.slice(3)}`).length;

  await refused(call(maker, 'POST', '/assets', { name: 'Dot', sprite, isPublic: true }), 403, /once your first level has been approved/);
  const { id } = await ok(maker, 'POST', '/assets', { name: 'Dot', sprite, isPublic: false });
  await refused(call(maker, 'PUT', `/assets/${id}`, { name: 'Dot', sprite, isPublic: true }), 403, /once your first level has been approved/);
  await ok(maker, 'PUT', `/assets/${id}`, { name: 'Dot 2', sprite, isPublic: false });
  assert.equal(await shared(), 0);

  const lv = await draft(maker, 'Opens The Door');
  await publish(maker, lv);
  await refused(call(maker, 'PUT', `/assets/${id}`, { name: 'Dot 2', sprite, isPublic: true }), 403, /once your first level has been approved/);
  await ok(boss, 'POST', `/admin/levels/${lv}/approve`, {});
  await ok(maker, 'PUT', `/assets/${id}`, { name: 'Dot 2', sprite, isPublic: true });
  await ok(maker, 'POST', '/assets', { name: 'Dot 3', sprite, isPublic: true });
  assert.equal(await shared(), 2);

  // A sprite that is shared already stays shared when it is saved again, and can be made private, after approval is taken back.
  await ok(boss, 'PATCH', `/admin/users/${maker.id}`, { approved: false });
  await ok(maker, 'PUT', `/assets/${id}`, { name: 'Dot 4', sprite, isPublic: true });
  assert.equal(await shared(), 2);
  await ok(maker, 'PUT', `/assets/${id}`, { name: 'Dot 4', sprite, isPublic: false });
  await refused(call(maker, 'PUT', `/assets/${id}`, { name: 'Dot 4', sprite, isPublic: true }), 403, /once your first level has been approved/);
  assert.equal(await shared(), 1);
});

// ---------------------------------------------------------------- telling the moderators

const HOOK = 'https://chat.example.test/hooks/secret-token';
const realFetch = globalThis.fetch;
let sent: { url: string; body: any }[] = [];
afterEach(() => {
  env.reportWebhook = '';
  globalThis.fetch = realFetch;
});
/** Stands in for the chat service. Nothing in this file touches the network. */
function chat(): void {
  env.reportWebhook = HOOK;
  sent = [];
  globalThis.fetch = ((url: URL | string, init: RequestInit = {}) => {
    sent.push({ url: String(url), body: JSON.parse(String(init.body)) });
    return Promise.resolve(new Response(null, { status: 200 }));
  }) as typeof fetch;
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test("the moderators' chat hears once about each level that starts waiting, and not about one that is live at once", async () => {
  chat();
  const [maker, regular, boss] = [person({ newCreator: true }), person(), person({ admin: true })];
  const id = await draft(maker, 'Lava <Keep> & Co');
  await publish(maker, id);
  await publish(maker, id);
  await publish(regular, await draft(regular, 'No News'));
  await publish(boss, await draft(boss, 'No News Either'));
  await settle();

  assert.equal(sent.length, 1);
  const [{ url, body }] = sent;
  assert.equal(url, HOOK);
  const line = `A new creator's level is waiting for approval on ${APP_NAME}: "Lava <Keep> & Co" for ${GAME.name}, by @${maker.username}.\nReview: ${env.webOrigin}/admin?tab=levels&show=waiting`;
  // Discord gets the words as typed and is told to ping nobody; Slack gets its special characters escaped.
  assert.equal(body.content, line);
  assert.deepEqual(body.allowed_mentions, { parse: [] });
  assert.equal(body.text, line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));

  // Sending it again after a refusal is news again. Approving and refusing are the admin's own doing and are not.
  await ok(boss, 'POST', `/admin/levels/${id}/refuse`, { reason: 'Rude sign' });
  await publish(maker, id);
  await ok(boss, 'POST', `/admin/levels/${id}/approve`, {});
  await settle();
  assert.equal(sent.length, 2);
});

test('with no chat address set, a level waits just the same', async () => {
  let asked = 0;
  globalThis.fetch = (() => {
    asked++;
    return Promise.resolve(new Response(null, { status: 200 }));
  }) as typeof fetch;
  const maker = person({ newCreator: true });
  assert.equal(await publish(maker, await draft(maker, 'Quiet')), 'pending');
  await settle();
  assert.equal(asked, 0);
});

// ---------------------------------------------------------------- databases from before this rule

test('a database from before this rule approves whoever had a level published, and nobody else', async () => {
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
    // The levels table as it was, and nobody approved, with one creator of each kind.
    old.exec(`
      DROP TABLE approved_creators; DROP TABLE reports; DROP TABLE level_likes; DROP TABLE levels;
      CREATE TABLE levels (id INTEGER PRIMARY KEY AUTOINCREMENT, game TEXT NOT NULL, creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', featured INTEGER NOT NULL DEFAULT 0, plays INTEGER NOT NULL DEFAULT 0,
        likes INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
      INSERT INTO users (id, username, pass_hash, display_name, created_at) VALUES ('pub', 'pub', 'x', 'Published', 1), ('dra', 'dra', 'x', 'Drafts only', 1),
        ('rem', 'rem', 'x', 'Removed only', 1), ('non', 'non', 'x', 'No levels', 1);
      INSERT INTO levels (id, game, creator_id, name, data, status, created_at, updated_at) VALUES (1, 'tanks', 'pub', 'Live', '{}', 'published', 1, 1),
        (2, 'tanks', 'pub', 'Live too', '{}', 'published', 1, 1), (3, 'tanks', 'pub', 'Sketch', '{}', 'draft', 1, 1),
        (4, 'tanks', 'dra', 'Sketch', '{}', 'draft', 1, 1), (5, 'tanks', 'rem', 'Gone', '{}', 'removed', 1, 1);`);
    old.close();
    open();
    open(); // and again, now that there is nothing to change
    const db = new DatabaseSync(file);
    assert.deepEqual(db.prepare('SELECT user_id FROM approved_creators').all().map((r) => r.user_id), ['pub']);
    assert.deepEqual({ ...db.prepare('SELECT status, asked_at, review_note FROM levels WHERE id = 1').get() }, { status: 'published', asked_at: 0, review_note: '' });
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM levels').get()!.n, 5);
    // Approval taken back later is not handed out again by the next start.
    db.prepare("DELETE FROM approved_creators WHERE user_id = 'pub'").run();
    db.close();
    open();
    const again = new DatabaseSync(file);
    assert.equal(again.prepare('SELECT COUNT(*) AS n FROM approved_creators').get()!.n, 0);
    again.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
