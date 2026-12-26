/** Messages between the game runtime (client) and the room server, as JSON over one WebSocket. */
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
}

export type C2S =
  /** Signed-in users send `token`. Guests send a display name and a random id they keep, so they can rejoin. */
  | { y: 'hello'; token?: string; guest?: string; gid?: string }
  | { y: 'create' }
  | { y: 'join'; code: string }
  | { y: 'pick'; game: string; pick: LevelPick }
  /** The host, in the lobby: put a computer player in the empty seat `slot`, or take the one sitting there out again. */
  | { y: 'bot'; slot: number; on: boolean }
  | { y: 'start' }
  | { y: 'next' }
  | { y: 'lobby' }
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
  /** `names` are the players of the match by seat, as `scores` is. A seat in the room can change hands before the results are read. */
  | { y: 'over'; won: boolean; winner?: number; scores: number[]; names: string[]; canNext: boolean; coop: boolean }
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
