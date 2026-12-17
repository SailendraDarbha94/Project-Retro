/**
 * The game console: room lobby, match screen and results, in one page.
 * Runs inside the mobile app's WebView (which injects `window.__RETRO__`),
 * in a browser for testing, and embedded in the level editor for test play.
 */
import {
  EMOTES, GAMES, LocalSim, PLAYER_COLORS, Predictor, TickClock, getGame, validateLevel,
  type C2S, type GameDef, type LevelData, type LevelPick, type RoomState, type S2C,
} from '@retro/engine';
import { Audio } from './audio';
import { Controls } from './controls';
import { CanvasGfx, iconCanvas } from './gfx';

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
}

type OverMsg = Extract<S2C, { y: 'over' }>;
interface CommunityLevel { id: number; name: string; creator: string; plays: number }

// ---------------------------------------------------------------- helpers

const $ = (id: string) => document.getElementById(id)!;

type Kid = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k in el) (el as any)[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}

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
const audio = new Audio();
const canvas = $('cv') as HTMLCanvasElement;
const gfx = new CanvasGfx(canvas);
const controls = new Controls($('dpad'), $('btn-a'), $('btn-b'));
controls.onFirstInput = () => audio.unlock();
document.addEventListener('pointerdown', () => audio.unlock(), { passive: true });

let ws: WebSocket | null = null;
let me: { id: string; name: string; guest: boolean } | null = null;
let room: RoomState | null = null;
let want: C2S | null = null;
/** Game the app asked for when it opened a new room (the host can still change it in the lobby). */
/** Set while getting back into a room after a dropped connection, so a vanished room is reported as closed. */
let rejoining = false;
let wantGame: string | undefined;
let wantPick: LevelPick | undefined;
let game: GameDef | null = null;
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
  if (name === 'game') fit();
}

