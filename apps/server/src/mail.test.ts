/** Getting an email delivered: the two settings, what Resend is asked, and what happens when it says no. */
import assert from 'node:assert/strict';
import { afterEach, test, type TestContext } from 'node:test';
import './testkit.ts';

const { env } = await import('./env.ts');
const { isAddress, mailReady, readMailSettings, sendMail, useSender } = await import('./mail.ts');

const KEY = 're_test_key_never_real';
const FROM = 'Project Retro <no-reply@mail.example.test>';
const MAIL = { to: 'pat@example.test', subject: 'A subject', text: 'Plain words', html: '<p>Plain words</p>' };

const realFetch = globalThis.fetch;
const real = { warn: console.warn, log: console.log, production: env.production };
let asked: { url: string; init: RequestInit }[] = [];
let warned: string[] = [];
let printed: string[] = [];

/** Stands in for Resend. Nothing in this file touches the network. */
function resend(answer: (n: number) => Promise<Response>): void {
  asked = [];
  globalThis.fetch = ((url: URL | string, init: RequestInit = {}) => {
    asked.push({ url: String(url), init });
    return answer(asked.length);
  }) as typeof fetch;
}
const says = (status: number, body?: object) => () => Promise.resolve(new Response(body ? JSON.stringify(body) : null, { status }));

/** The server as it is when both settings are filled in. */
function switchedOn(answer: (n: number) => Promise<Response> = says(200, { id: 'made-up-id' })): void {
  env.mail = { resendKey: KEY, from: FROM };
  useSender(undefined);
  warned = [];
  printed = [];
  console.warn = (...a: unknown[]) => void warned.push(a.join(' '));
  console.log = (...a: unknown[]) => void printed.push(a.join(' '));
  resend(answer);
}
afterEach(() => {
  env.mail = { resendKey: '', from: '' };
  env.production = real.production;
  useSender(null);
  globalThis.fetch = realFetch;
  console.warn = real.warn;
  console.log = real.log;
});

