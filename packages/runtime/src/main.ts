/**
 * The game console: room lobby, match screen and results, in one page.
 * Runs inside the mobile app's WebView (which injects `window.__RETRO__`),
 * in a browser for testing, and embedded in the level editor for test play.
 */
import {
  AB_SIZE, APP_NAME, BTN, BUTTON_COLORS, BUTTON_ICON, BUTTON_INK, EMOTES, GAMES, HOUSE_TUNES, LocalSim, PLAYER_COLORS, Predictor, TickClock, VOICE_MAX_SECONDS,
  WORDMARK, cleanPrefs, feltBy, fitTouch, getGame, talkColor, tuneSeconds, validateLevel,
  type BaseState, type Buzz, type C2S, type Felt, type GameDef, type LevelData, type LevelPick, type LevelSkin, type Prefs, type RoomPlayer, type RoomState, type S2C,
} from '@retro/engine';
import { Audio, type SoundMode } from './audio';
import { buttonStamp, howTo } from './buttons';
import { Controls } from './controls';
import { $, h, type Kid } from './dom';
import { CanvasGfx, artCanvas, iconCanvas } from './gfx';
import { UI_ICONS } from './icons';
import { partyAction, partyColumn, partyGameNo, partyResultLines, partyStage } from './party';
import { VoicePlayer } from './voice';

interface Boot {
  api: string;
  token?: string;
  name?: string;
  action?: 'create' | 'join' | 'local' | 'embed';
  code?: string;
  game?: string;
  level?: number;
  /** Id of a community level to open a new room on. */
  community?: number;
  /** Open the new room as a party night: several games in a row. */
  party?: boolean;
  /** The player's settings, see Prefs. */
  prefs?: unknown;
  /** The host app can record the microphone for us. */
  mic?: boolean;
}

type OverMsg = Extract<S2C, { y: 'over' }>;
interface CommunityLevel { id: number; name: string; creator: string; plays: number }

// ---------------------------------------------------------------- helpers

function readBoot(): Boot {
  const w = (window as any).__RETRO__ ?? {};
  const q = new URLSearchParams(location.search);
  const b: Boot = {
    api: String(w.api ?? location.origin).replace(/\/$/, ''),
    token: w.token,
    name: w.name ?? q.get('name') ?? undefined,
    action: w.action,
    code: w.code,
    game: w.game,
    level: w.level,
    community: Number(w.community) || undefined,
    party: w.party === true || q.get('party') === '1',
    // In a browser the look can be tried from the address, for checking layouts.
    prefs: w.prefs ?? Object.fromEntries(q),
    mic: w.mic === true,
  };
  if (!b.action) {
    if (q.get('embed')) b.action = 'embed';
    else if (q.get('local')) {
      b.action = 'local';
      b.game = q.get('local')!;
      b.level = Number(q.get('level') ?? 0);
    } else if (q.get('join')) {
      b.action = 'join';
      b.code = q.get('join')!;
    } else if (q.get('create')) {
      b.action = 'create';
      b.game = q.get('game') ?? undefined;
    }
  }
  return b;
}

/** Tell the host app (React Native shell or the page embedding us) about something. */
function toApp(msg: Record<string, unknown>): void {
  const rn = (window as any).ReactNativeWebView;
  if (rn) rn.postMessage(JSON.stringify(msg));
  else if (window.parent !== window) window.parent.postMessage({ retro: true, ...msg }, '*');
}

// ---------------------------------------------------------------- state

const boot = readBoot();
let prefs: Prefs = cleanPrefs(boot.prefs);
const audio = new Audio();
const canvas = $('cv') as HTMLCanvasElement;
const gfx = new CanvasGfx(canvas);
const controls = new Controls($('dpad'), $('btn-a'), $('btn-b'));
const voices = new VoicePlayer(audio, renderTalkers);
controls.onFirstInput = () => audio.unlock();
controls.onFeel = (kind) => touched(kind);
document.addEventListener('pointerdown', () => audio.unlock(), { passive: true });

let ws: WebSocket | null = null;
let me: { id: string; name: string; guest: boolean } | null = null;
let room: RoomState | null = null;
let want: C2S | null = null;
/** Set while getting back into a room after a dropped connection, so a vanished room is reported as closed. */
let rejoining = false;
/** Game the app asked for when it opened a new room (the host can still change it in the lobby). */
let wantGame: string | undefined;
let wantPick: LevelPick | undefined;
/** The app asked for the new room to be a party night. */
let wantParty = false;
let game: GameDef | null = null;
/** The custom art of the level being played, and a count of matches so that what was drawn for one is not kept for the next. */
let skin: LevelSkin | undefined;
let matchNo = 0;
let predictor: Predictor | null = null;
let clock = new TickClock();
let local: LocalSim | null = null;
let localLevel: LevelData | null = null;
let localOver = false;
let localPlayers = 1;
let mySlot = 0;
let closing = false;
let retries = 0;
let randomDiff = 2;
const community = new Map<string, CommunityLevel[] | 'loading'>();

type ScreenName = 'connect' | 'home' | 'lobby' | 'game';
let screen: ScreenName = 'connect';
function show(name: ScreenName): void {
  screen = name;
  for (const n of ['connect', 'home', 'lobby', 'game']) $('s-' + n).classList.toggle('hidden', n !== name);
  fit();
}

let toastTimer = 0;
function toast(text: string): void {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  // A longer message, such as a game of a party night giving way to another, stays up long enough to be read.
  toastTimer = window.setTimeout(() => el.classList.add('hidden'), Math.max(1800, text.length * 55));
}

/** True inside the phone app's web view or the level editor's frame, where the host owns the screens around a match. */
const hosted = !!(window as any).ReactNativeWebView || window.parent !== window;
/** True inside the phone app, which has the sheets for settings, inviting, blocking and reporting. */
const inApp = !!(window as any).ReactNativeWebView;

/** The app's name as it is drawn: the word, then a tile for each letter of the second one. Read out as the plain name. */
const wordmark = (): HTMLElement => h('h1', { class: 'mark', 'aria-label': APP_NAME }, h('span', null, WORDMARK.word), ...[...WORDMARK.code].map((letter) => h('i', null, letter)));

