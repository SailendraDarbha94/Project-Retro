/**
 * Self-test for every registered game. Run with `npm test`.
 *
 * Checks, per game: art is well formed, built-in and generated levels validate,
 * the simulation never throws, state stays plain JSON, the rules are
 * deterministic, prediction through the netcode matches the server, the
 * computer player finishes matches and plays the seats the server gives it,
 * the action buttons are drawn and named, a button the game leaves out does
 * nothing, the game says how its d-pad is read, every moment a player should feel belongs to a real seat, the sounds
 * that last are ones the play screen can keep going, and the tunes are well written.
 */
import { AIR, BTN, BUTTON_ICON, EVERYONE, FP, GAMES, LASTING, Predictor, SFX, SOLID, ServerSim, TICK_MS, moveBody, onGround, rnd32, stepGame, tuneProblems, validateLevel, type Body } from './index.ts';
import { FONT } from './font.ts';
import type { BaseState, GameDef, Gfx, LevelData } from './types.ts';

let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.error('  FAIL ' + msg);
};

function checkArt(g: GameDef): void {
  for (const [name, rows] of Object.entries(g.sprites)) {
    if (!rows.length) fail(`sprite ${name} is empty`);
    const w = rows[0]?.length ?? 0;
    rows.forEach((r, i) => {
      if (r.length !== w) fail(`sprite ${name} row ${i} is ${r.length} wide, expected ${w}`);
      for (const c of r) if (c !== '.' && !(c in g.palette)) fail(`sprite ${name} uses unknown colour "${c}"`);
    });
  }
  if (!(g.icon in g.sprites)) fail(`icon sprite ${g.icon} missing`);
  for (const t of g.tiles) if (t.sprite && !(t.sprite in g.sprites)) fail(`tile ${t.ch} sprite ${t.sprite} missing`);
  for (const [name, sw] of Object.entries(g.swaps ?? {})) {
    for (const c of Object.keys(sw)) if (!(c in g.palette)) fail(`swap ${name} remaps unknown colour "${c}"`);
  }
  const chars = g.tiles.map((t) => t.ch);
  if (new Set(chars).size !== chars.length) fail('duplicate tile characters in legend');
}

/** What a game says about its A and B buttons: a word the pixel font can write, and a drawing of the right size. */
function checkButtons(g: GameDef): void {
  if (!g.buttons.a && !g.buttons.b) fail('a game needs at least one action button');
  if (!['four', 'eight', 'sides'].includes(g.ways)) fail(`ways is "${g.ways}": a game says how a thumb on its d-pad is read, as four, eight or sides`);
  for (const [key, b] of Object.entries(g.buttons)) {
    if (!b) continue;
    const what = `button ${key.toUpperCase()}`;
    if (!/^[A-Z][A-Z ]{0,7}$/.test(b.does)) fail(`${what}: "${b.does}" should be one or two short words in capitals`);
    const rows = g.sprites[b.icon];
    if (!rows) fail(`${what}: icon sprite ${b.icon} missing`);
    else if (rows.length !== BUTTON_ICON || rows.some((r) => r.length !== BUTTON_ICON)) fail(`${what}: icon sprite ${b.icon} must be ${BUTTON_ICON} by ${BUTTON_ICON}`);
    else if (!rows.some((r) => /[^.]/.test(r))) fail(`${what}: icon sprite ${b.icon} is empty`);
  }
}

/** Gfx double that checks every draw call refers to something real. */
function checkingGfx(g: GameDef): Gfx & { calls: number } {
  const num = (what: string, ...v: number[]) => {
    for (const x of v) if (!Number.isFinite(x)) fail(`${what} got a non-finite coordinate`);
  };
  return {
    calls: 0,
    clear() {
      this.calls++;
    },
    rect(x, y, w, h) {
      this.calls++;
      num('rect', x, y, w, h);
    },
    spr(id, x, y, o) {
      this.calls++;
      num(`spr ${id}`, x, y);
      if (!(id in g.sprites)) fail(`draw uses missing sprite "${id}"`);
      if (o?.swap && !(o.swap in (g.swaps ?? {}))) fail(`draw uses missing swap "${o.swap}"`);
    },
    text(str, x, y) {
      this.calls++;
      num('text', x, y);
      for (const c of String(str).toUpperCase()) if (!(c in FONT)) fail(`text uses unsupported character "${c}"`);
    },
  };
}