/** Lets everything that is ready to run do so. The waits between tries are moved by hand. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}
async function wait(t: TestContext, ms: number): Promise<void> {
  await settle();
  t.mock.timers.tick(ms);
  await settle();
}
// A different address in each test, as no address gets more than a few emails an hour.
let n = 0;
const fresh = () => ({ ...MAIL, to: `pat${++n}@example.test` });

test('email is on only when both settings are filled in and the sender is an address', () => {
  assert.deepEqual(readMailSettings({ resendKey: '', from: '' }), { ready: false, problems: [] });
  assert.deepEqual(readMailSettings({ resendKey: KEY, from: FROM }), { ready: true, problems: [] });
  assert.deepEqual(readMailSettings({ resendKey: KEY, from: 'no-reply@mail.example.test' }), { ready: true, problems: [] });

  const half = [readMailSettings({ resendKey: KEY, from: '' }), readMailSettings({ resendKey: '', from: FROM })];
  assert.deepEqual(half.map((h) => h.ready), [false, false]);
  assert.deepEqual(half.map((h) => h.problems), [['RESEND_API_KEY is set but MAIL_FROM is not, so no email is sent.'], ['MAIL_FROM is set but RESEND_API_KEY is not, so no email is sent.']]);

  for (const from of ['Project Retro', 'no-reply@localhost', 'Project Retro <no-reply>', 'a@b.test, c@d.test', '<a@b.test> Project Retro', 'Retro <a@b.test>\nBcc: x@y.test']) {
    const r = readMailSettings({ resendKey: KEY, from });
    assert.equal(r.ready, false, from);
    assert.match(r.problems.join(), /^MAIL_FROM is not an address such as/, from);
    // What is printed at the start never repeats the key.
    assert.ok(!r.problems.join().includes(KEY), from);
  }
});

test('an address has one @, a domain with a dot, and nothing that could start a second line or a second address', () => {
  for (const good of ['pat@example.test', 'pat.lee+retro@mail.example.co.uk', "o'neil_99@a-b.example"]) assert.ok(isAddress(good), good);
  for (const bad of ['', 'pat', 'pat@', '@example.test', 'pat@example', 'pat@@example.test', 'pat @example.test', 'pat@example.test,sam@example.test', 'pat@example.test\nbcc:sam@example.test', '<pat@example.test>', 'pat@-example.test', `${'x'.repeat(250)}@example.test`]) {
    assert.ok(!isAddress(bad), bad);
  }
});

test('Resend is asked once, over HTTPS, with the key, the sender and the whole email', async () => {
  switchedOn();
  const mail = fresh();
  assert.equal(mailReady(), true);
  sendMail(mail);
  await settle();

  assert.equal(asked.length, 1);
  const [{ url, init }] = asked;
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(init.method, 'POST');
  assert.equal(init.redirect, 'error');
  assert.ok(init.signal instanceof AbortSignal);
  const headers = init.headers as Record<string, string>;
  assert.equal(headers.authorization, `Bearer ${KEY}`);
  assert.equal(headers['content-type'], 'application/json');
  // Resend refuses a request that does not name what is calling.
  assert.equal(headers['user-agent'], 'project-retro-server');
  assert.match(headers['idempotency-key'], /^[0-9a-f-]{36}$/);
  assert.deepEqual(JSON.parse(String(init.body)), { from: FROM, to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html });
  assert.deepEqual(warned, []);
  // A real email is not printed where the server runs.
  assert.deepEqual(printed, []);
});

test('a busy or unreachable Resend is tried three times with the same key, so nothing is sent twice', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const answers: [string, (n: number) => Promise<Response>, number][] = [
    ['busy, then fine', (i) => says(i < 3 ? 503 : 200)(), 0],
    ['asked too fast, then fine', (i) => says(i < 2 ? 429 : 200, { name: 'rate_limit_exceeded' })(), 0],
    ['unreachable, then fine', (i) => (i < 3 ? Promise.reject(new TypeError('fetch failed')) : says(200)()), 0],
    ['busy for good', says(500, { name: 'application_error' }), 1],
  ];
  for (const [what, answer, warnings] of answers) {
    switchedOn(answer);
    const mail = fresh();
    const began = Date.now();
    sendMail(mail);
    // Whoever asked for the email is not kept waiting for any of this.
    assert.ok(Date.now() - began < 100, what);
    await wait(t, 1000);
    await wait(t, 4000);
    await wait(t, 60_000);

    assert.equal(asked.length, what.startsWith('asked too fast') ? 2 : 3, what);
    const keys = new Set(asked.map((a) => (a.init.headers as Record<string, string>)['idempotency-key']));
    assert.equal(keys.size, 1, what);
    assert.equal(warned.length, warnings, what);
    if (warnings) assert.equal(warned[0], 'An email was not delivered: Resend answered 500, application_error.');
  }
});

test('a refusal that trying again cannot mend is said once, without the address or the key', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const refusals: [number, object | undefined, string][] = [
    [429, { name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota' }, 'Resend answered 429, daily_quota_exceeded'],
    [403, { name: 'validation_error', message: 'The mail.example.test domain is not verified' }, 'Resend answered 403, validation_error'],
    [401, { name: 'missing_api_key' }, 'Resend answered 401, missing_api_key'],
    // An answer that is not what Resend documents is not repeated into the log.
    [422, { name: 'pat1@example.test <script>', message: 'x' }, 'Resend answered 422'],
    [400, undefined, 'Resend answered 400'],
  ];
  for (const [status, body, line] of refusals) {
    switchedOn(says(status, body));
    const mail = fresh();
    sendMail(mail);
    await wait(t, 60_000);
    assert.equal(asked.length, 1, line);
    assert.deepEqual(warned, [`An email was not delivered: ${line}.`]);
    assert.ok(!warned.join().includes(mail.to) && !warned.join().includes(KEY) && !warned.join().includes('example.test'), line);
  }
});

test('one address gets six emails within an hour and no more, whoever asks', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  switchedOn();
  const [pat, sam] = [fresh(), fresh()];
  for (let i = 0; i < 9; i++) sendMail(pat);
  sendMail(sam);
  await settle();
  assert.deepEqual(asked.map((a) => JSON.parse(String(a.init.body)).to[0]), [...Array(6).fill(pat.to), sam.to]);
  assert.equal(warned.length, 3);
  assert.ok(warned.every((w) => w.startsWith('An email was not sent') && !w.includes(pat.to)), warned.join());

  t.mock.timers.tick(60 * 60_000 + 1);
  sendMail(pat);
  await settle();
  assert.equal(asked.length, 8);
});

test('without the settings a hosted server sends nothing, and a development server prints the email instead', async () => {
  switchedOn();
  env.mail = { resendKey: '', from: '' };
  const mail = fresh();

  env.production = true;
  assert.equal(mailReady(), false);
  sendMail(mail);
  await settle();
  assert.deepEqual([asked.length, printed.length, warned.length], [0, 0, 0]);

  env.production = false;
  assert.equal(mailReady(), true);
  sendMail(mail);
  await settle();
  assert.equal(asked.length, 0);
  assert.equal(printed.length, 1);
  for (const part of ['printed and not sent', `To: ${mail.to}`, `Subject: ${mail.subject}`, mail.text]) assert.ok(printed[0].includes(part), part);

  // Half the settings is a mistake, not a choice: nothing is sent on a hosted server then either.
  env.production = true;
  env.mail = { resendKey: KEY, from: '' };
  assert.equal(mailReady(), false);
});
