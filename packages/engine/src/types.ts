/**
 * Shared contracts for every game on the platform.
 *
 * A game is pure rules: `init` builds a plain-JSON state, `step` advances it one
 * tick from the players' button masks, and `draw` turns it into draw calls.
 * Nothing here touches the screen, the network or the clock, so the same code
 * runs on the server (referee, level checks) and on the phone (prediction).
 */

/** A level is plain data: a grid of characters plus optional numeric/string props. */
export interface LevelData {
  game: string;
  name: string;
  w: number;
  h: number;
  /** `h` rows of exactly `w` characters. Meaning of each character is per game (see `GameDef.tiles`). */
  tiles: string[];
  props?: Record<string, number | string>;
  /** Optional custom art: replaces the game's sprites of the same name and size for this level. */
  skin?: LevelSkin;
}

export interface LevelSkin {
  /** Extra palette characters used by the custom sprites. Must not reuse the game's characters. */
  colors?: Record<string, string>;
  /** Game sprite name → replacement rows with the same dimensions. */
  sprites: Record<string, string[]>;
}

/** One entry of a game's tile legend. Drives the level editor palette. */
export interface TileInfo {
  ch: string;
  name: string;
  /** Sprite shown in the editor for this tile. */
  sprite?: string;
  /** Flat colour used when there is no sprite. */
  color?: string;
  hint?: string;
}

export interface InitOpts {
  level: LevelData;
  /** Number of player slots in the match (1..maxPlayers). */
  players: number;
  seed: number;
}

export interface GameStatus {
  over: boolean;
  /** Co-op: the team won. Versus: there is a winner (see `winner`). */
  won: boolean;
  /** One score per player slot. */
  scores: number[];
  /** Versus games: winning slot, or -1 for a draw. */
  winner?: number;
}

export interface SprOpts {
  flipX?: boolean;
  flipY?: boolean;
  /** Quarter turns clockwise, 0..3. */
  rot?: number;
  /** Name of a palette swap from `GameDef.swaps`. */
  swap?: string;
}

export interface TextOpts {
  align?: 'left' | 'center' | 'right';
  scale?: number;
}

/** Drawing surface in virtual pixels. Implemented by the runtime (canvas) and by test doubles. */
export interface Gfx {
  clear(color: string): void;
  rect(x: number, y: number, w: number, h: number, color: string): void;
  spr(id: string, x: number, y: number, opts?: SprOpts): void;
  text(str: string, x: number, y: number, color?: string, opts?: TextOpts): void;
}

/** Fields every game state carries. `t`, `sfx` and `felt` are managed by `stepGame`. */
export interface BaseState {
  /** Ticks simulated so far. */
  t: number;
  /** Seeded random state. Use the helpers in core.ts, never Math.random. */
  rng: number;
  /** Sound names raised during the latest tick. Everyone in the match hears them. */
  sfx: string[];
  /**
   * Whose moments the latest tick held: a player slot (or `EVERYONE`) and the sound that names the moment.
   * Only that player's phone vibrates for it. Filled by `sfxFor` and `feelFor` in core.ts, never by hand.
   */
  felt: Felt[];
}

/** One player's moment in a tick: their slot (or `EVERYONE`) and the sound that names it. */
export type Felt = [slot: number, name: string];

/**
 * A sound that lasts: an engine, a wheel, a tune. Where `sfx` names moments, this names what is sounding
 * right now. It is heard for as long as `GameDef.lasting` keeps listing it and follows the numbers it is
 * listed with, so an engine's pitch is simply the car's speed. Each phone works the list out for its own
 * player from the state it draws; nothing here is stored or sent.
 */
export interface Lasting {
  /** Which sound: one of `LASTING` in core.ts. */
  k: string;
  /** Tells two of a kind apart from one moment to the next: a car's seat. Left out when there is one. */
  id?: number;
  /** For `tune`: which of the game's `tunes` to play. */
  tune?: string;
  /** How loud, 0 to 1. */
  a: number;
  /** How fast the thing is going as a share of its usual top speed: 0 standing, 1 flat out, more when boosted. */
  v?: number;
  /** False while nobody drives it, though it still turns: the unicycle's pedals in mid-air. Left out means true. */
  on?: boolean;
}

/** The voices a tune's track can be played in. `bass` and `pan` are built from several plain waves. */
export type TuneWave = 'square' | 'triangle' | 'pulse25' | 'pulse12' | 'bass' | 'pan' | 'box';
/** How a note of a track swells and fades: struck and dying away, held, soft-edged, ringing, or a bass's thump. */
export type TuneEnv = 'pluck' | 'lead' | 'soft' | 'bell' | 'bass';

export interface TuneTrack {
  wave: TuneWave;
  env: TuneEnv;
  /** Loudness of this track, 0 to 1. Keep a whole tune's tracks well under 1 together. */
  vol: number;
  /**
   * The notes, one word for each sixteenth of a bar: a note name (`E5`, `F#4`) starts a note, `-` holds
   * it, `.` is silence and `|` marks a bar line. A word found in `set` is played as that chord.
   */
  notes: string;
  /** Chords by a name of their own, each written as notes joined by `+`: `{ c: 'E4+G4' }`. */
  set?: Record<string, string>;
}

