/** How one player likes the play screen. Kept by the phone app and handed to the page that runs the games. */
export interface Prefs {
  /** `pixel` is the house style; `smooth` rounds off the menus and the sprites. */
  look: 'pixel' | 'smooth';
  /** Volume of a game's effects: its beeps and bangs, and engines and other sounds that last. 0 to 1. */
  sound: number;
  /** Volume of a game's tunes, 0 to 1. Set apart so the music can go down and the effects stay. */
  music: number;
  /** Volume of other players' voices, 0 to 1. */
  voice: number;
  /** Walkie-talkie on at all. Off hides the talk button and plays nothing. */
  voiceOn: boolean;
  /** Cleared by the speaker button in a room: voices are silent but the talk button stays. */
  hear: boolean;
  /** Hold the talk button while speaking, or tap once to start and again to stop. */
  talk: 'hold' | 'tap';
  haptics: 'off' | 'buttons' | 'full';
  /**
   * What a thumb moves with on a touch screen: the d-pad with its cross, or a round knob that stands in the
   * same place and slides whichever way the thumb pushes it.
   */
  steer: 'cross' | 'knob';
  /** Size of the on-screen d-pad, or of the knob. */
  dpad: 's' | 'm' | 'l';
  /** Size of the on-screen A and B buttons. */
  pad: 's' | 'm' | 'l';
  /** Swap sides: A and B on the left, d-pad on the right. */
  lefty: boolean;
  /** Colour of the A button, one of `BUTTON_COLORS`. */
  btnA: ButtonColor;
  /** Colour of the B button. */
  btnB: ButtonColor;
}

/** What is printed on the action buttons: the letter and the game's drawing. Every button colour must carry it. */
export const BUTTON_INK = '#14151f';

/**
 * The colours a player can give the A and B buttons. A fixed set, so that the dark letter and drawing
 * stay readable on each of them (`npm test` checks the contrast). `flat` fills the button in the pixel
 * look; the smooth look shades it from `top` to `bottom`.
 */
export const BUTTON_COLORS = {
  red: { name: 'Red', flat: '#e43b44', top: '#ff6b74', bottom: '#d9323c' },
  orange: { name: 'Orange', flat: '#ff9f43', top: '#ffb869', bottom: '#f08a24' },
  gold: { name: 'Gold', flat: '#f2c14e', top: '#ffd873', bottom: '#eab034' },
  green: { name: 'Green', flat: '#63c74d', top: '#86dc72', bottom: '#4fb03a' },
  teal: { name: 'Teal', flat: '#3ec6b8', top: '#6adccf', bottom: '#2fada1' },
  blue: { name: 'Blue', flat: '#6fb3ff', top: '#96c9ff', bottom: '#559de9' },
  purple: { name: 'Purple', flat: '#b48cff', top: '#c9abff', bottom: '#9c72ec' },
  pink: { name: 'Pink', flat: '#ff77a8', top: '#ff9cc0', bottom: '#ec5f92' },
} as const;
export type ButtonColor = keyof typeof BUTTON_COLORS;
export const BUTTON_COLOR_NAMES = Object.keys(BUTTON_COLORS) as ButtonColor[];

/**
 * The colour of the talk button: green, or the next of these that the player has not given to A or B, so
 * that the three round buttons under a thumb never look alike. Red is left out: the button turns red while
 * the microphone is on.
 */
export function talkColor(p: Pick<Prefs, 'btnA' | 'btnB'>): ButtonColor {
  return (['green', 'blue', 'purple'] as const).find((c) => c !== p.btnA && c !== p.btnB)!;
}

export const DEFAULT_PREFS: Prefs = {
  look: 'pixel', sound: 1, music: 0.6, voice: 1, voiceOn: true, hear: true, talk: 'hold', haptics: 'full', dpad: 'm', pad: 'm', lefty: false,
  btnA: 'red', btnB: 'gold',
  steer: 'cross',
};

const ONE_OF: { [K in 'look' | 'talk' | 'haptics' | 'dpad' | 'pad' | 'btnA' | 'btnB' | 'steer']: readonly Prefs[K][] } = {
  look: ['pixel', 'smooth'],
  talk: ['hold', 'tap'],
  haptics: ['off', 'buttons', 'full'],
  dpad: ['s', 'm', 'l'],
  pad: ['s', 'm', 'l'],
  btnA: BUTTON_COLOR_NAMES,
  btnB: BUTTON_COLOR_NAMES,
  steer: ['cross', 'knob'],
};

/** Fill in and correct whatever was stored or sent: unknown fields are dropped, bad values fall back to the default. */
export function cleanPrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <K extends keyof typeof ONE_OF>(k: K): Prefs[K] => ONE_OF[k].find((v) => v === r[k]) ?? DEFAULT_PREFS[k];
  const level = (k: 'sound' | 'music' | 'voice') => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? Math.max(0, Math.min(1, r[k] as number)) : DEFAULT_PREFS[k]);
  const flag = (k: 'voiceOn' | 'hear' | 'lefty') => (typeof r[k] === 'boolean' ? (r[k] as boolean) : DEFAULT_PREFS[k]);
  return {
    look: pick('look'), sound: level('sound'), music: level('music'), voice: level('voice'), voiceOn: flag('voiceOn'), hear: flag('hear'),
    talk: pick('talk'), haptics: pick('haptics'), dpad: pick('dpad'), pad: pick('pad'), lefty: flag('lefty'),
    btnA: pick('btnA'), btnB: pick('btnB'),
    steer: pick('steer'),
  };
}

/**
 * A game's control hints call what the thumb moves with the D-PAD. A player who chose the knob reads them
 * with its name instead.
 */
export const hintFor = (line: string, steer: Prefs['steer']): string => (steer === 'knob' ? line.replace(/\bD-PAD\b/g, 'KNOB') : line);

/** Moments worth feeling. The page names them; the phone decides how they feel. */
export type Buzz = 'tap' | 'press' | 'light' | 'heavy' | 'good' | 'bad';