function status(text: string, action?: { label: string; run: () => void }): void {
  const kids: Node[] = [wordmark(), h('p', null, text)];
  if (action) kids.push(h('button', { onclick: action.run }, action.label));
  $('connect-body').replaceChildren(...kids);
  show('connect');
}

// ---------------------------------------------------------------- network

/** Random id a guest keeps for this browser tab, so a dropped connection can reclaim its seat. */
function guestId(): string {
  try {
    let id = sessionStorage.getItem('retro-gid');
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      sessionStorage.setItem('retro-gid', id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2, 12);
  }
}

function send(msg: C2S): void {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function connect(): void {
  closing = false;
  status(retries ? 'RECONNECTING...' : 'CONNECTING...');
  const sock = new WebSocket(boot.api.replace(/^http/, 'ws') + '/ws');
  ws = sock;
  sock.onopen = () => send({ y: 'hello', token: boot.token, guest: boot.token ? undefined : (boot.name || 'PLAYER').slice(0, 14), gid: guestId() });
  sock.onmessage = (e) => {
    let msg: S2C;
    try {
      msg = JSON.parse(String(e.data));
    } catch {
      return;
    }
    onMessage(msg);
  };
  sock.onclose = () => {
    if (ws !== sock) return;
    ws = null;
    stopTalking();
    voices.clear();
    if (closing) return;
    predictor = null;
    retries++;
    if (retries > 8) return status('LOST CONNECTION TO THE SERVER.', { label: 'TRY AGAIN', run: () => { retries = 0; connect(); } });
    status('RECONNECTING...');
    setTimeout(connect, Math.min(4000, 400 * retries));
  };
}

setInterval(() => {
  if (ws && ws.readyState === WebSocket.OPEN) send({ y: 'ping', c: performance.now() });
}, 500);

function onMessage(msg: S2C): void {
  switch (msg.y) {
    case 'welcome':
      me = { id: msg.id, name: msg.name, guest: msg.guest };
      retries = 0;
      tellHearing();
      // After a reconnect, go straight back to the room we were in.
      if (room) {
        rejoining = true;
        send({ y: 'join', code: room.code });
      } else if (want) send(want);
      else if (hosted) status('THE ROOM HAS CLOSED.', { label: 'BACK', run: leaveToApp });
      else renderHome();
      break;
    case 'room': {
      room = msg.room;
      want = null;
      rejoining = false;
      mySlot = room.players.find((p) => p.id === me?.id)?.slot ?? -1;
      toApp({ type: 'room', code: room.code, phase: room.phase, players: room.players.filter((p) => !p.guest && p.id !== me?.id).map((p) => ({ id: p.id, name: p.name })) });
      if (wantGame && room.host === me?.id && room.phase === 'lobby') {
        if (getGame(wantGame) && (wantPick || room.game !== wantGame)) send({ y: 'pick', game: wantGame, pick: wantPick ?? { kind: 'builtin', index: 0 } });
        wantGame = undefined;
        wantPick = undefined;
      }
      if (wantParty && room.host === me?.id && room.phase === 'lobby' && !room.party) send({ y: 'party', do: 'on' });
      wantParty = false;
      renderRoomLabel();
      renderVoiceUi();
      if (room.phase === 'lobby') {
        predictor = null;
        hideOverlay();
        renderLobby();
        show('lobby');
        cheerNight();
      } else if (screen === 'game' && !$('overlay').classList.contains('hidden') && lastOver) {
        renderNetResults(lastOver);
      }
      break;
    }
    case 'start': {
      const g = getGame(msg.game);
      if (!g) return toast('UNKNOWN GAME');
      game = g;
      gfx.load(g, msg.level.skin);
      skin = msg.level.skin;
      matchNo++;
      mySlot = msg.slot;
      clock = new TickClock();
      predictor = new Predictor(g, msg.slot, msg.level);
      local = null;
      lastOver = null;
      hideOverlay();
      show('game');
      renderSoundButton();
      audio.play('start');
      send({ y: 'ping', c: performance.now() });
      break;
    }
    case 'snap':
      predictor?.onSnapshot(msg);
      break;
    case 'pong':
      if (predictor) clock.sample(msg.c, performance.now(), msg.k);
      break;
    case 'over':
      lastOver = msg;
      renderNetResults(msg);
      break;
    case 'emote': {
      const p = room?.players.find((x) => x.slot === msg.slot);
      toast(`${p?.name ?? 'PLAYER'}: ${EMOTES[msg.e] ?? ''}`);
      audio.play('blip');
      break;
    }
    case 'v':
      if (hearing()) voices.frame(msg.slot, msg.d);
      break;
    case 'vend':
      voices.end(msg.slot);
      break;
    case 'left':
      leaveToApp();
      break;
    case 'err':
      if (msg.fatal) {
        // The stay is over and the reason goes on screen. A server that is restarting closes the connection
        // straight after saying so: leave the reason up rather than cover it with an attempt to reconnect.
        closing = true;
        stopTalking();
        voices.clear();
        predictor = null;
        room = null;
        want = null;
        status(rejoining ? 'THE ROOM HAS CLOSED.' : msg.msg, { label: 'BACK', run: leaveToApp });
        rejoining = false;
      } else toast(msg.msg);
      break;
  }
}

let lastOver: OverMsg | null = null;

function leaveToApp(): void {
  closing = true;
  stopTalking();
  voices.clear();
  room = null;
  predictor = null;
  local = null;
  try {
    ws?.close();
  } catch {
    /* already closed */
  }
  ws = null;
  toApp({ type: 'exit' });
  if (!hosted) {
    retries = 0;
    renderHome();
  }
}

// ---------------------------------------------------------------- home (browser fallback)

function renderHome(): void {
  const name = h('input', { value: boot.name ?? '', placeholder: 'YOUR NAME', maxLength: 14 });
  const code = h('input', { placeholder: 'ROOM CODE', maxLength: 4 });
  const go = (action: C2S) => {
    boot.name = name.value.trim() || 'PLAYER';
    want = action;
    if (ws && me && (me.name === boot.name || !me.guest)) send(action);
    else {
      closing = true;
      ws?.close();
      ws = null;
      me = null;
      retries = 0;
      connect();
    }
  };
  $('home-body').replaceChildren(
    wordmark(),
    h('p', null, 'PLAY TOGETHER FROM ANYWHERE WITH A ROOM CODE'),
    h('div', { class: 'stack' },
      name,
      h('button', { class: 'primary', onclick: () => go({ y: 'create' }) }, 'CREATE ROOM'),
      h('div', { class: 'row' }, code, h('button', { onclick: () => code.value.trim().length === 4 ? go({ y: 'join', code: code.value.trim().toUpperCase() }) : toast('ENTER A 4-LETTER CODE') }, 'JOIN')),
    ),
    h('h2', null, 'SOLO PRACTICE'),
    h('div', { class: 'stack' }, ...GAMES.map((g) => h('button', { class: 'small', onclick: () => startLocal(g, g.levels[0]) }, g.name))),
  );
  show('home');
}

// ---------------------------------------------------------------- lobby

function samePick(a: LevelPick, b: LevelPick): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'builtin' && b.kind === 'builtin') return a.index === b.index;
  if (a.kind === 'community' && b.kind === 'community') return a.id === b.id;
  return true;
}

