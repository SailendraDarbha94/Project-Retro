/**
 * How big the match screen draws the game's picture, the d-pad and the A and B buttons on a touch screen,
 * for the screen it has and the sizes the player chose. Kept here, away from the page, so it can be tested.
 */
import type { Prefs } from './prefs.ts';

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
