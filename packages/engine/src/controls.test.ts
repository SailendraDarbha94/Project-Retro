import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AB_SIZE, BTN, DEFAULT_PREFS, DPAD_SIZE, GAMES, cleanPrefs, fitTouch, readDpad, type DpadWays, type Prefs } from './index.ts';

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

// ---------------------------------------------------------------- which directions a thumb presses

const { UP, DOWN, LEFT, RIGHT } = BTN;
const WAYS: DpadWays[] = ['four', 'eight', 'sides'];
/** The d-pad at its middle size. The cross drawn on it has arms 30% of this wide, from 15% to 38% out from the middle. */
const D = DPAD_SIZE.m;
/** A thumb `deg` degrees round from the right arm towards the down arm, `out` of the disc's width from the middle. */
const at = (deg: number, out = 0.3): [number, number] => [Math.cos((deg * Math.PI) / 180) * out * D, Math.sin((deg * Math.PI) / 180) * out * D];
const read = (ways: DpadWays, deg: number, out = 0.3, held = 0) => readDpad(ways, ...at(deg, out), D, held);
const names = (m: number) => [m & UP && 'up', m & DOWN && 'down', m & LEFT && 'left', m & RIGHT && 'right'].filter(Boolean).join('+') || 'nothing';
/** The four arms: the direction each stands for, and a point `along` it and `across` it, in shares of the width. */
const ARMS: [number, (along: number, across: number) => [number, number]][] = [
  [RIGHT, (l, c) => [l * D, c * D]], [LEFT, (l, c) => [-l * D, c * D]], [DOWN, (l, c) => [c * D, l * D]], [UP, (l, c) => [c * D, -l * D]],
];

test('every game says how a thumb on its d-pad is read', () => {
  const said = Object.fromEntries(GAMES.map((g) => [g.id, g.ways]));
  assert.deepEqual(said, {
    // One way at a time.
    tanks: 'four', neon: 'four',
    // Diagonals that are meant: a corner taken early, a ship that flies anywhere, eight ways to aim.
    boom: 'eight', swarm: 'eight', rift: 'eight',
    // Left and right, with up and down for now and then: a lob, a duck or a lift, a dive, a jump, the brake.
    island: 'sides', lift: 'sides', bounce: 'sides', bigtop: 'sides', racer: 'sides',
  });
});

test('nothing is pressed in the middle of the d-pad, and a direction is from there out', () => {
  for (const ways of WAYS) {
    for (let deg = 0; deg < 360; deg += 5) assert.equal(read(ways, deg, 0.11), 0, `${ways} at ${deg} degrees`);
    // Just outside it. With `sides`, up and down wait for their arms of the cross, a little further out.
    assert.deepEqual([0, 90, 180, 270].map((deg) => names(read(ways, deg, 0.14))), ['right', ways === 'sides' ? 'nothing' : 'down', 'left', ways === 'sides' ? 'nothing' : 'up'], ways);
    assert.deepEqual([0, 90, 180, 270].map((deg) => names(read(ways, deg, 0.16))), ['right', 'down', 'left', 'up'], ways);
    assert.equal(readDpad(ways, 30, 0, 0), 0);
  }
});

test('a thumb on the outer half of an arm of the cross presses that arm alone, however the game reads the d-pad', () => {
  for (const ways of WAYS) for (const [dir, point] of ARMS) {
    for (let along = 0.27; along <= 0.5; along += 0.01) for (let across = -0.15; across <= 0.15; across += 0.01) {
      assert.equal(readDpad(ways, ...point(along, across), D), dir, `${ways}: ${along.toFixed(2)} along the ${names(dir)} arm and ${across.toFixed(2)} across it pressed ${names(readDpad(ways, ...point(along, across), D))}`);
    }
  }
});

test('four: the nearest direction and never two, wherever the thumb is', () => {
  for (const out of [0.13, 0.2, 0.3, 0.45, 0.8]) for (let deg = 0; deg < 360; deg++) {
    if (deg % 90 === 45) continue;
    const want = [RIGHT, DOWN, LEFT, UP][Math.round(deg / 90) % 4];
    assert.equal(read('four', deg, out), want, `${deg} degrees, ${out} out`);
  }
});

test('four: a thumb that comes down low or high on the left or right arm still drives left or right', () => {
  // Brick Brigade puts up and down before left and right, so with two directions the tank would turn up or down.
  for (const off of [-40, -25, 0, 25, 40]) {
    assert.equal(names(read('four', 180 + off)), 'left');
    assert.equal(names(read('four', off)), 'right');
  }
});