function loadCommunity(gameId: string): void {
  if (community.has(gameId)) return;
  community.set(gameId, 'loading');
  // Signed in, so that levels by people this player has blocked stay out of the list.
  fetch(`${boot.api}/api/levels?game=${encodeURIComponent(gameId)}&limit=30`, { headers: boot.token ? { Authorization: `Bearer ${boot.token}` } : {} })
    .then((r) => (r.ok ? r.json() : { levels: [] }))
    .then((d) => {
      community.set(gameId, Array.isArray(d.levels) ? d.levels : []);
      if (screen === 'lobby') renderLobby();
    })
    .catch(() => community.set(gameId, []));
}

/**
 * A seat with no person in it: open, or given to a computer player. The host fills an open seat with a tap
 * and empties it again with another. `usable` is false for a seat the chosen game has no place for.
 */
function spareSeat(i: number, p: RoomPlayer | undefined, usable: boolean, isHost: boolean): HTMLElement {
  if (!p) {
    if (!usable || !isHost) return h('div', { class: 'slot empty' }, usable ? 'OPEN' : '-');
    return h('button', { class: 'slot empty', onclick: () => send({ y: 'bot', slot: i, on: true }), 'aria-label': `Seat ${i + 1} is open. Add a computer player` },
      h('div', null, 'OPEN'), h('div', { class: 'add' }, '+ COMPUTER PLAYER'));
  }
  return h(isHost ? 'button' : 'div', { class: 'slot', style: `border-color:${PLAYER_COLORS[i]}`, onclick: isHost ? () => send({ y: 'bot', slot: i, on: false }) : null, 'aria-label': isHost && `${p.name}, computer player. Remove` },
    isHost && h('span', { class: 'more' }, icon('close')),
    h('div', { class: 'who', style: `color:${PLAYER_COLORS[i]}` }, p.name),
    h('div', { class: 'tag' }, `P${i + 1} / COMPUTER`),
  );
}

