/**
 * The thumb knob a player can choose in place of the d-pad: what it presses as a thumb takes hold of it,
 * pushes it, slides on past its rim, swings from side to side and turns. The d-pad's own tests, and how the
 * controls fit the screen, are in controls.test.ts.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  BTN, DEFAULT_PREFS, DPAD_SIZE, GAMES, KNOB_CAP, KNOB_REACH, cleanPrefs, hintFor, holdKnob, moveKnob,
  type DpadWays, type KnobHold,
} from './index.ts';

const { UP, DOWN, LEFT, RIGHT } = BTN;
const WAYS: DpadWays[] = ['four', 'eight', 'sides'];
const names = (m: number) => [m & UP && 'up', m & DOWN && 'down', m & LEFT && 'left', m & RIGHT && 'right'].filter(Boolean).join('+') || 'nothing';

/** How far the knob slides in a well of the middle size. The tests count in shares of this. */
const R = DPAD_SIZE.m * KNOB_REACH;
type Point = [number, number];
/**
 * A thumb comes down on the knob at the first of `points` and slides from each to the next, `step` pixels at
 * a time, as far apart as a phone reports a fast thumb. Gives every reading on the way that differs from the
 * one before, where the thumb had travelled to at each, and the hold at the end.
 */
function slide(ways: DpadWays, points: Point[], step = 1): { seen: number[]; at: number[]; hold: KnobHold } {
  let hold = holdKnob(...points[0]);
  const seen = [hold.mask];
  const at = [0];
  let gone = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const len = Math.hypot(bx - ax, by - ay);
    for (let d = step; d < len + step; d += step) {
      const t = Math.min(1, d / len);
      hold = moveKnob(hold, ways, ax + (bx - ax) * t, ay + (by - ay) * t, R);
      if (hold.mask !== seen[seen.length - 1]) {
        seen.push(hold.mask);
        at.push(gone + len * t);
      }
    }
    gone += len;
  }
  return { seen, at, hold };
}
const said = (seen: number[]) => seen.map(names).join(' > ');
/** `far` reaches of the knob from the middle, `deg` degrees round from right towards down. */
const out = (deg: number, far = 1): Point => [Math.cos((deg * Math.PI) / 180) * far * R, Math.sin((deg * Math.PI) / 180) * far * R];
/** A point `far` reaches on from `from`, the same way. */
const on = (from: Point, deg: number, far: number): Point => [from[0] + out(deg, far)[0], from[1] + out(deg, far)[1]];
const turned = (p: Point, quarters: number): Point => (quarters % 2 ? [-p[1], p[0]] : p).map((v) => (quarters % 4 > 1 ? -v : v)) as Point;

test('the knob is a choice beside the d-pad, and the d-pad is what a player starts with', () => {
  assert.equal(DEFAULT_PREFS.steer, 'cross');
  assert.equal(cleanPrefs({ steer: 'knob' }).steer, 'knob');
  assert.equal(cleanPrefs({ steer: 'stick' }).steer, 'cross');
  assert.equal(cleanPrefs({}).steer, 'cross');
  // It takes its size from the d-pad's setting.
  assert.deepEqual(cleanPrefs({ steer: 'knob', dpad: 'l' }), { ...DEFAULT_PREFS, steer: 'knob', dpad: 'l' });
});

test('the knob\'s cap slides until its edge meets the rim of its well', () => {
  assert.ok(KNOB_CAP > 0.4 && KNOB_CAP < 0.6);
  assert.ok(Math.abs(KNOB_CAP / 2 + KNOB_REACH - 0.5) < 1e-9);
});

test('knob: a thumb that comes down presses nothing, wherever it lands', () => {
  for (const ways of WAYS) for (const [x, y] of [[0, 0], [80, -30], [-200, 400]] as Point[]) {
    assert.equal(holdKnob(x, y).mask, 0);
    const still = moveKnob(holdKnob(x, y), ways, x, y, R);
    assert.deepEqual([still.mask, still.dx, still.dy], [0, 0, 0], ways);
  }
});

