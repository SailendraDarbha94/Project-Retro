import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BTN, LASTING, cleanPrefs, DEFAULT_PREFS, getGame, stepGame, type GameDef, type Lasting } from './index.ts';

const game = (id: string): GameDef => {
  const g = getGame(id);
  assert.ok(g?.lasting, `${id} has sounds that last`);
  return g;
};
const of = (list: Lasting[], k: string): Lasting[] => list.filter((l) => l.k === k);

/** Play `ticks` ticks with the computer in every seat, handing each state to `look` before it is stepped. */
function watch(g: GameDef, players: number, ticks: number, look: (s: any, level: any) => void, levelNo = 0): void {
  const level = g.levels[levelNo];
  const s = g.init({ level, players, seed: 11 });
  for (let i = 0; i < ticks && !g.status(s).over; i++) {
    look(s, level);
    stepGame(g, s, Array.from({ length: players }, (_, slot) => g.bot(s, slot, level) | 0), level);
  }
}

test('Turbo Lane: the engine idles on the grid, climbs with the car and the others fade with distance', () => {
  const g = game('racer');
  const level = g.levels[0];
  const s = g.init({ level, players: 4, seed: 3 });
  const mine = () => of(g.lasting!(s, 0, level), 'car').find((l) => l.id === 0)!;

  // On the grid: every engine ticking over, the driver's own at full loudness and two others near it.
  let list = g.lasting!(s, 0, level);
  assert.equal(list.length, 3, 'own engine and the two nearest');
  assert.deepEqual(mine(), { k: 'car', id: 0, a: 1, v: 0 });
  for (const l of list) if (l.id !== 0) assert.ok(l.a > 0 && l.a <= 0.5, `another car at ${l.a}`);
  assert.equal(new Set(list.map((l) => l.id)).size, 3);

  // Only seat 0 drives. Through the countdown nothing moves; after it the engine climbs and never drops.
  let last = 0;
  let top = 0;
  for (let i = 0; i < 180 + 150; i++) {
    stepGame(g, s, [BTN.A, 0, 0, 0], level);
    const v = mine().v!;
    if (i < 170) assert.equal(v, 0, `tick ${i} of the countdown`);
    top = Math.max(top, v);
    last = v;
  }
  assert.ok(top > 0.9 && top < 1.6, `reached ${top} of top speed`);
  assert.ok(last > 0, 'still moving');
  // It is the car's own speed, as a share of flat out on the road.
  assert.equal(mine().v, s.cars[0].v / 576);

  // By now the cars left on the grid are out of earshot.
  list = g.lasting!(s, 0, level);
  assert.deepEqual(list.map((l) => l.id), [0]);
  // And from the grid, the car that left cannot be heard either, while the neighbours still can.
  const fromGrid = g.lasting!(s, 1, level);
  assert.ok(!fromGrid.some((l) => l.id === 0));
  assert.equal(fromGrid.length, 3);
  // Someone watching hears what they are shown: the leader's engine.
  assert.equal(of(g.lasting!(s, -1, level), 'car')[0].a, 1);

  s.over = 1;
  assert.deepEqual(g.lasting!(s, 0, level), [], 'silent under the results');
});

test('Turbo Lane: a rival is heard more loudly the nearer it is', () => {
  const g = game('racer');
  const level = g.levels[0];
  const s = g.init({ level, players: 2, seed: 3 });
  const other = () => g.lasting!(s, 0, level).find((l) => l.id === 1)?.a ?? 0;
  const y = s.cars[0].y;
  let before = 1;
  for (const px of [0, 40, 120, 199]) {
    s.cars[1].y = y - (px << 8);
    assert.ok(other() < before && other() > 0, `${px}px away: ${other()}`);
    before = other();
  }
  s.cars[1].y = y - (200 << 8);
  assert.equal(other(), 0);
  s.cars[1].y = y + (40 << 8);
  assert.ok(other() > 0, 'a car behind is heard as well');
});

