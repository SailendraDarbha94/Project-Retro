/**
 * Party night: a room plays several games in a row and the points from each add up to one winner.
 *
 * What a night is made of and how a finished game turns into points is decided here, in one place, so
 * that the server, which awards the points, and the play screen, which explains them, cannot drift apart.
 */
import { rndInt } from './core.ts';
import type { GameDef, GameStatus } from './types.ts';

/** How many games a night can have. */
export const PARTY_SIZES = [3, 5, 7, 10];
export const PARTY_SIZE = 5;
/** A night starts with at least this many players. */
export const PARTY_MIN_PLAYERS = 2;
/**
 * Points for finishing a game first, second, third and fourth. The games keep score on very different
 * scales (a few hundred in one, tens of thousands in another), so a night counts places and never adds
 * the games' own scores together: every game is worth the same.
 */
export const PLACE_POINTS = [5, 3, 2, 1];
/** Extra points for every player of a co-op game when the team wins it. */
export const TEAM_BONUS = 2;
/** A co-op game of a night is played on one of its first levels: the later ones are long and hard for a mixed group. */
const COOP_LEVELS = 3;

/** One game of a night: which game, and which of its built-in levels. */
export interface PartyGame {
  game: string;
  level: number;
}

/**
 * Draw `size` different games for a night, with a level each. Co-op and versus games take turns for as
 * long as there are both. The same seed always gives the same night.
 */
export function drawParty(games: GameDef[], size: number, seed: number): PartyGame[] {
  const r = { rng: seed | 0 };
  const shuffled = (list: GameDef[]) => {
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = rndInt(r, i + 1);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const piles = [shuffled(games.filter((g) => g.coop)), shuffled(games.filter((g) => !g.coop))];
  let turn = rndInt(r, 2);
  const out: PartyGame[] = [];
  while (out.length < size && piles[0].length + piles[1].length > 0) {
    const g = (piles[turn].length ? piles[turn] : piles[1 - turn]).pop()!;
    out.push({ game: g.id, level: rndInt(r, g.coop ? Math.min(COOP_LEVELS, g.levels.length) : g.levels.length) });
    turn = 1 - turn;
  }
  return out;
}

/** What one finished game gave its players. Each list has one entry per seat of the match. */
export interface PartyAward {
  /** 1 for first. Players level with each other share the better place. 0 for a seat whose player has left. */
  place: number[];
  /** Points for the place, with the team bonus already added. */
  points: number[];
  /** The team bonus each player got: TEAM_BONUS when a co-op game was won, otherwise 0. */
  bonus: number;
}

/**
 * Turn the end of a game into party points.
 *
 * A versus game names its winner, who is first whatever the scores say; everyone else, and everyone when
 * it ends in a draw, is placed by score. A co-op game has no winner of its own, so each player is placed
 * by their own score, and the whole team gets the bonus if it won. `seated[i]` is false for a seat whose
 * player has left the room: it gets nothing and does not hold a place against the others.
 */
export function partyAward(coop: boolean, st: Pick<GameStatus, 'won' | 'scores' | 'winner'>, seated?: boolean[]): PartyAward {
  const scores = st.scores.map((s) => Math.floor(Number(s) || 0));
  const here = scores.map((_, i) => seated?.[i] !== false);
  const lead = coop ? -1 : st.winner ?? -1;
  const ahead = (a: number, b: number) => ((a === lead) !== (b === lead) ? a === lead : scores[a] > scores[b]);
  const bonus = coop && st.won ? TEAM_BONUS : 0;
  const place = scores.map((_, i) => (here[i] ? 1 + scores.filter((_, j) => here[j] && ahead(j, i)).length : 0));
  return { place, points: place.map((p) => (p ? (PLACE_POINTS[p - 1] ?? 0) + bonus : 0)), bonus };
}

/** One player's line in the standings of a night. */
export interface PartyRow {
  id: string;
  name: string;
  /** Points from each game played so far, in order; null for a game they were not in. */
  got: (number | null)[];
  /** Games finished in first place. */
  wins: number;
  points: number;
  /** 1 for the leader. Players level on points and on first places share a place. */
  place: number;
}

/**
 * Put the standings in order: most points first, and between players level on points, whoever finished
 * first in more games. Players level on both share the place, and the night if it is the first.
 */
export function partyStandings(rows: Pick<PartyRow, 'id' | 'name' | 'got' | 'wins'>[]): PartyRow[] {
  const full = rows.map((r) => ({ ...r, points: r.got.reduce((sum: number, p) => sum + (p ?? 0), 0), place: 0 }));
  const ahead = (a: PartyRow, b: PartyRow) => a.points > b.points || (a.points === b.points && a.wins > b.wins);
  for (const r of full) r.place = 1 + full.filter((o) => ahead(o, r)).length;
  // Stable, so players sharing a place keep the order they came in.
  return full.sort((a, b) => a.place - b.place);
}

/** Everything a player's screen needs to know about the night their room is having. */
export interface PartyState {
  /** The games of the night, in playing order. */
  games: PartyGame[];
  /** How many of them have been played to the end. The next one to play is `games[done]`. */
  done: number;
  /** The standings, leader first. Empty until the first game is over. */
  table: PartyRow[];
}