test('knob: it goes with the thumb as far as the rim and no further, and the hold comes along behind', () => {
  for (let deg = 0; deg < 360; deg += 7) for (const far of [0.1, 0.5, 0.99, 1.5, 4, 12]) {
    const [x, y] = out(deg, far);
    const hold = moveKnob(holdKnob(10, 20), 'eight', 10 + x, 20 + y, R);
    const pushed = Math.hypot(hold.dx, hold.dy);
    assert.ok(Math.abs(pushed - Math.min(far, 1) * R) < 1e-6, `${deg} degrees, ${far} out: pushed ${pushed}`);
    // The same way the thumb went, and the thumb is always where the hold and the push put it.
    assert.ok(Math.abs(hold.dx * y - hold.dy * x) < 1e-6 && hold.dx * x + hold.dy * y > 0);
    assert.ok(Math.abs(hold.x + hold.dx - (10 + x)) < 1e-6 && Math.abs(hold.y + hold.dy - (20 + y)) < 1e-6);
  }
  // No well to slide in (the page is not laid out yet): nothing.
  assert.equal(moveKnob(holdKnob(0, 0), 'four', 50, 0, 0).mask, 0);
});

test('knob: nothing is pressed while a thumb rests on it, and a push from there is the direction it goes', () => {
  for (const ways of WAYS) {
    for (let deg = 0; deg < 360; deg += 5) assert.equal(moveKnob(holdKnob(0, 0), ways, ...out(deg, 0.29), R).mask, 0, `${ways} at ${deg} degrees`);
    // A third of the way out. With `sides`, up and down wait until half way.
    const some = [0, 90, 180, 270].map((deg) => names(moveKnob(holdKnob(0, 0), ways, ...out(deg, 0.34), R).mask));
    assert.deepEqual(some, ['right', ways === 'sides' ? 'nothing' : 'down', 'left', ways === 'sides' ? 'nothing' : 'up'], ways);
    const half = [0, 90, 180, 270].map((deg) => names(moveKnob(holdKnob(0, 0), ways, ...out(deg, 0.52), R).mask));
    assert.deepEqual(half, ['right', 'down', 'left', 'up'], ways);
  }
});

test('knob: left and right take a thumb that pushes well off their line, as on the d-pad', () => {
  // The same cones as the d-pad: 44 degrees either way for one way at a time, 39 for the games steered left and right.
  for (const [ways, wide] of [['four', 44], ['sides', 39], ['eight', 29]] as [DpadWays, number][]) {
    for (let off = -wide; off <= wide; off++) for (const far of [0.4, 0.7, 1, 3]) {
      assert.equal(said(slide(ways, [[0, 0], out(180 + off, far)]).seen), 'nothing > left', `${ways}: ${off} degrees off left, ${far} out`);
      assert.equal(said(slide(ways, [[0, 0], out(off, far)]).seen), 'nothing > right', `${ways}: ${off} degrees off right, ${far} out`);
    }
  }
});

test('knob: turning back takes the same short slide however far the thumb has gone', () => {
  for (const ways of WAYS) for (const gone of [1, 2, 5, 12]) for (const step of [1, 6, 11]) {
    const { seen, at } = slide(ways, [[0, 0], out(180, gone), out(180, gone - 3)], step);
    const where = `${ways}, ${gone} reaches out, ${step} px at a time`;
    assert.equal(said(seen), 'nothing > left > nothing > right', where);
    // Back through the middle and a third of the way out again, give or take one report of the thumb.
    assert.ok(Math.abs(at[3] - gone * R - 1.3 * R) <= step, `${where}: right came after ${(at[3] - gone * R).toFixed(1)} px back`);
  }
});

test('knob, four and sides: a swing from one side to the other that is not square presses nothing else on the way', () => {
  // Brick Brigade would turn its tank for a moment, Neon Trails its dart for good, Turbo Lane would brake.
  for (const ways of ['four', 'sides'] as DpadWays[]) for (let tilt = -25; tilt <= 25; tilt += 5) for (const step of [1, 5, 9, 14]) {
    for (const flip of [0, 2]) {
      const start = turned(out(180, 1.5), flip);
      const { seen } = slide(ways, [[0, 0], start, on(start, flip * 90 + tilt, 3)], step);
      assert.equal(said(seen), flip ? 'nothing > right > nothing > left' : 'nothing > left > nothing > right', `${ways}: swing tilted ${tilt} degrees, ${step} px at a time`);
    }
  }
  // One way at a time also swings between up and down.
  for (let tilt = -25; tilt <= 25; tilt += 5) for (const step of [1, 9]) {
    const start = out(270, 1.5);
    assert.equal(said(slide('four', [[0, 0], start, on(start, 90 + tilt, 3)], step).seen), 'nothing > up > nothing > down', `tilted ${tilt} degrees`);
  }
});