/**
 * What a game lists as sounding has to be something the play screen can keep going, for every seat and
 * for someone only watching (a seat nobody plays).
 */
function checkLasting(g: GameDef, s: BaseState, players: number, level: LevelData): void {
  if (!g.lasting) return;
  for (let v = -1; v <= players; v++) {
    const seen = new Set<string>();
    for (const l of g.lasting(s, v, level)) {
      if (!(LASTING as readonly string[]).includes(l.k)) fail(`lists a lasting sound nobody can play: "${l.k}"`);
      if (!(l.a >= 0 && l.a <= 1)) fail(`lasting sound "${l.k}" has a loudness of ${l.a}`);
      if (l.v !== undefined && !(l.v >= 0 && l.v <= 4)) fail(`lasting sound "${l.k}" has a speed of ${l.v}`);
      if (l.k === 'tune' && !(l.tune && g.tunes?.[l.tune])) fail(`lists a tune the game does not have: "${l.tune}"`);
      const key = `${l.k} ${l.id ?? ''} ${l.tune ?? ''}`;
      if (seen.has(key)) fail(`lists the lasting sound "${key.trim()}" twice for seat ${v}; tell them apart with an id`);
      seen.add(key);
    }
  }
}

function randomInputs(r: { rng: number }, players: number, prev: number[]): number[] {
  return prev.map((p) => (rnd32(r) % 8 === 0 ? rnd32(r) & 0x3f : p)).slice(0, players);
}

/** `keep` is the buttons that reach the game; the rest are pressed in vain. */
function simulate(g: GameDef, levelIdx: number, players: number, seed: number, ticks: number, keep = 0x7f): string {
  const level = g.levels[levelIdx];
  const s = g.init({ level, players, seed });
  const r = { rng: seed ^ 0x5bd1e995 };
  let inputs = new Array(players).fill(0);
  const gfx = checkingGfx(g);
  for (let i = 0; i < ticks; i++) {
    inputs = randomInputs(r, players, inputs);
    stepGame(g, s, inputs.map((m) => m & keep), level);
    for (const n of s.sfx) if (!(SFX as readonly string[]).includes(n)) fail(`raises a sound nobody can play: "${n}"`);
    for (const [slot, n] of s.felt) {
      if (slot !== EVERYONE && !(Number.isInteger(slot) && slot >= 0 && slot < players)) fail(`"${n}" is to be felt by seat ${slot}, and there are ${players}`);
      if (!(SFX as readonly string[]).includes(n)) fail(`a moment to feel is named after no sound: "${n}"`);
    }
    if (i % 20 === 0) for (let v = 0; v < players; v++) g.draw(s, gfx, v, level);
    if (i % 20 === 0 && g.lasting) {
      // Like the picture, the sounds that last are read off the state and leave it alone.
      const before = i % 400 === 0 ? JSON.stringify(s) : '';
      checkLasting(g, s, players, level);
      if (before && JSON.stringify(s) !== before) fail('listing the lasting sounds changed the state');
    }
    const st = g.status(s);
    if (st.scores.length !== players) {
      fail(`status.scores has ${st.scores.length} entries for ${players} players`);
      break;
    }
  }
  const json = JSON.stringify(s);
  if (JSON.stringify(JSON.parse(json)) !== json) fail('state does not survive a JSON round trip');
  if (json.length > 16_000) fail(`state is ${json.length} bytes as JSON; keep it under 16000 (static level data belongs in the level, not the state)`);
  return json;
}

