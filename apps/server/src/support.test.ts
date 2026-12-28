/** Support links on creator pages, through the real API. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { call, ok, person, type Person } from './testkit.ts';

const { one, run } = await import('./db.ts');

const save = (who: Person, support: unknown) => call(who, 'PATCH', '/me', { support });
const stored = (who: Person): string => one<{ support: string }>('SELECT support FROM users WHERE id = ?', who.id)!.support;
/** What a visitor who is not signed in gets for the creator's page. */
const page = (who: Person) => ok(null, 'GET', `/users/${who.username}`);

test('a creator picks sites and types a name, and the page gets an address built by the server for each', async () => {
  const me = person();
  assert.deepEqual((await page(me)).support, []);

  // Sent in another order than the list's, and saved in the list's.
  const saved = await save(me, [{ site: 'github', handle: 'pixel-pat' }, { site: 'paypal', handle: 'PixelPat99' }, { site: 'buymeacoffee', handle: 'pixel.pat' }]);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const want = [
    { site: 'buymeacoffee', name: 'Buy Me a Coffee', handle: 'pixel.pat', url: 'https://buymeacoffee.com/pixel.pat' },
    { site: 'paypal', name: 'PayPal', handle: 'PixelPat99', url: 'https://paypal.me/PixelPat99' },
    { site: 'github', name: 'GitHub Sponsors', handle: 'pixel-pat', url: 'https://github.com/sponsors/pixel-pat' },
  ];
  assert.deepEqual(saved.body.user.support, want);
  assert.deepEqual((await ok(me, 'GET', '/me')).user.support, want);

  const seen = await page(me);
  assert.deepEqual(seen.support, want);
  // The creator's page is the only place that gives them out: what other players get of someone does not carry them.
  assert.equal('support' in seen.user, false);
  const friend = person();
  await ok(friend, 'POST', '/friends/request', { username: me.username });
  await ok(me, 'POST', '/friends/accept', { userId: friend.id });
  assert.doesNotMatch(JSON.stringify(await ok(friend, 'GET', '/friends')), /pixel\.pat|PixelPat99|pixel-pat/);

  // Saving something else on the profile leaves them alone.
  await ok(me, 'PATCH', '/me', { bio: 'I make levels.' });
  assert.deepEqual((await page(me)).support, want);
});

test('the form is told which sites there are', async () => {
  const { sites } = await ok(null, 'GET', '/support/sites');
  assert.deepEqual(sites, [
    { id: 'buymeacoffee', name: 'Buy Me a Coffee', at: 'buymeacoffee.com/' },
    { id: 'kofi', name: 'Ko-fi', at: 'ko-fi.com/' },
    { id: 'paypal', name: 'PayPal', at: 'paypal.me/' },
    { id: 'patreon', name: 'Patreon', at: 'patreon.com/' },
    { id: 'github', name: 'GitHub Sponsors', at: 'github.com/sponsors/' },
  ]);
});

test('an address pasted from the browser is understood as the name in it', async () => {
  const me = person();
  const pasted: [string, string, string][] = [
    ['buymeacoffee', 'https://www.buymeacoffee.com/pat', 'https://buymeacoffee.com/pat'],
    ['buymeacoffee', '  BuyMeACoffee.com/pat/  ', 'https://buymeacoffee.com/pat'],
    ['buymeacoffee', '@pat', 'https://buymeacoffee.com/pat'],
    ['kofi', 'ko-fi.com/pat_makes?ref=share#top', 'https://ko-fi.com/pat_makes'],
    ['paypal', 'https://paypal.me/Pat99', 'https://paypal.me/Pat99'],
    ['paypal', 'https://www.paypal.com/paypalme/Pat99', 'https://paypal.me/Pat99'],
    ['patreon', 'https://www.patreon.com/c/pat', 'https://patreon.com/pat'],
    ['patreon', 'patreon.com/pat', 'https://patreon.com/pat'],
    ['github', 'https://github.com/sponsors/pat-makes', 'https://github.com/sponsors/pat-makes'],
  ];
  for (const [site, handle, url] of pasted) {
    const r = await save(me, [{ site, handle }]);
    assert.equal(r.status, 200, `${handle}: ${JSON.stringify(r.body)}`);
    assert.deepEqual(r.body.user.support.map((s: { url: string }) => s.url), [url], handle);
  }
});