let toastTimer = 0;
function toast(text: string): void {
  const el = $('toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.add('hidden'), 1800);
}

/** True inside the phone app's web view or the level editor's frame, where the host owns the screens around a match. */
const hosted = !!(window as any).ReactNativeWebView || window.parent !== window;

function status(text: string, action?: { label: string; run: () => void }): void {
  const kids: Node[] = [h('h1', null, 'PROJECT RETRO'), h('p', null, text)];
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
      toApp({ type: 'room', code: room.code, phase: room.phase });
      if (wantGame && room.host === me?.id && room.phase === 'lobby') {
        if (getGame(wantGame) && (wantPick || room.game !== wantGame)) send({ y: 'pick', game: wantGame, pick: wantPick ?? { kind: 'builtin', index: 0 } });
        wantGame = undefined;
        wantPick = undefined;
      }
      $('hud-room').textContent = `ROOM ${room.code}`;
      if (room.phase === 'lobby') {
        predictor = null;
        hideOverlay();
        renderLobby();
        show('lobby');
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
      mySlot = msg.slot;
      clock = new TickClock();
      predictor = new Predictor(g, msg.slot, msg.level);
      local = null;
      lastOver = null;
      hideOverlay();
      show('game');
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
    case 'left':
      leaveToApp();
      break;
    case 'err':
      if (msg.fatal) {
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
    h('h1', null, 'PROJECT RETRO'),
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
  fetch(`${boot.api}/api/levels?game=${encodeURIComponent(gameId)}&limit=30`)
    .then((r) => (r.ok ? r.json() : { levels: [] }))
    .then((d) => {
      community.set(gameId, Array.isArray(d.levels) ? d.levels : []);
      if (screen === 'lobby') renderLobby();
    })
    .catch(() => community.set(gameId, []));
}

function renderLobby(): void {
  const r = room;
  if (!r) return;
  const g = getGame(r.game) ?? GAMES[0];
  const isHost = me?.id === r.host;
  const body = $('lobby-body');
  const keepScroll = body.scrollTop;
  const keepGames = body.querySelector('.games')?.scrollLeft ?? 0;
  loadCommunity(g.id);

  const slots = [];
  for (let i = 0; i < 4; i++) {
    const p = r.players.find((x) => x.slot === i);
    if (!p) slots.push(h('div', { class: 'slot empty' }, i < g.maxPlayers ? 'OPEN' : '-'));
    else {
      slots.push(
        h('div', { class: 'slot' + (p.on ? '' : ' off'), style: `border-color:${PLAYER_COLORS[i]}` },
          h('div', { class: 'who', style: `color:${PLAYER_COLORS[i]}` }, p.name),
          h('div', { class: 'tag' }, [`P${i + 1}`, p.id === r.host && 'HOST', p.id === me?.id && 'YOU', !p.on && 'AWAY'].filter(Boolean).join(' / ')),
        ),
      );
    }
  }

  const card = (x: GameDef) =>
    h('div', { class: 'game' + (x.id === g.id ? ' sel' : ''), onclick: isHost ? () => send({ y: 'pick', game: x.id, pick: { kind: 'builtin', index: 0 } }) : null },
      iconCanvas(x, x.icon, 3),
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

  body.replaceChildren(
    h('div', { class: 'codebox' },
      h('div', { class: 'label' }, 'ROOM CODE'),
      h('div', { class: 'code' }, r.code),
      h('div', { class: 'row' },
        h('button', { class: 'small', onclick: () => toApp({ type: 'invite', code: r.code }) }, 'INVITE FRIENDS'),
        h('button', { class: 'small', onclick: () => copyCode(r.code) }, 'COPY CODE'),
      ),
    ),
    h('h2', null, `PLAYERS ${r.players.length}/${g.maxPlayers}`),
    h('div', { class: 'slots' }, ...slots),
    h('h2', null, isHost ? 'PICK A GAME' : 'GAME'),
    h('div', { class: 'games' }, ...(isHost ? GAMES.map(card) : [card(g)])),
    h('p', null, g.tagline),
    h('h2', null, isHost ? 'PICK A LEVEL' : 'LEVEL'),
    h('div', { class: 'levels' }, ...levels),
    h('div', { class: 'howto' }, ...g.howTo.map((t) => h('div', null, t))),
  );
  body.scrollTop = keepScroll;
  const gamesEl = body.querySelector('.games');
  if (gamesEl) gamesEl.scrollLeft = keepGames;

  const count = r.players.filter((p) => p.on).length;
  const problem = count < g.minPlayers ? `NEEDS ${g.minPlayers}+ PLAYERS` : r.players.length > g.maxPlayers ? `MAX ${g.maxPlayers} PLAYERS` : '';
  $('lobby-footer').replaceChildren(
    h('div', { class: 'emotes' }, ...EMOTES.map((e, i) => h('button', { class: 'small', onclick: () => send({ y: 'emote', e: i }) }, e))),
    isHost
      ? h('button', { class: 'primary', disabled: !!problem, onclick: () => send({ y: 'start' }) }, problem || 'START GAME')
      : h('p', { style: 'text-align:center;padding:8px' }, 'WAITING FOR THE HOST TO START...'),
    h('button', { class: 'ghost small', onclick: () => { send({ y: 'leave' }); leaveToApp(); } }, 'LEAVE ROOM'),
  );
}

function copyCode(code: string): void {
  toApp({ type: 'copy', code });
  navigator.clipboard?.writeText(code).then(() => toast('CODE COPIED'), () => toast(`CODE: ${code}`));
}

// ---------------------------------------------------------------- match

function fit(): void {
  if (!game) return;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const portrait = window.innerHeight >= window.innerWidth;
  const padH = portrait ? (fine ? 70 : Math.max(210, Math.round(window.innerHeight * 0.34))) : 0;
  const availW = window.innerWidth;
  const availH = window.innerHeight - 36 - padH;
  const scale = Math.max(1, Math.min(availW / game.view.w, availH / game.view.h));
  canvas.style.width = `${Math.floor(game.view.w * scale)}px`;
  canvas.style.height = `${Math.floor(game.view.h * scale)}px`;
  $('stage').style.height = portrait ? '' : `${availH}px`;
}
window.addEventListener('resize', fit);

function hideOverlay(): void {
  $('overlay').classList.add('hidden');
}

function scoreLines(scores: number[], names: string[]): HTMLElement {
  const order = scores.map((s, i) => ({ s, i })).sort((a, b) => b.s - a.s);
  return h('div', { class: 'scores' }, ...order.map(({ s, i }) =>
    h('div', { class: 'line', style: `color:${PLAYER_COLORS[i]}` }, h('span', null, names[i] ?? `P${i + 1}`), h('span', null, String(s)))));
}

function renderNetResults(msg: OverMsg): void {
  const r = room;
  const names = msg.scores.map((_, i) => r?.players.find((p) => p.slot === i)?.name ?? `P${i + 1}`);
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
  $('overlay').classList.remove('hidden');
  audio.play(msg.won ? 'win' : 'lose');
}

function startLocal(g: GameDef, level: LevelData): void {
  game = g;
  gfx.load(g, level.skin);
  localLevel = level;
  // Versus games fill the other seats with computer players so they can be practised alone.
  localPlayers = g.coop || !g.bot ? Math.max(1, g.minPlayers) : g.maxPlayers;
  local = new LocalSim(g, { level, players: localPlayers, seed: (Math.random() * 0x7fffffff) | 0 });
  localOver = false;
  predictor = null;
  mySlot = 0;
  $('hud-room').textContent = boot.action === 'embed' ? 'TEST PLAY' : 'PRACTICE';
  hideOverlay();
  show('game');
}

function renderLocalResults(): void {
  if (!game || !local) return;
  const st = game.status(local.state);
  toApp({ type: 'result', won: st.won, scores: st.scores });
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
  audio.muted = !audio.muted;
  $('btn-mute').textContent = audio.muted ? 'MUTE' : 'SND';
});

function frame(): void {
  requestAnimationFrame(frame);
  if (screen !== 'game' || !game) return;
  const now = performance.now();
  if (predictor) {
    const target = clock.ready ? clock.target(now) : 0;
    predictor.advance(target, controls.mask(), (t, i, q) => send({ y: 'in', t, i, q }), (n) => audio.playAll(n));
    if (predictor.state) game.draw(predictor.state, gfx, Math.max(0, mySlot), predictor.level);
    else {
      gfx.clear('#0c0d14');
      gfx.text('GET READY', game.view.w / 2, game.view.h / 2 - 4, '#f2c14e', { align: 'center' });
    }
  } else if (local) {
    if (!localOver) {
      // Other seats in solo practice are played by the game's computer player, when it has one.
      const sim = local;
      const g = game;
      const inputs = Array.from({ length: localPlayers }, (_, i) => (i === 0 ? controls.mask() : g.bot ? g.bot(sim.state, i, sim.level) | 0 : 0));
      sim.advance(now, inputs, (n) => audio.playAll(n));
    }
    game.draw(local.state, gfx, 0, local.level);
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
    if (boot.community) wantPick = { kind: 'community', id: boot.community };
  }
  else if (boot.action === 'join' && boot.code) want = { y: 'join', code: boot.code.toUpperCase() };
  connect();
}
