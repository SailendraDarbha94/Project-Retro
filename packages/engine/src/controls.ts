/**
 * How big the match screen draws the game's picture, the d-pad and the A and B buttons on a touch screen,
 * for the screen it has and the sizes the player chose, and which directions a thumb on the d-pad presses.
 * Kept here, away from the page, so it can be tested.
 */
import { BTN } from './core.ts';
import type { Prefs } from './prefs.ts';
import type { DpadWays } from './types.ts';

/** Width of the d-pad's disc for each choice of "D-pad size", in CSS pixels. */
export const DPAD_SIZE = { s: 144, m: 168, l: 192 } as const;
/** Width of the block that holds A and B for each choice of "A and B size". One button is 48% of it across. */
export const AB_SIZE = { s: 128, m: 152, l: 182 } as const;

/** Height of the bar above the picture on an upright screen. */
const TOP_BAR = 36;
/** The bar kept for the talk button under the other controls, on an upright screen. */
const TALK_BAR = 76;
/** Width of the talk button's round face on an upright screen. */
export const TALK_FACE = 60;
/** Upright: how far the middle of that face is above the bottom edge at its lowest, with the words and the space under it. */
const TALK_REST = 57;
/** Upright: the talk button stands up to this much higher than its lowest place, as far as the other controls leave room. */
const TALK_LIFT = 32;
/** It never comes nearer than this to the d-pad's disc, or to A or B with the shadow under them. */
export const TALK_CLEAR = 20;
const AB_SHADOW = 5;
/** One of A and B is this much of their block's width across. */
const AB_BUTTON = 0.48;
/** The block that holds A and B is this much of its width high. */
const AB_HEIGHT = 0.72;
/** Upright: the controls never get less than this share of the screen's height. */
const CONTROLS_SHARE = 0.34;
/** Upright: space kept above and below the controls together, and left, right and between them together. */
const ROW_AIR = 24;
const ACROSS_AIR = 32;
/** Sideways: space kept between a control and the edges of the bar it sits in, both sides together. */
const SIDE_AIR = 12;
/**
 * Sideways: the bar each side of the picture is kept at least wide enough for controls of this size, even
 * when that costs some picture on a small phone. A bigger d-pad setting asks for a little more.
 */
const SIDE_KEEP = { s: 132, m: 140, l: 150 } as const;

export interface TouchFit {
  /** The picture, in CSS pixels. */
  cw: number;
  ch: number;
  /** Sideways: width of the bar each side of the picture. */
  side: number;
  /** Width of the d-pad's disc. */
  dpad: number;
  /** Width of the block that holds A and B. */
  ab: number;
  /** Upright: how far above its lowest place the talk button stands. */
  lift: number;
}

/**
 * Upright, where the round controls stand under the picture and how big they are: middle and radius, in CSS
 * pixels from the top left corner of the part of the screen under the picture, which is `w` wide and `h`
 * high. The d-pad is on the left here; left-handed is the mirror image, with the same distances between them.
 * `talk` is the talk button's face `lift` above its lowest place.
 */
export function roundControls(o: { w: number; h: number; dpad: number; ab: number; lift: number }): Record<'disc' | 'a' | 'b' | 'talk', { x: number; y: number; r: number }> {
  // D-pad and buttons share the width in proportion to their sizes, and stand in the middle of the row above the talk bar.
  const mid = (o.h - TALK_BAR) / 2;
  const colD = o.dpad + o.ab > 0 ? (o.w * o.dpad) / (o.dpad + o.ab) : o.w / 2;
  const left = colD + (o.w - colD - o.ab) / 2;
  const r = (o.ab * AB_BUTTON) / 2;
  const half = (o.ab * AB_HEIGHT) / 2;
  return {
    disc: { x: colD / 2, y: mid, r: o.dpad / 2 },
    // B is in the lower corner of its block on the d-pad's side, A in the upper corner on the far side.
    b: { x: left + r, y: mid + half - r, r },
    a: { x: left + o.ab - r, y: mid - half + r, r },
    talk: { x: o.w / 2, y: o.h - TALK_REST - o.lift, r: TALK_FACE / 2 },
  };
}

/**
 * Fit the picture and the controls on a touch screen `w` by `h`. Upright, the controls sit below the
 * picture, d-pad and buttons side by side, with the talk button under them when there is one. That button
 * is round like the others, so it comes up from the bottom edge into the gap they leave between them, as far
 * as it stays clear of each. On its side (`sides`), the picture stands in the middle at full height with the
 * d-pad in the bar on one side and the buttons in the bar on the other. A control that does not fit at the
 * size asked for is drawn as big as fits.
 */
