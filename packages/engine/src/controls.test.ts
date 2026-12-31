import assert from 'node:assert/strict';
import { test } from 'node:test';

import { AB_SIZE, BTN, BUTTON_COLOR_NAMES, DEFAULT_PREFS, DPAD_SIZE, GAMES, TALK_CLEAR, TALK_FACE, cleanPrefs, fitTouch, readDpad, roundControls, talkColor, type DpadWays, type Prefs } from './index.ts';

const VIEW = { w: 256, h: 240 };
const SIZES: Prefs['dpad'][] = ['s', 'm', 'l'];
/** Screens in CSS pixels, upright: small Android, the small iPhones, the common ones, the biggest. */
const PHONES: [number, number][] = [[360, 640], [360, 800], [375, 667], [375, 812], [390, 844], [393, 852], [412, 915], [430, 932]];
const IPHONES = PHONES.filter(([w]) => w !== 360 && w !== 412);

/** What the page keeps around the controls: see index.html. */
const TOP_BAR = 36, TALK_BAR = 76, ROW_AIR = 24;
/** Sideways the talk button is a 56 px face with a line of words 8 px under it, 12 px above the d-pad's own space. */
const SIDE_TOP_BUTTONS = 42, SIDE_TALK = 56 + 8 + 12 + 12, SIDE_DPAD_AIR = 12 + 10;
/** The same iPhones less the bars the phone keeps for itself at the top and bottom, which is what the app gives the page. */
const INSIDE: [number, number][] = [[375, 647], [375, 734], [390, 763], [393, 759], [430, 839]];
/** Upright the talk button is a 60 px face with a line of words 8 px under it, and at its lowest 7 px are left under those. */
const TALK_WORDS = 8 + 12, TALK_UNDER = 7;
/** The old talk button was a bar 44 px high with 32 px under it. */
const OLD_TALK_MIDDLE = 32 + 22;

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

test('upright: the round talk button comes up between the other controls, keeps clear of each and stays on the screen', () => {
  for (const [w, h] of [...PHONES, ...INSIDE]) for (const dpad of SIZES) for (const pad of SIZES) {
    const f = fitTouch({ w, h, view: VIEW, dpad, pad, sides: false, talk: true });
    const where = `${w}x${h} d-pad ${dpad} buttons ${pad}`;
    assert.ok(Number.isInteger(f.lift) && f.lift >= 0 && f.lift <= 32, `${where}: lifted by ${f.lift}`);
    const under = h - TOP_BAR - f.ch;
    const c = roundControls({ w, h: under, dpad: f.dpad, ab: f.ab, lift: f.lift });
    assert.equal(c.talk.r * 2, TALK_FACE);
    assert.equal(c.talk.x, w / 2);
    // The words under the face end where the lift says, and never lower than the space kept at the bottom edge.
    assert.equal(under - (c.talk.y + c.talk.r + TALK_WORDS), TALK_UNDER + f.lift, where);
    // The other controls are where the page puts them: side by side in the row above the talk bar, inside the screen.
    assert.ok(c.disc.x - c.disc.r >= 0 && c.a.x + c.a.r <= w && c.disc.x + c.disc.r <= c.b.x - c.b.r, `${where}: the d-pad and the buttons do not stand side by side`);
    assert.ok(c.disc.y + c.disc.r <= under - TALK_BAR && c.b.y + c.b.r <= under - TALK_BAR && c.a.y < c.b.y, `${where}: a control reaches into the talk bar`);
    // A and B have a shadow of 5 px under them.
    const gap = (o: { x: number; y: number; r: number }, shadow = 0) => Math.hypot(c.talk.x - o.x, c.talk.y - o.y) - c.talk.r - o.r - shadow;
    const least = Math.min(gap(c.disc), gap(c.a, 5), gap(c.b, 5));
    // Lifted, it keeps its distance. With no room to lift it stays at its lowest, and no nearer than the old bar came (7 px).
    assert.ok(least >= (f.lift ? TALK_CLEAR : 7), `${where}: the talk button, lifted by ${f.lift}, is ${least.toFixed(1)} px from the nearest control`);
    // One step higher would be too near, unless it is as high as it goes.
    if (f.lift < 32) {
      const up = roundControls({ w, h: under, dpad: f.dpad, ab: f.ab, lift: f.lift + 1 }).talk;
      const near = Math.min(...[[c.disc, 0], [c.a, 5], [c.b, 5]].map(([o, shadow]) => Math.hypot(up.x - (o as typeof c.disc).x, up.y - (o as typeof c.disc).y) - up.r - (o as typeof c.disc).r - (shadow as number)));
      assert.ok(near < TALK_CLEAR, `${where}: the talk button could stand higher than ${f.lift}`);
    }
  }
});

test('upright: the talk button stands higher than the old bar on every phone, by half its own height on all but the smallest', () => {
  for (const [w, h] of [...PHONES, ...INSIDE]) {
    const f = fitTouch({ w, h, view: VIEW, dpad: 'm', pad: 'm', sides: false, talk: true });
    const under = h - TOP_BAR - f.ch;
    const middle = under - roundControls({ w, h: under, dpad: f.dpad, ab: f.ab, lift: f.lift }).talk.y;
    assert.ok(middle >= OLD_TALK_MIDDLE + 10, `${w}x${h}: its middle is ${middle} px above the bottom edge, the old bar's was ${OLD_TALK_MIDDLE}`);
    if (h >= 700) assert.equal(middle, OLD_TALK_MIDDLE + 35, `${w}x${h}`);
  }
  // Sideways and without a talk button there is nothing to lift.
  assert.equal(fitTouch({ w: 844, h: 390, view: VIEW, dpad: 'm', pad: 'm', sides: true, talk: true }).lift, 0);
  assert.equal(fitTouch({ w: 390, h: 844, view: VIEW, dpad: 'm', pad: 'm', sides: false, talk: false }).lift, 0);
});

test('the talk button has a colour that is neither A\'s nor B\'s nor red, whatever the player chose for those', () => {
  assert.equal(talkColor(DEFAULT_PREFS), 'green');
  for (const btnA of BUTTON_COLOR_NAMES) for (const btnB of BUTTON_COLOR_NAMES) {
    const c = talkColor({ btnA, btnB });
    assert.ok(BUTTON_COLOR_NAMES.includes(c), `${btnA} and ${btnB} gave ${c}`);
    assert.ok(c !== btnA && c !== btnB && c !== 'red', `A ${btnA}, B ${btnB}, talk ${c}`);
  }
  assert.equal(talkColor({ btnA: 'green', btnB: 'gold' }), 'blue');
  assert.equal(talkColor({ btnA: 'blue', btnB: 'green' }), 'purple');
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