test('anything that is not a plain name on the chosen site is refused, and nothing is saved', async () => {
  const me = person();
  await ok(me, 'PATCH', '/me', { support: [{ site: 'kofi', handle: 'pat' }] });
  const before = stored(me);

  const names: [string, unknown][] = [
    // Another address under a site's button.
    ['buymeacoffee', 'https://evil.example/pat'],
    ['buymeacoffee', '//evil.example'],
    ['buymeacoffee', 'evil.example/pat'],
    ['kofi', 'https://ko-fi.com.evil.example/pat'],
    ['paypal', 'https://paypal.me.evil.example/pat'],
    ['patreon', 'javascript:alert(1)'],
    // A way out of the site's own page for the name.
    ['buymeacoffee', '..'],
    ['buymeacoffee', '.'],
    ['buymeacoffee', '../login'],
    ['buymeacoffee', 'pat/../../login'],
    ['kofi', 'pat/shop'],
    ['kofi', 'pat\\shop'],
    ['kofi', 'pat%2Fshop'],
    ['patreon', 'pat@evil.example'],
    ['patreon', 'pat shop'],
    ['patreon', 'pat\nshop'],
    ['patreon', '<b>pat</b>'],
    ['patreon', 'p'.repeat(51)],
    // Each site's own rule.
    ['paypal', 'pat@example.com'],
    ['paypal', 'pat_99'],
    ['paypal', 'p'.repeat(21)],
    ['github', '-pat'],
    ['github', 'pat-'],
    ['github', 'pat--makes'],
    ['github', 'pat_makes'],
    ['github', 'p'.repeat(40)],
    // Not text at all.
    ['kofi', 7],
    ['kofi', null],
    ['kofi', ['pat']],
    ['kofi', 'p'.repeat(201)],
  ];
  for (const [site, handle] of names) {
    const r = await save(me, [{ site, handle }]);
    assert.equal(r.status, 400, `${site} ${JSON.stringify(handle)}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.error, /^That does not look like a /, JSON.stringify(handle));
  }
  assert.match((await save(me, [{ site: 'paypal', handle: 'pat@example.com' }])).body.error, /not your PayPal email address/);

  const lists: [unknown, string][] = [
    [[{ site: 'venmo', handle: 'pat' }], 'Pick the support site from the list'],
    [[{ handle: 'pat' }], 'Pick the support site from the list'],
    [['kofi'], 'Pick the support site from the list'],
    [[null], 'Pick the support site from the list'],
    [[{ site: 'kofi', handle: 'pat' }, { site: 'kofi', handle: 'sam' }], 'Only one Ko-fi link'],
    [{ kofi: 'pat' }, 'One support link for each site at most'],
    ['kofi', 'One support link for each site at most'],
    [null, 'One support link for each site at most'],
    [Array.from({ length: 6 }, () => ({ site: 'kofi', handle: '' })), 'One support link for each site at most'],
  ];
  for (const [support, error] of lists) {
    const r = await save(me, support);
    assert.deepEqual([r.status, r.body.error], [400, error], JSON.stringify(support));
  }

  assert.equal(stored(me), before);
  assert.deepEqual((await page(me)).support.map((s: { url: string }) => s.url), ['https://ko-fi.com/pat']);
});

test('a box left empty takes that link off the page', async () => {
  const me = person();
  await ok(me, 'PATCH', '/me', { support: [{ site: 'kofi', handle: 'pat' }, { site: 'patreon', handle: 'pat' }] });
  // The form sends every site, with whatever is in its box.
  const r = await ok(me, 'PATCH', '/me', { support: [{ site: 'buymeacoffee', handle: '' }, { site: 'kofi', handle: '  ' }, { site: 'paypal', handle: '' }, { site: 'patreon', handle: 'pat' }, { site: 'github', handle: '' }] });
  assert.deepEqual(r.user.support.map((s: { site: string }) => s.site), ['patreon']);
  await ok(me, 'PATCH', '/me', { support: [] });
  assert.equal(stored(me), '[]');
  assert.deepEqual((await page(me)).support, []);
});

test('support links need an account, and only the owner can set them', async () => {
  const guest = person({ guest: true });
  const r = await save(guest, [{ site: 'kofi', handle: 'pat' }]);
  assert.deepEqual([r.status, r.body.error], [400, 'Create an account before adding support links']);
  assert.equal(stored(guest), '[]');
  assert.equal((await save(null as never, [{ site: 'kofi', handle: 'pat' }])).status, 401);
});

test('a moderator who resets a profile takes its support links off too', async () => {
  const [admin, pest] = [person({ admin: true }), person()];
  await ok(pest, 'PATCH', '/me', { support: [{ site: 'paypal', handle: 'NotReallyThem' }] });
  await ok(admin, 'PATCH', `/admin/users/${pest.id}`, { resetProfile: true });
  assert.equal(stored(pest), '[]');
  assert.deepEqual((await page(pest)).support, []);
  run('UPDATE users SET is_admin = 0 WHERE id = ?', admin.id);
});

test('a stored name that does not fit its site is never made into an address', async () => {
  const me = person();
  const set = (value: string) => run('UPDATE users SET support = ? WHERE id = ?', value, me.id);
  set(JSON.stringify([{ site: 'paypal', handle: '../x' }, { site: 'closed-site', handle: 'pat' }, { site: 'kofi', handle: 'pat' }, { site: 'github', handle: 7 }, null, 'kofi']));
  assert.deepEqual((await page(me)).support, [{ site: 'kofi', name: 'Ko-fi', handle: 'pat', url: 'https://ko-fi.com/pat' }]);
  for (const broken of ['', 'not json', '{}', '"kofi"', 'null']) {
    set(broken);
    assert.deepEqual((await page(me)).support, [], broken);
    assert.deepEqual((await ok(me, 'GET', '/me')).user.support, [], broken);
  }
});

test('nothing of the old tip checkout is kept, and a database from its time loses what it held', async () => {
  const me = person();
  const mine = (await ok(me, 'GET', '/me')).user;
  assert.equal('paypalEmail' in mine || 'tipsEnabled' in mine, false);
  // A PayPal email sent by an older copy of the form is not kept anywhere.
  await ok(me, 'PATCH', '/me', { paypalEmail: 'someone@example.com' });
  assert.doesNotMatch(JSON.stringify(one('SELECT * FROM users WHERE id = ?', me.id)), /someone@example\.com/);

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
      ALTER TABLE users DROP COLUMN support;
      ALTER TABLE users ADD COLUMN paypal_email TEXT NOT NULL DEFAULT '';
      CREATE TABLE payments (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL UNIQUE, payer_id TEXT,
        creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, amount_cents INTEGER NOT NULL, currency TEXT NOT NULL,
        status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, captured_at INTEGER);
      INSERT INTO users (id, username, pass_hash, display_name, links, paypal_email, created_at) VALUES ('u', 'u', 'x', 'U', '[{"label":"Site","url":"https://example.com"}]', 'creator@example.com', 1);
      INSERT INTO payments (order_id, payer_id, creator_id, amount_cents, currency, status, note, created_at) VALUES ('o', NULL, 'u', 500, 'USD', 'COMPLETED', 'thanks', 2);`);
    old.close();
    open();
    open(); // and again, now that there is nothing to change
    const db = new DatabaseSync(file);
    const columns = (db.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
    assert.equal(columns.includes('paypal_email'), false);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'payments'").get()!.n, 0);
    // The account itself, and everything else on it, is untouched.
    assert.deepEqual({ ...db.prepare('SELECT id, username, display_name, links, support, created_at FROM users').get() },
      { id: 'u', username: 'u', display_name: 'U', links: '[{"label":"Site","url":"https://example.com"}]', support: '[]', created_at: 1 });
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