function checkNetcode(g: GameDef, players: number): void {
  // Server and one client with 80 ms each way. The client's prediction of the
  // tick the server has finished must agree with the server once inputs settle.
  const level = g.levels[0];
  const seed = 1234;
  const server = new ServerSim(g, { level, players, seed }, 0);
  const pred = new Predictor(g, 0, level);
  const r = { rng: 99 };
  const toServer: { at: number; t: number; i: number; q: number }[] = [];
  const toClient: { at: number; snap: string }[] = [];
  const DELAY = 80;
  let input = 0;
  for (let ms = 0; ms < 6000; ms += 8) {
    while (toServer.length && toServer[0].at <= ms) {
      const m = toServer.shift()!;
      server.input(0, m.t, m.i, m.q);
    }
    const ran = server.advanceTo(ms);
    if (ran && server.state.t % 3 === 0) toClient.push({ at: ms + DELAY, snap: JSON.stringify(server.snapshot()) });
    while (toClient.length && toClient[0].at <= ms) pred.onSnapshot(JSON.parse(toClient.shift()!.snap));
    // Hold inputs still for the last second so both sides can converge.
    if (ms < 5000 && rnd32(r) % 30 === 0) input = rnd32(r) & 0x3f;
    const target = Math.floor(ms / TICK_MS + DELAY / TICK_MS + 2);
    pred.advance(target, input, (t, i, q) => toServer.push({ at: ms + DELAY, t, i, q }));
  }
  if (!pred.state) return fail('predictor never received a snapshot');
  // Let the server catch up to the client's predicted tick, then compare.
  const tick = pred.state.t;
  while (server.state.t < tick) server.advanceTo(server.state.t * TICK_MS + TICK_MS * 1.5);
  if (server.state.t !== tick) return fail(`netcode: server at ${server.state.t}, client at ${tick}`);
  if (JSON.stringify(server.state) !== JSON.stringify(pred.state)) fail(`netcode: prediction diverged from server (${players}p)`);
}

/**
 * A room where one person plays and the computer has the other seats. The server must press for each of
 * those seats exactly what the game's computer player would, tick by tick, show it in its snapshots, and
 * take no buttons for them from anyone else.
 */
function checkComputerSeats(g: GameDef): void {
  const level = g.levels[0];
  const players = g.maxPlayers;
  const seats = Array.from({ length: players - 1 }, (_, i) => i + 1);
  const server = new ServerSim(g, { level, players, seed: 77 }, 0, seats);
  const plain = g.init({ level, players, seed: 77 });
  const r = { rng: 5 };
  let held = 0;
  for (let tick = 1; tick <= 900; tick++) {
    if (rnd32(r) % 20 === 0) {
      held = rnd32(r) & 0x3f;
      server.input(0, tick, held, tick);
    }
    for (const slot of seats) server.input(slot, tick, 0x3f, tick);
    server.advanceTo(tick * TICK_MS + 1);
    const inputs = [held, ...seats.map((slot) => g.bot(plain, slot, level) & 0x7f)];
    stepGame(g, plain, inputs, level);
    if (server.state.t !== tick) return fail(`computer seats: server at tick ${server.state.t}, expected ${tick}`);
    if (server.snapshot().in.join() !== inputs.join()) return fail(`computer seats: snapshot at tick ${tick} holds ${server.snapshot().in}, the computer player pressed ${inputs}`);
  }
  if (JSON.stringify(server.state) !== JSON.stringify(plain)) fail('computer seats: the server did not play them as the computer player would');
}

/**
 * `npm test` checks every registered game. To check one game file that is not
 * registered yet: `npx tsx packages/engine/src/selftest.ts --file path/to/game.ts`
 * (the file must export exactly one GameDef).
 */
async function gamesToTest(): Promise<GameDef[]> {
  const i = process.argv.indexOf('--file');
  if (i < 0) return GAMES;
  const { resolve } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const mod = await import(pathToFileURL(resolve(process.argv[i + 1])).href);
  const defs = Object.values(mod).filter((v: any) => v && typeof v === 'object' && typeof v.step === 'function' && typeof v.init === 'function') as GameDef[];
  if (defs.length !== 1) throw new Error(`expected exactly one exported GameDef, found ${defs.length}`);
  return defs;
}

function checkBody(): void {
  // A body dropped onto a floor lands, stays grounded every tick, and walls stop it.
  const kind = (tx: number, ty: number) => (ty >= 5 || tx < 0 || tx >= 10 ? SOLID : AIR);
  const b: Body = { x: 20 * FP, y: 0, vx: 0, vy: 0, w: 12, h: 14, ground: false };
  let landedAt = -1;
  for (let i = 0; i < 200; i++) {
    b.vy = Math.min(b.vy + 40, 1500);
    b.vx = 300;
    moveBody(b, kind);
    if (b.ground && landedAt < 0) landedAt = i;
    if (landedAt >= 0 && !b.ground) return fail('platform: body lost the ground while standing');
  }
  if (landedAt < 0) return fail('platform: body never landed');
  if (b.y !== (5 * 16 - 14) * FP) fail(`platform: body rests at ${b.y / FP}, expected ${5 * 16 - 14}`);
  if (b.x !== (10 * 16 - 12) * FP) fail(`platform: body stopped at x ${b.x / FP}, expected ${10 * 16 - 12}`);
  if (!onGround(b, kind)) fail('platform: onGround disagrees with moveBody');
}
checkBody();

