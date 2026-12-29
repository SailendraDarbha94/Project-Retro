/**
 * A server with the creator side switched off, which is how it starts unless CREATORS is on: what it
 * refuses, what the app still gets, and what it tells the website about itself.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { GAMES } from '@retro/engine';
import { PASSWORD, call, codeOf, enter, ok, person, rowsIn, type Person } from './testkit.ts';

// After the test kit, which points the server at a database in memory.
const { makeAdmin } = await import('./admin.ts');
const { one } = await import('./db.ts');
const { env } = await import('./env.ts');

const GAME = GAMES[0];
const OFF = 'Making levels, sprites and creator pages is switched off on this server.';
const SPRITE = { palette: { a: '#f2c14e' }, rows: ['aa', 'aa'] };
const level = (name: string) => ({ level: { ...GAME.generate(7, 2), name } });

/** The creator side on for a moment, for what a test needs to be there from before it was switched off. */
async function whileOpen<T>(make: () => Promise<T>): Promise<T> {
  env.creators.open = true;
  try {
    return await make();
  } finally {
    env.creators.open = false;
  }
}

/** What the server tells the website and the app about the creator side. */
const said = async (): Promise<{ open: boolean; kept: boolean }> => (await ok(null, 'GET', '/app')).creators;

/** Stops the clock, so that a test can step over the minute for which "nothing is kept" is taken as the answer. */
function clock(t: TestContext, day: number): { later(): void } {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2027, 5, day, 12) });
  return { later: () => t.mock.timers.tick(61_000) };
}

async function refusedAsOff(r: Promise<{ status: number; body: any }>, what: string): Promise<void> {
  const { status, body } = await r;
  assert.equal(status, 403, `${what}: ${JSON.stringify(body)}`);
  assert.equal(body.error, OFF, what);
}

// Every test in this file runs on a server with the creator side off.
env.creators.open = false;

// This one comes first: it needs a database in which nobody has made anything yet.
test('the server says whether the creator side is open, and whether anything made there is still stored', async (t) => {
  const time = clock(t, 1);
  // A new server: off, and nothing to describe.
  person({ guest: true });
  assert.deepEqual(await said(), { open: false, kept: false });

  // Open, the texts always describe it, because something can be made at any moment.
  env.creators.open = true;
  assert.deepEqual(await said(), { open: true, kept: true });
  const maker = person();
  const { id } = await ok(maker, 'POST', '/levels', level('Kept draft'));
  env.creators.open = false;

  // Switched off again, a draft nobody else ever saw is still something the server stores.
  time.later();
  assert.deepEqual(await said(), { open: false, kept: true });

  // It goes with its account, and then there is nothing left to describe.
  await ok(maker, 'POST', '/me/delete', { password: PASSWORD });
  assert.equal(rowsIn('levels', 'id = ?', String(id)), 0);
  assert.deepEqual(await said(), { open: false, kept: false });

  // A sprite counts, and so does a profile that only carries a text, a link, a support link or the mark of a creator.
  const boss = person({ admin: true });
  for (const make of [
    (who: Person) => ok(who, 'POST', '/assets', { name: 'Kept sprite', sprite: SPRITE }),
    (who: Person) => ok(who, 'PATCH', '/me', { bio: 'I make levels.' }),
    (who: Person) => ok(who, 'PATCH', '/me', { links: [{ site: 'github', handle: 'pixel-pat' }] }),
    (who: Person) => ok(who, 'PATCH', '/me', { support: [{ site: 'kofi', handle: 'pixelpat' }] }),
    (who: Person) => ok(who, 'PATCH', '/me', { avatar: SPRITE }),
    (who: Person) => ok(who, 'PATCH', '/me', { banner: 'stripes' }),
    (who: Person) => ok(boss, 'PATCH', `/admin/users/${who.id}`, { isCreator: true }),
  ]) {
    const who = person();
    await whileOpen(() => make(who));
    time.later();
    assert.deepEqual(await said(), { open: false, kept: true });
    await ok(who, 'POST', '/me/delete', { password: PASSWORD });
    assert.deepEqual(await said(), { open: false, kept: false });
  }

  // A name and a colour are what the app sets. They are no creator's work.
  const player = person();
  await ok(player, 'PATCH', '/me', { displayName: 'Just a player', accent: '#3ec6b8' });
  time.later();
  assert.deepEqual(await said(), { open: false, kept: false });
});