function renderLobby(): void {
  const r = room;
  if (!r) return;
  const g = getGame(r.game) ?? GAMES[0];
  const isHost = me?.id === r.host;
  const night = r.party;
  const body = $('lobby-body');
  // Between the games of a party night and at its end, the standings come before the room itself.
  const view = night ? partyStage(night) : 'one';
  const keepScroll = view === lobbyView ? body.scrollTop : 0;
  const keepGames = view === lobbyView ? body.querySelector('.games')?.scrollLeft ?? 0 : 0;
  lobbyView = view;
  body.classList.toggle('night', view === 'between' || view === 'final');
  if (!night) loadCommunity(g.id);
  /** Every game seats up to four, and a party night plays several of them. */
  const seats = night ? 4 : g.maxPlayers;

  const slots = [];
  for (let i = 0; i < 4; i++) {
    const p = r.players.find((x) => x.slot === i);
    if (!p || p.bot) slots.push(spareSeat(i, p, i < seats, isHost));
    else {
      // Another player's seat opens the app's sheet for blocking or reporting them.
      const open = inApp && !p.guest && p.id !== me?.id ? () => toApp({ type: 'people', id: p.id }) : null;
      slots.push(
        h(open ? 'button' : 'div', { class: 'slot' + (p.on ? '' : ' off') + (heard === i ? ' talking' : waiting.includes(i) ? ' waiting' : ''), 'data-slot': i, style: `border-color:${PLAYER_COLORS[i]};--who:${PLAYER_COLORS[i]}`, onclick: open, 'aria-label': open && `${p.name}, block or report` },
          open && h('span', { class: 'more' }, icon('more')),
          h('div', { class: 'who', style: `color:${PLAYER_COLORS[i]}` }, p.name),
          h('div', { class: 'tag' }, [`P${i + 1}`, p.id === r.host && 'HOST', p.id === me?.id && 'YOU', !p.on && 'AWAY'].filter(Boolean).join(' / ')),
        ),
      );
    }
  }

  const card = (x: GameDef) =>
    h('div', { class: 'game' + (x.id === g.id ? ' sel' : ''), onclick: isHost ? () => send({ y: 'pick', game: x.id, pick: { kind: 'builtin', index: 0 } }) : null },
      iconCanvas(x, x.icon, 3, prefs.look === 'smooth'),
      h('div', { class: 'name' }, x.name),
      h('div', { class: 'meta' }, `${x.genre} / ${x.minPlayers === x.maxPlayers ? x.minPlayers : `${x.minPlayers}-${x.maxPlayers}`}P`),
    );

  const pickBtn = (label: string, pick: LevelPick, by?: string) =>
    h('button', { class: 'level' + (samePick(r.pick, pick) ? ' sel' : ''), onclick: () => send({ y: 'pick', game: g.id, pick }) },
      h('span', null, label), by ? h('span', { class: 'by' }, by) : null);

  const levels: Kid[] = [];
  if (isHost) {
    g.levels.forEach((lv, i) => levels.push(pickBtn(`${i + 1}. ${lv.name}`, { kind: 'builtin', index: i })));
    levels.push(pickBtn('RANDOM LEVEL', { kind: 'random', difficulty: randomDiff }, 'NEW EVERY TIME'));
    if (r.pick.kind === 'random') {
      levels.push(
        h('div', { class: 'diff' }, ...[1, 2, 3, 4, 5].map((d) =>
          h('button', { class: 'small' + (r.pick.kind === 'random' && r.pick.difficulty === d ? ' sel' : ''), onclick: () => { randomDiff = d; send({ y: 'pick', game: g.id, pick: { kind: 'random', difficulty: d } }); } }, `LV ${d}`))),
      );
    }
    const cl = community.get(g.id);
    if (Array.isArray(cl) && cl.length) {
      levels.push(h('h2', null, 'COMMUNITY LEVELS'));
      for (const c of cl) levels.push(pickBtn(c.name, { kind: 'community', id: c.id }, `BY ${c.creator}`));
    }
  } else {
    levels.push(h('div', { class: 'slot' }, h('div', { class: 'who' }, r.levelName)));
  }

  // The host chooses between one game at a time and a party night, until the night's first game has started.
  const modes = isHost && (view === 'one' || view === 'setup')
    ? h('div', { class: 'diff modes' },
        h('button', { class: 'small' + (night ? '' : ' sel'), 'aria-pressed': String(!night), onclick: () => night && send({ y: 'party', do: 'off' }) }, 'ONE GAME'),
        h('button', { class: 'small' + (night ? ' sel' : ''), 'aria-pressed': String(!!night), onclick: () => !night && send({ y: 'party', do: 'on' }) }, 'PARTY NIGHT'))
    : null;

  body.replaceChildren(h('div', { class: 'col' },
    h('div', { class: 'codebox' },
      h('div', { class: 'label' }, 'ROOM CODE'),
      h('div', { class: 'code' }, r.code),
      h('div', { class: 'row' },
        h('button', { class: 'small', onclick: () => toApp({ type: 'invite', code: r.code }) }, 'INVITE FRIENDS'),
        h('button', { class: 'small', onclick: () => copyCode(r.code) }, 'COPY CODE'),
      ),
    ),
    h('h2', null, `PLAYERS ${r.players.length}/${seats}`),
    h('div', { class: 'slots' }, ...slots),
  ), h('div', { class: 'col' },
    h('h2', null, isHost ? 'PICK A GAME' : 'GAME'),
    h('div', { class: 'games' }, ...(isHost ? GAMES.map(card) : [card(g)])),
    h('p', null, g.tagline),
    h('h2', null, isHost ? 'PICK A LEVEL' : 'LEVEL'),
    h('div', { class: 'levels' }, ...levels),
    howTo(g, prefs.look === 'smooth', prefs.steer),
  ));
  // On a party night its list of games, or its standings, stand where one game and its level are chosen.
  const choices = body.lastElementChild!;
  if (night) choices.replaceChildren(...partyColumn({ room: r, night, isHost, smooth: prefs.look === 'smooth', steer: prefs.steer, send, toast, redraw: renderLobby }));
  if (modes) choices.prepend(modes);
  body.scrollTop = keepScroll;
  const gamesEl = body.querySelector('.games');
  if (gamesEl) gamesEl.scrollLeft = keepGames;

  const count = r.players.filter((p) => p.on).length;
  const go = night
    ? partyAction(night, count)
    : { label: 'START GAME', msg: { y: 'start' } as C2S, problem: count < g.minPlayers ? `NEEDS ${g.minPlayers}+ PLAYERS` : r.players.length > g.maxPlayers ? `MAX ${g.maxPlayers} PLAYERS` : '' };
  $('lobby-footer').replaceChildren(
    h('div', { class: 'emotes' }, ...EMOTES.map((e, i) => h('button', { class: 'small', onclick: () => send({ y: 'emote', e: i }) }, e))),
    isHost
      ? h('button', { class: 'primary', disabled: !!go.problem, onclick: () => send(go.msg) }, go.problem || go.label)
      : h('p', { class: 'wait' }, view === 'final' ? 'WAITING FOR THE HOST...' : 'WAITING FOR THE HOST TO START...'),
    h('button', { class: 'ghost small', onclick: () => { send({ y: 'leave' }); leaveToApp(); } }, 'LEAVE ROOM'),
  );
}

/** Which lobby was drawn last: for one game, or a stage of a party night. A new one starts at its top. */
let lobbyView = '';
/** The night whose end has been announced on this phone, so that it sounds once. */
let cheered = '';
/** The winning or losing jingle is let finish before a tune comes in behind it. */
const AFTER_JINGLE_MS = 900;
/** Until when the fanfare for the end of a party night is playing, on the page's clock. */
let fanfareUntil = 0;

/** The moment a party night ends: a fanfare for whoever won it, and the other tune for the rest. */
function cheerNight(): void {
  const night = room?.party;
  if (!room || !night || partyStage(night) !== 'final') return void (cheered = '');
  const key = room.code + night.games.map((g) => g.game).join();
  if (cheered === key) return;
  cheered = key;
  const won = night.table.some((row) => row.place === 1 && row.id === me?.id);
  audio.play(won ? 'win' : 'lose');
  fanfareUntil = performance.now() + AFTER_JINGLE_MS + tuneSeconds(HOUSE_TUNES.night) * 1000;
  buzz(won ? 'good' : 'bad');
}

function copyCode(code: string): void {
  toApp({ type: 'copy', code });
  navigator.clipboard?.writeText(code).then(() => toast('CODE COPIED'), () => toast(`CODE: ${code}`));
}

// ---------------------------------------------------------------- match

/**
 * Lay out the match screen. Upright, the controls sit below the picture. On its side, a phone shows the
 * picture at full height with the controls in the free space left and right of it. With a mouse
 * (the level editor's test play) there are no touch controls, only a bar above the picture.
 */
