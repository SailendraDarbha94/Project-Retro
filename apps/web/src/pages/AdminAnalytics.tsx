/**
 * The Analytics tab of the admin pages: how many people play, what they play and how busy the server is,
 * over the last 7, 30 or 90 days. Every number is a total that the server keeps per day and that names
 * nobody (apps/server/src/stats.ts).
 */
import { useState, type ReactNode } from 'react';
import { api } from '../api.ts';
import { useLoad } from '../ui/bits.tsx';

interface Mark { n: number; day: number }
interface Reading { cpu: number; late: number; memory: number; at: number }
interface Day {
  day: number; active: number; profiles: number; accounts: number; deleted: number; rooms: number; nights: number;
  matches: number; finished: number; seconds: number; inRooms: number; atOnce: number;
  /** The day's worst minute. Null for a day on which the server was not measured. */
  cpu: number | null; late: number | null; memory: number | null;
}
interface Game { id: string; name: string; matches: number; finished: number; people: number; cpus: number; seconds: number }
/** What GET /admin/analytics answers. Processor use is in thousandths of one core, delays in milliseconds, memory in megabytes. */
interface Analytics {
  days: number;
  today: number;
  since: number | null;
  players: { today: number; week: number; month: number; made: number; back: number };
  totals: { profiles: number; accounts: number; deleted: number; rooms: number; nights: number; matches: number; finished: number; people: number; cpus: number; seconds: number };
  perDay: Day[];
  games: Game[];
  server: {
    startedAt: number;
    memoryTotal: number;
    now: { people: number; rooms: number; matches: number; reading: Reading | null };
    most: { inRooms: Mark | null; atOnce: Mark | null };
    worst: { cpu: Mark | null; late: Mark | null };
    state: 'calm' | 'busy' | 'full' | null;
    roomFor: { people: number; from: { day: number; people: number; cpu: number } } | null;
    limits: { cpuBusy: number; cpuFull: number; lateBusy: number; lateFull: number };
    estimateFrom: { people: number; cpu: number };
  };
}

const PERIODS = [7, 30, 90] as const;
const DAY_MS = 86_400_000;

// ---------------------------------------------------------------- how a number reads

const whole = (n: number): string => Math.round(n).toLocaleString();
const share = (part: number, of: number): string => (of > 0 ? `${Math.round((100 * part) / of)}%` : 'n/a');
const each = (sum: number, of: number): string => (of > 0 ? (sum / of).toFixed(1) : 'n/a');
/** Thousandths of one processor core as a percentage of it. */
const percent = (thousandths: number): string => `${Math.round(thousandths / 10)}%`;

/** A stretch of time in one unit, short enough for a tile: 45 s, 12 min, 3.5 h, 290 h. */
function stretch(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  if (s < 3570) return `${Math.round(s / 60)} min`;
  const h = s / 3600;
  return h < 99.95 ? `${h.toFixed(1)} h` : `${whole(h)} h`;
}

/** How long the server has been running: as above, and in days from the third day on. */
const running = (seconds: number): string => (seconds < 2 * 86_400 ? stretch(seconds) : `${whole(Math.floor(seconds / 86_400))} days`);

/** Megabytes, as gigabytes from 1,000 on. */
const memory = (mb: number): string => (mb < 1000 ? `${whole(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`);

/** The server counts days in UTC, so a day is named by its UTC date wherever the page is read. */
const date = (day: number, weekday = false): string =>
  new Date(day * DAY_MS).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC', ...(weekday ? { weekday: 'short' } : {}) });