export function fitTouch(o: { w: number; h: number; view: { w: number; h: number }; dpad: Prefs['dpad']; pad: Prefs['pad']; sides: boolean; talk: boolean }): TouchFit {
  const wantD = DPAD_SIZE[o.dpad];
  const wantB = AB_SIZE[o.pad];
  let availW = o.w;
  let availH = o.h - (o.sides ? 0 : TOP_BAR);
  if (o.sides) availW -= 2 * (Math.min(Math.max(wantD, wantB), SIDE_KEEP[o.dpad]) + SIDE_AIR);
  else availH -= Math.max(Math.max(wantD, Math.round(wantB * AB_HEIGHT)) + ROW_AIR + (o.talk ? TALK_BAR : 0), Math.round(o.h * CONTROLS_SHARE));
  const scale = Math.max(0.5, Math.min(availW / o.view.w, availH / o.view.h));
  const cw = Math.floor(o.view.w * scale);
  const ch = Math.floor(o.view.h * scale);
  const side = Math.floor((o.w - cw) / 2);
  let dpad: number = wantD;
  let ab: number = wantB;
  let lift = 0;
  if (o.sides) {
    dpad = Math.min(wantD, side - SIDE_AIR);
    ab = Math.min(wantB, side - SIDE_AIR);
  } else {
    // Side by side: when both do not fit across, both give way in proportion.
    const room = o.w - ACROSS_AIR;
    if (dpad + ab > room) {
      const k = room / (dpad + ab);
      dpad = Math.floor(dpad * k);
      ab = Math.floor(ab * k);
    }
    // And the taller of the two fits the height that is left under the picture.
    const rowH = o.h - TOP_BAR - ch - (o.talk ? TALK_BAR : 0) - ROW_AIR;
    dpad = Math.min(dpad, rowH);
    ab = Math.min(ab, Math.floor(rowH / AB_HEIGHT));
    if (o.talk) {
      // How high the talk button's face can stand and still keep clear of the disc, of A and of B.
      const c = roundControls({ w: o.w, h: o.h - TOP_BAR - ch, dpad: Math.max(0, dpad), ab: Math.max(0, ab), lift: 0 });
      let top = 0;
      for (const [other, shadow] of [[c.disc, 0], [c.a, AB_SHADOW], [c.b, AB_SHADOW]] as const) {
        const apart = other.r + shadow + c.talk.r + TALK_CLEAR;
        const across = Math.abs(c.talk.x - other.x);
        if (across < apart) top = Math.max(top, other.y + Math.sqrt(apart * apart - across * across));
      }
      lift = Math.max(0, Math.min(TALK_LIFT, Math.floor(c.talk.y - top)));
    }
  }
  return { cw, ch, side, dpad: Math.max(0, dpad), ab: Math.max(0, ab), lift };
}

/** Nothing is pressed within this share of the disc's width from its middle. */
const DPAD_DEAD = 0.12;
/**
 * Where one direction ends and two together begin, in degrees up from the line through left and right: below
 * the first number the thumb presses left or right alone, above the second up or down alone, between them
 * both. Halfway along, an arm of the cross drawn on the disc is about 30 degrees wide to either side of its
 * own line, so with `eight` a thumb on an arm presses that arm alone and one between two arms presses both.
 * `four` has nothing between. `sides` gives left and right the most room.
 */
const DPAD_CONES: Record<DpadWays, readonly [number, number]> = { four: [45, 45], eight: [30, 60], sides: [40, 60] };
/**
 * What is held keeps hold this many degrees past its edge, so a thumb resting on an edge does not flick
 * between two readings. A game that turns on a fresh press would take every flick for a new one.
 */
const DPAD_STICK = 6;
/**
 * `sides`: up and down count only from this share of the disc's width above or below its middle, which is
 * where their arms of the cross begin. A thumb sliding between left and right a little under the middle
 * passes under the down arm without pressing it.
 */
const DPAD_ARM = 0.15;

/**
 * The directions pressed `dx` and `dy` from a middle (right and down are positive), as bits of `BTN`. Nothing
 * is pressed within `dead` of the middle, and with `sides` up and down count only from `arm` above or below
 * it. `held` is what was pressed a moment ago.
 */
