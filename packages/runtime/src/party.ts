/**
 * Party night on the play page: the list of games in the lobby, what a game was worth on its results,
 * and the standings between games and at the end. The server decides all of it (see party.ts in the
 * engine and in the server); this only shows it and passes the host's choices on.
 */
import {
  GAMES, PARTY_MIN_PLAYERS, PARTY_SIZES, PLACE_POINTS, PLAYER_COLORS, TEAM_BONUS, getGame,
  type C2S, type GameDef, type PartyAward, type PartyRow, type PartyState, type Prefs, type RoomState,
} from '@retro/engine';
import { howTo } from './buttons';
import { h, type Kid } from './dom';
import { iconCanvas } from './gfx';

/** Where a night stands when the room is in its lobby: being set up, between two games, or over. */
export type PartyStage = 'setup' | 'between' | 'final';
export function partyStage(p: PartyState): PartyStage {
  return p.done === 0 ? 'setup' : p.done < p.games.length ? 'between' : 'final';
}

/** What the lobby screen needs from the page around it. */
export interface PartyView {
  room: RoomState;
  night: PartyState;
  isHost: boolean;
  smooth: boolean;
  /** What the player moves with, which the control hints name. */
  steer: Prefs['steer'];
  send(msg: C2S): void;
  toast(text: string): void;
  /** Draw the lobby again, after something on this screen opened or closed. */
  redraw(): void;
}