test('with the creator side off, everything that belongs to it is refused, for an admin too, and nothing changes', async () => {
  const [maker, boss] = [person(), person({ admin: true })];
  const made = await whileOpen(async () => {
    const draft = (await ok(maker, 'POST', '/levels', level('Off draft'))).id as number;
    const live = (await ok(maker, 'POST', '/levels', level('Off live'))).id as number;
    await ok(maker, 'POST', `/levels/${live}/publish`, {});
    const sprite = (await ok(maker, 'POST', '/assets', { name: 'Off sprite', sprite: SPRITE, isPublic: true })).id as number;
    await ok(maker, 'PATCH', '/me', { bio: 'Before.', banner: 'stripes' });
    return { draft, live, sprite };
  });
  const before = JSON.stringify([
    one('SELECT * FROM users WHERE id = ?', maker.id),
    one('SELECT * FROM levels WHERE id = ?', made.draft),
    one('SELECT * FROM levels WHERE id = ?', made.live),
    one('SELECT * FROM assets WHERE id = ?', made.sprite),
  ]);

  for (const who of [maker, boss]) {
    for (const [method, path, body] of [
      // The studio: a creator's own levels and what Publish would do.
      ['GET', '/levels/mine'],
      ['GET', '/me/publishing'],
      ['POST', '/levels/validate', level('Checked')],
      ['POST', '/levels/generate', { game: GAME.id }],
      ['POST', '/levels', level('New')],
      ['PATCH', `/levels/${made.draft}`, { name: 'Renamed' }],
      ['PUT', `/levels/${made.draft}`, level('Changed')],
      ['POST', `/levels/${made.draft}/publish`, {}],
      ['POST', `/levels/${made.live}/unpublish`, {}],
      ['DELETE', `/levels/${made.draft}`],
      // Sprites.
      ['GET', '/assets'],
      ['GET', '/assets?scope=mine'],
      ['POST', '/assets', { name: 'New sprite', sprite: SPRITE }],
      ['PUT', `/assets/${made.sprite}`, { name: 'Changed sprite', sprite: SPRITE }],
      ['DELETE', `/assets/${made.sprite}`],
      ['GET', `/assets/${made.sprite}/image.png`],
      // A creator's page, and each thing a profile carries only for it.
      ['GET', `/users/${maker.username}`],
      ['GET', '/support/sites'],
      ['PATCH', '/me', { bio: 'After.' }],
      ['PATCH', '/me', { links: [{ site: 'github', handle: 'pixel-pat' }] }],
      ['PATCH', '/me', { support: [{ site: 'kofi', handle: 'pixelpat' }] }],
      ['PATCH', '/me', { avatar: SPRITE }],
      ['PATCH', '/me', { avatar: null }],
      ['PATCH', '/me', { banner: 'plain' }],
      ['PATCH', '/me', { levelOrder: 'new' }],
      ['PATCH', '/me', { pinnedLevel: made.live }],
      // A name sent together with any of them changes nothing either.
      ['PATCH', '/me', { displayName: 'Sneaked in', bio: '' }],
    ] as [string, string, unknown?][]) {
      await refusedAsOff(call(who, method, path, body), `${method} ${path} ${JSON.stringify(body ?? '')}`);
    }
  }
  // Nobody needs to be signed in to be told so.
  await refusedAsOff(call(null, 'GET', `/users/${maker.username}`), 'a creator page, signed out');
  await refusedAsOff(call(null, 'GET', '/assets'), 'shared sprites, signed out');

  assert.equal(JSON.stringify([
    one('SELECT * FROM users WHERE id = ?', maker.id),
    one('SELECT * FROM levels WHERE id = ?', made.draft),
    one('SELECT * FROM levels WHERE id = ?', made.live),
    one('SELECT * FROM assets WHERE id = ?', made.sprite),
  ]), before);
  assert.equal(rowsIn('levels', "name IN ('New', 'Checked')"), 0);
  assert.equal(rowsIn('assets', "name = 'New sprite'"), 0);
});

test('the AI generators are part of the creator side, so they are off with it whatever their own switch says', async (t) => {
  const me = person();
  env.ai.offered = true;
  t.after(() => void (env.ai.offered = false));
  const status = await ok(me, 'GET', '/ai/status');
  assert.equal(status.offered, false);
  assert.equal(status.enabled, false);
  assert.equal(status.left, null);
  for (const [path, body] of [['/ai/level', { game: GAME.id, prompt: 'A river with two bridges' }], ['/ai/sprite', { prompt: 'A small red tank' }]] as const) {
    const r = await call(me, 'POST', path, body);
    assert.equal(r.status, 403, JSON.stringify(r.body));
    assert.equal(r.body.error, 'The AI generators are switched off on this server.');
  }
  assert.equal(rowsIn('ai_usage', '1 = 1'), 0);
  // Switched on again, they follow their own switch.
  assert.equal((await whileOpen(() => ok(me, 'GET', '/ai/status'))).offered, true);
});

