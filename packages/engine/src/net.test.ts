import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BTN, GAMES, InputTrack, Predictor, ServerSim, TICK_MS, rnd32, type GameDef } from './index.ts';

interface Link {
  server: ServerSim;
  /** What the player's phone drew, frame by frame: the tick, and the state it showed for it. */
  drawn: { ms: number; tick: number; state: string }[];
  /** What the server made of each tick. */
  truth: Map<number, string>;
}

/**
 * One player on a steady link of `delay` ms each way, for `ms` milliseconds. The phone draws a frame every
 * 16 ms and holds `held(ms)`. Its clock is right, so it shows the tick the server will reach `delay` plus
 * two ticks from now, as the play page does, and every press arrives before the tick it is meant for.
 */
function play(g: GameDef, delay: number, ms: number, held: (ms: number) => number, players = g.minPlayers): Link {
  const level = g.levels[0];
  const server = new ServerSim(g, { level, players, seed: 1234 }, 0);
  const pred = new Predictor(g, 0, level);
  const toServer: { at: number; t: number; i: number; q: number }[] = [];
  const toClient: { at: number; snap: string }[] = [];
  const link: Link = { server, drawn: [], truth: new Map() };
  let lastSnap = 0;
  for (let now = 0; now < ms; now++) {
    while (toServer.length && toServer[0].at <= now) {
      const m = toServer.shift()!;
      server.input(0, m.t, m.i, m.q);
    }
    if (server.advanceTo(now)) {
      link.truth.set(server.state.t, JSON.stringify(server.state));
      // As a room does: a snapshot every third tick.
      if (server.state.t - lastSnap >= 3) {
        lastSnap = server.state.t;
        toClient.push({ at: now + delay, snap: JSON.stringify(server.snapshot()) });
      }
    }
    while (toClient.length && toClient[0].at <= now) pred.onSnapshot(JSON.parse(toClient.shift()!.snap));
    if (now % 16) continue;
    const target = Math.floor(now / TICK_MS + delay / TICK_MS + 2);
    pred.advance(target, held(now), (t, i, q) => toServer.push({ at: now + delay, t, i, q }));
    if (pred.state) link.drawn.push({ ms: now, tick: pred.state.t, state: JSON.stringify(pred.state) });
  }
  return link;
}

test('a press is confirmed from the tick the game plays it, not from the moment it arrives', () => {
  const g = GAMES.find((x) => x.id === 'tanks')!;
  const server = new ServerSim(g, { level: g.levels[0], players: 1, seed: 5 }, 0);
  server.advanceTo(10 * TICK_MS + 1);
  assert.equal(server.state.t, 10);
  // Here three ticks early, as presses are on a good link.
  server.input(0, 13, BTN.LEFT, 1);
  for (const tick of [10, 11, 12]) {
    server.advanceTo(tick * TICK_MS + 1);
    assert.deepEqual([server.snapshot().in[0], server.snapshot().ack[0]], [0, 0], `tick ${tick}`);
  }
  server.advanceTo(13 * TICK_MS + 1);
  assert.deepEqual([server.snapshot().in[0], server.snapshot().ack[0]], [BTN.LEFT, 1]);
  // And it stays confirmed once the change itself is forgotten.
  server.advanceTo(40 * TICK_MS + 1);
  assert.deepEqual([server.snapshot().in[0], server.snapshot().ack[0]], [BTN.LEFT, 1]);

  // A press that arrives late is played from the next tick, and confirmed from there.
  server.input(0, 20, BTN.UP, 2);
  assert.equal(server.snapshot().ack[0], 1);
  server.advanceTo(41 * TICK_MS + 1);
  assert.deepEqual([server.snapshot().in[0], server.snapshot().ack[0]], [BTN.UP, 2]);

  // Letting go for someone who dropped out confirms everything they had sent, played or not.
  server.input(0, 60, BTN.DOWN, 3);
  server.release(0);
  server.advanceTo(42 * TICK_MS + 1);
  assert.deepEqual([server.snapshot().in[0], server.snapshot().ack[0]], [0, 3]);
});

