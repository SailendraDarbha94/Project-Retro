/**
 * Analytics for the admin pages: how many people play, what they play and how busy the server is.
 *
 * Everything kept here is a total for a day: how many profiles were made, how many matches of a game were
 * played and for how long, the most people in rooms at one moment. No row says who was counted and nothing
 * in this file writes a player's id, so a total cannot be traced back to anyone and there is nothing to
 * clean up when an account is deleted. The privacy policy says so too (apps/web/src/pages/Privacy.tsx):
 * a change to what is counted here needs a change there.
 *
 * Days are counted in UTC, like the month of the AI budget, so a day means the same wherever the server
 * runs. Counting starts on the day this version first runs. Earlier days have no rows.
 *
 * Counting must never get in the way of play. What happens in a room is only added up in memory there and
 * written once a minute, in one go, and a total that cannot be written is reported and tried again.
 */
import { totalmem } from 'node:os';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { GAMES } from '@retro/engine';
import { all, now, one, run, tx } from './db.ts';

const DAY_MS = 86_400_000;
/** The day a moment falls on: whole days since 1 January 1970, in UTC. */
export const dayOf = (t: number): number => Math.floor(t / DAY_MS);

/** Added up over a day. */
const COUNTED = ['profiles', 'accounts', 'deleted', 'rooms', 'nights'] as const;
/** Added up over a day for each game. `seconds` is how long its matches ran. */
const COUNTED_BY_GAME = ['matches', 'finished', 'people', 'cpus', 'seconds'] as const;
/**
 * Of these a day keeps the highest value it saw: profiles seen that day, people in rooms at one moment,
 * matches running at one moment, and the worst minute's processor use (in thousandths of one core), delay
 * (milliseconds) and memory (megabytes). `inRoomsCpu` goes with `inRooms`: the processor use in the minute
 * the most people were in rooms.
 */
const HIGHEST = ['active', 'inRooms', 'inRoomsCpu', 'atOnce', 'cpu', 'late', 'memory'] as const;

type Counted = (typeof COUNTED)[number];
type CountedByGame = (typeof COUNTED_BY_GAME)[number];
type Highest = (typeof HIGHEST)[number];

/** Everything a row of day_totals can be about. */
export const WHAT: readonly string[] = [...COUNTED, ...COUNTED_BY_GAME, ...HIGHEST];

// ---------------------------------------------------------------- counting

/** What has happened since the last write, by day, thing and game. */
const waiting = new Map<string, number>();

function count(what: Counted | CountedByGame, game: string, by: number): void {
  if (!(by > 0)) return;
  // The day is taken now, not when it is written, so that the minute around midnight lands on the right day.
  const key = `${dayOf(now())} ${what} ${game}`;
  waiting.set(key, (waiting.get(key) ?? 0) + Math.round(by));
}

/**
 * Something that is counted once a day has happened: a profile was made (`profiles`), a profile became an
 * account with a username and password or was made as one (`accounts`), a profile was deleted, a room
 * was opened, a party night began.
 */
export function tally(what: Counted): void {
  count(what, '', 1);
}

/** A match has started: of which game, and how many people and computer players are in it. */
export function matchStarted(game: string, people: number, cpus: number): void {
  count('matches', game, 1);
  count('people', game, people);
  count('cpus', game, cpus);
}

/** That match is over after `seconds` of play: played to its end, or left before it. */
export function matchEnded(game: string, finished: boolean, seconds: number): void {
  if (finished) count('finished', game, 1);
  count('seconds', game, seconds);
}

const UPSERT = 'INSERT INTO day_totals (day, what, game, n) VALUES (?, ?, ?, ?) ON CONFLICT (day, what, game) DO UPDATE SET n =';
const add = (day: number, what: string, game: string, n: number) => run(`${UPSERT} n + excluded.n`, day, what, game, n);
const atLeast = (day: number, what: Highest, n: number) => run(`${UPSERT} MAX(n, excluded.n)`, day, what, '', Math.round(n));
const set = (day: number, what: Highest, n: number) => run(`${UPSERT} excluded.n`, day, what, '', Math.round(n));

/** Write what has been added up in memory, and whatever `more` adds, as one change. What cannot be written stays for the next try. */
function write(more: () => void = () => {}): void {
  try {
    tx(() => {
      for (const [key, n] of waiting) {
        const [day, what, game] = key.split(' ');
        add(Number(day), what, game, n);
      }
      more();
    });
    waiting.clear();
  } catch (e) {
    console.error(`The totals for the Analytics page could not be written: ${e instanceof Error ? e.message : e}`);
  }
}

