/**
 * One party night in a room: the list of games, how far the room has got, and the points so far.
 * The rules for drawing games and awarding points are in the engine (party.ts there); this keeps the
 * score for one room. Like the room it lives in memory only: nothing about a night is stored.
 */
import { randomInt } from 'node:crypto';
import {
  GAMES, PARTY_SIZE, PARTY_SIZES, drawParty, getGame, partyAward, partyStandings,
  type GameDef, type GameStatus, type PartyAward, type PartyGame, type PartyState,
} from '@retro/engine';

interface Seat {
  id: string;
  name: string;
}

const fits = (g: GameDef, players: number) => players >= g.minPlayers && players <= g.maxPlayers;

export class PartyNight {
  games: PartyGame[];
  /** How many games the host asked for. The list can end up shorter, see upNext. */
  size: number;
  /** Games played to the end. */
  done = 0;
  /** Points by player. People who leave keep theirs, so that coming back picks up where they were. */
  private rows = new Map<string, { name: string; wins: number; got: (number | null)[] }>();

  constructor(size = PARTY_SIZE) {
    this.size = size;
    this.games = drawParty(GAMES, size, randomInt(0x7fffffff));
  }

  /** Every game has been played. */
  get over(): boolean {
    return this.done >= this.games.length;
  }

  /** A new list of games. Only before the first game. */
  redraw(size: number = this.size): void {
    if (this.done > 0 || !PARTY_SIZES.includes(size)) return;
    this.size = size;
    this.games = drawParty(GAMES, size, randomInt(0x7fffffff));
  }

  /** Put a game at one position of the list. A game that is already in the list swaps places with the one there. */
  put(i: number, gameId: string): void {
    const g = getGame(gameId);
    if (this.done > 0 || !g || !Number.isInteger(i) || i < 0 || i >= this.games.length || this.games[i].game === g.id) return;
    const from = this.games.findIndex((p) => p.game === g.id);
    if (from >= 0) [this.games[i], this.games[from]] = [this.games[from], this.games[i]];
    else this.games[i] = drawParty([g], 1, randomInt(0x7fffffff))[0];
  }

  /**
   * The game to play now, for this many players. A game that cannot be played with them (two of the games
   * need a second player, and someone may have left) gives its turn to one that is not in the list yet, or
   * is dropped from the night if there is none. `note` says so in words for the room. No game is left when
   * `game` is missing.
   */
  upNext(players: number): { game?: GameDef; level: number; note: string } {
    const dropped: string[] = [];
    const cannot = (names: string[]) => `${names.join(' AND ')} CANNOT BE PLAYED WITH ${players} PLAYER${players === 1 ? '' : 'S'}.`;
    while (!this.over) {
      const cur = this.games[this.done];
      const g = getGame(cur.game);
      if (g && fits(g, players)) return { game: g, level: cur.level, note: dropped.length ? `${cannot(dropped)} SKIPPED.` : '' };
      const name = g?.name ?? cur.game;
      const spare = drawParty(GAMES.filter((x) => fits(x, players) && !this.games.some((p) => p.game === x.id)), 1, randomInt(0x7fffffff))[0];
      if (spare) {
        // Once nothing was spare for one game, nothing is for the next either: a swap is never mixed with skips.
        this.games[this.done] = spare;
        const to = getGame(spare.game)!;
        return { game: to, level: spare.level, note: `${cannot([name])} PLAYING ${to.name} INSTEAD.` };
      }
      this.games.splice(this.done, 1);
      dropped.push(name);
    }
    return { level: 0, note: dropped.length ? `${cannot(dropped)} THE NIGHT IS OVER.` : '' };
  }

  /**
   * The game that was up has ended: award its points. `seats[slot]` is whoever sat in that seat of the
   * match, or null if they have left the room since.
   */
  score(g: GameDef, st: Pick<GameStatus, 'won' | 'scores' | 'winner'>, seats: (Seat | null)[]): PartyAward {
    const award = partyAward(g.coop, st, st.scores.map((_, slot) => !!seats[slot]));
    seats.forEach((p, slot) => {
      if (!p || !award.place[slot]) return;
      const row = this.rows.get(p.id) ?? { name: p.name, wins: 0, got: [] };
      row.name = p.name;
      row.got[this.done] = award.points[slot];
      if (award.place[slot] === 1) row.wins++;
      this.rows.set(p.id, row);
    });
    this.done++;
    return award;
  }

  /**
   * Take someone's points off the table: their account is gone, the host has blocked them, or it was a computer
   * player that has given up its seat. True if they had any.
   */
  forget(userId: string): boolean {
    return this.rows.delete(userId);
  }

  /** `present` are the people in the room now. Once a game has been played each of them has a line, with no points until they earn some. */
  state(present: Seat[]): PartyState {
    const rows = new Map(this.rows);
    if (this.done > 0) for (const p of present) rows.set(p.id, { wins: 0, got: [], ...rows.get(p.id), name: p.name });
    const table = partyStandings([...rows].map(([id, r]) => ({ id, name: r.name, wins: r.wins, got: Array.from({ length: this.done }, (_, i) => r.got[i] ?? null) })));
    return { games: this.games, done: this.done, table };
  }
}
