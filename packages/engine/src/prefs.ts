/** How one player likes the play screen. Kept by the phone app and handed to the page that runs the games. */
export interface Prefs {
  /** `pixel` is the house style; `smooth` rounds off the menus and the sprites. */
  look: 'pixel' | 'smooth';
  /** Game sound volume, 0 to 1. */
  sound: number;
  /** Volume of other players' voices, 0 to 1. */
  voice: number;
  /** Walkie-talkie on at all. Off hides the talk button and plays nothing. */
  voiceOn: boolean;
  /** Cleared by the speaker button in a room: voices are silent but the talk button stays. */
  hear: boolean;
  /** Hold the talk button while speaking, or tap once to start and again to stop. */
  talk: 'hold' | 'tap';
  haptics: 'off' | 'buttons' | 'full';
  /** Size of the on-screen controls. */
  pad: 's' | 'm' | 'l';
  /** Swap sides: A and B on the left, d-pad on the right. */
  lefty: boolean;
}

export const DEFAULT_PREFS: Prefs = {
  look: 'pixel', sound: 1, voice: 1, voiceOn: true, hear: true, talk: 'hold', haptics: 'full', pad: 'm', lefty: false,
};

const ONE_OF: { [K in 'look' | 'talk' | 'haptics' | 'pad']: readonly Prefs[K][] } = {
  look: ['pixel', 'smooth'],
  talk: ['hold', 'tap'],
  haptics: ['off', 'buttons', 'full'],
  pad: ['s', 'm', 'l'],
};

/** Fill in and correct whatever was stored or sent: unknown fields are dropped, bad values fall back to the default. */
export function cleanPrefs(raw: unknown): Prefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <K extends keyof typeof ONE_OF>(k: K): Prefs[K] => ONE_OF[k].find((v) => v === r[k]) ?? DEFAULT_PREFS[k];
  const level = (k: 'sound' | 'voice') => (typeof r[k] === 'number' && Number.isFinite(r[k]) ? Math.max(0, Math.min(1, r[k] as number)) : DEFAULT_PREFS[k]);
  const flag = (k: 'voiceOn' | 'hear' | 'lefty') => (typeof r[k] === 'boolean' ? (r[k] as boolean) : DEFAULT_PREFS[k]);
  return {
    look: pick('look'), sound: level('sound'), voice: level('voice'), voiceOn: flag('voiceOn'), hear: flag('hear'),
    talk: pick('talk'), haptics: pick('haptics'), pad: pick('pad'), lefty: flag('lefty'),
  };
}

/** Moments worth feeling. The page names them; the phone decides how they feel. */
export type Buzz = 'tap' | 'press' | 'light' | 'heavy' | 'good' | 'bad';