// ---------------------------------------------------------------- measuring

/** The most there was at one moment since this was last asked: rooms open, people in them, matches running. See takeMost in rooms.ts. */
export interface Most {
  rooms: number;
  players: number;
  playing: number;
}

/** How hard the server worked over the last minute. */
export interface Reading {
  /** Processor time used, in thousandths of one core. The server does its work on one core, so 1000 is all it has. */
  cpu: number;
  /** How late the server got to its next job in its slowest moments, in milliseconds. A game moves every 17. */
  late: number;
  /** Memory in use, in megabytes. */
  memory: number;
}

let lastReading: (Reading & { at: number }) | null = null;

/**
 * How many profiles have been seen since a moment. Admins are left out, here and where profiles that came
 * back are counted: looking at the admin pages is being seen too, and would add to the numbers it shows.
 */
const seenSince = (t: number): number => one<{ n: number }>('SELECT COUNT(*) AS n FROM users WHERE last_seen >= ? AND is_admin = 0', t)!.n;
const kept = (day: number, what: Highest): number => one<{ n: number }>("SELECT n FROM day_totals WHERE day = ? AND what = ? AND game = ''", day, what)?.n ?? 0;

/** Once a minute: write what was counted, and keep today's highest of everything that goes up and down. */
export function sample(most: Most, reading: Reading): void {
  lastReading = { cpu: Math.round(reading.cpu), late: Math.round(reading.late), memory: Math.round(reading.memory), at: now() };
  const day = dayOf(now());
  write(() => {
    atLeast(day, 'active', seenSince(day * DAY_MS));
    atLeast(day, 'atOnce', most.playing);
    atLeast(day, 'cpu', reading.cpu);
    atLeast(day, 'late', reading.late);
    atLeast(day, 'memory', reading.memory);
    // The processor use that goes with the day's fullest moment is the one of that minute. Where the same
    // number of people was reached twice, the busier minute counts.
    const before = kept(day, 'inRooms');
    if (most.players > before) {
      set(day, 'inRooms', most.players);
      set(day, 'inRoomsCpu', reading.cpu);
    } else {
      atLeast(day, 'inRooms', most.players);
      if (most.players === before && before > 0) atLeast(day, 'inRoomsCpu', reading.cpu);
    }
  });
}

const SAMPLE_MS = 60_000;
/** How finely the delay is measured. */
const LOOP_MS = 20;
/** A delay counts when one job in a hundred was at least that late, so that a single hiccup in a minute does not. */
const LOOP_PERCENTILE = 99;

/**
 * Start measuring this process once a minute, for as long as the server runs. `most` hands over the fullest
 * moment of the minute (takeMost in rooms.ts; passed in because rooms.ts counts through this file).
 * The function that comes back stops the measuring and writes what is still in memory.
 */
export function startCounting(most: () => Most): () => void {
  const loop = monitorEventLoopDelay({ resolution: LOOP_MS });
  loop.enable();
  let cpu = process.cpuUsage();
  let at = performance.now();
  const timer = setInterval(() => {
    const used = process.cpuUsage(cpu);
    const ms = performance.now() - at;
    cpu = process.cpuUsage();
    at = performance.now();
    // The meter reports the time from one of its checks to the next, which is LOOP_MS when nothing is late.
    const late = loop.count ? Math.max(0, loop.percentile(LOOP_PERCENTILE) / 1e6 - LOOP_MS) : 0;
    loop.reset();
    sample(most(), {
      cpu: ms > 0 ? ((used.user + used.system) / 1000 / ms) * 1000 : 0,
      late,
      memory: process.memoryUsage.rss() / 2 ** 20,
    });
  }, SAMPLE_MS);
  // Never a reason to keep the process alive: the server itself is.
  timer.unref();
  return () => {
    clearInterval(timer);
    loop.disable();
    write();
  };
}

// ---------------------------------------------------------------- reading

/**
 * Where "busy" and "near its limit" begin, for the busiest minute of a day: processor use in thousandths
 * of one core, and delay in milliseconds. First guesses that no real load has tested yet. A game moves
 * 60 times a second, so a delay of 50 ms is three moves late, which players see as stutter.
 */
export const LIMITS = { cpuBusy: 500, cpuFull: 800, lateBusy: 20, lateFull: 50 } as const;

/** The estimate of how many people fit needs a minute at least this full and this busy, or it is only noise. */
export const ESTIMATE_FROM = { people: 8, cpu: 50 } as const;

