/** Report alerts to the moderators' chat, and the count of open reports for admins. */
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { APP_NAME, GAMES } from '@retro/engine';
import { call, ok, person, rowsIn, type Person } from './testkit.ts';

const { run } = await import('./db.ts');
const { env } = await import('./env.ts');

const HOOK = 'https://chat.example.test/hooks/secret-token';
const realFetch = globalThis.fetch;
const realWarn = console.warn;
let sent: { url: string; init: RequestInit }[] = [];
let warned: string[] = [];

/** Stands in for the chat service. Nothing in this file touches the network. */
function chat(answer: (n: number) => Promise<Response>): void {
  sent = [];
  globalThis.fetch = ((url: URL | string, init: RequestInit = {}) => {
    sent.push({ url: String(url), init });
    return answer(sent.length);
  }) as typeof fetch;
}
const replies = (status: number) => () => Promise.resolve(new Response(null, { status }));
const settle = () => new Promise((r) => setTimeout(r, 20));

function setUp(hook: string, answer = replies(200)): void {
  env.reportWebhook = hook;
  warned = [];
  console.warn = (...a: unknown[]) => void warned.push(a.join(' '));
  chat(answer);
}
afterEach(() => {
  env.reportWebhook = '';
  globalThis.fetch = realFetch;
  console.warn = realWarn;
});

async function publish(who: Person, name: string): Promise<number> {
  const { id } = await ok(who, 'POST', '/levels', { level: { ...GAMES[0].generate(7, 2), name } });
  await ok(who, 'POST', `/levels/${id}/publish`, {});
  return id;
}

test('a new report posts one line that Slack and Discord both accept, without naming who sent it', async () => {
  setUp(HOOK);
  const [reporter, maker] = [person(), person()];
  run("UPDATE users SET display_name = 'Whistle Blower' WHERE id = ?", reporter.id);
  const lv = await publish(maker, 'Lava <Keep> & Co');

  await ok(reporter, 'POST', `/levels/${lv}/report`, { reason: 'Rude sign. <!channel> @everyone' });
  await ok(reporter, 'POST', `/users/${maker.id}/report`, { reason: 'Offensive name or picture' });
  await settle();

  assert.equal(sent.length, 2);
  const [about, player] = sent.map((s) => ({ ...s, body: JSON.parse(String(s.init.body)) }));
  assert.equal(about.url, HOOK);
  assert.equal(about.init.method, 'POST');
  assert.deepEqual(about.init.headers, { 'content-type': 'application/json' });
  assert.equal(about.init.redirect, 'error');
  assert.ok(about.init.signal instanceof AbortSignal);
  assert.deepEqual(Object.keys(about.body).sort(), ['allowed_mentions', 'content', 'text']);

  // Discord gets the words as typed and is told to ping nobody; Slack gets its special characters escaped.
  assert.equal(about.body.content, `New report on ${APP_NAME} about the level "Lava <Keep> & Co".\nReason: Rude sign. <!channel> @everyone\nReview: ${env.webOrigin}/admin?tab=reports`);
  assert.deepEqual(about.body.allowed_mentions, { parse: [] });
  assert.equal(about.body.text, `New report on ${APP_NAME} about the level "Lava &lt;Keep&gt; &amp; Co".\nReason: Rude sign. &lt;!channel&gt; @everyone\nReview: ${env.webOrigin}/admin?tab=reports`);
  assert.match(player.body.text, new RegExp(`about the player @${maker.username}\\.\\nReason: Offensive name or picture\\n`));

  for (const s of sent) {
    const body = String(s.init.body);
    for (const secret of [reporter.username, reporter.id, 'Whistle Blower']) assert.ok(!body.includes(secret), secret);
  }
  assert.deepEqual(warned, []);
});

test('a chat service that fails, refuses or never answers does not hold up or lose the report', async () => {
  const reporter = person();
  const answers: [string, () => Promise<Response>][] = [
    ['fails', () => Promise.reject(new TypeError('fetch failed'))],
    ['refuses', replies(500)],
    ['never answers', () => new Promise<Response>(() => {})],
  ];
  for (const [what, answer] of answers) {
    setUp(HOOK, answer);
    const target = person();
    const began = Date.now();
    await ok(reporter, 'POST', `/users/${target.id}/report`, { reason: `Cheating (${what})` });
    assert.ok(Date.now() - began < 1000, what);
    await settle();
    assert.equal(sent.length, 1, what);
    assert.equal(rowsIn('reports', "user_id = ? AND status = 'open'", target.id), 1, what);
    // What is logged says that it failed, never where it was going.
    assert.equal(warned.length, what === 'never answers' ? 0 : 1, what);
    assert.ok(warned.every((w) => w.startsWith('Report alert was not delivered') && !w.includes('chat.example') && !w.includes('secret-token')), warned.join());
  }
});

test('nothing is posted when no address is set, or when it is not an https address', async () => {
  const reporter = person();
  for (const hook of ['', 'http://chat.example.test/hooks/x', 'file:///etc/passwd', 'not an address']) {
    setUp(hook);
    const target = person();
    await ok(reporter, 'POST', `/users/${target.id}/report`, { reason: 'Cheating' });
    await ok(reporter, 'POST', `/users/${person().id}/report`, { reason: 'Cheating' });
    await settle();
    assert.equal(sent.length, 0, hook);
    assert.equal(rowsIn('reports', 'user_id = ?', target.id), 1, hook);
    // A wrong address is pointed out once, not on every report, and never printed.
    assert.equal(warned.length, hook ? 1 : 0, hook);
    assert.ok(warned.every((w) => !w.includes('chat.example') && !w.includes('passwd')), warned.join());
  }
});

test('a report that is refused posts nothing', async () => {
  setUp(HOOK);
  const me = person();
  assert.equal((await call(me, 'POST', `/users/${me.id}/report`, { reason: 'Testing' })).status, 400);
  assert.equal((await call(me, 'POST', `/users/${person().id}/report`, {})).status, 400);
  assert.equal((await call(null, 'POST', `/users/${person().id}/report`, { reason: 'Testing' })).status, 401);
  assert.equal((await call(me, 'POST', '/levels/999999/report', { reason: 'Testing' })).status, 404);
  await settle();
  assert.equal(sent.length, 0);
});

test('only an admin can ask how many reports are open, and the number follows what admins do', async () => {
  const [boss, player, target] = [person({ admin: true }), person(), person()];
  assert.equal((await call(null, 'GET', '/admin/reports/count')).status, 401);
  assert.equal((await call(player, 'GET', '/admin/reports/count')).status, 403);
  assert.equal((await call(person({ guest: true }), 'GET', '/admin/reports/count')).status, 403);

  const open = async () => (await ok(boss, 'GET', '/admin/reports/count')).open as number;
  const start = await open();
  assert.equal(start, rowsIn('reports', "status = 'open'"));
  await ok(player, 'POST', `/users/${target.id}/report`, { reason: 'Cheating' });
  const lv = await publish(target, 'Tidy Level');
  await ok(player, 'POST', `/levels/${lv}/report`, { reason: 'Broken' });
  assert.equal(await open(), start + 2);

  const { reports } = await ok(boss, 'GET', '/admin/reports');
  await ok(boss, 'PATCH', `/admin/reports/${reports.find((r: any) => r.level?.id === lv).id}`, {});
  assert.equal(await open(), start + 1);
  await ok(boss, 'PATCH', `/admin/users/${target.id}`, { banned: true });
  assert.equal(await open(), start);
});