function fit(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const body = document.body;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches && !new URLSearchParams(location.search).has('touch');
  const wide = w > h;
  const sides = wide && !fine;
  body.classList.toggle('wide', wide);
  body.classList.toggle('sides', sides);
  body.classList.toggle('mouse', fine);
  if (!game || screen !== 'game') return;

  if (fine) {
    // No touch controls: the picture takes what the bar above it and the key hints below leave.
    const scale = Math.max(0.5, Math.min(w / game.view.w, (h - 36 - (wide ? 0 : 70)) / game.view.h));
    canvas.style.width = `${Math.floor(game.view.w * scale)}px`;
    canvas.style.height = `${Math.floor(game.view.h * scale)}px`;
    renderButtons(AB_SIZE[prefs.pad]);
    return;
  }
  const f = fitTouch({ w, h, view: game.view, dpad: prefs.dpad, pad: prefs.pad, sides, talk: !$('talkbar').classList.contains('hidden') });
  canvas.style.width = `${f.cw}px`;
  canvas.style.height = `${f.ch}px`;
  body.style.setProperty('--dpad', `${f.dpad}px`);
  body.style.setProperty('--pad', `${f.ab}px`);
  body.style.setProperty('--col-d', `${f.dpad}fr`);
  body.style.setProperty('--col-ab', `${f.ab}fr`);
  body.style.setProperty('--side', `${f.side}px`);
  body.style.setProperty('--talk-lift', `${f.lift}px`);
  renderButtons(f.ab);
}
window.addEventListener('resize', fit);

/** What A and B were last drawn for, so that a resize which changes nothing draws nothing. */
let buttonsFor = '';

/**
 * Put on A and B what they do in the game on screen: the game's own drawing under the letter. A button
 * the game has no use for is dimmed and switched off. `pad` is the width the two buttons were given together.
 */
function renderButtons(pad: number): void {
  const g = game;
  if (!g) return;
  // A button is 48% of the pad across. Whole and half steps keep the drawing's pixels even on a phone's screen.
  const scale = Math.max(2, Math.min(5, Math.floor((pad * 0.48 * 0.42 * 2) / BUTTON_ICON) / 2));
  const key = [g.id, matchNo, scale, prefs.look].join();
  if (key === buttonsFor) return;
  buttonsFor = key;
  let unused = 0;
  const keys = ['ARROWS / WASD MOVE'];
  for (const [id, letter, info, bit, press] of [['btn-a', 'A', g.buttons.a, BTN.A, 'Z OR SPACE'], ['btn-b', 'B', g.buttons.b, BTN.B, 'X']] as const) {
    const el = $(id);
    const stamp = info ? buttonStamp(g, info, scale, prefs.look === 'smooth', skin) : null;
    el.classList.toggle('drawn', !!stamp);
    el.classList.toggle('unused', !info);
    el.setAttribute('aria-label', info ? `${letter}: ${info.does}` : `${letter}: not used in this game`);
    el.setAttribute('aria-disabled', String(!info));
    el.replaceChildren(letter, ...(stamp ? [stamp] : []));
    if (info) keys.push(`${press} = ${letter} ${info.does}`);
    else unused |= bit;
  }
  controls.setUnused(unused);
  controls.setWays(g.ways);
  $('keys').textContent = keys.join('\u00a0 \u00b7 \u00a0');
}

// ---------------------------------------------------------------- settings from the app

/** One of the page's own icons. On a coloured button it is drawn in that button's `ink`, and can be bigger. */
function icon(name: string, ink = '#e8e6d9', scale = 2): Element {
  const { art, path } = UI_ICONS[name];
  if (prefs.look === 'pixel') return artCanvas(art, { '#': ink }, scale, false);
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'line');
  svg.append(document.createElementNS(ns, 'path'));
  svg.firstElementChild!.setAttribute('d', path);
  return svg;
}

function applyPrefs(): void {
  document.body.classList.toggle('smooth', prefs.look === 'smooth');
  document.body.classList.toggle('lefty', prefs.lefty);
  document.body.classList.toggle('knob', prefs.steer === 'knob');
  controls.setKnob(prefs.steer === 'knob');
  // The player's own colours for A and B, here and wherever the page shows small copies of the buttons.
  const css = document.body.style;
  css.setProperty('--ink-btn', BUTTON_INK);
  for (const [k, c] of [['a', BUTTON_COLORS[prefs.btnA]], ['b', BUTTON_COLORS[prefs.btnB]], ['talk', BUTTON_COLORS[talkColor(prefs)]]] as const) {
    css.setProperty(`--${k}`, c.flat);
    css.setProperty(`--${k}-top`, c.top);
    css.setProperty(`--${k}-bottom`, c.bottom);
  }
  gfx.setSmooth(prefs.look === 'smooth');
  audio.setLevels({ game: prefs.sound, music: prefs.music, voice: prefs.voice });
  if (!hearing()) voices.clear();
  if (!prefs.voiceOn) stopTalking();
  tellHearing();
  renderVoiceUi();
  $('btn-leave').replaceChildren(icon('close'));
  renderRoomLabel();
  if (screen === 'lobby') renderLobby();
  fit();
}

/** The room code above a match. In the app it is also the way to the people in the room. */
function renderRoomLabel(): void {
  const el = $('hud-room') as HTMLButtonElement;
  const link = inApp && !!room;
  el.classList.toggle('link', link);
  el.disabled = !link;
  el.setAttribute('aria-label', link ? `People in room ${room!.code}` : el.textContent ?? '');
  // On a party night the label also says which game of the night this is.
  const gameNo = room && room.phase !== 'lobby' ? partyGameNo(room).replace(' OF ', '/') : '';
  if (room) el.replaceChildren(...(link ? [icon('people')] : [h('i', null, 'ROOM ')]), room.code, gameNo && h('i', null, `  ${gameNo}`));
}

/** Change a setting from a button on this page, and have the app remember it. */
function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]): void {
  prefs = { ...prefs, [key]: value };
  toApp({ type: 'pref', key, value });
  applyPrefs();
}

/**
 * Ask the phone for a small vibration. The app decides how each kind feels. The setting's middle step,
 * "Buttons", stops at what the buttons themselves do.
 */
function buzz(kind: Buzz): void {
  if (prefs.haptics === 'off') return;
  if (prefs.haptics === 'buttons' && kind !== 'tap' && kind !== 'press') return;
  toApp({ type: 'haptic', kind });
}

/** When each kind of vibration was last asked for by a finger or by the match. */
const last = { tap: -1e9, press: -1e9, shot: -1e9, moment: -1e9, heavy: -1e9 };

/** A finger came down on a button, or slid to a new direction. A thumb wobbling between two directions ticks once. */
function touched(kind: 'tap' | 'press'): void {
  const now = performance.now();
  if (kind === 'tap' && now - last.tap < 40) return;
  last[kind] = now;
  buzz(kind);
}