for (const g of await gamesToTest()) {
  console.log(`${g.id}: ${g.name}`);
  checkArt(g);
  checkButtons(g);
  for (const [name, tune] of Object.entries(g.tunes ?? {})) for (const e of tuneProblems(tune)) fail(`tune "${name}": ${e}`);
  if (g.levels.length === 0) fail('no built-in levels');
  g.levels.forEach((lv, i) => {
    const errs = validateLevel(g, lv);
    if (errs.length) fail(`built-in level ${i} "${lv.name}": ${errs.join('; ')}`);
  });
  for (let seed = 1; seed <= 25; seed++) {
    for (const d of [1, 3, 5]) {
      const lv = g.generate(seed * 7919, d);
      const errs = validateLevel(g, lv);
      if (errs.length) fail(`generated level seed ${seed} difficulty ${d}: ${errs.join('; ')}`);
    }
  }
  for (let players = g.minPlayers; players <= g.maxPlayers; players++) {
    for (let li = 0; li < g.levels.length; li++) {
      try {
        const a = simulate(g, li, players, 42 + li, 4000);
        const b = simulate(g, li, players, 42 + li, 4000);
        if (a !== b) fail(`level ${li} with ${players}p is not deterministic`);
      } catch (e) {
        fail(`level ${li} with ${players}p threw: ${(e as Error).stack}`);
      }
    }
    // A button the game does not name is switched off on the play screen, so pressing it must change nothing.
    for (const [key, bit] of [['a', BTN.A], ['b', BTN.B]] as const) {
      if (g.buttons[key]) continue;
      if (simulate(g, 0, players, 99, 3000) !== simulate(g, 0, players, 99, 3000, 0x7f & ~bit)) fail(`button ${key.toUpperCase()} does something with ${players}p, but the game does not say what`);
    }
    try {
      checkNetcode(g, players);
    } catch (e) {
      fail(`netcode with ${players}p threw: ${(e as Error).stack}`);
    }
  }
  if (typeof g.bot !== 'function') fail('every game needs a computer player: a host can fill the empty seats of a room with them');
  else {
    // A computer player must be a pure function of the state, and must be able to finish a match: with as
    // few players as the game allows where they are a team, and with every seat taken.
    for (const players of new Set([g.coop ? g.minPlayers : g.maxPlayers, g.maxPlayers])) {
      const level = g.levels[0];
      const s = g.init({ level, players, seed: 5 });
      let finished = false;
      for (let i = 0; i < 60 * 60 * 6 && !finished; i++) {
        const before = i % 200 === 0 ? JSON.stringify(s) : '';
        const inputs = Array.from({ length: players }, (_, slot) => g.bot(s, slot, level) | 0);
        if (before && JSON.stringify(s) !== before) {
          fail('bot changed the state');
          break;
        }
        stepGame(g, s, inputs, level);
        finished = g.status(s).over;
      }
      if (!finished) fail(`${players} bot(s) did not finish a match within six minutes`);
      else console.log(`  ${players} bot(s) finished a match in ${Math.round(s.t / 60)}s` + (g.coop ? (g.status(s).won ? ' (won)' : ' (lost)') : ''));
    }
    try {
      checkComputerSeats(g);
    } catch (e) {
      fail(`computer seats threw: ${(e as Error).stack}`);
    }
  }
  // Idle players must not crash or finish the game instantly.
  const idle = g.init({ level: g.levels[0], players: g.minPlayers, seed: 7 });
  stepGame(g, idle, new Array(g.minPlayers).fill(0), g.levels[0]);
  if (g.status(idle).over) fail('game is over after one idle tick');
}

if (failures) {
  console.error(`\n${failures} failure(s)`);
  process.exit(1);
}
console.log('\nAll games passed.');
