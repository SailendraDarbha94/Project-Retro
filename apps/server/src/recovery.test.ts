/**
 * An email address on an account, confirming it, and resetting a forgotten password with a link sent to
 * it: through the real API, with a stand-in that collects the emails in place of the company that sends them.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, test, type TestContext } from 'node:test';
import { APP_NAME, WORDMARK } from '@retro/engine';
import { PASSWORD, call, ok, person, rowsIn, type Person } from './testkit.ts';

const { all, one, run } = await import('./db.ts');
const { env } = await import('./env.ts');
const { useSender } = await import('./mail.ts');
type Mail = Parameters<NonNullable<Parameters<typeof useSender>[0]>>[0];

const NEXT = 'another test password';
const SAME_ANSWER = { ok: true };
const DEAD = 'This link has run out or was already used. Ask for a new one.';
const HOUR = 60 * 60_000;

let sent: Mail[] = [];
beforeEach(() => {
  sent = [];
  useSender(async (mail) => void sent.push(mail));
});
afterEach(() => useSender(null));

/**
 * To the server every test comes from one visitor, who may only ask for so many emails and links in a
 * while. Each test therefore happens on a day of its own, with the clock standing still unless it is moved.
 */
let day = 0;
const newDay = (t: TestContext) => t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2030, 0, ++day) });

const row = (who: Person) => one<{ email: string; email_confirmed_at: number; pass_hash: string }>('SELECT email, email_confirmed_at, pass_hash FROM users WHERE id = ?', who.id)!;
const me = async (who: Person) => (await ok(who, 'GET', '/me')).user;
const signIn = (who: Person, password: string) => call(null, 'POST', '/auth/login', { username: who.username, password });
const forgot = (login: unknown) => call(null, 'POST', '/auth/forgot', { login });

/** The secrets of the links in an email that lead to one page of the website, in the order they appear. */
function secrets(mail: Mail, path: '/confirm-email' | '/reset-password'): string[] {
  const at = `${env.webOrigin}${path}#`;
  const found = mail.text.split(/\s+/).filter((word) => word.startsWith(at)).map((word) => word.slice(at.length));
  for (const secret of found) {
    assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
    // The page version of the email carries the same link, and nothing else leads anywhere but the website.
    assert.ok(mail.html.includes(`href="${at}${secret}"`));
  }
  return found;
}
function secret(mail: Mail | undefined, path: '/confirm-email' | '/reset-password'): string {
  assert.ok(mail, 'no email was sent');
  const found = secrets(mail, path);
  assert.equal(found.length, 1, mail.text);
  return found[0];
}
const last = () => sent.at(-1);

/** Someone whose account has an address that they have confirmed. The emails it took are cleared away. */
async function withEmail(email: string, who = person()): Promise<Person> {
  await ok(who, 'POST', '/me/email', { email, password: PASSWORD });
  await ok(null, 'POST', '/auth/email/confirm', { token: secret(last(), '/confirm-email') });
  sent = [];
  return who;
}

async function refused(asking: ReturnType<typeof call>, status: number, error: string): Promise<void> {
  const r = await asking;
  assert.deepEqual([r.status, r.body.error], [status, error]);
}

// ---------------------------------------------------------------- an address on an account

test('an address given at sign-up is kept in lower case, unconfirmed, and gets one email asking to confirm it', async (t) => {
  newDay(t);
  const made = await ok(null, 'POST', '/auth/register', { username: 'mail_at_start', password: PASSWORD, email: '  Pat.Lee@Example.TEST ' });
  const who: Person = { id: made.user.id, username: 'mail_at_start', token: made.token };
  assert.deepEqual([made.user.email, made.user.emailConfirmed], ['pat.lee@example.test', false]);

  assert.equal(sent.length, 1);
  const [mail] = sent;
  assert.equal(mail.to, 'pat.lee@example.test');
  assert.equal(mail.subject, `Confirm your email address for ${APP_NAME}`);
  assert.ok(mail.text.includes(`added to the ${APP_NAME} account @mail_at_start.`));
  assert.match(mail.text, /works for 24 hours/);
  // The top of the email is the app's name as it is drawn: the word, then a tile for each letter of the second one.
  assert.ok(mail.html.replace(/<[^>]+>/g, '').includes(`${WORDMARK.word.toUpperCase()} ${WORDMARK.code}`));
  // Nobody was signed in by the email itself: it holds the link and no password.
  assert.ok(!mail.text.includes(PASSWORD) && !mail.html.includes(PASSWORD));

  const token = secret(mail, '/confirm-email');
  assert.deepEqual(await ok(null, 'POST', '/auth/email/confirm', { token }), { ok: true, username: 'mail_at_start', email: 'pat.lee@example.test' });
  assert.deepEqual([(await me(who)).email, (await me(who)).emailConfirmed], ['pat.lee@example.test', true]);
  const when = row(who).email_confirmed_at;
  assert.equal(when, Date.now());

  // A mail program may open the link before its owner does. The second time changes nothing and still says yes.
  t.mock.timers.tick(5000);
  assert.equal((await ok(null, 'POST', '/auth/email/confirm', { token })).username, 'mail_at_start');
  assert.equal(row(who).email_confirmed_at, when);
  assert.equal(sent.length, 1);
});

