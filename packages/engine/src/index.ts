import type { GameDef } from './types.ts';
import { bigtop } from './games/bigtop.ts';
import { boom } from './games/boom.ts';
import { bounce } from './games/bounce.ts';
import { island } from './games/island.ts';
import { lift } from './games/lift.ts';
import { neon } from './games/neon.ts';
import { racer } from './games/racer.ts';
import { rift } from './games/rift.ts';
import { swarm } from './games/swarm.ts';
import { tanks } from './games/tanks.ts';

export * from './types.ts';
export * from './age.ts';
export * from './core.ts';
export * from './buttons.ts';
export * from './controls.ts';
export * from './font.ts';
export * from './name.ts';
export * from './net.ts';
export * from './protocol.ts';
export * from './party.ts';
export * from './platform.ts';
export * from './profile.ts';
export * from './voice.ts';
export * from './turns.ts';
export * from './prefs.ts';
export * from './tunes.ts';
export * from './invite.ts';

/** Every game on the platform, in catalogue order. */
export const GAMES: GameDef[] = [tanks, swarm, boom, neon, island, bounce, lift, racer, rift, bigtop];

export function getGame(id: string): GameDef | undefined {
  return GAMES.find((g) => g.id === id);
}

/** Catalogue entry safe to send to clients (no functions). */
export interface GameInfo {
  id: string;
  name: string;
  tagline: string;
  genre: string;
  howTo: string[];
  minPlayers: number;
  maxPlayers: number;
  coop: boolean;
  levels: string[];
}

export function gameInfo(g: GameDef): GameInfo {
  return {
    id: g.id,
    name: g.name,
    tagline: g.tagline,
    genre: g.genre,
    howTo: g.howTo,
    minPlayers: g.minPlayers,
    maxPlayers: g.maxPlayers,
    coop: g.coop,
    levels: g.levels.map((l) => l.name),
  };
}
