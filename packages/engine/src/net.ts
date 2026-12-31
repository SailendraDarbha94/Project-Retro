/**
 * Netcode shared by server and client.
 *
 * The server is the referee: it owns the real state, steps it at a fixed rate and
 * sends full snapshots a few times a second. Clients send only button changes.
 * To hide latency, each client re-simulates forward from the newest snapshot
 * using its own recent inputs (and everyone else's last known inputs), so its
 * own character responds instantly and the server's next snapshot corrects drift.
 */
import { TICK_MS, stepGame } from './core.ts';
import type { Felt, GameDef, InitOpts, LevelData } from './types.ts';

/** Server sends a snapshot every this many ticks. */
export const SNAP_EVERY = 3;
/** A client never predicts further than this beyond its newest snapshot. */
export const MAX_PREDICT = 45;

export interface Snapshot {
  /** Input mask currently held by each slot on the server. */
  in: number[];
  /**
   * Per slot: sequence number of the button change behind `in`, the last one the game has played. A change
   * the server holds for a tick still to come is not counted yet: its player must go on predicting it.
   */
  ack: number[];
  /** Full game state; `s.t` is the tick it describes. */
  s: any;
}

interface Change {
  t: number;
  i: number;
  q: number;
}

/** A player's input over time, stored as a list of changes. */
export class InputTrack {
  base = 0;
  /** Sequence number of the change `base` came from. */
  baseQ = 0;
  changes: Change[] = [];

  /** From tick `t` onward the mask is `i`. Later changes are replaced. */
  add(t: number, i: number, q = 0): void {
    while (this.changes.length && this.changes[this.changes.length - 1].t >= t) this.changes.pop();
    this.changes.push({ t, i, q });
  }

  at(t: number): number {
    let v = this.base;
    for (const c of this.changes) {
      if (c.t > t) break;
      v = c.i;
    }
    return v;
  }

  /** Sequence number of the change whose mask holds at tick `t`. */
  qAt(t: number): number {
    let q = this.baseQ;
    for (const c of this.changes) {
      if (c.t > t) break;
      q = c.q;
    }
    return q;
  }

  /** Forget history up to and including tick `t`. */
  prune(t: number): void {
    while (this.changes.length && this.changes[0].t <= t) {
      const c = this.changes.shift()!;
      this.base = c.i;
      this.baseQ = c.q;
    }
  }
}

/** The authoritative simulation of one match. Runs on the server. */
export class ServerSim {
  readonly game: GameDef;
  readonly level: LevelData;
  state: any;
  readonly tracks: InputTrack[];
  /** Per slot: sequence number of the newest button change received, played yet or not. */
  readonly seen: number[];
  /** Slots played by the game's computer player. */
  readonly bots: number[];
  private startMs: number;

  /** `bots` are the slots with nobody behind them: the game's computer player decides what they press. */
  constructor(game: GameDef, opts: InitOpts, nowMs: number, bots: number[] = []) {
    this.game = game;
    this.level = opts.level;
    this.state = game.init(opts);
    this.tracks = Array.from({ length: opts.players }, () => new InputTrack());
    this.seen = new Array(opts.players).fill(0);
    this.bots = [...new Set(bots)].filter((slot) => Number.isInteger(slot) && slot >= 0 && slot < opts.players);
    this.startMs = nowMs;
  }

  /** Fractional tick the simulation should be at for wall-clock time `nowMs`. */
  tickAt(nowMs: number): number {
    return (nowMs - this.startMs) / TICK_MS;
  }

  /** A button change from a client, meant for tick `t`. Late inputs apply from the next tick. */
  input(slot: number, t: number, i: number, q: number): void {
    if (slot < 0 || slot >= this.tracks.length || this.bots.includes(slot)) return;
    const tick = Math.max(Math.floor(t) || 0, this.state.t + 1);
    this.tracks[slot].add(tick, i & 0x7f, q);
    this.seen[slot] = q;
  }

  /** Release every button for a slot (player disconnected). */
  release(slot: number): void {
    if (slot < 0 || slot >= this.tracks.length || this.bots.includes(slot)) return;
    this.tracks[slot].add(this.state.t + 1, 0, this.seen[slot]);
  }

  /** Step up to the tick for `nowMs`. Returns how many ticks ran. */
  advanceTo(nowMs: number): number {
    let target = Math.floor(this.tickAt(nowMs));
    // After a long stall, don't try to replay it all: move the clock instead.
    if (target - this.state.t > 30) {
      this.startMs += (target - this.state.t - 1) * TICK_MS;
      target = this.state.t + 1;
    }
    let n = 0;
    while (this.state.t < target) {
      const tick = this.state.t + 1;
      // A computer player's buttons are decided here, from the state as it stands, like everything else in a
      // match. They go on its track, so snapshots carry them and clients predict that seat as any other.
      for (const slot of this.bots) this.tracks[slot].add(tick, this.game.bot(this.state, slot, this.level) & 0x7f);
      const inputs = this.tracks.map((tr) => tr.at(tick));
      stepGame(this.game, this.state, inputs, this.level);
      for (const tr of this.tracks) tr.prune(tick);
      n++;
    }
    return n;
  }