test('sign-up works as before without an address, and refuses one that is not an address', async (t) => {
  newDay(t);
  for (const email of [undefined, null, '']) {
    const made = await ok(null, 'POST', '/auth/register', { username: `plain_${String(email).length}`, password: PASSWORD, email });
    assert.deepEqual([made.user.email, made.user.emailConfirmed], ['', false]);
  }
  assert.equal(sent.length, 0);
  for (const email of ['pat', 'pat@example', 'pat@example.test, sam@example.test', 'pat@example.test\nBcc: sam@example.test', 42, ['pat@example.test']]) {
    const r = await call(null, 'POST', '/auth/register', { username: 'never_made', password: PASSWORD, email });
    assert.equal(r.status, 400, JSON.stringify(email));
  }
  assert.equal(rowsIn('users', 'username = ?', 'never_made'), 0);
  assert.equal(sent.length, 0);
});

test('a guest who saves the account can give an address in the same step', async (t) => {
  newDay(t);
  const guest = person({ guest: true });
  await refused(call(guest, 'POST', '/me/email', { email: 'guest@example.test', password: PASSWORD }), 400, 'A guest profile has no password to reset. Save your account first.');
  const saved = await ok(guest, 'POST', '/auth/claim', { username: 'saved_with_mail', password: PASSWORD, email: 'Guest@Example.test' });
  assert.deepEqual([saved.user.isGuest, saved.user.email, saved.user.emailConfirmed], [false, 'guest@example.test', false]);
  assert.deepEqual(sent.map((m) => m.to), ['guest@example.test']);
  await ok(null, 'POST', '/auth/email/confirm', { token: secret(last(), '/confirm-email') });
  assert.equal((await me(guest)).emailConfirmed, true);
});

test('the address is private: only its own account is ever told it', async (t) => {
  newDay(t);
  const [boss, other] = [person({ admin: true }), person()];
  const who = await withEmail('only.mine@example.test');
  assert.equal((await me(who)).email, 'only.mine@example.test');
  const seen = [
    await ok(other, 'GET', `/users/${who.username}`),
    await ok(null, 'GET', `/users/${who.username}`),
    await ok(other, 'GET', `/users/search?q=${who.username}`),
    await ok(other, 'GET', '/users/search?q=only.mine'),
    await ok(boss, 'GET', `/admin/users?q=${who.username}`),
    await ok(boss, 'GET', '/admin/users?q=only.mine'),
    await ok(other, 'GET', '/leaderboard?game=tanks'),
  ];
  for (const answer of seen) assert.ok(!JSON.stringify(answer).includes('only.mine'), JSON.stringify(answer).slice(0, 200));
});

