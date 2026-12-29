/**
 * Rooms: a group of up to four players who join with a code, stay together in a
 * lobby and play matches. The room owns the authoritative simulation of the
 * current match and sends snapshots to everyone in it. The host can fill empty
 * seats with computer players.
 */
import { randomInt } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  CODE_ALPHABET, CODE_LENGTH, EMOTES, GAMES, PARTY_MIN_PLAYERS, SNAP_EVERY, ServerSim, TICK_MS, VOICE_FRAMES_PER_SECOND, getGame, isVoiceFrame, validateLevel,
  type C2S, type GameDef, type LevelData, type LevelPick, type PartyDo, type RoomState, type S2C,
} from '@retro/engine';
import { now, one, run } from './db.ts';
import { recordPlays } from './gallery.ts';
import { PartyNight } from './party.ts';
import { blockedPairs, hasBlocked, pairKey } from './safety.ts';
import { matchEnded, matchStarted, tally, type Most } from './stats.ts';
import { safeName } from './words.ts';

const MAX_MEMBERS = 4;
/** An empty room is kept this long so dropped players can come back. */
const EMPTY_GRACE_MS = 45_000;
/** Safety limit on one match. */
const MAX_MATCH_TICKS = 60 * 60 * 30;
/** Voice frames a player may send in a burst, and how fast that allowance refills: live speech plus some slack. */
const VOICE_BURST = VOICE_FRAMES_PER_SECOND * 2;
const VOICE_REFILL_PER_MS = (VOICE_FRAMES_PER_SECOND * 1.3) / 1000;
/** With this much already queued for a slow phone, its voice frames are skipped so the game itself keeps up. */
const VOICE_BACKLOG_BYTES = 48_000;

interface User {
  id: string;
  name: string;
  /** Here without a profile, under a name they typed. */
  guest: boolean;
  /** May speak in the room. See Room.voice for who may not. */
  canTalk: boolean;
  /** A computer player, see Room.setBot. It has a seat like anyone else, but no connection, and is never the host. */
  bot?: boolean;
}

interface Conn {
  ws: WebSocket;
  user: User | null;
  room: Room | null;
  /** Message counter for flood protection. */
  count: number;
  windowStart: number;
  lastEmote: number;
  /** Wants to receive other players' voices. */
  hear: boolean;
  voiceLeft: number;
  voiceAt: number;
}

interface Member {
  user: User;
  conn: Conn | null;
  /** Seat in the lobby, 0..3. */
  slot: number;
  /** Seat in the running match, or -1 when watching. */
  matchSlot: number;
}

const rooms = new Map<string, Room>();
/** Everyone connected, in a room or not. */
const conns = new Set<Conn>();
const NOT_FOUND = 'ROOM NOT FOUND. CHECK THE CODE.';

function send(conn: Conn | null, msg: S2C): void {
  if (conn && conn.ws.readyState === 1) conn.ws.send(JSON.stringify(msg));
}

