import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AB_SIZE, DEFAULT_PREFS, DPAD_SIZE, cleanPrefs, fitTouch, type Prefs } from './index.ts';

const VIEW = { w: 256, h: 240 };
const SIZES: Prefs['dpad'][] = ['s', 'm', 'l'];
/** Screens in CSS pixels, upright: small Android, the small iPhones, the common ones, the biggest. */
const PHONES: [number, number][] = [[360, 640], [360, 800], [375, 667], [375, 812], [390, 844], [393, 852], [412, 915], [430, 932]];
const IPHONES = PHONES.filter(([w]) => w !== 360 && w !== 412);

/** What the page keeps around the controls: see index.html. */
const TOP_BAR = 36, TALK_BAR = 76, ROW_AIR = 24;
const SIDE_TOP_BUTTONS = 42, SIDE_TALK = 44 + 16, SIDE_DPAD_AIR = 12 + 10;

test('the d-pad starts bigger than the block of A and B, and each step of its setting is bigger again', () => {
  assert.equal(DEFAULT_PREFS.dpad, 'm');
  assert.ok(DPAD_SIZE.m > AB_SIZE.m);
  assert.ok(DPAD_SIZE.s < DPAD_SIZE.m && DPAD_SIZE.m < DPAD_SIZE.l);
  assert.equal(cleanPrefs({ dpad: 'l' }).dpad, 'l');
  assert.equal(cleanPrefs({ dpad: 'huge' }).dpad, 'm');
  // The two sizes are set apart.
  assert.equal(cleanPrefs({ dpad: 'l', pad: 's' }).pad, 's');
});

test('upright: d-pad and buttons fit side by side and above the talk button on every phone', () => {
  for (const [w, h] of PHONES) for (const dpad of SIZES) for (const pad of SIZES) for (const talk of [true, false]) {
    const f = fitTouch({ w, h, view: VIEW, dpad, pad, sides: false, talk });
    const where = `${w}x${h} d-pad ${dpad} buttons ${pad}`;
    assert.ok(f.cw <= w, `${where}: the picture is wider than the screen`);
    assert.ok(f.dpad + f.ab <= w - 32, `${where}: ${f.dpad} + ${f.ab} do not fit across`);
    const under = h - TOP_BAR - f.ch - (talk ? TALK_BAR : 0);
    assert.ok(Math.max(f.dpad, f.ab * 0.72) + ROW_AIR <= under + 1, `${where}: the controls are taller than the ${under} px under the picture`);
    assert.ok(f.dpad >= 120 && f.ab >= 110, `${where}: a control shrank to ${f.dpad} / ${f.ab}`);
  }
});

test('upright: the bigger d-pad costs an iPhone no picture, at the size it starts with', () => {
  for (const [w, h] of IPHONES) {
    const f = fitTouch({ w, h, view: VIEW, dpad: 'm', pad: 'm', sides: false, talk: true });
    assert.equal(f.cw, w, `${w}x${h}`);
    assert.equal(f.dpad, DPAD_SIZE.m, `${w}x${h}`);
    assert.equal(f.ab, AB_SIZE.m, `${w}x${h}`);
  }
});

test('sideways: each control fits the bar beside the picture, under the talk button', () => {
  for (const [h, w] of PHONES) for (const dpad of SIZES) for (const pad of SIZES) {
    const f = fitTouch({ w, h, view: VIEW, dpad, pad, sides: true, talk: true });
    const where = `${w}x${h} d-pad ${dpad} buttons ${pad}`;
    assert.ok(f.cw + 2 * f.side <= w && f.ch <= h, `${where}: the picture and its bars do not fit`);
    assert.ok(f.dpad <= f.side - 12 && f.ab <= f.side - 12, `${where}: a control is wider than its bar of ${f.side}`);
    assert.ok(SIDE_TOP_BUTTONS + SIDE_TALK + SIDE_DPAD_AIR + f.dpad <= h, `${where}: the d-pad and talk button are taller than the screen`);
    assert.ok(f.dpad >= 128 && f.ab >= 120, `${where}: a control shrank to ${f.dpad} / ${f.ab}`);
  }
});

test('a bigger setting never gives a smaller d-pad, and never a bigger picture', () => {
  for (const [pw, ph] of PHONES) for (const sides of [false, true]) {
    const [w, h] = sides ? [ph, pw] : [pw, ph];
    const [s, m, l] = SIZES.map((dpad) => fitTouch({ w, h, view: VIEW, dpad, pad: 'm', sides, talk: true }));
    const where = `${w}x${h}`;
    assert.ok(s.dpad <= m.dpad && m.dpad <= l.dpad, `${where}: ${s.dpad}, ${m.dpad}, ${l.dpad}`);
    assert.ok(s.cw >= m.cw && m.cw >= l.cw, `${where}: pictures ${s.cw}, ${m.cw}, ${l.cw}`);
  }
});

test('sideways on a small iPhone the setting still changes the d-pad, and the starting size keeps nine tenths of the picture', () => {
  const [s, m, l] = SIZES.map((dpad) => fitTouch({ w: 667, h: 375, view: VIEW, dpad, pad: 'm', sides: true, talk: true }));
  assert.deepEqual([s.dpad, m.dpad, l.dpad], [132, 140, 150]);
  assert.ok((m.cw * m.ch) / (s.cw * s.ch) > 0.9, `picture ${m.cw}x${m.ch} against ${s.cw}x${s.ch}`);
});
