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
/** The talk button with the space kept under it, on an upright screen. */
const TALK_BAR = 76;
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
}

/**
 * Fit the picture and the controls on a touch screen `w` by `h`. Upright, the controls sit below the
 * picture, d-pad and buttons side by side, with the talk button under them when there is one. On its side
 * (`sides`), the picture stands in the middle at full height with the d-pad in the bar on one side and the
 * buttons in the bar on the other. A control that does not fit at the size asked for is drawn as big as fits.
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
  }
  return { cw, ch, side, dpad: Math.max(0, dpad), ab: Math.max(0, ab) };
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
 * The directions a thumb presses on the d-pad, as bits of `BTN`. `dx` and `dy` are where the thumb is from
 * the middle of the disc (right and down are positive), `size` is the disc's width, and `held` is what the
 * same thumb pressed a moment ago (nothing, for a thumb that has just come down).
 */
export function readDpad(ways: DpadWays, dx: number, dy: number, size: number, held = 0): number {
  const dead = size * DPAD_DEAD;
  if (!(size > 0) || !(dx * dx + dy * dy > dead * dead)) return 0;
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
  if (ways === 'sides' && !hadV && Math.abs(dy) < size * DPAD_ARM) m &= ~v;
  return m;
}