/** When a day of the totals begins on the reader's own clock, or nothing where that is midnight. */
function dayStartsAt(today: number): string {
  const start = new Date(today * DAY_MS);
  if (start.getHours() === 0 && start.getMinutes() === 0) return '';
  return start.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

// ---------------------------------------------------------------- pieces

function Tile({ n, label, note }: { n: ReactNode; label: string; note?: ReactNode }) {
  return (
    <div className="card stat">
      <div className="n">{n}</div>
      <div className="l">{label}</div>
      {note && <div className="small dim" style={{ marginTop: 6 }}>{note}</div>}
    </div>
  );
}

const Tiles = ({ children }: { children: ReactNode }) => <div className="grid tight">{children}</div>;

/** The top of a chart's scale: a round number at or above the highest column, that halves into a round number too. */
function scaleTop(highest: number): number {
  if (highest <= 4) return 4;
  const step = 10 ** Math.floor(Math.log10(highest));
  return [1, 2, 4, 5, 10].map((m) => m * step).find((top) => top >= highest)!;
}

/**
 * One column for each day of the period, oldest first. Every chart here shows one thing, so all share one
 * colour and none needs a legend. A day's number is read by pointing at its column, and every number is in
 * the table under "Show the numbers" as well, for a keyboard or a screen reader.
 */
function DayChart({ title, note, days, today, value, show, top, limit }: {
  title: string;
  /** What a column stands for, where the title does not say it all. */
  note: string;
  days: Day[];
  today: number;
  /** Null for a day that has no number, which is not the same as zero. */
  value(d: Day): number | null;
  show(n: number): string;
  /** The top of the scale, where it is not to follow the highest column. */
  top?: number;
  /** A line across the plot, with its name. */
  limit?: { at: number; label: string };
}) {
  const [at, setAt] = useState<number | null>(null);
  const values = days.map(value);
  const highest = Math.max(0, ...values.map((v) => v ?? 0));
  // A fixed top holds until a day goes over it. The scale then grows to fit that day, like any other.
  const scale = top && highest <= top ? top : scaleTop(highest);
  const best = values.indexOf(highest);
  // With nothing pointed at, the readout shows the last day: today, as far as it has got.
  const i = at ?? days.length - 1;
  const shown = values[i];
  // Seven days are each named under their column. Longer periods name five of their days, evenly spread, the
  // first and the last at the plot's edges. A phone shows every other name (styles.css).
  const named = days.length <= 7 ? days.map((_, k) => k) : [0, 1, 2, 3, 4].map((k) => Math.round((k * (days.length - 1)) / 4));
  return (
    <figure className="card chart">
      <figcaption className="spread">
        <div>
          <h3>{title}</h3>
          <div className="small dim">{note}</div>
        </div>
        <div className="readout">
          <b>{shown === null ? 'not measured' : show(shown)}</b>
          <span className="small dim">{days[i].day === today ? `${date(today, true)}, so far` : date(days[i].day, true)}</span>
        </div>
      </figcaption>
      <div className="plot" role="img" aria-label={`${title}, ${days.length} days. ${highest > 0 ? `Highest: ${show(highest)} on ${date(days[best].day)}.` : 'Nothing yet.'} Every day is in the table below.`}>
        {[1, 0.5, 0].map((f) => <div key={f} className="rule" style={{ bottom: `${f * 100}%` }}><span>{show(scale * f)}</span></div>)}
        {limit && <div className="rule limit" style={{ bottom: `${(100 * limit.at) / scale}%` }}><em>{limit.label}</em></div>}
        <div className={`cols ${days.length > 45 ? 'many' : ''}`} onPointerLeave={() => setAt(null)}>
          {days.map((d, k) => (
            <div key={d.day} className={`col ${k === at ? 'on' : ''}`} onPointerEnter={() => setAt(k)} onPointerDown={() => setAt(k)}>
              {!!values[k] && <i style={{ height: `${(100 * values[k]!) / scale}%` }} />}
            </div>
          ))}
        </div>
      </div>
      <div className="names" aria-hidden="true">
        {named.map((k, n) => (
          <span key={k} className={days.length <= 7 ? '' : n === 0 ? 'first' : n === named.length - 1 ? 'last' : ''} style={{ left: `${(100 * (k + 0.5)) / days.length}%` }}>{date(days[k].day)}</span>
        ))}
      </div>
      <details>
        <summary>Show the numbers</summary>
        <div className="table-scroll numbers">
          <table className="tbl">
            <thead><tr><th>Day</th><th>{title}</th></tr></thead>
            <tbody>
              {[...days].reverse().map((d) => {
                const v = value(d);
                return <tr key={d.day}><td>{date(d.day, true)}{d.day === today ? ' (so far)' : ''}</td><td>{v === null ? 'not measured' : show(v)}</td></tr>;
              })}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

/** Every game with what was played of it, the most played first. The bar is the game's matches against the most played game's. */
function Games({ games }: { games: Game[] }) {
  const most = Math.max(1, ...games.map((g) => g.matches));
  return (
    <div className="card">
      <h3>By game</h3>
      <div className="small dim" style={{ marginBottom: 10 }}>Matches started in this period. A match counts as played to the end when the game itself ended it.</div>
      <div className="table-scroll">
        <table className="tbl ranked">
          <thead><tr><th>Game</th><th>Matches</th><th /><th>Time played</th><th>Played to the end</th><th>People a match</th><th>Computer players a match</th></tr></thead>
          <tbody>
            {games.map((g) => (
              <tr key={g.id} className={g.matches ? '' : 'none'}>
                <td>{g.name}</td>
                <td className="num">{whole(g.matches)}</td>
                <td className="bar"><i style={{ width: `${(100 * g.matches) / most}%` }} /></td>
                <td className="num">{g.matches ? stretch(g.seconds) : ''}</td>
                <td className="num">{g.matches ? share(g.finished, g.matches) : ''}</td>
                <td className="num">{g.matches ? each(g.people, g.matches) : ''}</td>
                <td className="num">{g.matches ? each(g.cpus, g.matches) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const STATE = {
  calm: { box: 'good', word: 'Plenty of room' },
  busy: { box: 'warn', word: 'Getting busy' },
  full: { box: 'bad', word: 'Near its limit' },
} as const;

/** What the worst minute of the period says about the server, in a word and a sentence, and about how many people it has room for. */
function Verdict({ a }: { a: Analytics }) {
  const { state, worst, roomFor, limits, estimateFrom } = a.server;
  if (!state) {
    return <div className="notice state"><b>Not measured yet.</b> The server measures itself once a minute while it runs. The first numbers come a minute after it has started.</div>;
  }
  const s = STATE[state];
  return (
    <div className={`notice state ${s.box}`}>
      <p>
        <span className="lamp" aria-hidden="true" /><b>{s.word}.</b>{' '}
        In the busiest minute of these {a.days} days the server used {percent(worst.cpu?.n ?? 0)} of its processor{worst.cpu ? ` (${date(worst.cpu.day)})` : ''},
        and in the slowest it ran {whole(worst.late?.n ?? 0)} ms late{worst.late && worst.late.n > 0 ? ` (${date(worst.late.day)})` : ''}.{' '}
        <span className="dim">It counts as busy from {percent(limits.cpuBusy)} or {limits.lateBusy} ms, and as near its limit from {percent(limits.cpuFull)} or {limits.lateFull} ms.</span>
      </p>
      <p>
        {roomFor
          ? <><b>Room for about {whole(roomFor.people)} people playing at once.</b> A rough guide, worked out from the fullest minute of these days: {whole(roomFor.from.people)} people in rooms on {date(roomFor.from.day)} took {percent(roomFor.from.cpu)} of the processor, and {percent(limits.cpuFull)} counts as its limit.</>
          : <>How many people there is room for cannot be told yet. That takes a minute with at least {estimateFrom.people} people in rooms and the processor at {percent(estimateFrom.cpu)} or more.</>}
      </p>
    </div>
  );
}

export function Analytics() {
  const [days, setDays] = useState<number>(30);
  const load = useLoad(() => api<Analytics>(`/admin/analytics?days=${days}`), [days]);
  const a = load.data;
  if (!a) return load.error ? <p className="error">{load.error}</p> : <p className="dim">Loading...</p>;

  const { players, totals, server } = a;
  const reading = server.now.reading;
  const startsAt = dayStartsAt(a.today);
  const mark = (m: Mark | null, show: (n: number) => string) => (m ? show(m.n) : 'n/a');
  const when = (m: Mark | null) => (m ? `on ${date(m.day)}` : 'not yet');
  return (
    // While another period is being fetched the page keeps what it shows, dimmed, so nothing jumps.
    <div className="analytics" style={load.loading ? { opacity: 0.6 } : undefined}>
      <div className="spread" style={{ marginBottom: 14 }}>
        <div className="row">
          {PERIODS.map((p) => <button key={p} className={`btn small ${days === p ? 'on' : 'ghost'}`} aria-pressed={days === p} onClick={() => setDays(p)}>Last {p} days</button>)}
          <button className="btn small ghost" onClick={load.reload}>Refresh</button>
        </div>
        <div className="small dim">Days are counted in UTC{startsAt && `, so a day here starts at ${startsAt} your time`}. Admins are left out of the people counts.</div>
      </div>
      {load.error && <p className="error">{load.error}</p>}
      {a.since === null
        ? <div className="notice" style={{ marginBottom: 18 }}>Nothing has been counted yet. Counting begins with the first profile, room or match on this server.</div>
        : a.since > a.perDay[0].day && <div className="notice" style={{ marginBottom: 18 }}>Counting began on {date(a.since)}. The days before it are empty.</div>}

      <h2>Players</h2>
      <Tiles>
        <Tile n={whole(players.today)} label="Active today" note="Profiles seen today, guests included" />
        <Tile n={whole(players.week)} label="Active in the last 7 days" />
        <Tile n={whole(players.month)} label="Active in the last 30 days" />
        <Tile n={whole(totals.profiles)} label="New profiles" note="The app makes one the first time it opens" />
        <Tile n={whole(totals.accounts)} label="Accounts saved" note={`${whole(totals.deleted)} ${totals.deleted === 1 ? 'profile' : 'profiles'} deleted`} />
        <Tile n={share(players.back, players.made)} label="Came back"
          note={players.made ? `${whole(players.back)} of ${whole(players.made)} new profiles` : 'No new profile is a day old yet'} />
      </Tiles>
      <p className="small dim under">Came back: of the profiles made in this period and at least a day old, those seen again half a day or more after they were made.</p>
      <div className="charts">
        <DayChart title="Active players a day" note="Profiles seen on that day" days={a.perDay} today={a.today} value={(d) => d.active} show={whole} />
        <DayChart title="New profiles a day" note="First openings of the app" days={a.perDay} today={a.today} value={(d) => d.profiles} show={whole} />
      </div>

      <h2>Games</h2>
      <Tiles>
        <Tile n={whole(totals.matches)} label="Matches" />
        <Tile n={share(totals.finished, totals.matches)} label="Played to the end" note={totals.matches ? `${whole(totals.finished)} of ${whole(totals.matches)}` : undefined} />
        <Tile n={stretch(totals.seconds)} label="Time played" note="All matches added up" />
        <Tile n={each(totals.people, totals.matches)} label="People a match" note={totals.matches ? `and ${each(totals.cpus, totals.matches)} computer players` : undefined} />
        <Tile n={whole(totals.rooms)} label="Rooms opened" />
        <Tile n={whole(totals.nights)} label="Party nights" />
      </Tiles>
      <div className="charts">
        <DayChart title="Matches a day" note="Matches started" days={a.perDay} today={a.today} value={(d) => d.matches} show={whole} />
        <DayChart title="Rooms opened a day" note="Each room is counted once, when it opens" days={a.perDay} today={a.today} value={(d) => d.rooms} show={whole} />
      </div>
      <Games games={a.games} />

      <h2>Server</h2>
      <Verdict a={a} />
      <h3 className="sub">Right now</h3>
      <Tiles>
        <Tile n={whole(server.now.people)} label="People in rooms" />
        <Tile n={whole(server.now.matches)} label="Matches running" note={`${whole(server.now.rooms)} ${server.now.rooms === 1 ? 'room' : 'rooms'} open`} />
        <Tile n={reading ? percent(reading.cpu) : 'n/a'} label="Processor, last minute" note="Of the one core the server works on" />
        <Tile n={reading ? `${whole(reading.late)} ms` : 'n/a'} label="Delay, last minute" note="How late the server gets to its next job. A game moves every 17 ms" />
        <Tile n={reading ? memory(reading.memory) : 'n/a'} label="Memory" note={`Of ${memory(server.memoryTotal)}`} />
        <Tile n={running((Date.now() - server.startedAt) / 1000)} label="Running for" note="A restart ends every room" />
      </Tiles>
      <h3 className="sub">In these {a.days} days</h3>
      <Tiles>
        <Tile n={mark(server.most.inRooms, whole)} label="Most people in rooms at once" note={when(server.most.inRooms)} />
        <Tile n={mark(server.most.atOnce, whole)} label="Most matches at once" note={when(server.most.atOnce)} />
        <Tile n={mark(server.worst.cpu, percent)} label="Processor in the busiest minute" note={when(server.worst.cpu)} />
        <Tile n={mark(server.worst.late, (n) => `${whole(n)} ms`)} label="Delay in the slowest minute" note={when(server.worst.late)} />
      </Tiles>
      <div className="charts">
        <DayChart title="Most people in rooms at once" note="The fullest moment of each day" days={a.perDay} today={a.today} value={(d) => d.inRooms} show={whole} />
        <DayChart title="Processor in the busiest minute" note="Of the one core the server works on" days={a.perDay} today={a.today} value={(d) => d.cpu} show={percent}
          top={1000} limit={{ at: server.limits.cpuFull, label: `near its limit from ${percent(server.limits.cpuFull)}` }} />
      </div>
    </div>
  );
}
