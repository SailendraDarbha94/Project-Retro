import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BUTTON_ART, BUTTON_COLORS, BUTTON_COLOR_NAMES, BUTTON_ICON, BUTTON_INK, DEFAULT_PREFS, EVERYONE, GAMES,
  buttonArt, cleanPrefs, feelFor, feltBy, sfxFor, sfxForAll, stepGame, type BaseState, type Felt,
} from './index.ts';

test('every button drawing is nine pixels square and drawn in one colour', () => {
  for (const [name, rows] of Object.entries(BUTTON_ART)) {
    assert.equal(rows.length, BUTTON_ICON, name);
    for (const row of rows) assert.match(row, new RegExp(`^[.#]{${BUTTON_ICON}}$`), name);
    assert.ok(rows.some((r) => r.includes('#')), name);
  }
});

test('a game gets a drawing in a colour of its own palette', () => {
  const rows = buttonArt('jump', 'w');
  assert.equal(rows.join('').replace(/[.w]/g, ''), '');
  assert.equal(rows.join('').split('w').length, BUTTON_ART.jump.join('').split('#').length);
  // The shared drawing itself is left as it was.
  assert.ok(BUTTON_ART.jump.join('').includes('#'));
});

test('every game shows on its buttons what its how-to list says they do', () => {
  for (const g of GAMES) {
    for (const key of ['a', 'b'] as const) {
      const said = g.howTo.some((line) => new RegExp(`(^|[ +])${key.toUpperCase()}( |$)`).test(line));
      assert.equal(!!g.buttons[key], said, `${g.id}: button ${key.toUpperCase()} and the how-to list disagree`);
    }
  }
});

/** Relative luminance and contrast as WCAG defines them. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

test('the letter and the drawing stay readable on every button colour', () => {
  assert.equal(BUTTON_COLOR_NAMES.length, 8);
  for (const [name, c] of Object.entries(BUTTON_COLORS)) {
    for (const shade of [c.flat, c.top, c.bottom]) {
      assert.match(shade, /^#[0-9a-f]{6}$/, name);
      // 3 to 1 is what large, bold lettering and drawings need. The red the A button has always had is the
      // darkest of the set, at 3.9 in its lower shade; nothing darker than that should join it.
      assert.ok(contrast(shade, BUTTON_INK) >= 3.8, `${name} ${shade} is too dark for the lettering: ${contrast(shade, BUTTON_INK).toFixed(2)}`);
    }
  }
  const flats = Object.values(BUTTON_COLORS).map((c) => c.flat);
  assert.equal(new Set(flats).size, flats.length, 'two button colours are the same');
});

test('button colours start as red and gold, and anything else stored falls back to them', () => {
  assert.equal(DEFAULT_PREFS.btnA, 'red');
  assert.equal(DEFAULT_PREFS.btnB, 'gold');
  assert.deepEqual(cleanPrefs({}), DEFAULT_PREFS);
  const kept = cleanPrefs({ btnA: 'teal', btnB: 'purple' });
  assert.equal(kept.btnA, 'teal');
  assert.equal(kept.btnB, 'purple');
  const bad = cleanPrefs({ btnA: '#123456', btnB: 7 });
  assert.equal(bad.btnA, 'red');
  assert.equal(bad.btnB, 'gold');
  // The same colour on both is the player's choice.
  assert.equal(cleanPrefs({ btnA: 'blue', btnB: 'blue' }).btnB, 'blue');
});

test('a sound can be one player\'s, everyone\'s or nobody\'s to feel', () => {
  const s: BaseState = { t: 0, rng: 1, sfx: [], felt: [] };
  sfxFor(s, 2, 'shoot');
  sfxFor(s, -1, 'boom'); // nobody's: heard only
  sfxForAll(s, 'bigboom');
  feelFor(s, 0, 'hurt'); // felt without a second sound
  feelFor(s, -1, 'hurt');
  assert.deepEqual(s.sfx, ['shoot', 'boom', 'bigboom']);
  assert.deepEqual(s.felt, [[2, 'shoot'], [EVERYONE, 'bigboom'], [0, 'hurt']]);
});

test('a phone vibrates for its own player\'s moments and the whole room\'s, once, at the strongest', () => {
  const tick: Felt[] = [[0, 'shoot'], [1, 'die'], [0, 'boom'], [2, 'power']];
  assert.equal(feltBy(tick, 0), 'light', 'an explosion outweighs the shot that caused it');
  assert.equal(feltBy(tick, 1), 'heavy');
  assert.equal(feltBy(tick, 2), 'good');
  assert.equal(feltBy(tick, 3), undefined, 'someone else\'s explosion is heard, not felt');
  assert.equal(feltBy([[0, 'shoot']], 0), 'press', 'a shot feels like the press that fires it');
  assert.equal(feltBy([[0, 'zap']], 1), undefined);
  // The whole room's moment reaches everyone, a watcher included.
  assert.equal(feltBy([[EVERYONE, 'bigboom'], [0, 'shoot']], 3), 'heavy');
  assert.equal(feltBy([[EVERYONE, 'bigboom']], -1), 'heavy');
  assert.equal(feltBy([[0, 'hurt']], -1), undefined, 'a watcher has no seat');
  // Sounds that are no moment of a player's: menus, pickups, the win tune.
  assert.equal(feltBy([[0, 'coin'], [0, 'win'], [0, 'pickup']], 0), undefined);
  assert.equal(feltBy([], 0), undefined);
});

test('each tick starts with nothing to hear or feel', () => {
  const g = GAMES[0];
  const level = g.levels[0];
  const s: BaseState = g.init({ level, players: 2, seed: 3 });
  // Left over from the tick before: an idle tank raises nothing of its own in the first tick.
  s.sfx.push('boom');
  s.felt.push([1, 'boom']);
  stepGame(g, s, [0, 0], level);
  assert.deepEqual(s.sfx, []);
  assert.deepEqual(s.felt, []);
});

test('holding fire in the tank game is felt at every shot, by the one who fired', () => {
  const g = GAMES.find((x) => x.id === 'tanks')!;
  const level = g.levels[0];
  const s: BaseState = g.init({ level, players: 2, seed: 9 });
  const A = 16;
  const shots: number[] = [];
  for (let i = 0; i < 600; i++) {
    stepGame(g, s, [A, 0], level);
    for (const [slot, name] of s.felt) if (name === 'shoot') shots.push(slot);
  }
  assert.ok(shots.length >= 3, `only ${shots.length} shots were felt in ten seconds of holding A`);
  assert.ok(shots.every((slot) => slot === 0), 'a shot was felt by someone who did not fire it');
});