/** A profile "came back" when it was seen again this long after it was made, and is asked only once it is this old. */
const BACK_AFTER_MS = 12 * 3600_000;
const BACK_ASKED_MS = DAY_MS;

/** The periods the page offers, in days. The middle one is what it opens with. */
export const PERIODS = [7, 30, 90] as const;

type Mark = { n: number; day: number } | null;

export interface DayTotals {
  day: number;
  /** Profiles seen that day. */
  active: number;
  profiles: number;
  accounts: number;
  deleted: number;
  rooms: number;
  nights: number;
  matches: number;
  finished: number;
  seconds: number;
  /** The most people in rooms, and the most matches running, at one moment of the day. */
  inRooms: number;
  atOnce: number;
  /** The day's worst minute, or null for a day on which the server was not measured. */
  cpu: number | null;
  late: number | null;
  memory: number | null;
}

export interface GameTotals {
  id: string;
  name: string;
  matches: number;
  finished: number;
  people: number;
  cpus: number;
  seconds: number;
}

export interface Analytics {
  /** The period: this many days, ending with `today`. */
  days: number;
  today: number;
  /** The first day anything was counted, or null when nothing has been yet. */
  since: number | null;
  players: {
    /** Profiles seen today, in the last 7 days and in the last 30. */
    today: number;
    week: number;
    month: number;
    /** Of the profiles made in the period at least a day ago (`made`), those seen again half a day or more after they were made. */
    made: number;
    back: number;
  };
  totals: Record<Counted | CountedByGame, number>;
  perDay: DayTotals[];
  /** Every game, the most played first. */
  games: GameTotals[];
  server: {
    startedAt: number;
    /** The memory of the machine, or of the container the server runs in, in megabytes. */
    memoryTotal: number;
    now: { people: number; rooms: number; matches: number; reading: (Reading & { at: number }) | null };
    /** The fullest moments of the period. */
    most: { inRooms: Mark; atOnce: Mark };
    /** The worst minutes of the period, and what they make of it. Null before the first minute has been measured. */
    worst: { cpu: Mark; late: Mark };
    state: 'calm' | 'busy' | 'full' | null;
    /** About how many people can play at once, worked out from the fullest moment of the period. Null while that was too quiet to tell. */
    roomFor: { people: number; from: { day: number; people: number; cpu: number } } | null;
    limits: typeof LIMITS;
    estimateFrom: typeof ESTIMATE_FROM;
  };
}

/** How busy the worst minute makes the server. */
export function stateOf(cpu: number, late: number): 'calm' | 'busy' | 'full' {
  if (cpu >= LIMITS.cpuFull || late >= LIMITS.lateFull) return 'full';
  if (cpu >= LIMITS.cpuBusy || late >= LIMITS.lateBusy) return 'busy';
  return 'calm';
}

/**
 * About how many people can play at once, from one minute in which `people` were in rooms and the processor
 * was used this much: the same share for everyone, up to the use that counts as the limit. Rounded down to
 * two figures, since it is no more exact than that. A minute that was over the limit gives fewer people
 * than were there.
 */
export function roomFor(people: number, cpu: number): number | null {
  if (people < ESTIMATE_FROM.people || cpu < ESTIMATE_FROM.cpu) return null;
  const n = (people * LIMITS.cpuFull) / cpu;
  const step = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 1);
  const rounded = Math.floor(n / step) * step;
  // A minute below the limit shows room for at least the people who were there, whatever the rounding says.
  return cpu < LIMITS.cpuFull ? Math.max(people, rounded) : rounded;
}

/** The machine's memory in megabytes. A container can be given less than the machine has. */
function memoryTotal(): number {
  const all = totalmem();
  const given = process.constrainedMemory();
  return Math.round((given > 0 && given < all ? given : all) / 2 ** 20);
}