test('an account cannot be made on the website, and the app still saves a guest profile as one', async () => {
  const sent = { username: 'web_signup', password: 'a long enough password' };
  const r = await call(null, 'POST', '/auth/register', sent);
  assert.equal(r.status, 403, JSON.stringify(r.body));
  assert.equal(r.body.error, 'Accounts are made in the app: tap your picture at the top right, then Save my account.');
  assert.equal(rowsIn('users', 'username = ?', sent.username), 0);

  // What the app does: a guest profile at once, saved as an account later, and signed in to anywhere after that.
  const guest = await ok(null, 'POST', '/auth/guest', {});
  const me = { id: guest.user.id, username: guest.user.username, token: guest.token } as Person;
  const saved = (await ok(me, 'POST', '/auth/claim', { username: 'app_owner', password: sent.password })).user;
  assert.equal(saved.isGuest, false);
  const signedIn = await ok(null, 'POST', '/auth/login', { username: 'app_owner', password: sent.password });
  assert.equal(signedIn.user.username, 'app_owner');
  // That is also how the first admin is made on such a server: saved in the app, then named on the server.
  assert.equal(makeAdmin('app_owner'), 'app_owner is now an admin.');
  const stats = await ok({ ...me, token: signedIn.token }, 'GET', '/admin/stats');
  assert.equal(stats.creatorsOpen, false);
  assert.equal(stats.ai.offered, false);

  // With the creator side on, the website's form works as before.
  const web = await whileOpen(() => ok(null, 'POST', '/auth/register', sent));
  assert.equal(web.user.username, sent.username);
});

test('what the app does goes on: a name and a colour, finding players, and levels published before can be listed, played, liked, saved, reported and removed', async () => {
  const [maker, ann, boss] = [person(), person(), person({ admin: true })];
  const id = await whileOpen(async () => {
    const made = (await ok(maker, 'POST', '/levels', level('Still here'))).id as number;
    await ok(maker, 'POST', `/levels/${made}/publish`, {});
    return made;
  });

  // The profile screen of the app.
  const me = (await ok(ann, 'PATCH', '/me', { displayName: 'Ann of the app', accent: '#3EC6B8' })).user;
  assert.equal(me.displayName, 'Ann of the app');
  assert.equal(me.accent, '#3ec6b8');

  // Finding a player by name to add as a friend. Its address starts like a creator's page, which is refused.
  const shown = `Person ${maker.username.split('_')[1]}`;
  const found = (await ok(ann, 'GET', `/users/search?q=${encodeURIComponent(shown)}`)).users.map((u: { username: string }) => u.username);
  assert.ok(found.includes(maker.username), `searching for ${shown} found ${found.join(', ') || 'nobody'}`);
  await refusedAsOff(call(ann, 'GET', `/users/${maker.username}`), 'a creator page');

  // The lists the app and the lobby show.
  const listed = (await ok(ann, 'GET', `/levels?game=${GAME.id}&limit=100`)).levels.filter((l: { id: number }) => l.id === id);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].name, 'Still here');
  const game = (await ok(ann, 'GET', '/games')).games.find((g: { id: string }) => g.id === GAME.id);
  assert.ok(game.communityLevels >= 1);
  assert.equal((await call(null, 'GET', `/levels/${id}`)).status, 200);

  // A room plays it, which is what lets Ann like it.
  const host = enter(ann);
  host.say({ y: 'pick', game: GAME.id, pick: { kind: 'community', id } });
  host.say({ y: 'start' });
  assert.equal(host.room()!.phase, 'play');
  assert.equal(host.room()!.levelName, 'Still here');
  host.say({ y: 'lobby' });
  assert.deepEqual(await ok(ann, 'POST', `/levels/${id}/like`, { on: true }), { liked: true, likes: 1 });
  assert.deepEqual(await ok(ann, 'POST', `/levels/${id}/save`, { on: true }), { saved: true });
  assert.deepEqual((await ok(ann, 'GET', '/levels?saved=1')).levels.map((l: { id: number }) => l.id), [id]);
  host.say({ y: 'leave' });
  assert.ok(codeOf(host));

  // A report reaches the admin, who can take the level out. Nothing about that is part of the creator side.
  await ok(ann, 'POST', `/levels/${id}/report`, { reason: 'Copied from another game' });
  assert.equal((await ok(boss, 'GET', '/admin/reports')).reports.filter((r: { level: { id: number } | null }) => r.level?.id === id).length, 1);
  await ok(boss, 'PATCH', `/admin/levels/${id}`, { status: 'removed' });
  assert.equal((await ok(ann, 'GET', `/levels?game=${GAME.id}&limit=100`)).levels.filter((l: { id: number }) => l.id === id).length, 0);

  // Deleting an account takes its levels along, as it does anywhere.
  await ok(maker, 'POST', '/me/delete', { password: PASSWORD });
  assert.equal(rowsIn('levels', 'creator_id = ?', maker.id), 0);
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