const ORDINALS = ['1ST', '2ND', '3RD', '4TH'];
const kindOf = (g: GameDef) => (g.coop ? 'CO-OP' : 'VERSUS');
const and = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} AND ${names[names.length - 1]}`);

/** Position in the list the host is choosing another game for, if any. */
let changing: number | null = null;
let endArmed = 0;

/** The rules for points, in the few lines a lobby has room for. */
function rules(): HTMLElement {
  return h('div', { class: 'howto' },
    h('div', null, `EVERY GAME: ${PLACE_POINTS.map((p, i) => `${ORDINALS[i]} ${p}`).join(', ')}`),
    h('div', null, 'VERSUS: THE WINNER IS 1ST, THE REST GO BY SCORE'),
    h('div', null, `CO-OP: YOUR OWN SCORE SETS YOUR PLACE, AND A TEAM THAT WINS GETS ${TEAM_BONUS} MORE EACH`),
    h('div', null, 'LEVEL ON SCORE? YOU SHARE THE BETTER PLACE'),
  );
}

/** The games of the night as a numbered list. Before the first game the host can change each one. */
function playlist(v: PartyView): HTMLElement {
  const { night } = v;
  const edit = v.isHost && night.done === 0;
  if (!edit || (changing != null && changing >= night.games.length)) changing = null;
  const rows: Kid[] = [];
  night.games.forEach((pg, i) => {
    const g = getGame(pg.game);
    if (!g) return;
    const state = i < night.done ? ' done' : i === night.done && night.done > 0 ? ' sel' : changing === i ? ' sel' : '';
    rows.push(h(edit ? 'button' : 'div', {
      class: 'level round' + state,
      onclick: edit ? () => { changing = changing === i ? null : i; v.redraw(); } : null,
      'aria-label': edit ? `Game ${i + 1}, ${g.name}. Change it` : null,
    },
      h('span', { class: 'no' }, String(i + 1)),
      iconCanvas(g, g.icon, 1, v.smooth),
      h('span', { class: 'name' }, g.name),
      h('span', { class: 'by' }, i < night.done ? 'PLAYED' : edit ? `${kindOf(g)} / CHANGE` : kindOf(g)),
    ));
    if (edit && changing === i) {
      rows.push(h('div', { class: 'games' }, ...GAMES.map((x) => {
        const at = night.games.findIndex((p) => p.game === x.id);
        return h('div', {
          class: 'game' + (x.id === g.id ? ' sel' : ''),
          onclick: () => { changing = null; if (x.id === g.id) v.redraw(); else v.send({ y: 'party', do: 'put', i, game: x.id }); },
        },
          iconCanvas(x, x.icon, 3, v.smooth),
          h('div', { class: 'name' }, x.name),
          h('div', { class: 'meta' }, at >= 0 && at !== i ? `SWAPS WITH GAME ${at + 1}` : `${kindOf(x)} / ${x.genre}`),
        );
      })));
    }
  });
  return h('div', { class: 'levels' }, ...rows);
}

/** The standings so far: one line per player, with what each game gave them and the total. */
function standings(v: PartyView): HTMLElement {
  const { night, room } = v;
  const cell = (r: PartyRow, i: number) => (i >= night.done ? '' : r.got[i] == null ? '-' : String(r.got[i]));
  return h('table', { class: 'night' },
    h('thead', null, h('tr', null,
      h('th', null), h('th', { class: 'who' }, 'PLAYER'),
      ...night.games.map((pg, i) => h('th', { title: getGame(pg.game)?.name }, String(i + 1))),
      h('th', { class: 'sum' }, 'PTS'),
    )),
    h('tbody', null, ...night.table.map((r) => {
      const seat = room.players.find((p) => p.id === r.id);
      return h('tr', { class: seat ? '' : 'gone', style: seat ? `color:${PLAYER_COLORS[seat.slot]}` : null },
        h('td', null, String(r.place)),
        h('td', { class: 'who' }, seat ? r.name : `${r.name} (LEFT)`),
        ...night.games.map((_, i) => h('td', { class: 'got' }, cell(r, i))),
        h('td', { class: 'sum' }, String(r.points)),
      );
    })),
  );
}

/** Who won the night, in words. Players level at the top share it. */
function winnerLine(night: PartyState): string {
  const top = night.table.filter((r) => r.place === 1).map((r) => r.name);
  return top.length === 1 ? `${top[0]} WINS THE NIGHT!` : top.length ? `${and(top)} SHARE THE NIGHT!` : 'THE NIGHT IS OVER';
}

/** The party side of the lobby: the list being put together, the break between two games, or the end of the night. */
export function partyColumn(v: PartyView): Node[] {
  return column(v).filter((kid): kid is Node => !!kid);
}

function column(v: PartyView): (Node | false)[] {
  const { night, isHost } = v;
  const stage = partyStage(night);
  const n = night.games.length;

  if (stage === 'setup') {
    return [
      h('h2', null, 'PARTY NIGHT'),
      h('p', null, `${n} GAMES IN A ROW. THE POINTS FROM EACH ADD UP TO ONE WINNER.`),
      isHost && h('h2', null, 'HOW MANY GAMES'),
      isHost && h('div', { class: 'diff' }, ...PARTY_SIZES.map((size) =>
        h('button', { class: 'small' + (size === n ? ' sel' : ''), onclick: () => { changing = null; v.send({ y: 'party', do: 'size', n: size }); } }, size === GAMES.length ? `ALL ${size}` : String(size)))),
      h('h2', null, isHost ? 'THE GAMES (TAP ONE TO CHANGE IT)' : 'THE GAMES'),
      playlist(v),
      isHost && h('button', { class: 'small shuffle', onclick: () => { changing = null; v.send({ y: 'party', do: 'shuffle' }); } }, 'SHUFFLE THE GAMES'),
      h('h2', null, 'HOW THE POINTS WORK'),
      rules(),
    ];
  }

  if (stage === 'final') {
    return [
      h('h1', { class: 'winner' }, winnerLine(night)),
      h('p', null, `${n} GAMES PLAYED. LEVEL ON POINTS? WHOEVER WAS 1ST IN MORE GAMES IS AHEAD.`),
      h('h2', null, 'FINAL STANDINGS'),
      standings(v),
      h('h2', null, 'THE GAMES'),
      playlist(v),
    ];
  }

  const up = night.games[night.done];
  const g = getGame(up.game) ?? GAMES[0];
  return [
    h('h2', null, `PARTY NIGHT: ${night.done} OF ${n} PLAYED`),
    standings(v),
    h('h2', null, `UP NEXT: GAME ${night.done + 1} OF ${n}`),
    h('div', { class: 'upnext' },
      iconCanvas(g, g.icon, 3, v.smooth),
      h('div', null,
        h('div', { class: 'name' }, g.name),
        h('div', { class: 'meta' }, `${kindOf(g)} / ${g.genre}`),
        h('div', { class: 'meta' }, `LEVEL: ${g.levels[up.level]?.name ?? ''}`),
      ),
    ),
    h('p', null, g.tagline),
    howTo(g, v.smooth, v.steer),
    h('h2', null, 'THE GAMES'),
    playlist(v),
    h('h2', null, 'HOW THE POINTS WORK'),
    rules(),
    isHost && h('button', {
      class: 'ghost small endnight',
      onclick: () => {
        const now = Date.now();
        if (now - endArmed > 2500) {
          endArmed = now;
          return v.toast('TAP AGAIN TO END THE NIGHT');
        }
        endArmed = 0;
        v.send({ y: 'party', do: 'new' });
      },
    }, 'END THIS PARTY NIGHT'),
  ];
}

/** The host's main button under the lobby, and what stands in its way if anything does. */
export function partyAction(night: PartyState, playersHere: number): { label: string; msg: C2S; problem: string } {
  const stage = partyStage(night);
  if (stage === 'final') return { label: 'NEW PARTY NIGHT', msg: { y: 'party', do: 'new' }, problem: '' };
  if (stage === 'between') return { label: `START GAME ${night.done + 1} OF ${night.games.length}`, msg: { y: 'start' }, problem: '' };
  return { label: 'START PARTY NIGHT', msg: { y: 'start' }, problem: playersHere < PARTY_MIN_PLAYERS ? `NEEDS ${PARTY_MIN_PLAYERS}+ PLAYERS` : '' };
}

/** "GAME 2 OF 5" for the game being played or, on its results, the one just played. */
export function partyGameNo(room: RoomState): string {
  const night = room.party;
  if (!night) return '';
  // Until the results reach this phone the game that just ended still counts as the one being played.
  const no = room.phase === 'play' ? night.done + 1 : night.done;
  return `GAME ${Math.min(Math.max(no, 1), night.games.length)} OF ${night.games.length}`;
}

/** What a game was worth: each player's own score in it, and the party points it gave them, best place first. */
export function partyResultLines(scores: number[], names: string[], award: PartyAward): Node[] {
  const order = scores.map((s, i) => ({ s, i })).sort((a, b) => (award.place[a.i] || 9) - (award.place[b.i] || 9) || b.s - a.s || a.i - b.i);
  const lines: Node[] = [
    h('div', { class: 'scores' }, ...order.map(({ s, i }) =>
      h('div', { class: 'line', style: `color:${PLAYER_COLORS[i]}` },
        h('span', { class: 'who' }, award.place[i] ? `${ORDINALS[award.place[i] - 1] ?? ''} ${names[i] ?? `P${i + 1}`}` : names[i] ?? `P${i + 1}`),
        h('span', { class: 'pts' }, String(s)),
        h('span', { class: 'gain' }, award.place[i] ? `+${award.points[i]}` : 'LEFT'),
      ))),
  ];
  if (award.bonus > 0) lines.push(h('p', { class: 'bonus' }, `THE TEAM WON: ${award.bonus} OF THOSE POINTS ARE THE TEAM BONUS`));
  return lines;
}