/** Everything the Analytics tab shows, for the last `days` days. `live` is what the rooms say right now. */
export function report(days: number, live: Most): Analytics {
  write();
  const t = now();
  const today = dayOf(t);
  const from = today - days + 1;

  const perDay = new Map<number, DayTotals>();
  for (let day = from; day <= today; day++) {
    perDay.set(day, { day, active: 0, profiles: 0, accounts: 0, deleted: 0, rooms: 0, nights: 0, matches: 0, finished: 0, seconds: 0, inRooms: 0, atOnce: 0, cpu: null, late: null, memory: null });
  }
  const games = new Map<string, GameTotals>(GAMES.map((g) => [g.id, { id: g.id, name: g.name, matches: 0, finished: 0, people: 0, cpus: 0, seconds: 0 }]));
  const totals = Object.fromEntries([...COUNTED, ...COUNTED_BY_GAME].map((w) => [w, 0])) as Analytics['totals'];

  for (const r of all<{ day: number; what: string; game: string; n: number }>('SELECT day, what, game, n FROM day_totals WHERE day >= ? AND day <= ?', from, today)) {
    const d = perDay.get(r.day)!;
    if ((COUNTED as readonly string[]).includes(r.what)) {
      const what = r.what as Counted;
      d[what] += r.n;
      totals[what] += r.n;
    } else if ((COUNTED_BY_GAME as readonly string[]).includes(r.what)) {
      const what = r.what as CountedByGame;
      totals[what] += r.n;
      if (what === 'matches' || what === 'finished' || what === 'seconds') d[what] += r.n;
      // A game that has been taken out of the app since still counts toward the totals, but has no line of its own.
      const g = games.get(r.game);
      if (g) g[what] += r.n;
    } else if (r.what === 'active' || r.what === 'inRooms' || r.what === 'atOnce' || r.what === 'cpu' || r.what === 'late' || r.what === 'memory') {
      d[r.what] = r.n;
    }
  }
  const list = [...perDay.values()];
  // Today is not over. What the last minute's write does not know yet is asked now.
  const seenToday = seenSince(today * DAY_MS);
  const last = list.at(-1)!;
  last.active = Math.max(last.active, seenToday);
  last.inRooms = Math.max(last.inRooms, live.players);
  last.atOnce = Math.max(last.atOnce, live.playing);

  const highest = (pick: (d: DayTotals) => number | null): Mark => {
    let best: Mark = null;
    // The later of two equal days, as the one that says more about the server as it is now.
    for (const d of list) {
      const n = pick(d);
      if (n !== null && (!best || n >= best.n)) best = { n, day: d.day };
    }
    return best;
  };
  const measured = list.some((d) => d.cpu !== null);
  const worst = { cpu: highest((d) => d.cpu), late: highest((d) => d.late) };
  // The fullest moment that was measured together with its minute's processor use. The later of two equal days,
  // as above. Whoever is in rooms right now is left out: their minute is not over.
  const fullest = one<{ day: number; people: number; cpu: number }>(
    `SELECT a.day, a.n AS people, b.n AS cpu FROM day_totals a JOIN day_totals b ON b.day = a.day AND b.what = 'inRoomsCpu' AND b.game = ''
     WHERE a.what = 'inRooms' AND a.game = '' AND a.day >= ? AND a.day <= ? ORDER BY a.n DESC, a.day DESC LIMIT 1`, from, today);
  const fits = fullest ? roomFor(fullest.people, fullest.cpu) : null;

  const cohort = one<{ made: number; back: number }>(
    'SELECT COUNT(*) AS made, COALESCE(SUM(last_seen - created_at >= ?), 0) AS back FROM users WHERE created_at >= ? AND created_at <= ? AND is_admin = 0',
    BACK_AFTER_MS, from * DAY_MS, t - BACK_ASKED_MS)!;

  return {
    days,
    today,
    since: one<{ day: number | null }>('SELECT MIN(day) AS day FROM day_totals')!.day,
    players: { today: seenToday, week: seenSince(t - 7 * DAY_MS), month: seenSince(t - 30 * DAY_MS), made: cohort.made, back: cohort.back },
    totals,
    perDay: list,
    games: [...games.values()].sort((a, b) => b.matches - a.matches || b.seconds - a.seconds),
    server: {
      startedAt: Math.round(Date.now() - process.uptime() * 1000),
      memoryTotal: memoryTotal(),
      now: { people: live.players, rooms: live.rooms, matches: live.playing, reading: lastReading },
      most: { inRooms: highest((d) => (d.inRooms > 0 ? d.inRooms : null)), atOnce: highest((d) => (d.atOnce > 0 ? d.atOnce : null)) },
      worst,
      state: measured ? stateOf(worst.cpu?.n ?? 0, worst.late?.n ?? 0) : null,
      roomFor: fits && fullest ? { people: fits, from: fullest } : null,
      limits: LIMITS,
      estimateFrom: ESTIMATE_FROM,
    },
  };
}

/** Matches started today and since counting began, for the admin Overview. */
export function matchesCounted(): { today: number; ever: number } {
  write();
  const r = one<{ today: number; ever: number }>(
    "SELECT COALESCE(SUM(CASE WHEN day = ? THEN n END), 0) AS today, COALESCE(SUM(n), 0) AS ever FROM day_totals WHERE what = 'matches'", dayOf(now()))!;
  return { today: r.today, ever: r.ever };
}