test('a track knows which change is behind what is held', () => {
  const tr = new InputTrack();
  assert.equal(tr.qAt(100), 0);
  tr.add(5, BTN.LEFT, 7);
  tr.add(9, BTN.RIGHT, 8);
  assert.deepEqual([4, 5, 8, 9, 50].map((t) => tr.qAt(t)), [0, 7, 7, 8, 8]);
  tr.prune(6);
  assert.deepEqual([6, 8, 9].map((t) => [tr.at(t), tr.qAt(t)]), [[BTN.LEFT, 7], [BTN.LEFT, 7], [BTN.RIGHT, 8]]);
  tr.prune(9);
  assert.deepEqual([tr.at(9), tr.qAt(9), tr.changes.length], [BTN.RIGHT, 8, 0]);
});

test('Brick Brigade: a tank told to turn never faces back the old way on its driver\'s phone', () => {
  const g = GAMES.find((x) => x.id === 'tanks')!;
  // Driving up, then left. The press falls at every point between two snapshots, on three links.
  for (const delay of [15, 60, 140]) for (let press = 992; press < 992 + 16 * 12; press += 16) {
    const { drawn } = play(g, delay, press + 500, (ms) => (ms < 400 ? 0 : ms < press ? BTN.UP : BTN.LEFT));
    const tanks = drawn.filter((f) => f.ms >= press).map((f) => JSON.parse(f.state).players[0]);
    // The press is played from the tick after the one on screen, so the turn shows a frame or two later.
    const turned = tanks.findIndex((tk) => tk.d === 3);
    assert.ok(turned >= 0 && turned <= 2, `${delay} ms each way, pressed at ${press}: the turn showed after ${turned} frames`);
    const xs = tanks.slice(turned);
    assert.ok(xs.length > 25);
    for (let i = 0; i < xs.length; i++) {
      const where = `${delay} ms each way, pressed at ${press}, frame ${i} of the turn`;
      assert.equal(xs[i].d, 3, `${where}: the tank faces ${xs[i].d}`);
      if (i) assert.ok(xs[i].x <= xs[i - 1].x && xs[i].y === xs[0].y, `${where}: the tank jumped from ${xs[i - 1].x},${xs[i - 1].y} to ${xs[i].x},${xs[i].y}`);
    }
  }
});

test('every game: on a steady link a phone draws each tick exactly as the server then plays it', () => {
  for (const g of GAMES) for (const delay of [15, 60, 140]) {
    // Buttons change about four times a second, and are left alone at the end.
    const r = { rng: 77 + delay };
    let held = 0;
    const link = play(g, delay, 6000, (ms) => (ms < 5000 && rnd32(r) % 16 === 0 ? (held = rnd32(r) & 0x3f) : held));
    // Let the server reach the last tick drawn.
    const last = link.drawn[link.drawn.length - 1].tick;
    for (let now = 6000; link.server.state.t < last; now++) if (link.server.advanceTo(now)) link.truth.set(link.server.state.t, JSON.stringify(link.server.state));
    assert.ok(link.drawn.length > 300, `${g.id}: only ${link.drawn.length} frames were drawn`);
    for (const f of link.drawn) {
      assert.ok(link.truth.has(f.tick), `${g.id}: tick ${f.tick} was drawn and never played`);
      assert.ok(f.state === link.truth.get(f.tick), `${g.id}, ${delay} ms each way: at ${f.ms} ms the phone drew tick ${f.tick} differently from the server`);
    }
  }
});

test('someone who comes back to a match is predicted from their first press', () => {
  const g = GAMES.find((x) => x.id === 'tanks')!;
  const level = g.levels[0];
  const server = new ServerSim(g, { level, players: 1, seed: 9 }, 0);
  // Before they dropped out the server had played 57 of their changes.
  server.input(0, 1, BTN.UP, 57);
  server.advanceTo(30 * TICK_MS + 1);
  server.release(0);
  server.advanceTo(60 * TICK_MS + 1);
  // The page they come back with starts counting again.
  const pred = new Predictor(g, 0, level);
  pred.onSnapshot(JSON.parse(JSON.stringify(server.snapshot())));
  const sent: { t: number; i: number; q: number }[] = [];
  pred.advance(64, BTN.LEFT, (t, i, q) => sent.push({ t, i, q }));
  assert.deepEqual(sent, [{ t: 65, i: BTN.LEFT, q: 58 }]);
  // The server holds the press for tick 65, and its next snapshot comes from before that.
  server.input(0, sent[0].t, sent[0].i, sent[0].q);
  server.advanceTo(63 * TICK_MS + 1);
  pred.onSnapshot(JSON.parse(JSON.stringify(server.snapshot())));
  pred.advance(70, BTN.LEFT, () => assert.fail('nothing changed'));
  assert.equal(pred.state.players[0].d, 3);
});