/**
 * A tune, written as text the way sprites are. It repeats for as long as it is listed, and keeps time by
 * the match's clock, so every phone in a room is on the same beat.
 */
export interface Tune {
  /** Beats a minute; a beat is four of the words in `notes`. */
  bpm: number;
  /** The note names the tune may use, without octaves: `'C D E F G A B'`. `npm test` holds every note to it. */
  key: string;
  tracks: TuneTrack[];
  /** One word for each sixteenth, like `notes`: `k` kick, `s` snare, `h` hat, `t` tick, `.` nothing. */
  drums?: string;
  /** Loudness of the drums against the tracks. 1 when left out. */
  drumVol?: number;
  /** `ceiling`: heard through a small speaker overhead, thin and boxy. */
  through?: 'ceiling';
  /** Played through once and then silent, where a tune otherwise comes round again: a fanfare. */
  once?: boolean;
}

/** What one of the two action buttons does in a game. */
export interface ButtonInfo {
  /** One word for it, in capitals: FIRE, JUMP, BOMB. */
  does: string;
  /**
   * Sprite stamped on the button in one colour, `BUTTON_ICON` pixels square. Being one of the game's sprites,
   * `draw` can show it too (beside the meter the button spends, say), and a level's custom art can redraw it.
   */
  icon: string;
}

/**
 * How a game wants a thumb on the d-pad read: one way at a time, eight ways with diagonals that are meant,
 * or mostly left and right. `readDpad` in controls.ts has what each one takes as pressed.
 */
export type DpadWays = 'four' | 'eight' | 'sides';

export interface GameDef<S extends BaseState = any> {
  id: string;
  name: string;
  tagline: string;
  genre: string;
  /** Short control hints, e.g. "D-PAD move", "A fire". */
  howTo: string[];
  /**
   * What A and B do, shown on the buttons themselves. A button the game leaves out is switched off on the
   * play screen, so name every button `step` reads; `npm test` checks that the ones left out change nothing.
   */
  buttons: { a?: ButtonInfo; b?: ButtonInfo };
  /**
   * How a thumb on the d-pad is read on a touch screen. A thumb is rarely square on an arrow, so a game
   * says which presses it can do without: `four` for one that goes one way at a time (never two directions
   * together), `sides` for one steered left and right where up and down are things done now and then (they
   * count only with the thumb well on their arrow), `eight` for one that means its diagonals. Keys are not
   * changed by it, so `step` still has to cope with any buttons together.
   */
  ways: DpadWays;
  minPlayers: number;
  maxPlayers: number;
  /** true: players share a goal. false: players compete. */
  coop: boolean;
  /** Virtual screen size in pixels. */
  view: { w: number; h: number };

  /** Character → CSS colour. '.' is always transparent. */
  palette: Record<string, string>;
  /** Sprite name → rows of palette characters. */
  sprites: Record<string, string[]>;
  /**
   * Sprites the game no longer draws, by name, at the size they had. A level's own art may still
   * replace them, so a level saved before they went stays playable.
   */
  retired?: Record<string, string[]>;
  /** Named palette swaps: swap name → (character → colour). */
  swaps?: Record<string, Record<string, string>>;
  /** Sprite used as the game's icon. */
  icon: string;

  /** Tile legend for the level editor. */
  tiles: TileInfo[];
  /**
   * Level dimensions in tiles. `w` and `h` are the defaults for a new level;
   * width may vary between minW and maxW, height between minH and maxH, when given.
   */
  levelSize: { w: number; h: number; minW?: number; maxW?: number; minH?: number; maxH?: number };
  /** Built-in levels. */
  levels: LevelData[];
  /** Procedural level from a seed. Must return a level that passes `validate`. */
  generate(seed: number, difficulty?: number): LevelData;
  /** Game-specific problems with a level; empty when it is playable. */
  validate(level: LevelData): string[];

  /**
   * Build the starting state. Keep it small: it is sent to every player about
   * twenty times a second. Level tiles that never change belong in `level`
   * (passed to step and draw), not in the state; store only what changes.
   */
  init(o: InitOpts): S;
  /**
   * Advance one tick. `inputs[slot]` is that player's button mask. Mutates `s`.
   * `level` is the level the match was started with; treat it as read-only.
   */
  step(s: S, inputs: number[], level: LevelData): void;
  /** Draw the state for the player in slot `viewer` (each phone has its own camera). */
  draw(s: S, g: Gfx, viewer: number, level: LevelData): void;
  /**
   * The sounds that last, as the player in slot `viewer` hears them at this moment: their engine, the
   * lift they stand in, the tune that goes with where they are. Like `draw` it only reads the state, and
   * what it returns never reaches the rules. Leave it out for a game that has none.
   */
  lasting?(s: S, viewer: number, level: LevelData): Lasting[];
  /** The game's tunes by name, for `lasting` to list as `{ k: 'tune', tune: name }`. */
  tunes?: Record<string, Tune>;
  status(s: S): GameStatus;
  /**
   * The computer player: the button mask slot `slot` would press this tick. It plays the seats a host
   * fills with computer players in a room, the other seats of a versus game in solo practice, and the
   * demo on the website's landing page.
   * Must not change `s` (use values derived from s.t for variety, not the rng).
   */
  bot(s: S, slot: number, level: LevelData): number;
}
