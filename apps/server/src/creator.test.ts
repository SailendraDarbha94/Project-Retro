/** A creator's public page: links to a fixed list of sites, the banner, the order of their levels and the pinned level. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAMES, SOCIAL_SITES } from '@retro/engine';
import { call, ok, person, type Person } from './testkit.ts';

// After the test kit, which points the server at a database in memory.
const { one, run } = await import('./db.ts');

const GAME = GAMES[0];
async function publish(who: Person, name: string): Promise<number> {
  const { id } = await ok(who, 'POST', '/levels', { level: { ...GAME.generate(7, 2), name } });
  await ok(who, 'POST', `/levels/${id}/publish`, {});
  return id;
}
const page = (who: Person, as: Person | null = null) => ok(as, 'GET', `/users/${who.username}`);
const names = async (who: Person): Promise<string[]> => (await page(who)).levels.map((l: { name: string }) => l.name);
/** The level a page marks as pinned, or null. Only the first card may carry the mark. */
const pinned = async (who: Person): Promise<number | null> => {
  const marks: number[] = (await page(who)).levels.map((l: { id: number; pinned: boolean }) => (l.pinned ? l.id : 0));
  assert.ok(marks.slice(1).every((m) => m === 0), 'only the first level can be the pinned one');
  return marks[0] || null;
};
async function refused(r: Promise<{ status: number; body: any }>, message: string | RegExp): Promise<void> {
  const { status, body } = await r;
  assert.equal(status, 400, JSON.stringify(body));
  if (typeof message === 'string') assert.equal(body.error, message);
  else assert.match(body.error, message);
}

test('a link is a site from the list and a name there, and the server builds the address', async () => {
  const me = person();
  const sent = [
    { site: 'youtube', handle: '@pixelpat' },
    { site: 'bluesky', handle: 'https://bsky.app/profile/PixelPat.bsky.social' },
    // Whatever else the client sends along is not looked at.
    { site: 'github', handle: 'pixel-pat', url: 'https://example.com/elsewhere', name: 'Bank', text: 'Free coins' },
  ];
  const u = (await ok(me, 'PATCH', '/me', { links: sent })).user;
  const shown = [
    { site: 'youtube', name: 'YouTube', handle: 'pixelpat', text: '@pixelpat', url: 'https://www.youtube.com/@pixelpat' },
    { site: 'bluesky', name: 'Bluesky', handle: 'pixelpat.bsky.social', text: '@pixelpat.bsky.social', url: 'https://bsky.app/profile/pixelpat.bsky.social' },
    { site: 'github', name: 'GitHub', handle: 'pixel-pat', text: 'pixel-pat', url: 'https://github.com/pixel-pat' },
  ];
  assert.deepEqual(u.links, shown);
  // Anyone sees the same on the creator's page, and only the site and the name are stored.
  assert.deepEqual((await page(me)).user.links, shown);
  assert.deepEqual(JSON.parse(one<{ links: string }>('SELECT links FROM users WHERE id = ?', me.id)!.links),
    [{ site: 'youtube', handle: 'pixelpat' }, { site: 'bluesky', handle: 'pixelpat.bsky.social' }, { site: 'github', handle: 'pixel-pat' }]);

  // The same name on the same site twice is one link. Two names on one site are two.
  const twice = (await ok(me, 'PATCH', '/me', { links: [{ site: 'x', handle: 'PixelPat' }, { site: 'x', handle: '@pixelpat' }, { site: 'x', handle: 'pat_two' }] })).user.links;
  assert.deepEqual(twice.map((l: { text: string }) => l.text), ['@pixelpat', '@pat_two']);
  // An empty list takes them all off.
  assert.deepEqual((await ok(me, 'PATCH', '/me', { links: [] })).user.links, []);
});

