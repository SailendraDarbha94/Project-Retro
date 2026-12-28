import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BTN, GAMES, level, stepGame, validateLevel, type LevelData } from './index.ts';

const g = GAMES.find((x) => x.id === 'tanks')!;
const FW = 15;
const BRICK = 1, STEEL = 3, FORT = 9;

/** An open field with the tower and its wall at the bottom. Player one starts at tile (4, 12). */
function field(rows: Record<number, string> = {}): LevelData {
  const tiles = [
    'E.............E',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '...............',
    '......BBB......',
    '..P.P.BHB.P.P..',
  ];
  for (const [y, row] of Object.entries(rows)) tiles[Number(y)] = row;
  const lv = level('tanks', 'Test', tiles, { difficulty: 1, enemies: 4 });
  assert.deepEqual(validateLevel(g, lv), []);
  return lv;
}

/** A match in which no enemy arrives unless the test lets one. */
function quiet(lv: LevelData, players = 1): any {
  const s = g.init({ level: lv, players, seed: 11 });
  s.spawnCd = 1e9;
  return s;
}

const kind = (s: any, tx: number, ty: number) => s.grid[ty * FW + tx] & 15;
/** Which pieces of a wall tile stand: 1 top left, 2 top right, 4 bottom left, 8 bottom right. */
const pieces = (s: any, tx: number, ty: number) => s.grid[ty * FW + tx] >> 4;
const run = (s: any, lv: LevelData, ticks: number, held = 0) => {
  for (let i = 0; i < ticks; i++) stepGame(g, s, [held], lv);
};
/** Step until `done`, failing the test if it never comes. */
const until = (s: any, lv: LevelData, held: number, done: () => boolean, what: string) => {
  for (let i = 0; i < 2000; i++) {
    if (done()) return;
    stepGame(g, s, [held], lv);
  }
  assert.fail(`never happened: ${what}`);
};
const enemy = (s: any, over: Record<string, unknown>) => ({ ...s.players[0], id: s.nextId++, kind: 1, hp: 1, d: 2, rank: 0, shield: 0, cd: 1e9, ai: 1e9, carrier: false, ...over });
const crate = (s: any, what: number) => s.pickups.push({ x: s.players[0].x, y: s.players[0].y, kind: what, ttl: 100 });

test('a shell chips a slice as wide as the tank out of a brick wall, and a second one opens the way', () => {
  const lv = field({ 9: '....B..........' });
  const s = quiet(lv);
  assert.equal(pieces(s, 4, 9), 15);
  until(s, lv, BTN.A, () => pieces(s, 4, 9) !== 15, 'the first shell landing');
  // The two pieces nearest the tank are gone, the two behind them stand.
  assert.equal(kind(s, 4, 9), BRICK);
  assert.equal(pieces(s, 4, 9), 1 | 2);

  // What is left still stops the tank: it comes to rest against the standing half.
  s.bullets = [];
  run(s, lv, 60, BTN.UP);
  assert.equal(s.players[0].y, 9 * 16 + 7);

  until(s, lv, BTN.A, () => pieces(s, 4, 9) === 0, 'the second shell landing');
  assert.equal(kind(s, 4, 9), 0);
  run(s, lv, 30, BTN.UP);
  assert.ok(s.players[0].y < 9 * 16, 'the tank drove through the gap');
});

test('a tank between two lanes takes out only the pieces its shell touches', () => {
  const lv = field({ 9: '...BBB.........' });
  const s = quiet(lv);
  // Half a tile to the right of its lane: the shell flies up the seam between tiles 4 and 5.
  s.players[0].x = 4 * 16 + 8;
  until(s, lv, BTN.A, () => pieces(s, 4, 9) !== 15, 'the shell landing');
  assert.equal(pieces(s, 4, 9), 15 & ~8, 'the bottom right piece of the left tile');
  assert.equal(pieces(s, 5, 9), 15 & ~4, 'the bottom left piece of the right tile');
  assert.equal(pieces(s, 3, 9), 15);
});

test('steel shrugs off shells until the tank reaches the top rank', () => {
  const lv = field({ 9: '....S..........' });
  const s = quiet(lv);
  run(s, lv, 200, BTN.A);
  assert.equal(pieces(s, 4, 9), 15);
  s.players[0].rank = 3;
  until(s, lv, BTN.A, () => pieces(s, 4, 9) !== 15, 'a top-rank shell biting into steel');
  assert.equal(kind(s, 4, 9), STEEL);
  assert.equal(pieces(s, 4, 9), 1 | 2);
});

