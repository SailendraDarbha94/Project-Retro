/** Party night: which games a night gets, and what a finished game is worth. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GAMES, PARTY_SIZES, PLACE_POINTS, TEAM_BONUS, drawParty, getGame, partyAward, partyStandings } from './index.ts';

test('a night has the number of games asked for, each one once, on a level that exists', () => {
  for (const size of PARTY_SIZES) {
    for (let seed = 1; seed <= 200; seed++) {
      const night = drawParty(GAMES, size, seed);
      assert.equal(night.length, size);
      assert.equal(new Set(night.map((p) => p.game)).size, size, 'a game came up twice');
      for (const p of night) {
        const g = getGame(p.game)!;
        assert.ok(Number.isInteger(p.level) && p.level >= 0 && p.level < g.levels.length, `${p.game} level ${p.level}`);
        // Co-op games stay on their first levels, which a mixed group can get through.
        if (g.coop) assert.ok(p.level < 3, `${p.game} level ${p.level}`);
      }
    }
  }
});

test('co-op and versus games take turns for as long as there are both', () => {
  const versus = GAMES.filter((g) => !g.coop).length;
  for (let seed = 1; seed <= 200; seed++) {
    const kinds = drawParty(GAMES, GAMES.length, seed).map((p) => getGame(p.game)!.coop);
    // There are fewer versus games, so the turns last until the last of them has been played.
    const turns = kinds.lastIndexOf(false) + 1;
    assert.ok(turns >= versus * 2 - 1);
    for (let i = 1; i < turns; i++) assert.notEqual(kinds[i], kinds[i - 1], `seed ${seed}: two of a kind in a row at ${i}`);
  }
});

test('the same seed gives the same night, and another seed another one', () => {
  assert.deepEqual(drawParty(GAMES, 5, 77), drawParty(GAMES, 5, 77));
  const nights = new Set(Array.from({ length: 50 }, (_, seed) => JSON.stringify(drawParty(GAMES, 5, seed))));
  assert.ok(nights.size > 40, `only ${nights.size} different nights from 50 seeds`);
});

test('a night cannot be longer than the games there are', () => {
  assert.equal(drawParty(GAMES, 99, 1).length, GAMES.length);
  assert.deepEqual(drawParty([], 3, 1), []);
});

test('versus: the winner the game names is first, the rest go by score', () => {
  // The winner has the lowest score here, as can happen when a race is won on the line.
  const a = partyAward(false, { won: true, winner: 2, scores: [900, 400, 100, 650] });
  assert.deepEqual(a.place, [2, 4, 1, 3]);
  assert.deepEqual(a.points, [3, 1, 5, 2]);
  assert.equal(a.bonus, 0);
});

test('versus: a draw is placed by score alone, and equal scores share the better place', () => {
  const a = partyAward(false, { won: false, winner: -1, scores: [120, 120, 0, 0] });
  assert.deepEqual(a.place, [1, 1, 3, 3]);
  assert.deepEqual(a.points, [5, 5, 2, 2]);
});

test('co-op: each player is placed by their own score, and a team that wins gets the bonus', () => {
  const won = partyAward(true, { won: true, scores: [2000, 5200, 300] });
  assert.deepEqual(won.place, [2, 1, 3]);
  assert.deepEqual(won.points, [3 + TEAM_BONUS, 5 + TEAM_BONUS, 2 + TEAM_BONUS]);
  assert.equal(won.bonus, TEAM_BONUS);
  const lost = partyAward(true, { won: false, scores: [2000, 5200, 300] });
  assert.deepEqual(lost.place, [2, 1, 3]);
  assert.deepEqual(lost.points, [3, 5, 2]);
  assert.equal(lost.bonus, 0);
});

test('co-op: a winner named by mistake changes nothing', () => {
  assert.deepEqual(partyAward(true, { won: false, winner: 1, scores: [10, 0] }).place, [1, 2]);
});

test('the size of a game\'s own scores does not matter, only their order', () => {
  const small = partyAward(false, { won: true, winner: 0, scores: [3, 2, 1, 0] });
  const big = partyAward(false, { won: true, winner: 0, scores: [300000, 2000, 100, 0] });
  assert.deepEqual(small.points, big.points);
  assert.deepEqual(small.points, PLACE_POINTS);
});

test('a seat whose player has left gets nothing and holds no place against the others', () => {
  // Seat 0 had the best score, then left the room.
  const a = partyAward(true, { won: true, scores: [900, 500, 100] }, [false, true, true]);
  assert.deepEqual(a.place, [0, 1, 2]);
  assert.deepEqual(a.points, [0, 5 + TEAM_BONUS, 3 + TEAM_BONUS]);
  // The same in a versus game whose named winner has gone.
  const b = partyAward(false, { won: true, winner: 0, scores: [900, 500, 100] }, [false, true, true]);
  assert.deepEqual(b.points, [0, 5, 3]);
});

test('scores that are not whole numbers are read as the leaderboard reads them', () => {
  assert.deepEqual(partyAward(true, { won: false, scores: [10.9, 10.2, Number.NaN] }).place, [1, 1, 3]);
});

test('standings: most points first, then whoever was first in more games, and level players share a place', () => {
  const table = partyStandings([
    { id: 'a', name: 'A', wins: 0, got: [3, 3, null] },
    { id: 'b', name: 'B', wins: 2, got: [5, 5, 1] },
    { id: 'c', name: 'C', wins: 1, got: [2, 2, 7] },
    { id: 'd', name: 'D', wins: 0, got: [null, null, 6] },
    { id: 'e', name: 'E', wins: 0, got: [1, 2, 3] },
  ]);
  assert.deepEqual(table.map((r) => [r.id, r.points, r.place]), [['b', 11, 1], ['c', 11, 2], ['a', 6, 3], ['d', 6, 3], ['e', 6, 3]]);
});

test('standings: players level on points and first places share the night', () => {
  const table = partyStandings([
    { id: 'a', name: 'A', wins: 1, got: [5, 3] },
    { id: 'b', name: 'B', wins: 1, got: [3, 5] },
    { id: 'c', name: 'C', wins: 0, got: [2, 2] },
  ]);
  assert.deepEqual(table.map((r) => r.place), [1, 1, 3]);
  assert.deepEqual(partyStandings([]), []);
});