test('adding, changing or removing the address asks for the password', async (t) => {
  newDay(t);
  const who = person();
  await refused(call(who, 'POST', '/me/email', { email: 'new@example.test', password: 'not the password' }), 403, 'That password is not right.');
  await refused(call(who, 'POST', '/me/email', { email: 'new@example.test' }), 400, 'Password is required');
  await refused(call(null, 'POST', '/me/email', { email: 'new@example.test', password: PASSWORD }), 401, 'Please sign in.');
  await refused(call(who, 'POST', '/me/email', { email: 'not an address', password: PASSWORD }), 400, 'That does not look like an email address');
  assert.deepEqual([row(who).email, sent.length], ['', 0]);

  const added = await ok(who, 'POST', '/me/email', { email: 'New@example.test', password: PASSWORD });
  assert.deepEqual([added.user.email, added.user.emailConfirmed], ['new@example.test', false]);
  assert.deepEqual(sent.map((m) => m.to), ['new@example.test']);

  // Wrong guesses here count together with the ones made when changing the password or deleting the account.
  for (let i = 0; i < 6; i++) assert.equal((await call(who, 'POST', '/me/email', { email: '', password: `guess ${i}` })).status, 403);
  assert.equal((await call(who, 'POST', '/me/email', { email: '', password: PASSWORD })).status, 429);
  assert.equal((await call(who, 'POST', '/me/password', { current: PASSWORD, next: NEXT })).status, 429);
  assert.equal(row(who).email, 'new@example.test');
});

test('nothing but the confirmation goes to an address until its owner has confirmed it', async (t) => {
  newDay(t);
  const who = person();
  await ok(who, 'POST', '/me/email', { email: 'typo@example.test', password: PASSWORD });
  const asking = secret(last(), '/confirm-email');
  sent = [];

  // No reset link, by name or by address, and no notice when the password changes.
  assert.deepEqual((await forgot(who.username)).body, SAME_ANSWER);
  assert.deepEqual((await forgot('typo@example.test')).body, SAME_ANSWER);
  await ok(who, 'POST', '/me/password', { current: PASSWORD, next: NEXT });
  assert.equal(sent.length, 0);

  // Asking for the confirmation again sends it again, three times an hour at most.
  for (let i = 0; i < 3; i++) await ok(who, 'POST', '/me/email/confirmation', {});
  assert.equal((await call(who, 'POST', '/me/email/confirmation', {})).status, 429);
  assert.deepEqual(sent.map((m) => m.subject), Array(3).fill(`Confirm your email address for ${APP_NAME}`));
  // Typing the same address into the profile again does the same and changes nothing else.
  t.mock.timers.tick(HOUR + 1);
  await ok(who, 'POST', '/me/email', { email: 'typo@example.test', password: NEXT });
  assert.equal(sent.length, 4);
  assert.equal(row(who).email_confirmed_at, 0);

  // Every one of those links confirms it, the first as well as the last.
  await ok(null, 'POST', '/auth/email/confirm', { token: asking });
  assert.equal((await me(who)).emailConfirmed, true);
  await refused(call(who, 'POST', '/me/email/confirmation', {}), 400, 'That address is already confirmed.');
  await refused(call(person(), 'POST', '/me/email/confirmation', {}), 400, 'This account has no email address.');
  // Confirmed, the same address typed again sends nothing and stays confirmed.
  sent = [];
  assert.equal((await ok(who, 'POST', '/me/email', { email: 'TYPO@example.test', password: NEXT })).user.emailConfirmed, true);
  assert.equal(sent.length, 0);
});

test('a confirmation link runs out after 24 hours, and is no use for anything but confirming', async (t) => {
  newDay(t);
  const who = person();
  await ok(who, 'POST', '/me/email', { email: 'slow@example.test', password: PASSWORD });
  const token = secret(last(), '/confirm-email');
  await refused(call(null, 'POST', '/auth/reset/check', { token }), 400, DEAD);
  await refused(call(null, 'POST', '/auth/reset', { token, password: NEXT }), 400, DEAD);
  assert.equal((await signIn(who, PASSWORD)).status, 200);

  t.mock.timers.tick(24 * HOUR - 1);
  for (const bad of [undefined, '', 'x', token.slice(1), `${token}x`, 'x'.repeat(5000), 7, { token }]) {
    await refused(call(null, 'POST', '/auth/email/confirm', { token: bad }), 400, DEAD);
  }
  t.mock.timers.tick(1);
  await refused(call(null, 'POST', '/auth/email/confirm', { token }), 400, DEAD);
  assert.equal(row(who).email_confirmed_at, 0);
});