test('every crate raises the rank, the R crate two steps, and a hit takes it all away', () => {
  const lv = field();
  const s = quiet(lv);
  const p = s.players[0];
  const shot = () => {
    s.bullets = [];
    p.cd = 0;
    run(s, lv, 1, BTN.A);
    return s.bullets[0];
  };
  assert.deepEqual([p.rank, shot().spd, shot().st], [0, 4, 0]);

  crate(s, 2); // freeze
  run(s, lv, 1);
  assert.equal(p.rank, 1);
  assert.ok(s.freeze > 0, 'the crate still did its own work');
  assert.equal(shot().spd, 6, 'rank one: faster shells');

  crate(s, 0); // shield
  run(s, lv, 1);
  assert.equal(p.rank, 2);
  s.bullets = [];
  p.cd = 0;
  run(s, lv, 12, BTN.A);
  assert.equal(s.bullets.length, 2, 'rank two: two shells in flight');

  p.rank = 1;
  crate(s, 1); // rank
  run(s, lv, 1);
  assert.equal(p.rank, 3);
  assert.equal(shot().st, 1, 'rank three: shells that break steel');
  crate(s, 1);
  run(s, lv, 1);
  assert.equal(p.rank, 3, 'there is no rank above the top one');

  // An enemy shell arrives.
  p.shield = 0;
  s.bullets = [{ x: p.x + 8, y: p.y - 4, d: 2, owner: 99, pl: 0, spd: 3, st: 0 }];
  run(s, lv, 3);
  assert.equal(p.alive, false);
  assert.equal(p.rank, 0);
});

test('the gunner fires faster shells than the other enemies', () => {
  const lv = field();
  const s = quiet(lv);
  s.players[0].shield = 1e9;
  s.enemies = [enemy(s, { id: 50, kind: 1, x: 0, y: 0, cd: 0 }), enemy(s, { id: 51, kind: 3, x: 224, y: 0, cd: 0 })];
  const speeds: Record<number, Set<number>> = { 50: new Set(), 51: new Set() };
  for (let i = 0; i < 1500; i++) {
    stepGame(g, s, [0], lv);
    for (const b of s.bullets) speeds[b.owner]?.add(b.spd);
  }
  assert.deepEqual([...speeds[50]], [3]);
  assert.deepEqual([...speeds[51]], [5]);
});

test('a heavy tank takes three hits, and each player is credited with what they destroyed', () => {
  const lv = field();
  const s = quiet(lv, 2);
  s.freeze = 1e9;
  const p = s.players[0];
  const heavy = enemy(s, { kind: 4, hp: 3, x: p.x, y: p.y - 64 });
  const scout = enemy(s, { kind: 2, hp: 1, x: s.players[1].x, y: s.players[1].y - 64 });
  s.enemies = [heavy, scout];
  for (let i = 0; i < 400 && s.enemies.length; i++) stepGame(g, s, [BTN.A, BTN.A], lv);
  assert.deepEqual(s.enemies, []);
  // By kind: grunt, scout, gunner, heavy.
  assert.deepEqual(s.kills, [[0, 0, 0, 1], [0, 1, 0, 0]]);
  assert.deepEqual(s.scores, [400, 200]);
});

test('a heavy tank is still there after two hits', () => {
  const lv = field();
  const s = quiet(lv);
  s.freeze = 1e9;
  const p = s.players[0];
  const heavy = enemy(s, { kind: 4, hp: 3, x: p.x, y: p.y - 64 });
  s.enemies = [heavy];
  until(s, lv, BTN.A, () => heavy.hp === 1, 'two hits on the heavy');
  assert.equal(heavy.alive, true);
  assert.deepEqual(s.kills, [[0, 0, 0, 0]]);
});

test('on ice a tank glides on after its driver lets go, and on the ground it stops', () => {
  const lv = field({ 9: '..IIIIIIII.....' });
  for (const [row, glide] of [[9, 18], [7, 0]] as const) {
    const s = quiet(lv);
    const p = s.players[0];
    p.x = 32;
    p.y = row * 16;
    run(s, lv, 20, BTN.RIGHT);
    assert.equal(p.x, 52);
    run(s, lv, 60);
    assert.equal(p.x, 52 + glide, row === 9 ? 'on ice' : 'on the ground');
  }
});

test('a glide ends at the edge of the ice and against a wall', () => {
  const lv = field({ 9: '..III.....IIB..' });
  const s = quiet(lv);
  const p = s.players[0];
  p.x = 32;
  p.y = 9 * 16;
  run(s, lv, 30, BTN.RIGHT);
  assert.equal(p.x, 62);
  run(s, lv, 60);
  assert.equal(p.x, 72, 'it stops once its middle is off the ice, with glide to spare');
  p.x = 10 * 16;
  run(s, lv, 4, BTN.RIGHT);
  run(s, lv, 60);
  assert.equal(p.x, 11 * 16 + 1, 'it stops against the bricks');
});

