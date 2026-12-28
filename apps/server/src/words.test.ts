/** The name filter: what it refuses, what it must let through, and every place it is applied. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAMES } from '@retro/engine';
import { PASSWORD, call, enter, ok, person } from './testkit.ts';

const { one, run } = await import('./db.ts');
const { env } = await import('./env.ts');
const { offensive, safeName } = await import('./words.ts');

const REFUSED = 'is not allowed. Try another.';
const sprite = { palette: { a: '#ffffff' }, rows: ['a'] };
const level = (name: string) => ({ level: { ...GAMES[0].generate(7, 2), name } });

async function refused(r: Promise<{ status: number; body: any }>, what: string): Promise<void> {
  const { status, body } = await r;
  assert.equal(status, 400, JSON.stringify(body));
  assert.equal(body.error, `That ${what} ${REFUSED}`);
}

// ---------------------------------------------------------------- the checker

test('offensive words are caught however they are dressed up', () => {
  const tries = [
    'fuck', 'FUCK YOU', 'xXfuckerXx', 'fuck_you_123', 'fuck69', // plain, inside a longer word, beside numbers
    'fuuuuck', 'niggggger', // letters held down
    'f.u.c.k', 'f u c k', 'f_u_c_k', '5 3 x', // spelled out
    'sh1t', '$h!t', 'b1tch', 'c0ck', 'Pen15', 'b00bs', 'S3X', 'n1gg3r', 'h1tl3r', 'a55hole', 'w4nker', // look-alike digits and signs
    'shit1', 'Shit!', // the same signs used as decoration
    'FuCk', 'sHiT', 'BiTcH', 'BigCock', // capitals
    'fück', 'ＦＵＣＫ', // accents and wide letters
    'cocks', 'nazis', 'big cock', 'Dick', 'rapist', 'retard', 'porn', // whole words
    'motherfucker', 'bullshit', 'shithead', 'slutty', 'pornhub', // longer words built on them
    'scunthorpecunt', 'sniggernigger', // hiding behind an innocent word
  ];
  for (const t of tries) assert.equal(offensive(t), true, t);
});

test('innocent words and real names that contain those letters are let through', () => {
  const fine = [
    'Scunthorpe', 'Scunthorpe United', 'scunthorpeunited', 'snigger', // the classic
    'class', 'Assassin', '4ss4ss1n', 'pass the bass', 'Mass Effect', 'M4ss 3ffect',
    'cockpit', 'cocktail', 'Hancock', 'peacock', 'cocky', 'Cocker Spaniel',
    'Harshit', 'Akshit', 'Ishita', 'Lakshita', 'Dikshit', 'Matsushita', 'Yamashita', 'shiitake', // common Indian and Japanese names
    'grape', 'Drape', 'Trapeze', 'therapist', 'Skyscraper',
    'Essex', 'Sussex', 'Middlesex', 'sexy', 'Sextant',
    'analysis', 'canal', 'Uranus', 'Janus', 'title', 'titan', 'T1TAN',
    'document', 'cucumber', 'cumin', 'spice', 'spicy', 'Spica',
    'Ashkenazi', 'Nazir', 'Siriporn', 'Kike', 'Fagin', 'Chinkara', 'Retardant', 'Pedometer',
    'Dickens', 'Dickinson', 'wristwatch', 'swanky', 'raccoon', 'Maine Coon',
    'Fukuoka', 'Fukushima', 'Phuket', 'Niger', 'Nigeria', 'Bob', 'B0B', 'Arsenal', 'parse',
    'Rabbit Chase', 'World 1-1', 'Stage 5 EX', 'Level 55', 'Player 1234', 'Agent 47', '1337 h4x0r', 'R2 D2', 'A+ class', 'I am 1',
    'Hell Gate', 'Kill Zone', 'Damn Fast', 'Badass', // mild words are deliberately allowed
    'José', 'Zoë', 'Ünal', '田中', 'McDonald', 'DeShawn', 'PixelPat', 'xXDragonSlayerXx', 'kkkkk', 'x', '',
    ...GAMES.flatMap((g) => [g.name, ...g.levels.map((l) => l.name)]), // every name the games ship with
  ];
  for (const t of fine) assert.equal(offensive(t), false, t);
});

test('a made-up name falls back to a plain one', () => {
  assert.equal(safeName('Castle Run', 'New level'), 'Castle Run');
  assert.equal(safeName('Fuck This Level', 'New level'), 'New level');
});

// ---------------------------------------------------------------- where it applies

test('signing up refuses an offensive username or name', async () => {
  await refused(call(null, 'POST', '/auth/register', { username: 'sh1t_head', password: PASSWORD }), 'username');
  await refused(call(null, 'POST', '/auth/register', { username: 'nice_one', password: PASSWORD, displayName: 'F U C K' }), 'name');
  assert.equal(one("SELECT COUNT(*) AS n FROM users WHERE username IN ('sh1t_head', 'nice_one')")!.n, 0);
  assert.equal((await ok(null, 'POST', '/auth/register', { username: 'nice_one', password: PASSWORD, displayName: 'Harshit' })).user.displayName, 'Harshit');
});

test('a guest cannot save an account under an offensive username', async () => {
  const guest = person({ guest: true });
  await refused(call(guest, 'POST', '/auth/claim', { username: 'BigCock', password: PASSWORD }), 'username');
  assert.equal(one<{ is_guest: number }>('SELECT is_guest FROM users WHERE id = ?', guest.id)!.is_guest, 1);
  await ok(guest, 'POST', '/auth/claim', { username: 'big_clock', password: PASSWORD });
});

test('a profile refuses an offensive name, bio or name on another site, and keeps what was there', async () => {
  const me = person();
  const before = one<{ display_name: string }>('SELECT display_name FROM users WHERE id = ?', me.id)!.display_name;
  await refused(call(me, 'PATCH', '/me', { displayName: 'b1tch' }), 'name');
  await refused(call(me, 'PATCH', '/me', { bio: 'I make levels. Fuck you all.' }), 'bio');
  await refused(call(me, 'PATCH', '/me', { links: [{ site: 'x', handle: 'my_porn' }] }), 'X name');
  // One bad field stops the whole save.
  await refused(call(me, 'PATCH', '/me', { bio: 'Hello', displayName: 'Nazi' }), 'name');
  assert.deepEqual({ ...one<object>('SELECT display_name, bio, links FROM users WHERE id = ?', me.id) }, { display_name: before, bio: '', links: '[]' });
  const u = (await ok(me, 'PATCH', '/me', { displayName: 'Ishita', bio: 'I make cockpit levels.', links: [{ site: 'github', handle: 'ishita-makes' }] })).user;
  assert.deepEqual([u.displayName, u.bio, u.links[0].text], ['Ishita', 'I make cockpit levels.', 'ishita-makes']);
});

test('a name from before the filter does not block saving something else, but cannot be typed again', async () => {
  const me = person();
  run("UPDATE users SET display_name = 'Shithead', bio = 'old shit', links = ? WHERE id = ?", JSON.stringify([{ site: 'x', handle: 'porn' }]), me.id);
  // The website sends every field back when one changes.
  const same = { displayName: 'Shithead', bio: 'old shit', links: [{ site: 'x', handle: 'porn' }] };
  assert.equal((await ok(me, 'PATCH', '/me', { ...same, accent: '#3ec6b8' })).user.accent, '#3ec6b8');
  await refused(call(me, 'PATCH', '/me', { ...same, bio: 'new shit' }), 'bio');
  await ok(me, 'PATCH', '/me', { displayName: 'Sam' });
  await refused(call(me, 'PATCH', '/me', { displayName: 'Shithead' }), 'name');
});

test('levels refuse an offensive name when made, renamed or published', async () => {
  const me = person();
  await refused(call(me, 'POST', '/levels', level('Fuck Fortress')), 'level name');
  await refused(call(me, 'POST', '/levels/validate', level('s h i t')), 'level name');
  assert.equal(one('SELECT COUNT(*) AS n FROM levels WHERE creator_id = ?', me.id)!.n, 0);

  const { id } = await ok(me, 'POST', '/levels', level('Grape Cockpit'));
  await refused(call(me, 'PUT', `/levels/${id}`, level('Rape Cockpit')), 'level name');
  assert.equal(one<{ name: string }>('SELECT name FROM levels WHERE id = ?', id)!.name, 'Grape Cockpit');

  // A draft named before the filter existed cannot go public under that name.
  run("UPDATE levels SET name = 'Cunt Castle' WHERE id = ?", id);
  await refused(call(me, 'POST', `/levels/${id}/publish`, {}), 'level name');
  assert.equal(one<{ status: string }>('SELECT status FROM levels WHERE id = ?', id)!.status, 'draft');
  await ok(me, 'PUT', `/levels/${id}`, level('Count Castle'));
  await ok(me, 'POST', `/levels/${id}/publish`, {});
});

test('sprites refuse an offensive name when made or renamed', async () => {
  const me = person();
  await refused(call(me, 'POST', '/assets', { name: 'Dick', sprite }), 'sprite name');
  const { id } = await ok(me, 'POST', '/assets', { name: 'Dickens', sprite });
  await refused(call(me, 'PUT', `/assets/${id}`, { name: 'p0rn', sprite }), 'sprite name');
  assert.equal(one<{ name: string }>('SELECT name FROM assets WHERE id = ?', id)!.name, 'Dickens');
});

test('someone joining a room without an account gets a plain name instead of an offensive one', () => {
  const nameOf = (typed: string) => enter('no account', undefined, typed).got.flatMap((m) => (m.y === 'welcome' ? [m.name] : []))[0];
  assert.equal(nameOf('Fuck You'), 'PLAYER');
  assert.equal(nameOf('sh1t'), 'PLAYER');
  assert.equal(nameOf('Harshit'), 'HARSHIT');
});

test('a generated level or sprite never comes back with an offensive name', async (t) => {
  // The generators that take a description are switched off unless a server is told otherwise (testkit.ts).
  env.ai.offered = true;
  t.after(() => {
    env.ai.offered = false;
  });
  // Without AI, which the tests never have (testkit.ts), the name is taken from the first words of the description.
  const me = person();
  const lv = await ok(me, 'POST', '/ai/level', { game: GAMES[0].id, prompt: 'fuck this level' });
  assert.equal(lv.level.name, 'New level');
  assert.equal((await ok(me, 'POST', '/ai/level', { game: GAMES[0].id, prompt: 'castle with moat' })).level.name, 'Castle With Moat');
  assert.equal((await ok(me, 'POST', '/ai/sprite', { prompt: 'big cock' })).name, 'Sprite');
  assert.equal((await ok(me, 'POST', '/ai/sprite', { prompt: 'red dragon' })).name, 'red dragon');
});