  /**
   * The match as it stands, for every client. What each seat holds and the number of the change behind it
   * are both read off the tick the state is at. A change is usually here a few ticks before the tick it is
   * meant for, and a client drops a change from its prediction once it is confirmed: confirmed on arrival,
   * the press would vanish from its player's screen until the game reached that tick.
   */
  snapshot(): Snapshot {
    const t = this.state.t;
    return { in: this.tracks.map((tr) => tr.at(t)), ack: this.tracks.map((tr) => tr.qAt(t)), s: this.state };
  }
}

/** Client-side estimate of which tick the server is on. Fed by ping/pong. */
export class TickClock {
  offset = 0;
  rtt = 120;
  ready = false;
  private last = 0;

  /** `sentMs`/`nowMs` are local times of ping send and pong receive; `serverTick` is the tick in the pong. */
  sample(sentMs: number, nowMs: number, serverTick: number): void {
    const rtt = Math.max(0, nowMs - sentMs);
    const off = serverTick + rtt / 2 / TICK_MS - nowMs / TICK_MS;
    if (!this.ready) {
      this.rtt = rtt;
      this.offset = off;
      this.ready = true;
    } else {
      this.rtt = this.rtt * 0.8 + rtt * 0.2;
      // Big jumps mean the match restarted or the server skipped ahead: follow at once.
      this.offset = Math.abs(off - this.offset) > 20 ? off : this.offset * 0.9 + off * 0.1;
    }
  }

  /** Reset monotonic tracking, e.g. when a new match starts. */
  reset(): void {
    this.last = 0;
  }

  /**
   * Tick the client should display now: far enough ahead of the server that
   * an input pressed now reaches it before that tick is simulated.
   */
  target(nowMs: number): number {
    const lead = this.rtt / 2 / TICK_MS + 2;
    const t = Math.floor(nowMs / TICK_MS + this.offset + lead);
    // Never step backwards by a tick or two because of estimate jitter.
    if (t < this.last && this.last - t < 10) return this.last;
    this.last = t;
    return t;
  }
}

/** Client-side prediction: re-simulates forward from the newest server snapshot. */
export class Predictor {
  state: any = null;
  private fresh: Snapshot | null = null;
  private remote: number[] = [];
  private own = new InputTrack();
  private seq = 0;
  private lastInput = 0;
  private lastSfxTick = 0;

  /** `me` is the local player's slot, or -1 to watch without playing. */
  constructor(
    readonly game: GameDef,
    readonly me: number,
    readonly level: LevelData,
  ) {}

  private snapTick = -1;

  /** A snapshot arrived from the server. Older or duplicate snapshots are ignored. */
  onSnapshot(snap: Snapshot): void {
    const newest = this.fresh ? this.fresh.s.t : this.snapTick;
    if (snap.s.t <= newest) return;
    this.fresh = snap;
  }

  /**
   * Bring the predicted state up to `target`.
   * `input` is the local player's current mask; `send` transmits a change to the server;
   * `sfx` is called once per newly reached tick with that tick's sounds, and whose moments they were.
   */
  advance(
    target: number,
    input: number,
    send: (t: number, i: number, q: number) => void,
    sfx?: (names: string[], felt: Felt[]) => void,
  ): void {
    if (this.fresh) {
      const snap = this.fresh;
      this.fresh = null;
      this.state = snap.s;
      this.snapTick = snap.s.t;
      this.remote = snap.in;
      // Keep only inputs the server has not applied yet; they start right after the snapshot.
      const ack = snap.ack[this.me] ?? 0;
      // Someone who comes back to a match starts a new page: it numbers on from what the server last played of theirs.
      if (ack > this.seq) this.seq = ack;
      const pending = this.own.changes.filter((c) => c.q > ack);
      this.own = new InputTrack();
      this.own.base = snap.in[this.me] ?? 0;
      for (const c of pending) this.own.add(Math.max(c.t, this.snapTick + 1), c.i, c.q);
    }
    if (!this.state) return;
    const cap = this.snapTick + MAX_PREDICT;
    if (target > cap) target = cap;

    if (this.me >= 0 && input !== this.lastInput) {
      this.lastInput = input;
      const t = Math.max(target, this.state.t) + 1;
      const q = ++this.seq;
      this.own.add(t, input, q);
      send(t, input, q);
    }

    while (this.state.t < target) {
      const tick = this.state.t + 1;
      const inputs = this.remote.slice();
      if (this.me >= 0) inputs[this.me] = this.own.at(tick);
      stepGame(this.game, this.state, inputs, this.level);
      if (tick > this.lastSfxTick) {
        this.lastSfxTick = tick;
        if (sfx && (this.state.sfx.length || this.state.felt.length)) sfx(this.state.sfx, this.state.felt);
      }
    }
  }
}

/** Fixed-rate local simulation with no server (solo practice and editor test play). */
export class LocalSim {
  state: any;
  private acc = 0;
  private lastMs = -1;

  readonly level: LevelData;

  constructor(
    readonly game: GameDef,
    opts: InitOpts,
  ) {
    this.level = opts.level;
    this.state = game.init(opts);
  }

  advance(nowMs: number, inputs: number[], sfx?: (names: string[], felt: Felt[]) => void): void {
    if (this.lastMs < 0) this.lastMs = nowMs;
    this.acc += Math.min(250, nowMs - this.lastMs);
    this.lastMs = nowMs;
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      stepGame(this.game, this.state, inputs, this.level);
      if (sfx && (this.state.sfx.length || this.state.felt.length)) sfx(this.state.sfx, this.state.felt);
    }
  }
}