function makeCode(): string {
  for (;;) {
    let c = '';
    for (let i = 0; i < CODE_LENGTH; i++) c += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
}

class Room {
  readonly code = makeCode();
  hostId: string;
  phase: RoomState['phase'] = 'lobby';
  members: Member[] = [];
  game: GameDef = GAMES[0];
  pick: LevelPick = { kind: 'builtin', index: 0 };
  levelName = GAMES[0].levels[0].name;
  /** Set while the room is having a party night: several games in a row, with points that add up. */
  party: PartyNight | null = null;

  private sim: ServerSim | null = null;
  private level: LevelData | null = null;
  private seed = 0;
  private matchPlayers = 0;
  /** Who plays the running match, by seat. A seat in the room can change hands before the match is over. */
  private matchNames: string[] = [];
  private timer: NodeJS.Timeout | null = null;
  private lastSnap = 0;
  private lastOver: Extract<S2C, { y: 'over' }> | null = null;
  private emptyTimer: NodeJS.Timeout | null = null;
  /** Pairs of members where one has blocked the other: they do not hear each other. See pairKey. */
  private apart = new Set<string>();
  /** True from the start of a match until it has been counted as over, for the day's totals. See stats.ts. */
  private counting = false;
  /** The party night whose start has been counted. */
  private countedNight: PartyNight | null = null;

  constructor(host: User) {
    this.hostId = host.id;
    rooms.set(this.code, this);
    tally('rooms');
  }

  state(): RoomState {
    return {
      code: this.code,
      host: this.hostId,
      phase: this.phase,
      players: this.members.map((m) => ({ id: m.user.id, name: m.user.name, slot: m.slot, on: !!m.conn || !!m.user.bot, guest: m.user.guest, bot: !!m.user.bot })),
      game: this.game.id,
      pick: this.pick,
      levelName: this.levelName,
      party: this.party?.state(this.members.map((m) => ({ id: m.user.id, name: m.user.name }))),
    };
  }

  broadcast(msg: S2C): void {
    const text = JSON.stringify(msg);
    for (const m of this.members) if (m.conn && m.conn.ws.readyState === 1) m.conn.ws.send(text);
  }

  private broadcastRoom(): void {
    this.broadcast({ y: 'room', room: this.state() });
  }

  tickNow(): number {
    return this.sim ? this.sim.tickAt(Date.now()) : 0;
  }

  // ------------------------------------------------------------ membership

  join(conn: Conn): string | null {
    const user = conn.user!;
    let m = this.members.find((x) => x.user.id === user.id);
    if (m) {
      // Same person on a new connection (reconnect or second device): the newest wins.
      if (m.conn && m.conn !== conn) {
        m.conn.room = null;
        send(m.conn, { y: 'err', msg: 'YOU JOINED FROM ANOTHER DEVICE.', fatal: true });
      }
      m.conn = conn;
      m.user = user;
    } else {
      // A host's room is closed to people they have blocked, and looks to them as if it did not exist.
      if (this.closedTo(user.id)) return NOT_FOUND;
      if (this.members.length >= MAX_MEMBERS) {
        // A computer player never keeps a person out: the one in the last seat makes room. In a running
        // match the computer plays that seat to the end, and the person watches until the next one.
        const cpu = this.members.filter((x) => x.user.bot).sort((a, b) => b.slot - a.slot)[0];
        if (!cpu) return 'ROOM IS FULL.';
        this.members = this.members.filter((x) => x !== cpu);
        // Its points of a party night go with it: the next computer player to sit down starts from nothing.
        this.party?.forget(cpu.user.id);
      }
      const taken = new Set(this.members.map((x) => x.slot));
      let slot = 0;
      while (taken.has(slot)) slot++;
      m = { user, conn, slot, matchSlot: -1 };
      this.members.push(m);
      this.checkBlocks();
    }
    conn.room = this;
    if (this.emptyTimer) {
      clearTimeout(this.emptyTimer);
      this.emptyTimer = null;
    }
    if (!this.members.some((x) => x.user.id === this.hostId && x.conn)) this.hostId = user.id;
    noteMost();
    this.broadcastRoom();
    if (this.phase !== 'lobby' && this.level) {
      send(conn, { y: 'start', game: this.game.id, level: this.level, players: this.matchPlayers, seed: this.seed, slot: m.matchSlot });
      if (this.sim) send(conn, { y: 'snap', ...this.sim.snapshot() });
      if (this.phase === 'results' && this.lastOver) send(conn, this.lastOver);
    }
    return null;
  }

  /** Connection dropped or the player chose to leave. */
  drop(conn: Conn, explicit: boolean): void {
    const m = this.members.find((x) => x.conn === conn);
    conn.room = null;
    if (!m) return;
    m.conn = null;
    if (this.sim && m.matchSlot >= 0) this.sim.release(m.matchSlot);
    // In the lobby a seat is freed at once; mid-match it is held so the player can return.
    if (this.phase === 'lobby' || explicit) this.members = this.members.filter((x) => x !== m);
    const connected = this.members.filter((x) => x.conn);
    if (connected.length === 0) {
      if (!this.emptyTimer) this.emptyTimer = setTimeout(() => this.destroyIfEmpty(), EMPTY_GRACE_MS);
    } else if (!connected.some((x) => x.user.id === this.hostId)) {
      this.hostId = connected[0].user.id;
    }
    this.broadcastRoom();
  }

  closedTo(userId: string): boolean {
    return hasBlocked(this.hostId, userId);
  }

  checkBlocks(): void {
    this.apart = blockedPairs(this.members.map((m) => m.user.id));
  }

  /** Take someone out of the room whether or not they are connected at this moment. */
  remove(userId: string, why: string): void {
    // Their points of a party night go too, also when they have already left the room.
    const hadPoints = this.party?.forget(userId) ?? false;
    const m = this.members.find((x) => x.user.id === userId);
    if (!m) {
      if (hadPoints) this.broadcastRoom();
      return;
    }
    if (m.conn) {
      const conn = m.conn;
      this.drop(conn, true);
      send(conn, { y: 'err', msg: why, fatal: true });
    } else {
      this.members = this.members.filter((x) => x !== m);
      this.broadcastRoom();
    }
  }

  private destroyIfEmpty(): void {
    this.emptyTimer = null;
    if (this.members.some((x) => x.conn)) return;
    this.matchOver(false);
    this.stopLoop();
    rooms.delete(this.code);
  }

  /** End the room for everyone at once, giving those still connected the reason. Returns how many were told. */
  end(why: string): number {
    this.matchOver(false);
    this.stopLoop();
    if (this.emptyTimer) clearTimeout(this.emptyTimer);
    this.emptyTimer = null;
    rooms.delete(this.code);
    let told = 0;
    for (const m of this.members) {
      if (!m.conn) continue;
      m.conn.room = null;
      send(m.conn, { y: 'err', msg: why, fatal: true });
      told++;
    }
    this.members = [];
    return told;
  }

  // ------------------------------------------------------------ lobby

  choose(conn: Conn, gameId: string, pick: LevelPick): void {
    // On a party night the games come from its list.
    if (conn.user!.id !== this.hostId || this.phase !== 'lobby' || this.party) return;
    const g = getGame(gameId);
    if (!g || !pick || typeof pick !== 'object') return;
    if (pick.kind === 'builtin') {
      const i = Number(pick.index);
      if (!Number.isInteger(i) || i < 0 || i >= g.levels.length) return;
      this.pick = { kind: 'builtin', index: i };
      this.levelName = g.levels[i].name;
    } else if (pick.kind === 'random') {
      const d = Math.max(1, Math.min(5, Math.round(Number(pick.difficulty) || 2)));
      this.pick = { kind: 'random', difficulty: d };
      this.levelName = `RANDOM (LV ${d})`;
    } else if (pick.kind === 'community') {
      const row = one<{ id: number; name: string; game: string; status: string; creator_id: string }>(
        'SELECT id, name, game, status, creator_id FROM levels WHERE id = ?', Number(pick.id) || 0);
      // Published levels are open to all; a creator can also play their own drafts.
      if (!row || row.game !== g.id || (row.status !== 'published' && row.creator_id !== conn.user!.id)) {
        return send(conn, { y: 'err', msg: 'THAT LEVEL IS NOT AVAILABLE.' });
      }
      this.pick = { kind: 'community', id: row.id };
      this.levelName = row.name;
    } else return;
    this.game = g;
    this.broadcastRoom();
  }

  /**
   * The host fills the empty seat `slot` with a computer player, or takes the one sitting there out again.
   * In the lobby only: a match keeps the seats it started with.
   */
  setBot(conn: Conn, slot: number, on: boolean): void {
    if (conn.user!.id !== this.hostId || this.phase !== 'lobby') return;
    if (!Number.isInteger(slot) || slot < 0 || slot >= MAX_MEMBERS) return;
    const there = this.members.find((m) => m.slot === slot);
    if (on) {
      if (there || this.members.length >= this.game.maxPlayers) return;
      let n = 1;
      while (this.members.some((m) => m.user.id === `bot:${n}`)) n++;
      // The colon keeps these apart from account ids, as it does for people without a profile. A computer
      // player counts as one of those wherever that matters: no voice, no leaderboard, nobody to block or report.
      const user: User = { id: `bot:${n}`, name: `CPU ${n}`, guest: true, canTalk: false, bot: true };
      this.members.push({ user, conn: null, slot, matchSlot: -1 });
    } else {
      if (!there?.user.bot) return;
      this.members = this.members.filter((m) => m !== there);
      this.party?.forget(there.user.id);
    }
    this.broadcastRoom();
  }

  private resolveLevel(): LevelData | string {
    const g = this.game;
    if (this.pick.kind === 'builtin') return g.levels[this.pick.index] ?? g.levels[0];
    if (this.pick.kind === 'random') return g.generate(randomInt(0x7fffffff), this.pick.difficulty);
    const row = one<{ data: string }>('SELECT data FROM levels WHERE id = ?', this.pick.id);
    if (!row) return 'THAT LEVEL WAS REMOVED.';
    let lv: LevelData;
    try {
      lv = JSON.parse(row.data);
    } catch {
      return 'THAT LEVEL IS DAMAGED.';
    }
    const errs = validateLevel(g, lv);
    if (errs.length) return `LEVEL NOT PLAYABLE: ${errs[0]}`.toUpperCase();
    return lv;
  }

  start(conn: Conn): void {
    if (conn.user!.id !== this.hostId || this.phase === 'play') return;
    // On a party night each game is played once, and the way on from its results leads through the lobby.
    if (this.party && this.phase !== 'lobby') return;
    // Seats of players who never came back are dropped before a new match.
    this.members = this.members.filter((m) => m.conn || m.user.bot);
    if (this.party && !this.partyGame(conn, this.party)) return;
    const g = this.game;
    if (this.members.length < g.minPlayers) return send(conn, { y: 'err', msg: `NEEDS ${g.minPlayers}+ PLAYERS.` });
    if (this.members.length > g.maxPlayers) return send(conn, { y: 'err', msg: `${g.name} IS FOR UP TO ${g.maxPlayers} PLAYERS.` });
    const level = this.resolveLevel();
    if (typeof level === 'string') return send(conn, { y: 'err', msg: level });

    this.members.sort((a, b) => a.slot - b.slot);
    this.members.forEach((m, i) => {
      m.slot = i;
      m.matchSlot = i;
    });
    this.level = level;
    this.levelName = this.pick.kind === 'random' ? this.levelName : level.name;
    this.seed = randomInt(0x7fffffff);
    this.matchPlayers = this.members.length;
    this.matchNames = this.members.map((m) => m.user.name);
    // A community level counts each profile that plays it once. See gallery.ts for who is left out.
    if (this.pick.kind === 'community') recordPlays(this.pick.id, this.members.filter((m) => !m.user.guest && !m.user.bot).map((m) => m.user.id));
    const bots = this.members.filter((m) => m.user.bot).map((m) => m.matchSlot);
    this.sim = new ServerSim(g, { level, players: this.matchPlayers, seed: this.seed }, Date.now(), bots);
    this.lastSnap = 0;
    this.lastOver = null;
    this.phase = 'play';
    this.broadcastRoom();
    for (const m of this.members) {
      send(m.conn, { y: 'start', game: g.id, level, players: this.matchPlayers, seed: this.seed, slot: m.matchSlot });
    }
    this.broadcast({ y: 'snap', ...this.sim.snapshot() });
    this.stopLoop();
    this.timer = setInterval(() => this.tick(), TICK_MS);
    // For the day's totals: one more match of this game, and a party night the first time one of its games starts.
    this.counting = true;
    matchStarted(g.id, this.matchPlayers - bots.length, bots.length);
    if (this.party && this.countedNight !== this.party) {
      this.countedNight = this.party;
      tally('nights');
    }
    noteMost();
  }

  /** The running match is over: played to its end, or left before it. Counted once, for the day's totals. */
  private matchOver(finished: boolean): void {
    if (!this.counting) return;
    this.counting = false;
    matchEnded(this.game.id, finished, ((this.sim?.state.t ?? 0) * TICK_MS) / 1000);
  }

  next(conn: Conn): void {
    if (conn.user!.id !== this.hostId || this.phase !== 'results') return;
    if (this.party) return this.toLobby(conn);
    if (this.pick.kind !== 'builtin' || this.pick.index + 1 >= this.game.levels.length) return;
    this.pick = { kind: 'builtin', index: this.pick.index + 1 };
    this.levelName = this.game.levels[this.pick.index].name;
    this.start(conn);
  }

  toLobby(conn: Conn): void {
    if (conn.user!.id !== this.hostId || this.phase === 'lobby') return;
    this.matchOver(false);
    this.stopLoop();
    this.sim = null;
    this.level = null;
    this.lastOver = null;
    this.phase = 'lobby';
    this.members = this.members.filter((m) => m.conn || m.user.bot);
    this.members.sort((a, b) => a.slot - b.slot);
    this.members.forEach((m, i) => {
      m.slot = i;
      m.matchSlot = -1;
    });
    if (this.pick.kind === 'builtin') this.levelName = this.game.levels[this.pick.index].name;
    this.broadcastRoom();
  }

  // ------------------------------------------------------------ party night

  /** The host sets up, changes or ends a party night. See PartyDo. */
  partyDo(conn: Conn, msg: PartyDo): void {
    if (conn.user!.id !== this.hostId || this.phase !== 'lobby') return;
    const night = this.party;
    if (msg.do === 'on') this.party = night ?? new PartyNight();
    else if (msg.do === 'off') this.party = null;
    else if (!night) return;
    else if (msg.do === 'new') this.party = new PartyNight(night.size);
    else if (msg.do === 'shuffle') night.redraw();
    else if (msg.do === 'size') night.redraw(Number(msg.n));
    else if (msg.do === 'put') night.put(Number(msg.i), String(msg.game));
    else return;
    this.broadcastRoom();
  }

  /** Make the next game of the night the room's game. False when there is nothing to start. */
  private partyGame(conn: Conn, night: PartyNight): boolean {
    if (night.done === 0 && this.members.length < PARTY_MIN_PLAYERS) {
      send(conn, { y: 'err', msg: `PARTY NIGHT NEEDS ${PARTY_MIN_PLAYERS}+ PLAYERS.` });
      return false;
    }
    const up = night.upNext(this.members.length);
    if (up.note) this.broadcast({ y: 'err', msg: up.note });
    if (!up.game) {
      // Nothing is left that these players could play. The night is over, and the lobby shows who won it.
      this.broadcastRoom();
      return false;
    }
    this.game = up.game;
    this.pick = { kind: 'builtin', index: up.level };
    this.levelName = up.game.levels[up.level].name;
    return true;
  }

  // ------------------------------------------------------------ match

  input(conn: Conn, t: number, i: number, q: number): void {
    if (this.phase !== 'play' || !this.sim) return;
    const m = this.members.find((x) => x.conn === conn);
    if (!m || m.matchSlot < 0) return;
    if (!Number.isFinite(t) || !Number.isFinite(i) || !Number.isFinite(q)) return;
    this.sim.input(m.matchSlot, t, i | 0, q | 0);
  }

  private stopLoop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private tick(): void {
    const sim = this.sim;
    if (!sim || this.phase !== 'play') return this.stopLoop();
    if (sim.advanceTo(Date.now()) === 0) return;
    const st = this.game.status(sim.state);
    if (st.over || sim.state.t > MAX_MATCH_TICKS) return this.finish(st.won, st.scores, st.winner);
    if (sim.state.t - this.lastSnap >= SNAP_EVERY) {
      this.lastSnap = sim.state.t;
      this.broadcast({ y: 'snap', ...sim.snapshot() });
    }
  }

  private finish(won: boolean, scores: number[], winner: number | undefined): void {
    const sim = this.sim!;
    this.matchOver(true);
    this.stopLoop();
    this.phase = 'results';
    this.broadcast({ y: 'snap', ...sim.snapshot() });
    const canNext = !this.party && this.game.coop && won && this.pick.kind === 'builtin' && this.pick.index + 1 < this.game.levels.length;
    // On a party night the game is worth points to whoever sat in each seat and is still in the room.
    const party = this.party?.score(this.game, { won, scores, winner }, scores.map((_, slot) => {
      const m = this.members.find((x) => x.matchSlot === slot);
      return m ? { id: m.user.id, name: m.user.name } : null;
    }));
    this.lastOver = { y: 'over', won, winner, scores, names: this.matchNames, canNext, coop: this.game.coop, ...(party ? { party } : {}) };
    this.broadcast(this.lastOver);
    this.broadcastRoom();

    // Scores count for the leaderboard only on fixed levels, and only for accounts. A computer player has none.
    const key = this.pick.kind === 'builtin' ? `b${this.pick.index}` : this.pick.kind === 'community' ? `c${this.pick.id}` : '';
    if (!key) return;
    for (const m of this.members) {
      if (m.matchSlot < 0 || m.user.guest) continue;
      const score = Math.max(0, Math.floor(scores[m.matchSlot] ?? 0));
      const didWin = this.game.coop ? won : winner === m.matchSlot;
      // Only for accounts that still exist: one can be deleted on another device while its match runs.
      run('INSERT INTO scores (user_id, game, level_key, score, players, won, created_at) SELECT id, ?, ?, ?, ?, ?, ? FROM users WHERE id = ?',
        this.game.id, key, score, this.matchPlayers, didWin ? 1 : 0, now(), m.user.id);
    }
  }

  emote(conn: Conn, e: number): void {
    const m = this.members.find((x) => x.conn === conn);
    if (!m || !Number.isInteger(e) || e < 0 || e >= EMOTES.length) return;
    const t = Date.now();
    if (t - conn.lastEmote < 700) return;
    conn.lastEmote = t;
    send(conn, { y: 'emote', slot: m.slot, e });
    this.toOthers(m, { y: 'emote', slot: m.slot, e });
  }

  // ------------------------------------------------------------ walkie-talkie

  /**
   * Voices are passed straight on to the others in the room. Nothing is recorded or kept.
   * Two kinds of player can listen but not speak. Someone without a profile could not be blocked or
   * reported. A guest profile that has not agreed to the terms yet has not been told the rules for voice.
   */
  voice(conn: Conn, d: unknown): void {
    const m = this.members.find((x) => x.conn === conn);
    if (!m || !m.user.canTalk || !isVoiceFrame(d)) return;
    const t = Date.now();
    conn.voiceLeft = Math.min(VOICE_BURST, conn.voiceLeft + (t - conn.voiceAt) * VOICE_REFILL_PER_MS);
    conn.voiceAt = t;
    if (conn.voiceLeft < 1) return;
    conn.voiceLeft--;
    this.toOthers(m, { y: 'v', slot: m.slot, d });
  }

  voiceEnd(conn: Conn): void {
    const m = this.members.find((x) => x.conn === conn);
    if (m) this.toOthers(m, { y: 'vend', slot: m.slot });
  }

  /** Pass on something one player said to the rest of the room, except where a block stands between them. */
  private toOthers(from: Member, msg: S2C): void {
    const text = JSON.stringify(msg);
    for (const m of this.members) {
      if (m === from || !m.conn || m.conn.ws.readyState !== 1 || this.apart.has(pairKey(from.user.id, m.user.id))) continue;
      if (msg.y !== 'emote' && (!m.conn.hear || m.conn.ws.bufferedAmount > VOICE_BACKLOG_BYTES)) continue;
      m.conn.ws.send(text);
    }
  }
}

// ---------------------------------------------------------------- connections

export interface RoomDeps {
  /** Resolve a session token to a user, or null. `canTalk` is false for a guest profile that has not agreed to the terms. */
  userForToken(token: string): { id: string; name: string; canTalk: boolean } | null;
  allowGuests: boolean;
}

export function handleSocket(ws: WebSocket, deps: RoomDeps): void {
  const conn: Conn = { ws, user: null, room: null, count: 0, windowStart: Date.now(), lastEmote: 0, hear: true, voiceLeft: VOICE_BURST, voiceAt: Date.now() };
  conns.add(conn);

  ws.on('message', (data, isBinary) => {
    if (isBinary) return;
    // Flood protection: a real client sends a few dozen messages a second at most.
    const t = Date.now();
    if (t - conn.windowStart > 1000) {
      conn.windowStart = t;
      conn.count = 0;
    }
    if (++conn.count > 240) return ws.close(1008, 'flood');
    const text = data.toString();
    if (text.length > 2048) return;
    let msg: C2S;
    try {
      msg = JSON.parse(text);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    try {
      onMessage(conn, msg, deps);
    } catch (e) {
      console.error('room message failed', e);
    }
  });

  ws.on('close', () => {
    conns.delete(conn);
    conn.room?.drop(conn, false);
  });
  ws.on('error', () => ws.close());
}

function onMessage(conn: Conn, msg: C2S, deps: RoomDeps): void {
  if (msg.y === 'hello') {
    if (typeof msg.token === 'string' && msg.token) {
      const u = deps.userForToken(msg.token);
      if (!u) return send(conn, { y: 'err', msg: 'PLEASE SIGN IN AGAIN.', fatal: true });
      conn.user = { id: u.id, name: u.name.toUpperCase().slice(0, 14), guest: false, canTalk: u.canTalk };
    } else {
      if (!deps.allowGuests) return send(conn, { y: 'err', msg: 'SIGN IN TO PLAY.', fatal: true });
      const typed = String(msg.guest ?? 'PLAYER').replace(/[^\w \-!?.]/g, '').trim().toUpperCase().slice(0, 14) || 'PLAYER';
      const name = safeName(typed, 'PLAYER');
      const gid = String(msg.gid ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16) || Math.random().toString(36).slice(2, 12);
      // The colon keeps these apart from account ids, which never contain one.
      conn.user = { id: `guest:${gid}`, name, guest: true, canTalk: false };
    }
    return send(conn, { y: 'welcome', id: conn.user.id, name: conn.user.name, guest: conn.user.guest });
  }
  if (msg.y === 'ping') {
    return send(conn, { y: 'pong', c: Number(msg.c) || 0, k: conn.room ? conn.room.tickNow() : 0 });
  }
  if (!conn.user) return;

  switch (msg.y) {
    case 'create': {
      conn.room?.drop(conn, true);
      const room = new Room(conn.user);
      room.join(conn);
      break;
    }
    case 'join': {
      const code = String(msg.code ?? '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) return send(conn, { y: 'err', msg: NOT_FOUND, fatal: true });
      if (conn.room && conn.room !== room) conn.room.drop(conn, true);
      const problem = room.join(conn);
      if (problem) send(conn, { y: 'err', msg: problem, fatal: true });
      break;
    }
    case 'pick':
      conn.room?.choose(conn, String(msg.game), msg.pick);
      break;
    case 'bot':
      conn.room?.setBot(conn, Number(msg.slot), msg.on === true);
      break;
    case 'start':
      conn.room?.start(conn);
      break;
    case 'next':
      conn.room?.next(conn);
      break;
    case 'lobby':
      conn.room?.toLobby(conn);
      break;
    case 'party':
      conn.room?.partyDo(conn, msg);
      break;
    case 'in':
      conn.room?.input(conn, msg.t, msg.i, msg.q);
      break;
    case 'emote':
      conn.room?.emote(conn, msg.e);
      break;
    case 'v':
      conn.room?.voice(conn, msg.d);
      break;
    case 'vend':
      conn.room?.voiceEnd(conn);
      break;
    case 'hear':
      conn.hear = msg.on === true;
      break;
    case 'leave':
      conn.room?.drop(conn, true);
      send(conn, { y: 'left' });
      break;
  }
}

// ---------------------------------------------------------------- lookups for the REST API

export interface RoomSummary {
  code: string;
  game: string;
  gameName: string;
  phase: string;
  players: number;
}

function summary(r: Room): RoomSummary {
  return { code: r.code, game: r.game.id, gameName: r.game.name, phase: r.phase, players: r.members.filter((m) => m.conn).length };
}

/** The room a user is currently connected to, if any. */
export function roomOfUser(userId: string): RoomSummary | null {
  for (const r of rooms.values()) if (r.members.some((m) => m.user.id === userId && m.conn)) return summary(r);
  return null;
}

export function roomByCode(code: string): RoomSummary | null {
  const r = rooms.get(code.toUpperCase());
  return r ? summary(r) : null;
}

export function roomStats(): Most {
  let players = 0;
  let playing = 0;
  for (const r of rooms.values()) {
    players += r.members.filter((m) => m.conn).length;
    if (r.phase === 'play') playing++;
  }
  return { rooms: rooms.size, players, playing };
}

/** The most there has been at one moment since takeMost was last called: rooms open, people in them, matches running. */
let most: Most = { rooms: 0, players: 0, playing: 0 };

/** Called whenever one of the three has just gone up: someone has come into a room, or a match has started. */
function noteMost(): void {
  const s = roomStats();
  most = { rooms: Math.max(most.rooms, s.rooms), players: Math.max(most.players, s.players), playing: Math.max(most.playing, s.playing) };
}

/**
 * The fullest moment since this was last asked, for the day's totals (stats.ts), which ask once a minute.
 * The next count starts from how things stand now.
 */
export function takeMost(): Most {
  noteMost();
  const was = most;
  most = roomStats();
  return was;
}

/** True when the room's host has blocked this user, who should then be told that there is no such room. */
export function closedTo(code: string, userId: string): boolean {
  return !!rooms.get(code)?.closedTo(userId);
}

/** Someone blocked or unblocked someone else. Takes effect at once in a room they share. */
export function blocksChanged(userId: string, otherId: string): void {
  for (const r of rooms.values()) {
    if ([userId, otherId].every((id) => r.members.some((m) => m.user.id === id))) r.checkBlocks();
    // Also when the other has left already: the points they made on the host's party night go with them.
    if (r.hostId === userId && r.closedTo(otherId)) r.remove(otherId, 'YOU ARE NO LONGER IN THIS ROOM.');
  }
}

/**
 * The server is stopping. Rooms live in this process, so every one of them ends with it: the players are
 * told why, matches stop where they are, and every connection is closed. Returns how many players were told.
 */
export function endAllRooms(why: string): number {
  let told = 0;
  for (const r of [...rooms.values()]) told += r.end(why);
  // 1012 is the WebSocket code for a server that is restarting.
  for (const c of [...conns]) c.ws.close(1012, 'restarting');
  return told;
}

/** A guest profile has just agreed to the terms: it may talk at once, in the room it is already in. */
export function agreedInRooms(userId: string): void {
  for (const c of conns) if (c.user?.id === userId) c.user.canTalk = true;
  // A seat keeps the player as they were when they sat down, which can be an older connection's copy.
  for (const r of rooms.values()) for (const m of r.members) if (m.user.id === userId) m.user.canTalk = true;
}

/** The account is gone or suspended: take the person out of every room and stop them opening another. */
export function removeFromRooms(userId: string, why: string): void {
  for (const r of rooms.values()) r.remove(userId, why);
  for (const c of conns) if (c.user?.id === userId) c.user = null;
}