/** A shot fired by the press that has just been felt needs no pulse of its own. */
const PRESS_COVERS_MS = 110;
/** The fastest that held fire pulses, however fast the weapon. */
const SHOT_GAP_MS = 90;
/** A shot right behind something stronger is lost in it. */
const MOMENT_COVERS_MS = 60;

/** One tick's sounds, for everyone, and its moments, for whoever they belong to: this player or the whole room. */
function sounds(names: string[], felt: Felt[]): void {
  audio.playAll(names);
  if (prefs.haptics === 'off') return;
  // The seat played in this match, which is none for someone who came in while it was running.
  const kind = feltBy(felt, predictor ? predictor.me : mySlot);
  if (!kind || (prefs.haptics === 'buttons' && kind !== 'press')) return;
  const now = performance.now();
  if (kind === 'press') {
    if (now - last.press < PRESS_COVERS_MS || now - last.shot < SHOT_GAP_MS || now - last.moment < MOMENT_COVERS_MS) return;
    last.shot = now;
  } else if (kind === 'heavy') {
    if (now - last.heavy < 120) return;
    last.heavy = last.moment = now;
  } else {
    if (now - last.moment < 120) return;
    last.moment = now;
  }
  buzz(kind);
}

document.addEventListener('click', (e) => {
  if ((e.target as Element | null)?.closest?.('button, .game')) touched('tap');
});

// ---------------------------------------------------------------- walkie-talkie

/** `starting` is the moment between pressing the button and the microphone actually running. */
let talk: 'off' | 'starting' | 'live' = 'off';
/** Counts presses, so a late "microphone closed" from the previous one cannot cut off the next. */
let talkId = 0;
let talkTimer = 0;
/** Whose voice is playing, and who is waiting to be heard after them. */
let heard: number | null = null;
let waiting: number[] = [];

/**
 * After the talk button is let go the others stay kept back until the app says the microphone has closed,
 * or this long when it never says so, so that the first of them is not recorded on the end of the sentence.
 */
const MIC_CLOSES_MS = 400;
let micClosing = 0;
function hearAgain(): void {
  clearTimeout(micClosing);
  micClosing = 0;
  voices.hold(false);
}

const hearing = () => prefs.voiceOn && prefs.hear && prefs.voice > 0;
function tellHearing(): void {
  send({ y: 'hear', on: hearing() });
}

function startTalking(): void {
  if (talk !== 'off' || !room || !boot.mic || !prefs.voiceOn) return;
  if (room.players.filter((p) => p.on && !p.bot).length < 2) return toast('NOBODY ELSE IS HERE YET');
  talk = 'starting';
  toApp({ type: 'talk', on: true, n: ++talkId });
  renderVoiceUi();
}

function stopTalking(): void {
  clearTimeout(talkTimer);
  if (talk === 'off') return;
  talk = 'off';
  audio.setLevels({ talking: false });
  clearTimeout(micClosing);
  micClosing = window.setTimeout(hearAgain, MIC_CLOSES_MS);
  toApp({ type: 'talk', on: false, n: talkId });
  renderVoiceUi();
}

/** Messages from the phone app: microphone audio, and settings changed while a room is open. */
(window as any).__retroHost = (m: { type?: string; d?: string; n?: number; reason?: string; prefs?: unknown }) => {
  if (m.type === 'prefs') {
    prefs = cleanPrefs(m.prefs);
    applyPrefs();
  } else if (m.type === 'voice' && typeof m.d === 'string') {
    if (talk === 'starting') {
      talk = 'live';
      audio.setLevels({ talking: true });
      // The speaker is shut while the microphone is on. What the others say meanwhile is played afterwards.
      clearTimeout(micClosing);
      voices.hold(true);
      buzz('press');
      talkTimer = window.setTimeout(() => {
        stopTalking();
        toast('LET SOMEONE ELSE TALK');
      }, VOICE_MAX_SECONDS * 1000);
      renderVoiceUi();
    }
    send({ y: 'v', d: m.d });
  } else if (m.type === 'mic-off' && m.n === talkId) {
    send({ y: 'vend' });
    // The app closed the microphone by itself: no permission, a phone call, or the app was left.
    if (talk !== 'off') {
      talk = 'off';
      clearTimeout(talkTimer);
      audio.setLevels({ talking: false });
      renderVoiceUi();
    }
    hearAgain();
    audio.unlock();
    if (m.reason === 'denied') toast('ALLOW THE MICROPHONE IN SETTINGS');
    else if (m.reason === 'failed') toast('THE MICROPHONE IS NOT AVAILABLE');
  }
};

/** The finger holding the talk button down. */
let talkFinger: number | null = null;
for (const el of [$('btn-talk'), $('lobby-talk')]) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    audio.unlock();
    if (prefs.talk === 'tap') return talk === 'off' ? startTalking() : stopTalking();
    talkFinger = e.pointerId;
    startTalking();
  });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
// Watched on the window, not the button: a match can start mid-sentence and swap the button under the finger.
for (const type of ['pointerup', 'pointercancel'] as const) {
  window.addEventListener(type, (e) => {
    if (e.pointerId !== talkFinger) return;
    talkFinger = null;
    stopTalking();
  }, true);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    stopTalking();
    // Nothing is drawn while the page is out of sight, so nothing may go on sounding either.
    audio.follow([]);
  } else audio.unlock();
});

function toggleHearing(): void {
  setPref('hear', !prefs.hear);
  toast(prefs.hear ? 'VOICES ON' : 'VOICES MUTED');
}