function readPush(ways: DpadWays, dx: number, dy: number, dead: number, arm: number, held: number): number {
  if (!(dead > 0) || !(dx * dx + dy * dy > dead * dead)) return 0;
  const h = dx < 0 ? BTN.LEFT : BTN.RIGHT;
  const v = dy < 0 ? BTN.UP : BTN.DOWN;
  const hadH = (held & h) !== 0;
  const hadV = (held & v) !== 0;
  const [a, b] = DPAD_CONES[ways];
  const up = (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI;
  let m: number;
  if (hadH && !hadV && up < a + DPAD_STICK) m = h;
  else if (hadV && !hadH && up > b - DPAD_STICK) m = v;
  else if (hadH && hadV && a < b && up >= a - DPAD_STICK && up <= b + DPAD_STICK) m = h | v;
  else m = up > b ? v : up < a || a === b ? h : h | v;
  // Up or down that is not held yet has to be asked for from its own arm.
  if (ways === 'sides' && !hadV && Math.abs(dy) < arm) m &= ~v;
  return m;
}

/**
 * The directions a thumb presses on the d-pad, as bits of `BTN`. `dx` and `dy` are where the thumb is from
 * the middle of the disc (right and down are positive), `size` is the disc's width, and `held` is what the
 * same thumb pressed a moment ago (nothing, for a thumb that has just come down).
 */
export function readDpad(ways: DpadWays, dx: number, dy: number, size: number, held = 0): number {
  return readPush(ways, dx, dy, size * DPAD_DEAD, size * DPAD_ARM, held);
}

// ---------------------------------------------------------------- the thumb knob

/** The knob's cap is this share of its well's width across. The well is drawn where the d-pad's disc would be, at its size. */
export const KNOB_CAP = 0.5;
/** How far the cap slides from the middle, as a share of the well's width: until its edge meets the well's rim. */
export const KNOB_REACH = (1 - KNOB_CAP) / 2;
/** Nothing is pressed until the knob is pushed this share of its reach, so a thumb can rest on it. */
const KNOB_DEAD = 0.3;
/**
 * What a thumb has to mean, as a share of the knob's reach. `sides`: up and down count only with the knob
 * pushed this far up or down. `four`: so does a change from left and right to up and down, or back. A thumb
 * swinging from one side to the other passes the middle a little high or low without pressing anything else.
 */
const KNOB_ARM = 0.5;

const ACROSS = BTN.LEFT | BTN.RIGHT;

/** A thumb's hold on the knob. */
export interface KnobHold {
  /** Where the hold is. The knob is pushed by as much as the thumb is from here. */
  x: number;
  y: number;
  /** How far the knob is pushed from its middle (right and down are positive), never further than its reach. */
  dx: number;
  dy: number;
  /** What the knob presses, as bits of `BTN`. */
  mask: number;
  /** The direction last pressed alone, while the knob still keeps to its line (see `moveKnob`). */
  line: number;
}

/**
 * A thumb comes down at `x`, `y` and takes hold of the knob there. That pushes nothing: unlike the d-pad,
 * where the thumb lands says nothing about which way it wants to go.
 */
export function holdKnob(x: number, y: number): KnobHold {
  return { x, y, dx: 0, dy: 0, mask: 0, line: 0 };
}

/**
 * The thumb holding the knob has moved to `x`, `y`. The knob goes with it, as far as `reach`, and presses
 * the directions it is pushed in. Which way counts as which is read by the rule a thumb on the d-pad is read
 * by, so every game gets the presses it asked for with `ways`. What a knob on glass needs besides, since a
 * thumb cannot feel where its middle is:
 *
 * - A thumb that slides on past the knob's reach drags its hold along behind it. Turning back counts from
 *   where the thumb is now, however far it has wandered.
 * - `four` and `sides`: a thumb swinging from one side to the other rarely goes back along the line it came
 *   by. So when the knob passes back through the middle of the line it was pushed along, the hold moves to
 *   the thumb: the way out is read from there, not from a middle the thumb has left to one side. On the way
 *   in, a game that goes one way at a time (`four`) takes a change of line only from a knob pushed well
 *   along the new one, as `sides` always does for up and down.
 */
export function moveKnob(hold: KnobHold, ways: DpadWays, x: number, y: number, reach: number): KnobHold {
  if (!(reach > 0)) return holdKnob(x, y);
  let { line, mask: held } = hold;
  let dx = x - hold.x;
  let dy = y - hold.y;
  if (line) {
    // Back through the middle of its line: the hold moves to where the thumb crossed it.
    const flat = (line & ACROSS) !== 0;
    const was = flat ? hold.dx : hold.dy;
    const now = flat ? dx : dy;
    if (now !== 0 && now < 0 !== ((line & (BTN.LEFT | BTN.UP)) !== 0)) {
      // What is left of this move after the crossing is the start of the way out.
      const rest = was === now ? 1 : Math.abs(now) / Math.abs(was - now);
      dx = (dx - hold.dx) * rest;
      dy = (dy - hold.dy) * rest;
      line = 0;
      held = 0;
    }
  }
  const far = Math.hypot(dx, dy);
  if (far > reach) {
    dx *= reach / far;
    dy *= reach / far;
  }
  const dead = reach * KNOB_DEAD;
  const arm = reach * KNOB_ARM;
  let mask = readPush(ways, dx, dy, dead, arm, held);
  if (ways === 'four') {
    if (mask && line && ((mask & ACROSS) !== 0) !== ((line & ACROSS) !== 0) && Math.abs(mask & ACROSS ? dx : dy) < arm) {
      // Not far enough along the new line: the knob keeps to the one it was on.
      const along = line & ACROSS ? dx : dy;
      mask = Math.abs(along) > dead ? (line & ACROSS ? (along < 0 ? BTN.LEFT : BTN.RIGHT) : along < 0 ? BTN.UP : BTN.DOWN) : 0;
    }
    if (mask) line = mask;
  } else if (ways === 'sides') {
    // Left and right are this kind of game's line. Up and down are things done now and then, from anywhere.
    if (mask) line = mask & ~ACROSS ? 0 : mask;
  } else line = 0;
  return { x: x - dx, y: y - dy, dx, dy, mask, line };
}