test('every site on the list can be linked, six at a time', async () => {
  const me = person();
  const all = SOCIAL_SITES.map((s) => ({ site: s.id, handle: s.example }));
  await refused(call(me, 'PATCH', '/me', { links: all }), 'Up to 6 links');
  for (const some of [all.slice(0, 6), all.slice(4)]) {
    const links = (await ok(me, 'PATCH', '/me', { links: some })).user.links;
    assert.deepEqual(links.map((l: { site: string }) => l.site), some.map((l) => l.site));
    for (const l of links) assert.ok(l.url.startsWith('https://') && l.url.includes('pixelpat') && l.name && l.text, l.site);
  }
});

test('a site that is not on the list, a free address and anything that is not a name are refused, and nothing changes', async () => {
  const me = person();
  const kept = [{ site: 'twitch', handle: 'pixelpat' }];
  await ok(me, 'PATCH', '/me', { links: kept });
  for (const link of [{ site: 'discord', handle: 'pixelpat' }, { label: 'My site', url: 'https://example.com' }, { handle: 'pixelpat' }, null, 'twitch']) {
    await refused(call(me, 'PATCH', '/me', { links: [link] }), 'Pick a site from the list for each link');
  }
  for (const handle of ['https://example.com/pixelpat', 'pixel pat', 'pixelpat/../x', 'pixelpat?x=1', 'https://www.youtube.com/@pixelpat', 'ab']) {
    await refused(call(me, 'PATCH', '/me', { links: [{ site: 'twitch', handle }] }), 'That does not look like a name on Twitch. Type only your name there, like pixelpat.');
  }
  await refused(call(me, 'PATCH', '/me', { links: [{ site: 'twitch', handle: '' }] }), 'Your name on Twitch is required');
  await refused(call(me, 'PATCH', '/me', { links: [{ site: 'twitch' }] }), 'Your name on Twitch is required');
  await refused(call(me, 'PATCH', '/me', { links: 'twitch' }), 'Up to 6 links');
  // One bad link stops the whole save, the good ones beside it too.
  await refused(call(me, 'PATCH', '/me', { links: [{ site: 'github', handle: 'pixel-pat' }, { site: 'x', handle: 'a b' }] }), /^That does not look like a name on X\./);
  assert.deepEqual(JSON.parse(one<{ links: string }>('SELECT links FROM users WHERE id = ?', me.id)!.links), kept);
});

test('links from before the list are kept when they lead to a profile on one of the sites, and dropped otherwise', async () => {
  const me = person();
  const old = [
    { label: 'My videos', url: 'https://www.youtube.com/@pixelpat' },
    { label: 'Win a prize', url: 'https://example.com/prize' },
    { label: 'Code', url: 'http://github.com/pixel-pat/' },
    { label: 'Old channel address', url: 'https://www.youtube.com/channel/UC0123456789' },
    { label: 'Not an address', url: 'pixelpat' },
    { label: 'No address' },
  ];
  run('UPDATE users SET links = ? WHERE id = ?', JSON.stringify(old), me.id);
  const want = [
    { site: 'youtube', name: 'YouTube', handle: 'pixelpat', text: '@pixelpat', url: 'https://www.youtube.com/@pixelpat' },
    { site: 'github', name: 'GitHub', handle: 'pixel-pat', text: 'pixel-pat', url: 'https://github.com/pixel-pat' },
  ];
  assert.deepEqual((await page(me)).user.links, want);
  assert.deepEqual((await ok(me, 'GET', '/me')).user.links, want);
  // Saving the form with what it showed writes them in the new shape.
  await ok(me, 'PATCH', '/me', { links: want.map(({ site, handle }) => ({ site, handle })) });
  assert.deepEqual(JSON.parse(one<{ links: string }>('SELECT links FROM users WHERE id = ?', me.id)!.links), [{ site: 'youtube', handle: 'pixelpat' }, { site: 'github', handle: 'pixel-pat' }]);
  // Whatever else is in the column shows as no links and breaks nothing.
  for (const junk of ['', 'not json', '{"site":"x"}', '[null, 3, "x", {"site":"x","handle":"a b"}, {"site":"nowhere","handle":"pixelpat"}]']) {
    run('UPDATE users SET links = ? WHERE id = ?', junk, me.id);
    assert.deepEqual((await page(me)).user.links, [], junk);
  }
});