test('changing or removing a confirmed address tells the old one, without naming the new one, and starts over', async (t) => {
  newDay(t);
  const who = await withEmail('old@example.test');
  await forgot(who.username);
  const reset = secret(last(), '/reset-password');
  sent = [];

  const changed = await ok(who, 'POST', '/me/email', { email: 'new@example.test', password: PASSWORD });
  assert.deepEqual([changed.user.email, changed.user.emailConfirmed], ['new@example.test', false]);
  assert.deepEqual(sent.map((m) => [m.to, m.subject]), [
    ['old@example.test', `The email address of your ${APP_NAME} account was changed`],
    ['new@example.test', `Confirm your email address for ${APP_NAME}`],
  ]);
  assert.match(sent[0].text, new RegExp(`replaced by another one on the ${APP_NAME} account @${who.username}\\.`));
  assert.ok(!sent[0].text.includes('new@example.test') && !sent[0].html.includes('new@example.test'));
  // The reset link that went to the old address died with it.
  await refused(call(null, 'POST', '/auth/reset', { token: reset, password: NEXT }), 400, DEAD);

  // An address that was never confirmed is dropped without a word to it.
  sent = [];
  const removed = await ok(who, 'POST', '/me/email', { email: '', password: PASSWORD });
  assert.deepEqual([removed.user.email, removed.user.emailConfirmed, sent.length], ['', false, 0]);
  assert.equal(rowsIn('mail_links', 'user_id = ?', who.id), 0);

  // A confirmed one hears that it was removed, and that is the last email it gets.
  await withEmail('old@example.test', who);
  await ok(who, 'POST', '/me/email', { password: PASSWORD });
  assert.deepEqual(sent.map((m) => [m.to, m.subject]), [['old@example.test', `The email address of your ${APP_NAME} account was removed`]]);
  sent = [];
  assert.deepEqual((await forgot('old@example.test')).body, SAME_ANSWER);
  assert.deepEqual((await forgot(who.username)).body, SAME_ANSWER);
  assert.equal(sent.length, 0);
});

// ---------------------------------------------------------------- a forgotten password

test('a reset link sets a new password once, signs the account out everywhere and says so by email', async (t) => {
  newDay(t);
  const who = await withEmail('forgetful@example.test');
  const laptop: Person = { ...who, token: (await signIn(who, PASSWORD)).body.token };
  const other = await withEmail('someone.else@example.test');

  assert.deepEqual((await forgot(who.username)).body, SAME_ANSWER);
  assert.equal(sent.length, 1);
  const [mail] = sent;
  assert.deepEqual([mail.to, mail.subject], ['forgetful@example.test', `Reset your ${APP_NAME} password`]);
  assert.match(mail.text, new RegExp(`reset the password of the ${APP_NAME} account @${who.username}\\.`));
  assert.match(mail.text, /works once, for one hour/);
  const token = secret(mail, '/reset-password');

  // Looking at the link uses nothing up, and asking for a link changes nothing by itself.
  for (let i = 0; i < 2; i++) assert.deepEqual(await ok(null, 'POST', '/auth/reset/check', { token }), { username: who.username });
  assert.equal((await signIn(who, PASSWORD)).status, 200);

  // A password that will not do leaves the link as it was.
  await refused(call(null, 'POST', '/auth/reset', { token, password: '1234567' }), 400, 'New password must be at least 8 characters');
  await refused(call(null, 'POST', '/auth/reset', { token }), 400, 'New password is required');
  const before = rowsIn('sessions', 'user_id = ?', who.id);
  assert.ok(before >= 3);

  sent = [];
  assert.deepEqual(await ok(null, 'POST', '/auth/reset', { token, password: NEXT }), { ok: true, username: who.username, signedOut: before });
  assert.equal((await signIn(who, PASSWORD)).status, 401);
  assert.equal((await signIn(who, NEXT)).status, 200);
  for (const gone of [who, laptop]) assert.equal((await call(gone, 'GET', '/me')).status, 401);
  // The address stays confirmed, and nobody else was touched.
  assert.ok(row(who).email_confirmed_at > 0);
  assert.equal((await signIn(other, PASSWORD)).status, 200);
  assert.equal((await call(other, 'GET', '/me')).status, 200);

  assert.deepEqual(sent.map((m) => [m.to, m.subject]), [['forgetful@example.test', `Your ${APP_NAME} password was changed`]]);
  assert.match(sent[0].text, /changed with a reset link sent to this address\. Every phone and browser signed in to the account was signed out\./);
  assert.ok(sent[0].text.includes(`${env.webOrigin}/forgot-password`) && sent[0].text.includes(`${env.webOrigin}/contact`));
  assert.ok(!sent[0].text.includes(NEXT));

  // Used once, the link is gone.
  await refused(call(null, 'POST', '/auth/reset/check', { token }), 400, DEAD);
  await refused(call(null, 'POST', '/auth/reset', { token, password: 'a third test password' }), 400, DEAD);
  assert.equal((await signIn(who, NEXT)).status, 200);
});

