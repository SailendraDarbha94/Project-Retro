/** Messages between the game runtime (client) and the room server, as JSON over one WebSocket. */
import type { PartyAward, PartyState } from './party.ts';
import type { LevelData } from './types.ts';

/** Which level the host has chosen for the next match. */
export type LevelPick =
  | { kind: 'builtin'; index: number }
  | { kind: 'random'; difficulty: number }
  | { kind: 'community'; id: number };

export interface RoomPlayer {
  id: string;
  name: string;
  /** 0..3 for players. */
  slot: number;
  /** Currently connected. Always true for a computer player. */
  on: boolean;
  /** Playing without an account, so there is nobody to block or report. True for a computer player too. */
  guest: boolean;
  /** A computer player the host put in this seat. Nobody is there to talk to. */
  bot: boolean;
}

export interface RoomState {
  code: string;
  /** User id of the host. */
  host: string;
  phase: 'lobby' | 'play' | 'results';
  players: RoomPlayer[];
  game: string;
  pick: LevelPick;
  levelName: string;
  /** Set while the room is having a party night: several games in a row, see party.ts. */
  party?: PartyState;
}

/**
 * What the host can do about a party night, in the lobby only. `on` and `off` switch the room between a
 * night and single games. `size`, `shuffle` and `put` change the list of games before the first has been
 * played: a new list of `n` games, a new list of the same length, or `game` at position `i` (if it is
 * already in the list, the two swap places). `new` ends the night that is running, or over, and sets up the next.
 */
export type PartyDo =
  | { do: 'on' | 'off' | 'shuffle' | 'new' }
  | { do: 'size'; n: number }
  | { do: 'put'; i: number; game: string };

export type C2S =
  /** Signed-in users send `token`. Guests send a display name and a random id they keep, so they can rejoin. */
  | { y: 'hello'; token?: string; guest?: string; gid?: string }
  | { y: 'create' }
  | { y: 'join'; code: string }
  | { y: 'pick'; game: string; pick: LevelPick }
  /** The host, in the lobby: put a computer player in the empty seat `slot`, or take the one sitting there out again. */
  | { y: 'bot'; slot: number; on: boolean }
  /** A single game, or the next game of a party night. */
  | { y: 'start' }
  /** The next level of a co-op game that was just won. On a party night, the same as `lobby`. */
  | { y: 'next' }
  /** Back to the lobby. Between the games of a party night that is where the standings and the next game are shown. */
  | { y: 'lobby' }
  | ({ y: 'party' } & PartyDo)
  | { y: 'leave' }
  | { y: 'in'; t: number; i: number; q: number }
  | { y: 'ping'; c: number }
  | { y: 'emote'; e: number }
  /** One frame of walkie-talkie audio, see voice.ts. */
  | { y: 'v'; d: string }
  /** Finished talking. */
  | { y: 'vend' }
  /** Whether to send this player other people's voices. */
  | { y: 'hear'; on: boolean };

export type S2C =
  | { y: 'welcome'; id: string; name: string; guest: boolean }
  | { y: 'room'; room: RoomState }
  | { y: 'start'; game: string; level: LevelData; players: number; seed: number; slot: number }
  | { y: 'snap'; in: number[]; ack: number[]; s: any }
  | { y: 'pong'; c: number; k: number }
  /**
   * `names` are the players of the match by seat, as `scores` is. A seat in the room can change hands before the
   * results are read. `party` is what the game was worth on a party night, by seat like `scores`.
   */
  | { y: 'over'; won: boolean; winner?: number; scores: number[]; names: string[]; canNext: boolean; coop: boolean; party?: PartyAward }
  | { y: 'err'; msg: string; fatal?: boolean }
  | { y: 'emote'; slot: number; e: number }
  | { y: 'v'; slot: number; d: string }
  | { y: 'vend'; slot: number }
  | { y: 'left' };

/** Quick reactions players can send in a room. */
export const EMOTES = ['GG', 'NICE!', 'OOPS', 'HELP!', 'LOL', 'READY', 'WAIT', 'AGAIN?'];

/** Letters used in room codes: consonants only, so a code can never spell a word. */
export const CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
export const CODE_LENGTH = 4;
