/** Walkie-talkie rules in a room. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VOICE_FRAME, VoiceEncoder } from '@retro/engine';
import { codeOf, enter, person } from './testkit.ts';

const [frame] = new VoiceEncoder().push(new Int16Array(VOICE_FRAME).fill(900));

test('a voice reaches everyone else in the room and nobody outside it', () => {
  const a = enter();
  const b = enter(person(), codeOf(a));
  const c = enter(person(), codeOf(a));
  const outsider = enter();
  b.say({ y: 'v', d: frame });
  b.say({ y: 'vend' });
  const want = [{ y: 'v', slot: 1, d: frame }, { y: 'vend', slot: 1 }];
  assert.deepEqual(a.voices(), want);
  assert.deepEqual(c.voices(), want);
  assert.deepEqual(b.voices(), []);
  assert.deepEqual(outsider.voices(), []);
  for (const ws of [a, b, c, outsider]) ws.say({ y: 'leave' });
});

test('muting stops voices being sent, and unmuting brings them back', () => {
  const a = enter();
  const b = enter(person(), codeOf(a));
  a.say({ y: 'hear', on: false });
  b.say({ y: 'v', d: frame });
  assert.deepEqual(a.voices(), []);
  a.say({ y: 'hear', on: true });
  b.say({ y: 'v', d: frame });
  assert.equal(a.voices().length, 1);
  for (const ws of [a, b]) ws.say({ y: 'leave' });
});

test('floods, junk and slow phones are held back', () => {
  const a = enter();
  const b = enter(person(), codeOf(a));
  for (const d of ['hello', '', null, 12, frame + 'AAAA', '<script>'.padEnd(frame.length, 'A')]) b.say({ y: 'v', d });
  assert.equal(a.voices().length, 0);
  for (let i = 0; i < 100; i++) b.say({ y: 'v', d: frame });
  assert.ok(a.voices().length >= 20 && a.voices().length <= 22, `${a.voices().length} got through`);
  const before = a.voices().length;
  a.bufferedAmount = 1_000_000;
  b.say({ y: 'vend' });
  assert.equal(a.voices().length, before);
  for (const ws of [a, b]) ws.say({ y: 'leave' });
});

test('someone without an account can listen but not speak, as nobody could block or report them', () => {
  const a = enter();
  const b = enter('no account', codeOf(a));
  b.say({ y: 'v', d: frame });
  a.say({ y: 'v', d: frame });
  assert.deepEqual(a.voices(), []);
  assert.equal(b.voices().length, 1);
  assert.deepEqual(a.room()!.players.map((p) => p.guest), [false, true]);
  for (const ws of [a, b]) ws.say({ y: 'leave' });
});

// Empty rooms linger for a while so dropped players can return; the test has nothing to wait for.
test.after(() => setImmediate(() => process.exit()));