/** The talk and speaker buttons, in the lobby and beside a match. */
function renderVoiceUi(): void {
  const inRoom = !!room && prefs.voiceOn;
  const canTalk = inRoom && !!boot.mic;
  const label = talk === 'live' ? (prefs.talk === 'tap' ? 'TAP TO STOP' : 'TALKING') : talk === 'starting' ? 'WAIT...' : prefs.talk === 'tap' ? 'TAP TO TALK' : 'HOLD TO TALK';
  const was = $('talkbar').classList.contains('hidden');
  $('talkbar').classList.toggle('hidden', !canTalk);
  $('lobby-talk').classList.toggle('hidden', !canTalk);
  for (const el of [$('btn-talk'), $('lobby-talk')]) {
    el.className = 'talk' + (talk === 'off' ? '' : ` ${talk}`) + (el.id === 'lobby-talk' && !canTalk ? ' hidden' : '');
    el.replaceChildren(h('i', { class: 'face' }, icon('mic', BUTTON_INK, el.id === 'btn-talk' ? 4 : 3)), h('span', null, label));
    el.setAttribute('aria-pressed', String(talk !== 'off'));
  }
  for (const el of [$('btn-voice'), $('lobby-voice')]) {
    el.classList.toggle('hidden', !inRoom);
    el.classList.toggle('muted', !prefs.hear);
    el.setAttribute('aria-label', prefs.hear ? 'Mute everyone' : 'Unmute everyone');
    el.setAttribute('aria-pressed', String(!prefs.hear));
    el.replaceChildren(icon(prefs.hear ? 'speaker' : 'speakerOff'));
  }
  $('lobby-settings').classList.toggle('hidden', !inApp);
  $('lobby-settings').replaceChildren(icon('gear'));
  renderSoundButton();
  if (was !== !canTalk) fit();
}

/**
 * What the note button beside a match shows, and what a tap on it does next. In a game with tunes it has
 * three steps: everything, the tunes off, and no game sound at all. A game without a tune has nothing
 * for the middle step to switch off, so there it has two.
 */
function soundStep(): { now: SoundMode; next: SoundMode } {
  const now = audio.mode === 'effects' && !game?.tunes ? 'all' : audio.mode;
  return { now, next: now === 'none' ? 'all' : now === 'all' && game?.tunes ? 'effects' : 'none' };
}

function renderSoundButton(): void {
  const { now, next } = soundStep();
  const el = $('btn-mute');
  el.classList.toggle('muted', now === 'none');
  el.setAttribute('aria-label', next === 'effects' ? 'Turn the music off' : next === 'none' ? 'Turn game sound off' : 'Turn game sound on');
  el.replaceChildren(icon(now === 'all' ? 'note' : now === 'effects' ? 'burst' : 'noteOff'));
}

/** Voices are played one at a time: show whose is playing now and, fainter, whose are waiting their turn. */
function renderTalkers(now: number | null, next: number[]): void {
  heard = now;
  waiting = next;
  const chip = (i: number, waits: boolean) =>
    h('div', { class: waits && 'next', style: `color:${PLAYER_COLORS[i]};border-color:${PLAYER_COLORS[i]}` }, room?.players.find((p) => p.slot === i)?.name ?? `P${i + 1}`);
  $('who').replaceChildren(...(now === null ? [] : [chip(now, false)]), ...next.map((i) => chip(i, true)));
  for (const el of document.querySelectorAll<HTMLElement>('.slot[data-slot]')) {
    const i = Number(el.dataset.slot);
    el.classList.toggle('talking', i === now);
    el.classList.toggle('waiting', next.includes(i));
  }
}

$('btn-voice').addEventListener('click', toggleHearing);
$('lobby-voice').addEventListener('click', toggleHearing);
$('lobby-settings').addEventListener('click', () => toApp({ type: 'settings' }));
$('hud-room').addEventListener('click', () => toApp({ type: 'people' }));

function hideOverlay(): void {
  $('overlay').classList.add('hidden');
}

function scoreLines(scores: number[], names: string[]): HTMLElement {
  const order = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s);
  return h('div', { class: 'scores' }, ...order.map(({ s, i }) =>
    h('div', { class: 'line', style: `color:${PLAYER_COLORS[i]}` }, h('span', null, names[i] ?? `P${i + 1}`), h('span', null, String(s)))));
}

let resultsFor: OverMsg | null = null;
function renderNetResults(msg: OverMsg): void {
  const r = room;
  const names = msg.scores.map((_, i) => msg.names[i] ?? `P${i + 1}`);
  const isHost = !!r && me?.id === r.host;
  let title: string;
  if (msg.coop) title = msg.won ? 'YOU WIN!' : 'GAME OVER';
  else title = msg.winner != null && msg.winner >= 0 ? `${names[msg.winner]} WINS!` : 'DRAW';
  $('overlay').replaceChildren(
    h('h1', null, title),
    scoreLines(msg.scores, names),
    isHost
      ? h('div', { class: 'stack' },
          msg.canNext ? h('button', { class: 'primary', onclick: () => send({ y: 'next' }) }, 'NEXT LEVEL') : null,
          h('button', { class: msg.canNext ? '' : 'primary', onclick: () => send({ y: 'start' }) }, 'PLAY AGAIN'),
          h('button', { onclick: () => send({ y: 'lobby' }) }, 'BACK TO LOBBY'),
        )
      : h('p', null, 'WAITING FOR THE HOST...'),
  );
  if (msg.party && r?.party) {
    // A game of a party night is played once. What it was worth is shown here, and the standings in the lobby.
    const last = r.phase === 'results' && r.party.done >= r.party.games.length;
    $('overlay').replaceChildren(
      h('p', { class: 'label' }, `PARTY NIGHT: ${partyGameNo(r)}`),
      h('h1', null, title),
      ...partyResultLines(msg.scores, names, msg.party),
      isHost
        ? h('div', { class: 'stack' }, h('button', { class: 'primary', onclick: () => send({ y: 'lobby' }) }, last ? 'WHO WON THE NIGHT?' : 'STANDINGS AND NEXT GAME'))
        : h('p', null, 'WAITING FOR THE HOST...'),
    );
  }
  $('overlay').classList.remove('hidden');
  // The seat played in this match, which is none for someone who came in while it was running.
  const seat = predictor ? predictor.me : mySlot;
  const mine = msg.coop ? msg.won : seat >= 0 && msg.winner === seat;
  if (resultsFor !== msg) buzz(mine ? 'good' : 'bad');
  // Drawn again when someone joins or leaves, but only announced once.
  if (resultsFor !== msg) audio.play(mine ? 'win' : 'lose');
  resultsFor = msg;
}