test('knob, four and sides: after a swing the way out is read from where the thumb crossed, not from where it first came down', () => {
  // Back to the middle on a slant, then out again as far off the line as a first push may be. Read from the old
  // middle, which the thumb has left above or below it, the way out would be up or down.
  for (const [ways, wide] of [['four', 44], ['sides', 39]] as [DpadWays, number][]) for (const slant of [-20, 20]) for (const off of [-wide, -20, 0, 20, wide]) {
    const start = out(180, 2);
    const back = on(start, slant, 1.1);
    assert.equal(said(slide(ways, [[0, 0], start, back, on(back, off, 2)]).seen), 'nothing > left > nothing > right', `${ways}: back slanted ${slant} degrees, out ${off} degrees off the line`);
  }
});

test('knob, four and sides: a thumb swings in an arc about its joint, on a slant, and still only left and right are pressed', () => {
  // A thumb's tip goes round its joint, some nine reaches of the knob away, and rarely level across the screen.
  for (const [ways, wide] of [['four', 40], ['sides', 35]] as [DpadWays, number][]) {
    for (let slant = -wide; slant <= wide; slant += 5) for (const joint of [-12, -8, 8, 12]) for (const step of [1, 7]) {
      // The joint is to one side of the swing; the tip goes 1.6 reaches to either side of where it came down.
      const round = (1.6 / Math.abs(joint)) * (180 / Math.PI);
      const centre = out(slant + 90, joint);
      const tip = (deg: number): Point => on(centre, slant - 90 + (joint < 0 ? 180 : 0) + deg, Math.abs(joint));
      const ends = [tip(-round), tip(round), tip(-round), tip(round), tip(-round), tip(0)];
      const arcs = ends.flatMap((end, i) => {
        const from = i ? (i % 2 ? -round : round) : 0;
        const to = i === ends.length - 1 ? 0 : i % 2 ? round : -round;
        return Array.from({ length: 13 }, (_, k) => tip(from + ((to - from) * k) / 12));
      });
      const { seen } = slide(ways, [tip(0), ...arcs], step);
      const where = `${ways}: slanted ${slant} degrees, joint ${joint} reaches off, ${step} px at a time: ${said(seen)}`;
      assert.ok(seen.every((m) => (m & (UP | DOWN)) === 0), where);
      const turns = seen.filter(Boolean);
      // Five swings and the way back to where it came down, which passes the middle of the knob once more.
      assert.equal(turns.length, 6, where);
      assert.ok(turns.every((m, i) => m !== turns[i - 1]), where);
    }
  }
});

test('knob, four: a turn is pushed on purpose, round the rim or straight across', () => {
  // The thumb has gone left and its hold has come along: the knob's middle is one reach to its right.
  const start = out(180, 1.5);
  const mid: Point = [start[0] + R, 0];
  const round = (from: number, to: number): Point[] => Array.from({ length: Math.abs(to - from) / 5 + 1 }, (_, i) => on(mid, from + Math.sign(to - from) * 5 * i, 1));
  assert.equal(said(slide('four', [[0, 0], start, ...round(180, 90)]).seen), 'nothing > left > down');
  assert.equal(said(slide('four', [[0, 0], start, ...round(180, 0)]).seen), 'nothing > left > down > right');
  assert.equal(said(slide('four', [[0, 0], start, ...round(180, 360)]).seen), 'nothing > left > up > right');
  // Straight from the left of the rim to its bottom, and straight down from the left.
  assert.equal(said(slide('four', [[0, 0], start, on(mid, 90, 1)]).seen), 'nothing > left > down');
  assert.equal(said(slide('four', [[0, 0], start, on(start, 90, 2)]).seen), 'nothing > left > down');
  // From rest in the middle after a push, the other line is taken from half way out.
  const rest: Point[] = [[0, 0], out(180, 0.8), out(180, 0.1)];
  assert.equal(said(slide('four', [...rest, on(out(180, 0.1), 270, 0.45)]).seen), 'nothing > left > nothing');
  assert.equal(said(slide('four', [...rest, on(out(180, 0.1), 270, 0.55)]).seen), 'nothing > left > nothing > up');
});