test('the link can be asked for by username or by address, however either is typed', async (t) => {
  newDay(t);
  const made = await ok(null, 'POST', '/auth/register', { username: 'Mixed_Case', password: PASSWORD });
  const who = await withEmail('mixed@example.test', { id: made.user.id, username: 'Mixed_Case', token: made.token });
  // Three for one account within an hour, so the clock moves between them.
  for (const login of ['Mixed_Case', '@mixed_case', '  MIXED_CASE ', 'mixed@example.test', ' Mixed@Example.TEST ']) {
    sent = [];
    assert.deepEqual((await forgot(login)).body, SAME_ANSWER, login);
    assert.deepEqual(await ok(null, 'POST', '/auth/reset/check', { token: secret(last(), '/reset-password') }), { username: who.username }, login);
    t.mock.timers.tick(HOUR + 1);
  }
});

test('asking gets the same answer whether or not there is such an account, and never says which', async (t) => {
  newDay(t);
  const known = await withEmail('known@example.test');
  const [noAddress, suspended] = [person(), await withEmail('suspended@example.test')];
  run('UPDATE users SET banned = 1 WHERE id = ?', suspended.id);

  const answers = [];
  for (const login of [known.username, 'known@example.test', noAddress.username, 'nobody_at_all', 'nobody@example.test', suspended.username, 'suspended@example.test', person({ guest: true }).username]) {
    answers.push(await forgot(login));
    t.mock.timers.tick(4 * 60_000);
  }
  for (const r of answers) assert.deepEqual([r.status, r.body], [200, SAME_ANSWER]);
  // Only the first two led anywhere.
  assert.deepEqual(sent.map((m) => m.to), ['known@example.test', 'known@example.test']);

  await refused(forgot(undefined), 400, 'Username or email address is required');
  await refused(forgot('   '), 400, 'Username or email address is required');
  await refused(forgot('x'.repeat(255)), 400, 'Username or email address must be at most 254 characters');
});

test('a reset link runs out after an hour', async (t) => {
  newDay(t);
  const who = await withEmail('late@example.test');
  await forgot(who.username);
  const token = secret(last(), '/reset-password');
  t.mock.timers.tick(HOUR - 1);
  assert.equal((await ok(null, 'POST', '/auth/reset/check', { token })).username, who.username);
  t.mock.timers.tick(1);
  await refused(call(null, 'POST', '/auth/reset/check', { token }), 400, DEAD);
  await refused(call(null, 'POST', '/auth/reset', { token, password: NEXT }), 400, DEAD);
  assert.equal((await signIn(who, PASSWORD)).status, 200);
  // What has run out is cleared away the next time a link is made.
  assert.equal(rowsIn('mail_links', "kind = 'reset' AND user_id = ?", who.id), 1);
  await forgot(who.username);
  assert.equal(rowsIn('mail_links', "kind = 'reset' AND user_id = ?", who.id), 1);
  assert.equal((await ok(null, 'POST', '/auth/reset/check', { token: secret(last(), '/reset-password') })).username, who.username);
});

test('only a scrambled copy of a link is stored, so the database cannot be used to make one', async (t) => {
  newDay(t);
  const who = await withEmail('careful@example.test');
  await forgot(who.username);
  const token = secret(last(), '/reset-password');
  const stored = all<{ hash: string; kind: string; email: string }>("SELECT hash, kind, email FROM mail_links WHERE user_id = ? AND kind = 'reset'", who.id);
  assert.deepEqual(stored.map((r) => ({ ...r })), [{ hash: createHash('sha256').update(token).digest('hex'), kind: 'reset', email: 'careful@example.test' }]);
  for (const table of ['mail_links', 'users', 'sessions']) {
    assert.ok(!JSON.stringify(all(`SELECT * FROM ${table}`)).includes(token), table);
  }
  // What is stored does not work as a link.
  await refused(call(null, 'POST', '/auth/reset', { token: stored[0].hash, password: NEXT }), 400, DEAD);
});