function startLocal(g: GameDef, level: LevelData): void {
  game = g;
  gfx.load(g, level.skin);
  skin = level.skin;
  matchNo++;
  localLevel = level;
  // Versus games fill the other seats with computer players so they can be practised alone.
  localPlayers = g.coop ? Math.max(1, g.minPlayers) : g.maxPlayers;
  local = new LocalSim(g, { level, players: localPlayers, seed: (Math.random() * 0x7fffffff) | 0 });
  localOver = false;
  predictor = null;
  mySlot = 0;
  $('hud-room').textContent = boot.action === 'embed' ? 'TEST PLAY' : 'PRACTICE';
  hideOverlay();
  show('game');
  renderSoundButton();
}

function renderLocalResults(): void {
  if (!game || !local) return;
  const st = game.status(local.state);
  toApp({ type: 'result', won: st.won, scores: st.scores });
  buzz(st.won ? 'good' : 'bad');
  const g = game;
  $('overlay').replaceChildren(
    h('h1', null, st.won ? (g.coop ? 'YOU WIN!' : 'ROUND OVER') : 'GAME OVER'),
    scoreLines(st.scores, st.scores.map((_, i) => (i === 0 ? 'YOU' : `CPU ${i}`))),
    h('div', { class: 'stack' },
      h('button', { class: 'primary', onclick: () => localLevel && startLocal(g, localLevel) }, 'PLAY AGAIN'),
      boot.action === 'embed' ? null : h('button', { onclick: leaveToApp }, 'EXIT'),
    ),
  );
  $('overlay').classList.remove('hidden');
}

let leaveArmed = 0;
$('btn-leave').addEventListener('click', () => {
  const now = Date.now();
  if (now - leaveArmed > 2500) {
    leaveArmed = now;
    return toast('TAP AGAIN TO LEAVE');
  }
  if (predictor || room) send({ y: 'leave' });
  leaveToApp();
});
$('btn-mute').addEventListener('click', () => {
  const { next } = soundStep();
  audio.setMode(next);
  renderSoundButton();
  toast(next === 'effects' ? 'MUSIC OFF' : next === 'none' ? 'GAME SOUND OFF' : 'GAME SOUND ON');
});

let houseTune: keyof typeof HOUSE_TUNES | '' = '';
let houseSince = 0;

/**
 * The tunes around the games: the lobby's, the one behind the results, the fanfare of a party night. They
 * have no match to keep time by, so each starts from its beginning when its moment comes. `''` is silence.
 */
function house(name: keyof typeof HOUSE_TUNES | '', waitMs = 0): void {
  const now = performance.now();
  if (name !== houseTune) {
    houseTune = name;
    houseSince = now + waitMs;
  }
  const playing = name !== '' && now >= houseSince && !document.hidden;
  audio.follow(playing ? [{ k: 'tune', tune: name, a: 1 }] : [], (now - houseSince) * 0.06, HOUSE_TUNES);
}

/**
 * The sounds that last (an engine, a game's tune) follow the picture just drawn: the game lists what this
 * player hears right now and the sound code keeps up. Behind the results they give way to the results' own tune.
 */
function hear(g: GameDef, s: BaseState, viewer: number, level: LevelData): void {
  if (!$('overlay').classList.contains('hidden')) return house('results', AFTER_JINGLE_MS);
  houseTune = '';
  audio.follow(g.lasting && !document.hidden ? g.lasting(s, viewer, level) : [], s.t, g.tunes);
}

function frame(): void {
  requestAnimationFrame(frame);
  if (screen === 'lobby') return performance.now() < fanfareUntil ? house('night', AFTER_JINGLE_MS) : house('lobby');
  if (screen !== 'game' || !game) return house('');
  const now = performance.now();
  if (predictor) {
    const target = clock.ready ? clock.target(now) : 0;
    predictor.advance(target, controls.mask(), (t, i, q) => send({ y: 'in', t, i, q }), sounds);
    if (predictor.state) {
      game.draw(predictor.state, gfx, Math.max(0, mySlot), predictor.level);
      hear(game, predictor.state, Math.max(0, mySlot), predictor.level);
    } else {
      house('');
      gfx.clear('#0c0d14');
      if (room?.party) gfx.text(partyGameNo(room), game.view.w / 2, game.view.h / 2 - 20, '#8b8fa8', { align: 'center' });
      gfx.text('GET READY', game.view.w / 2, game.view.h / 2 - 4, '#f2c14e', { align: 'center' });
    }
  } else if (local) {
    if (!localOver) {
      // Other seats in solo practice are played by the game's computer player.
      const sim = local;
      const g = game;
      const inputs = Array.from({ length: localPlayers }, (_, i) => (i === 0 ? controls.mask() : g.bot(sim.state, i, sim.level) | 0));
      sim.advance(now, inputs, sounds);
    }
    game.draw(local.state, gfx, 0, local.level);
    hear(game, local.state, 0, local.level);
    if (!localOver && game.status(local.state).over) {
      localOver = true;
      renderLocalResults();
    }
  }
}
requestAnimationFrame(frame);

/** Read-only peek at the console's state, for automated checks and bug reports. */
(window as any).__retroDebug = () => ({
  screen,
  room: room?.code ?? null,
  phase: room?.phase ?? null,
  slot: mySlot,
  rtt: Math.round(clock.rtt),
  tick: (predictor?.state ?? local?.state)?.t ?? null,
  state: predictor?.state ?? local?.state ?? null,
});

// ---------------------------------------------------------------- boot

applyPrefs();

if (boot.action === 'embed') {
  // Level editor test play: the parent page posts a level, we run it locally.
  status('WAITING FOR A LEVEL...');
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (!d || d.type !== 'play' || !d.level) return;
    const g = getGame(String(d.level.game));
    if (!g) return status('UNKNOWN GAME');
    const errs = validateLevel(g, d.level);
    if (errs.length) return status(errs[0]);
    startLocal(g, d.level);
  });
  toApp({ type: 'ready' });
} else if (boot.action === 'local') {
  const g = getGame(boot.game ?? '') ?? GAMES[0];
  startLocal(g, g.levels[Math.max(0, Math.min(g.levels.length - 1, boot.level ?? 0))]);
} else {
  if (boot.action === 'create') {
    want = { y: 'create' };
    wantGame = boot.game;
    wantParty = boot.party === true;
    if (boot.community) wantPick = { kind: 'community', id: boot.community };
  }
  else if (boot.action === 'join' && boot.code) want = { y: 'join', code: boot.code.toUpperCase() };
  connect();
}