test('Lift Agent: the motor and the tune are heard inside a lift, the motor alone on its roof, and nothing outside', () => {
  const g = game('lift');
  assert.ok(g.tunes?.lift, 'the lifts have a tune');
  let inside = 0;
  let outside = 0;
  let moving = 0;
  let standing = 0;
  watch(g, 2, 60 * 90, (s, level) => {
    for (let v = 0; v < 2; v++) {
      const p = s.ps[v];
      const list = g.lasting!(s, v, level);
      const alive = p.lives > 0 && p.dead === 0 && !s.over;
      if (alive && p.car >= 0) {
        inside++;
        assert.deepEqual(of(list, 'tune'), [{ k: 'tune', tune: 'lift', a: 1 }]);
        const motor = of(list, 'lift');
        assert.equal(motor.length, 1);
        assert.equal(motor[0].a, 1);
        assert.equal(motor[0].v, s.cars[p.car].d ? 1 : 0);
        if (motor[0].v) moving++;
        else standing++;
      } else if (alive && p.roof >= 0) {
        assert.deepEqual(of(list, 'tune'), []);
        assert.ok(of(list, 'lift')[0].a < 1);
      } else {
        outside++;
        assert.deepEqual(list, []);
      }
    }
  });
  assert.ok(inside > 60, `the computer players rode a lift for ${inside} ticks`);
  assert.ok(outside > 60, `and were out of one for ${outside}`);
  assert.ok(moving > 0 && standing > 0, 'both a moving and a standing lift were heard');
});

test('Big Top Dash: the wheel follows the rider, and the pedals stop in the air', () => {
  const g = game('bigtop');
  const seen = { pedalling: 0, coasting: 0, top: 0, before: 0 };
  watch(g, 2, 60 * 40, (s, level) => {
    const list = g.lasting!(s, 0, level);
    if (s.t < 90) {
      seen.before++;
      assert.deepEqual(list, [], 'nothing before the show starts');
      return;
    }
    const p = s.run[0];
    if (p.done !== 0 || s.over) return void assert.deepEqual(list, []);
    assert.equal(list.length, 1, 'each rider hears their own wheel only');
    const w = list[0];
    assert.equal(w.k, 'wheel');
    assert.equal(w.v, Math.abs(p.vx) / 320);
    assert.equal(w.on, p.ground && p.stun === 0);
    seen.top = Math.max(seen.top, w.v!);
    if (w.on) seen.pedalling++;
    else seen.coasting++;
  });
  assert.ok(seen.before > 0);
  assert.ok(seen.top > 0.8 && seen.top <= 1.5, `fastest ${seen.top}`);
  assert.ok(seen.pedalling > 100 && seen.coasting > 10, `pedalling ${seen.pedalling} ticks, in the air ${seen.coasting}`);
});

test('Brick Brigade: the tank ticks over standing, clatters rolling and is silent while destroyed', () => {
  const g = game('tanks');
  const level = g.levels[0];
  const s = g.init({ level, players: 2, seed: 9 });
  assert.deepEqual(g.lasting!(s, 0, level), [{ k: 'tank', a: 1, v: 0 }]);
  let rolled = 0;
  for (let i = 0; i < 40; i++) {
    stepGame(g, s, [BTN.UP, 0], level);
    if (!s.players[0].alive) break;
    const [tank] = g.lasting!(s, 0, level);
    assert.equal(tank.v, s.players[0].moving ? 1 : 0);
    rolled += tank.v!;
    // The other player has not touched anything, and hears an engine at rest.
    if (s.players[1].alive) assert.equal(g.lasting!(s, 1, level)[0].v, 0);
  }
  assert.ok(rolled > 10, `rolled for ${rolled} of 40 ticks`);
  s.players[0].alive = false;
  assert.deepEqual(g.lasting!(s, 0, level), []);
});

test('every lasting sound a game lists is one the play screen can make', () => {
  assert.deepEqual([...LASTING], ['car', 'wheel', 'tank', 'lift', 'tune']);
});

test('music has a volume of its own, lower than the effects until the player changes it', () => {
  assert.equal(DEFAULT_PREFS.music, 0.6);
  assert.equal(DEFAULT_PREFS.sound, 1);
  // Settings saved before music existed gain it at its default and keep the rest.
  const old = cleanPrefs({ sound: 0.3, voice: 0.5 });
  assert.equal(old.music, 0.6);
  assert.equal(old.sound, 0.3);
  assert.equal(cleanPrefs({ music: 0 }).music, 0);
  assert.equal(cleanPrefs({ music: 7 }).music, 1);
  assert.equal(cleanPrefs({ music: 'loud' }).music, 0.6);
});