test('eight: on an arm one direction, between two arms both', () => {
  const round = (deg: number) => names(read('eight', deg, 0.33));
  assert.deepEqual([-29, 0, 29].map(round), ['right', 'right', 'right']);
  assert.deepEqual([31, 45, 59].map(round), ['down+right', 'down+right', 'down+right']);
  assert.deepEqual([61, 90, 119].map(round), ['down', 'down', 'down']);
  assert.deepEqual([121, 135, 149].map(round), ['down+left', 'down+left', 'down+left']);
  assert.deepEqual([151, 180, 209].map(round), ['left', 'left', 'left']);
  assert.deepEqual([211, 225, 239].map(round), ['up+left', 'up+left', 'up+left']);
  assert.deepEqual([241, 270, 299].map(round), ['up', 'up', 'up']);
  assert.deepEqual([301, 315, 329].map(round), ['up+right', 'up+right', 'up+right']);
});

test('sides: left and right take a thumb far off their line, so the racing game does not brake for it', () => {
  for (const out of [0.2, 0.3, 0.45]) for (let off = -39; off <= 39; off++) {
    assert.equal(names(read('sides', 180 + off, out)), 'left', `${off} degrees off the left arm, ${out} out`);
    assert.equal(names(read('sides', off, out)), 'right', `${off} degrees off the right arm, ${out} out`);
  }
});

test('sides: a thumb sliding between left and right under the middle never presses down, nor up above it', () => {
  // As far off the line as the arm of the cross is wide.
  for (const dy of [-0.14, -0.08, 0.08, 0.14]) {
    let held = 0;
    for (let x = -0.45; x <= 0.45; x += 0.005) {
      held = readDpad('sides', x * D, dy * D, D, held);
      assert.equal(held & (UP | DOWN), 0, `at ${x.toFixed(3)} across and ${dy} down the thumb pressed ${names(held)}`);
    }
    assert.equal(names(held), 'right');
  }
});

test('sides: up and down are pressed from their own arms, and a corner pressed on purpose gives two', () => {
  for (let off = -29; off <= 29; off++) for (const out of [0.2, 0.3, 0.45]) {
    assert.equal(names(read('sides', 90 + off, out)), 'down', `${off} degrees off the down arm, ${out} out`);
    assert.equal(names(read('sides', 270 + off, out)), 'up', `${off} degrees off the up arm, ${out} out`);
  }
  assert.deepEqual([45, 135, 225, 315].map((deg) => names(read('sides', deg, 0.35))), ['down+right', 'down+left', 'up+left', 'up+right']);
  // What is held stays held on the way back to the middle.
  assert.equal(names(readDpad('sides', 0, 0.13 * D, D, DOWN)), 'down');
});

test('a thumb resting on the edge between two readings keeps the one it holds', () => {
  const edges: [DpadWays, number][] = [['four', 45], ['eight', 30], ['eight', 60], ['sides', 40], ['sides', 60]];
  for (const [ways, edge] of edges) for (const from of [-12, 12]) {
    // Come to rest from one side, then wobble five degrees to either side of the edge.
    const first = read(ways, edge + from, 0.33);
    let held = first;
    for (const wobble of [-5, 5, -3, 4, -5, 5, 0]) {
      held = read(ways, edge + wobble, 0.33, held);
      assert.equal(names(held), names(first), `${ways} at ${edge} degrees, coming from ${from}`);
    }
    // Clearly past the edge it lets go.
    assert.notEqual(read(ways, edge - from, 0.33, held), first, `${ways} at ${edge} degrees, coming from ${from}`);
  }
  // Neon Trails turns on every fresh press: four changes of mind on an edge would be four turns.
  let held = read('four', 180 + 44);
  let fresh = 0;
  for (const deg of [46, 44, 47, 43, 48]) {
    const now = read('four', 180 + deg, 0.3, held);
    if (now & ~held) fresh++;
    held = now;
  }
  assert.equal(fresh, 0);
  // Without anything held, the same thumb reads plainly: this is what a new touch gets.
  assert.deepEqual([44, 46].map((deg) => names(read('four', 180 + deg))), ['left', 'up']);
});

test('across the middle nothing sticks: the other side is a new direction at once', () => {
  for (const ways of WAYS) {
    assert.equal(names(read(ways, 0, 0.2, LEFT)), 'right', ways);
    assert.equal(names(read(ways, 270, 0.3, DOWN)), 'up', ways);
  }
});