test('an admin resetting a profile takes its links off', async () => {
  const [me, admin] = [person(), person({ admin: true })];
  await ok(me, 'PATCH', '/me', { links: [{ site: 'reddit', handle: 'u/pixel-pat' }] });
  assert.deepEqual((await page(me)).user.links.map((l: { text: string }) => l.text), ['u/pixel-pat']);
  await ok(admin, 'PATCH', `/admin/users/${me.id}`, { resetProfile: true });
  assert.deepEqual((await page(me)).user.links, []);
});

test('the banner and the order of the levels are picked from short lists', async () => {
  const me = person();
  const start = (await page(me)).user;
  assert.deepEqual([start.banner, start.levelOrder], ['plain', 'popular']);
  const u = (await ok(me, 'PATCH', '/me', { banner: 'bricks', levelOrder: 'name' })).user;
  assert.deepEqual([u.banner, u.levelOrder], ['bricks', 'name']);
  assert.deepEqual([(await page(me)).user.banner, (await page(me)).user.levelOrder], ['bricks', 'name']);
  for (const banner of ['flames', '', 3, null, 'url(https://example.com/x.png)']) await refused(call(me, 'PATCH', '/me', { banner }), 'Pick a banner from the list');
  for (const levelOrder of ['random', '', 0, null, 'l.id; DROP TABLE users']) await refused(call(me, 'PATCH', '/me', { levelOrder }), 'Pick an order from the list');
  // Saving something else leaves both alone, and a value the list no longer has shows as the plain default.
  assert.deepEqual([(await ok(me, 'PATCH', '/me', { accent: '#3ec6b8' })).user.banner, (await page(me)).user.levelOrder], ['bricks', 'name']);
  run("UPDATE users SET banner = 'gone', level_order = 'gone' WHERE id = ?", me.id);
  const after = (await page(me)).user;
  assert.deepEqual([after.banner, after.levelOrder], ['plain', 'popular']);
  // A guest profile that has not agreed to the terms can set these too: like the colour, they say nothing.
  const guest = person({ guest: true });
  assert.equal((await ok(guest, 'PATCH', '/me', { banner: 'dots', levelOrder: 'new' })).user.banner, 'dots');
});

test('the page lists the levels in the order the creator chose', async () => {
  const [me, admin] = [person(), person({ admin: true })];
  const [banana, apple, cherry] = [await publish(me, 'banana run'), await publish(me, 'Apple Maze'), await publish(me, 'Cherry Pit')];
  const draft = (await ok(me, 'POST', '/levels', { level: { ...GAME.generate(7, 2), name: 'Aardvark draft' } })).id;
  run('UPDATE levels SET plays = 5, created_at = 300 WHERE id = ?', banana);
  run('UPDATE levels SET plays = 9, created_at = 100 WHERE id = ?', apple);
  run('UPDATE levels SET plays = 2, created_at = 200 WHERE id = ?', cherry);

  assert.deepEqual(await names(me), ['Apple Maze', 'banana run', 'Cherry Pit']); // most played first
  await ok(me, 'PATCH', '/me', { levelOrder: 'new' });
  assert.deepEqual(await names(me), ['banana run', 'Cherry Pit', 'Apple Maze']);
  await ok(me, 'PATCH', '/me', { levelOrder: 'name' });
  assert.deepEqual(await names(me), ['Apple Maze', 'banana run', 'Cherry Pit']); // capitals do not matter
  // A level an admin featured leads the most played order and no other.
  await ok(admin, 'PATCH', `/admin/levels/${cherry}`, { featured: true });
  assert.deepEqual(await names(me), ['Apple Maze', 'banana run', 'Cherry Pit']);
  await ok(me, 'PATCH', '/me', { levelOrder: 'popular' });
  assert.deepEqual(await names(me), ['Cherry Pit', 'Apple Maze', 'banana run']);
  // Drafts are never on the page, and the numbers at the top count what is.
  assert.equal(one<{ status: string }>('SELECT status FROM levels WHERE id = ?', draft)!.status, 'draft');
  assert.deepEqual((await page(me)).stats, { levels: 3, plays: 16, likes: 0 });
});