test('a gate flashes for 45 ticks before its tank rolls out, and the match is not won meanwhile', () => {
  const lv = field();
  const s = g.init({ level: lv, players: 1, seed: 3 });
  s.players[0].shield = 1e9;
  s.queue = 1;
  until(s, lv, 0, () => s.arrivals.length === 1, 'a gate starting to flash');
  assert.equal(s.queue, 0);
  assert.deepEqual([s.arrivals[0].x, s.arrivals[0].y], [0, 0]);
  run(s, lv, 44);
  assert.equal(s.enemies.length, 0);
  assert.equal(s.over, 0, 'nobody is on the field, but one is on its way');
  run(s, lv, 1);
  assert.equal(s.enemies.length, 1);
  assert.deepEqual([s.enemies[0].x, s.enemies[0].y, s.arrivals.length], [0, 0, 0]);
});

test('the W crate turns the tower\'s wall to steel for fifteen seconds and leaves it mended', () => {
  const lv = field();
  const s = quiet(lv);
  const p = s.players[0];
  // The wall as a fight leaves it: one tile half shot away, one gone, and a tank standing where a third was.
  s.grid[11 * FW + 6] = BRICK | (3 << 4);
  s.grid[11 * FW + 7] = 0;
  s.grid[12 * FW + 6] = 0;
  p.x = 6 * 16;
  p.y = 12 * 16;
  crate(s, 5);
  run(s, lv, 1);
  assert.deepEqual([kind(s, 6, 11), pieces(s, 6, 11)], [FORT, 15]);
  assert.deepEqual([kind(s, 7, 11), pieces(s, 7, 11)], [FORT, 15]);
  assert.deepEqual([kind(s, 8, 12), pieces(s, 8, 12)], [FORT, 15]);
  assert.equal(kind(s, 6, 12), 0, 'no wall grows under a tank');

  // Ordinary shells do nothing to it.
  p.rank = 0;
  p.x = 10 * 16;
  run(s, lv, 1, BTN.LEFT);
  run(s, lv, 200, BTN.A);
  assert.deepEqual([kind(s, 6, 12), kind(s, 8, 12), pieces(s, 8, 12)], [0, FORT, 15]);

  run(s, lv, 900);
  for (const [tx, ty] of [[6, 11], [7, 11], [8, 11], [8, 12]]) assert.deepEqual([kind(s, tx, ty), pieces(s, tx, ty)], [BRICK, 15], `tile ${tx},${ty}`);
});

test('the closing count stays up for five seconds before the match is handed back', () => {
  const lv = field();
  const s = quiet(lv);
  s.queue = 0;
  run(s, lv, 1);
  assert.equal(s.over, 2);
  run(s, lv, 299);
  assert.equal(g.status(s).over, false);
  run(s, lv, 1);
  assert.deepEqual(g.status(s), { over: true, won: true, scores: [0] });
});

test('the computer player never shoots the tower, whatever its rank', () => {
  // With the enemies frozen for good, the only shells in flight are the players' own: the tower must stand
  // while four computer players shoot their way through bricks, and at the top rank through steel, to every enemy.
  for (const lv of g.levels) {
    for (const rank of [0, 3]) {
      const s = g.init({ level: lv, players: 4, seed: 21 + rank });
      for (let i = 0; i < 60 * 60 * 4 && !s.over; i++) {
        s.freeze = 1000;
        for (const p of s.players) p.rank = rank;
        stepGame(g, s, s.players.map((_: unknown, slot: number) => g.bot(s, slot, lv) | 0), lv);
      }
      assert.equal(s.over, 2, `${lv.name} at rank ${rank}: ${s.over === 1 ? 'the tower fell' : 'the players never finished'}`);
    }
  }
});

test("a level's own art for the retired cracked brick still passes the level check", () => {
  const lv = field();
  assert.equal(g.sprites.crack, undefined, 'the game no longer draws it');
  lv.skin = { sprites: { crack: g.sprites.brick.slice() } };
  assert.deepEqual(validateLevel(g, lv), []);
  lv.skin = { sprites: { crack: ['r'] } };
  assert.notDeepEqual(validateLevel(g, lv), [], 'it is still held to its old size');
  lv.skin = { sprites: { nosuch: g.sprites.brick.slice() } };
  assert.notDeepEqual(validateLevel(g, lv), [], 'a name the game never had is still refused');
});