test('using one reset link, or changing the password in the profile, ends the other reset links', async (t) => {
  newDay(t);
  const who = await withEmail('twice@example.test');
  await forgot(who.username);
  await forgot('twice@example.test');
  const [first, second] = sent.map((m) => secret(m, '/reset-password'));
  assert.notEqual(first, second);
  // Until one is used, both work: emails do not always arrive in the order they were sent.
  for (const token of [first, second]) assert.equal((await ok(null, 'POST', '/auth/reset/check', { token })).username, who.username);
  await ok(null, 'POST', '/auth/reset', { token: first, password: NEXT });
  await refused(call(null, 'POST', '/auth/reset', { token: second, password: 'a third test password' }), 400, DEAD);

  // Someone who remembers the password after all and changes it in the profile no longer needs the link they asked for.
  const back: Person = { ...who, token: (await signIn(who, NEXT)).body.token };
  await forgot(who.username);
  const third = secret(last(), '/reset-password');
  sent = [];
  await ok(back, 'POST', '/me/password', { current: NEXT, next: PASSWORD });
  await refused(call(null, 'POST', '/auth/reset/check', { token: third }), 400, DEAD);
  // The address hears of that change too, in other words than after a reset link.
  assert.deepEqual(sent.map((m) => [m.to, m.subject]), [['twice@example.test', `Your ${APP_NAME} password was changed`]]);
  assert.match(sent[0].text, /changed in its profile\. Every other phone and browser/);
});

test('a link is only good while the account has the address it was sent to, however the address came to change', async (t) => {
  newDay(t);
  const who = await withEmail('before@example.test');
  await forgot(who.username);
  const token = secret(last(), '/reset-password');
  assert.equal((await ok(null, 'POST', '/auth/reset/check', { token })).username, who.username);
  // Changing the address through the API erases its links. This is the second lock: the address changes
  // some other way, such as by hand in the database, and the link's record is still there.
  run("UPDATE users SET email = 'after@example.test' WHERE id = ?", who.id);
  assert.equal(rowsIn('mail_links', "kind = 'reset' AND user_id = ?", who.id), 1);
  await refused(call(null, 'POST', '/auth/reset/check', { token }), 400, DEAD);
  await refused(call(null, 'POST', '/auth/reset', { token, password: NEXT }), 400, DEAD);
  assert.equal((await signIn(who, PASSWORD)).status, 200);
});

test('one address on several accounts gets one email with a link for each', async (t) => {
  newDay(t);
  const family = [await withEmail('family@example.test'), await withEmail('family@example.test'), await withEmail('FAMILY@example.test')];
  const outsider = await withEmail('outsider@example.test');

  await forgot('family@example.test');
  assert.equal(sent.length, 1);
  const [mail] = sent;
  assert.equal(mail.to, 'family@example.test');
  assert.ok(mail.text.includes(`the ${APP_NAME} accounts that use this email address`));
  const tokens = secrets(mail, '/reset-password');
  assert.equal(tokens.length, 3);
  for (const [i, who] of family.entries()) {
    assert.ok(mail.text.includes(`Choose a new password for @${who.username}:`));
    assert.deepEqual(await ok(null, 'POST', '/auth/reset/check', { token: tokens[i] }), { username: who.username });
  }
  assert.ok(!mail.text.includes(outsider.username));

  // Each link changes its own account and no other.
  await ok(null, 'POST', '/auth/reset', { token: tokens[1], password: NEXT });
  assert.deepEqual(await Promise.all(family.map(async (who) => (await signIn(who, NEXT)).status)), [401, 200, 401]);
  assert.equal((await ok(null, 'POST', '/auth/reset/check', { token: tokens[0] })).username, family[0].username);

  // By username, only that account is written about.
  sent = [];
  await forgot(family[2].username);
  assert.equal(secrets(last()!, '/reset-password').length, 1);
  assert.ok(!last()!.text.includes(family[0].username));
});

