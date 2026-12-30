/**
 * The minimum age. It is a rule that people confirm when they agree to the terms, so every place that
 * asks for agreement has to name it, and the terms and the privacy policy have to state it. None of these
 * texts is drawn by the server, so this reads them where they are written.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MIN_AGE } from '@retro/engine';

const read = (path: string): string => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf8');
/** Whether the text takes the age from the shared number and does not spell the number out itself. */
const usesTheSharedAge = (text: string): boolean => text.includes('{MIN_AGE}') && !new RegExp(`\\b${MIN_AGE}\\b`).test(text);

test('the minimum age is 18', () => {
  // The store listings are set to the same age by hand (an 18+ rating, an audience of 18 and over), so a change here needs one there.
  assert.equal(MIN_AGE, 18);
});

test('every place that asks someone to agree to the terms has them confirm their age in the same sentence', () => {
  const asking: [string, string][] = [
    ['apps/mobile/src/ui/terms.tsx', 'By tapping I agree you'],
    ['apps/mobile/src/app/account.tsx', 'By saving an account you'],
    ['apps/web/src/pages/Login.tsx', 'By creating an account you'],
  ];
  for (const [path, start] of asking) {
    const text = read(path);
    const at = text.indexOf(start);
    assert.ok(at >= 0, `${path}: the sentence that asks for agreement is gone`);
    assert.ok(text.slice(at).startsWith(`${start} confirm that you are {MIN_AGE} or older and `), `${path}: the sentence does not ask for the age`);
    assert.ok(usesTheSharedAge(text), `${path}: the age is written out instead of read from the engine`);
  }
  // No other place asks for agreement without being listed above.
  const others = ['apps/mobile/src/app/profile.tsx', 'apps/mobile/src/app/room.tsx', 'apps/web/src/pages/Account.tsx', 'apps/web/src/pages/Join.tsx', 'apps/web/src/pages/Landing.tsx'];
  for (const path of others) assert.ok(!/\byou (agree|accept)\b/.test(read(path)), `${path}: asks for agreement, so it has to name the age and be listed in this test`);
});

test('the terms and the privacy policy state the age, say that nothing checks it and say what happens to a profile below it', () => {
  const terms = read('apps/web/src/pages/Terms.tsx');
  assert.ok(terms.includes('You must be {MIN_AGE} or older to use it.'));
  assert.ok(terms.includes('By agreeing to these terms you confirm that you are {MIN_AGE} or older.'));
  assert.ok(terms.includes('we do not check your age'));
  assert.ok(terms.includes('someone under {MIN_AGE}, we delete it'));
  assert.ok(usesTheSharedAge(terms));

  const privacy = read('apps/web/src/pages/Privacy.tsx');
  assert.ok(privacy.includes('<h2>Under {MIN_AGE}</h2>'));
  assert.ok(privacy.includes('you must be {MIN_AGE} or older to use it'));
  assert.ok(privacy.includes('We cannot check anyone&apos;s age.'));
  assert.ok(privacy.includes('someone under {MIN_AGE}, we delete it'));
  assert.ok(usesTheSharedAge(privacy));
  // The policy used to say that the app does not ask for an age at all. It asks for a confirmation now.
  assert.ok(!privacy.includes('phone number, age, contacts'));
});