test('knob, sides: up and down are pushed on purpose, alone or with left and right', () => {
  // Turbo Lane's brake, Lift Agent's duck: straight down from rest counts from half way.
  assert.equal(said(slide('sides', [[0, 0], out(90, 0.48)]).seen), 'nothing');
  assert.equal(said(slide('sides', [[0, 0], out(90, 1)]).seen), 'nothing > down');
  assert.equal(said(slide('sides', [[0, 0], out(270, 1)]).seen), 'nothing > up');
  for (let off = -29; off <= 29; off++) assert.equal(said(slide('sides', [[0, 0], out(90 + off, 1)]).seen), 'nothing > down', `${off} degrees off down`);
  // Into a corner on purpose gives two. Left or right comes first on the way out and keeps hold a little past
  // its edge, so the corner is a push that goes more up or down than across.
  assert.deepEqual([50, 130, 230, 310].map((deg) => names(slide('sides', [[0, 0], out(deg, 1)]).hold.mask)), ['down+right', 'down+left', 'up+left', 'up+right']);
  assert.deepEqual([40, 140, 220, 320].map((deg) => names(slide('sides', [[0, 0], out(deg, 1)]).hold.mask)), ['right', 'left', 'left', 'right']);
  // Round the rim from left to down, both on the way.
  const start = out(180, 1.5);
  const mid: Point = [start[0] + R, 0];
  const round = Array.from({ length: 19 }, (_, i) => on(mid, 180 - 5 * i, 1));
  assert.equal(said(slide('sides', [[0, 0], start, ...round]).seen), 'nothing > left > down+left > down');
  // And on round to the right: nothing is taken for a swing while down is held.
  const on_round = Array.from({ length: 37 }, (_, i) => on(mid, 180 - 5 * i, 1));
  assert.equal(said(slide('sides', [[0, 0], start, ...on_round]).seen), 'nothing > left > down+left > down > down+right > right');
});

test('knob, eight: round the rim gives each direction and each corner in turn', () => {
  const round = Array.from({ length: 73 }, (_, i) => out(5 * i));
  assert.equal(said(slide('eight', [[0, 0], ...round]).seen), 'nothing > right > down+right > down > down+left > left > up+left > up > up+right > right');
  // Rift Raiders aims eight ways: each corner pushed from rest is that corner.
  assert.deepEqual([45, 135, 225, 315].map((deg) => names(slide('eight', [[0, 0], out(deg, 0.6)]).hold.mask)), ['down+right', 'down+left', 'up+left', 'up+right']);
});

test('knob: a thumb resting on the edge between two readings keeps the one it holds', () => {
  for (const [ways, edge] of [['four', 45], ['eight', 30], ['eight', 60], ['sides', 40], ['sides', 60]] as [DpadWays, number][]) for (const from of [-12, 12]) {
    let hold = moveKnob(holdKnob(0, 0), ways, ...out(edge + from), R);
    const first = hold.mask;
    for (const wobble of [-5, 5, -3, 4, -5, 5, 0]) {
      hold = moveKnob(hold, ways, hold.x + out(edge + wobble)[0], hold.y + out(edge + wobble)[1], R);
      assert.equal(names(hold.mask), names(first), `${ways} at ${edge} degrees, coming from ${from}`);
    }
  }
});

test('the control hints name what the player moves with', () => {
  const lines = GAMES.flatMap((g) => g.howTo);
  assert.ok(lines.filter((l) => l.includes('D-PAD')).length >= 5);
  for (const line of lines) {
    assert.equal(hintFor(line, 'cross'), line);
    assert.ok(!/D-?PAD/i.test(hintFor(line, 'knob')), line);
  }
  assert.equal(hintFor('D-PAD run and aim (8 ways)', 'knob'), 'KNOB run and aim (8 ways)');
});