test('one account is sent three reset links an hour, and one visitor may ask five times in a quarter of an hour', async (t) => {
  newDay(t);
  const who = await withEmail('pestered@example.test');
  for (let i = 0; i < 5; i++) assert.deepEqual((await forgot(who.username)).body, SAME_ANSWER);
  // The fourth and fifth were answered like the others and sent nothing.
  assert.equal(sent.length, 3);
  await refused(forgot(who.username), 429, 'Too many requests. Try again in a moment.');
  await refused(forgot('nobody_at_all'), 429, 'Too many requests. Try again in a moment.');

  // A quarter of an hour on the visitor may ask again, but this account has had its three for the hour.
  t.mock.timers.tick(15 * 60_000 + 1);
  assert.deepEqual((await forgot('pestered@example.test')).body, SAME_ANSWER);
  assert.equal(sent.length, 3);
  t.mock.timers.tick(HOUR);
  assert.deepEqual((await forgot(who.username)).body, SAME_ANSWER);
  assert.equal(sent.length, 4);
});

test('deleting the account takes the address and its links along', async (t) => {
  newDay(t);
  const who = await withEmail('leaving@example.test');
  await forgot(who.username);
  const token = secret(last(), '/reset-password');
  assert.equal(rowsIn('mail_links', 'user_id = ?', who.id), 2);
  await ok(who, 'POST', '/me/delete', { password: PASSWORD });
  assert.equal(rowsIn('mail_links', 'user_id = ?', who.id), 0);
  assert.equal(rowsIn('users', 'email = ?', 'leaving@example.test'), 0);
  await refused(call(null, 'POST', '/auth/reset', { token, password: NEXT }), 400, DEAD);
  sent = [];
  assert.deepEqual((await forgot('leaving@example.test')).body, SAME_ANSWER);
  assert.equal(sent.length, 0);
});

// ---------------------------------------------------------------- a server that cannot send email

test('while the server cannot send email it says so and takes no address, and one that is there can still be removed', async (t) => {
  newDay(t);
  const who = await withEmail('before@example.test');
  assert.deepEqual((await ok(null, 'GET', '/app')).email, true);

  useSender(null);
  const off = `Email is not set up on this copy of ${APP_NAME}.`;
  assert.deepEqual((await ok(null, 'GET', '/app')).email, false);
  await refused(forgot(who.username), 503, off);
  await refused(call(null, 'POST', '/auth/register', { username: 'wants_mail', password: PASSWORD, email: 'wants@example.test' }), 503, off);
  assert.equal(rowsIn('users', 'username = ?', 'wants_mail'), 0);
  await refused(call(person({ guest: true }), 'POST', '/auth/claim', { username: 'wants_mail', password: PASSWORD, email: 'wants@example.test' }), 503, off);
  await refused(call(person(), 'POST', '/me/email', { email: 'wants@example.test', password: PASSWORD }), 400, `${off} An address cannot be added.`);
  await refused(call(who, 'POST', '/me/email', { email: 'other@example.test', password: PASSWORD }), 400, `${off} An address cannot be added.`);
  assert.equal(row(who).email, 'before@example.test');

  // Without an address everything is as it always was.
  await ok(null, 'POST', '/auth/register', { username: 'no_mail_needed', password: PASSWORD });
  await ok(who, 'POST', '/me/password', { current: PASSWORD, next: NEXT });
  assert.equal((await ok(who, 'POST', '/me/email', { email: '', password: NEXT })).user.email, '');
});

test('one visitor can have a confirmation sent to five new addresses an hour by signing up, and no more', async (t) => {
  newDay(t);
  for (let i = 0; i < 5; i++) {
    await ok(null, 'POST', '/auth/register', { username: `flood_${i}`, password: PASSWORD, email: `flood${i}@example.test` });
    t.mock.timers.tick(10_000);
  }
  await refused(call(null, 'POST', '/auth/register', { username: 'flood_5', password: PASSWORD, email: 'flood5@example.test' }), 429, 'Too many requests. Try again in a moment.');
  assert.equal(rowsIn('users', 'username = ?', 'flood_5'), 0);
  assert.equal(sent.length, 5);
  // Signing up without an address is not held back by that.
  await ok(null, 'POST', '/auth/register', { username: 'flood_5', password: PASSWORD });
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