test('one published level of your own can be pinned, and it comes first in every order', async () => {
  const [me, other] = [person(), person()];
  const [a, b, c] = [await publish(me, 'Pin A'), await publish(me, 'Pin B'), await publish(me, 'Pin C')];
  run('UPDATE levels SET plays = 9 WHERE id = ?', a);
  const draft = (await ok(me, 'POST', '/levels', { level: { ...GAME.generate(7, 2), name: 'Pin draft' } })).id;
  const theirs = await publish(other, 'Not mine');
  assert.deepEqual([await pinned(me), (await ok(me, 'GET', '/me')).user.pinnedLevel], [null, 0]);

  assert.equal((await ok(me, 'PATCH', '/me', { pinnedLevel: c })).user.pinnedLevel, c);
  for (const levelOrder of ['popular', 'new', 'name']) {
    await ok(me, 'PATCH', '/me', { levelOrder });
    const shown = await names(me);
    assert.deepEqual([await pinned(me), shown[0], shown.length], [c, 'Pin C', 3], levelOrder);
  }
  // The rest keep their order behind it.
  assert.deepEqual(await names(me), ['Pin C', 'Pin A', 'Pin B']);

  const only = 'Only one of your own published levels can be pinned.';
  await refused(call(me, 'PATCH', '/me', { pinnedLevel: theirs }), only);
  await refused(call(me, 'PATCH', '/me', { pinnedLevel: draft }), only);
  await refused(call(me, 'PATCH', '/me', { pinnedLevel: 999_999 }), only);
  for (const pinnedLevel of [-1, 1.5, 'first', {}]) await refused(call(me, 'PATCH', '/me', { pinnedLevel }), 'Pick one of your levels to pin');
  assert.equal(await pinned(me), c);

  // Taken down, it is an ordinary absence: nothing is pinned. Published again, the pin is back.
  await ok(me, 'POST', `/levels/${c}/unpublish`, {});
  assert.deepEqual([await pinned(me), await names(me)], [null, ['Pin A', 'Pin B']]);
  await ok(me, 'POST', `/levels/${c}/publish`, {});
  assert.equal(await pinned(me), c);
  // Pinning another moves the pin, and 0 or null takes it off.
  await ok(me, 'PATCH', '/me', { pinnedLevel: b });
  assert.deepEqual([await pinned(me), (await names(me))[0]], [b, 'Pin B']);
  await ok(me, 'PATCH', '/me', { pinnedLevel: 0 });
  assert.equal(await pinned(me), null);
  await ok(me, 'PATCH', '/me', { pinnedLevel: b });
  assert.equal((await ok(me, 'PATCH', '/me', { pinnedLevel: null })).user.pinnedLevel, 0);
  // A deleted level leaves no pin behind.
  await ok(me, 'PATCH', '/me', { pinnedLevel: a });
  await ok(me, 'DELETE', `/levels/${a}`);
  assert.deepEqual([await pinned(me), await names(me)], [null, ['Pin B', 'Pin C']]);
});

test('a database from before these settings gets them with their defaults', async () => {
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
      ALTER TABLE users DROP COLUMN banner; ALTER TABLE users DROP COLUMN level_order; ALTER TABLE users DROP COLUMN pinned_level;
      INSERT INTO users (id, username, pass_hash, display_name, links, created_at) VALUES ('u', 'u', 'x', 'U', '[{"label":"Code","url":"https://github.com/u"}]', 1);`);
    old.close();
    open();
    open(); // and again, now that there is nothing to change
    const db = new DatabaseSync(file);
    assert.deepEqual({ ...db.prepare('SELECT banner, level_order, pinned_level, links FROM users').get() },
      { banner: 'plain', level_order: 'popular', pinned_level: 0, links: '[{"label":"Code","url":"https://github.com/u"}]' });
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
