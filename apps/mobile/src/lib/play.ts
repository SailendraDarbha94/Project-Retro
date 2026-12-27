import { inviteLink, inviteMessage, roomCode } from '@engine/invite';
import { router } from 'expo-router';
import { useSyncExternalStore } from 'react';

import { ApiError, WEB, api, type RoomSummary } from './api';

/** Open a new room, optionally on a chosen game and community level. */
export function createRoom(game?: string, community?: number): void {
  router.push({ pathname: '/room', params: { action: 'create', ...(game ? { game } : {}), ...(community ? { community: String(community) } : {}) } });
}

/** Open a new room set up for a party night: several games in a row, with points that add up to one winner. */
export function createPartyRoom(): void {
  router.push({ pathname: '/room', params: { action: 'create', party: '1' } });
}

/** Practise a built-in level alone, with computer players filling in. Works without a connection to friends. */
export function playSolo(game: string, level = 0): void {
  router.push({ pathname: '/room', params: { action: 'local', game, level: String(level) } });
}

/** Join a friend's room by its four-letter code. Resolves to a message for the player if that cannot happen. */
export async function joinRoom(raw: string): Promise<string | null> {
  const code = roomCode(raw);
  if (!code) return 'Room codes are four letters.';
  try {
    await api<{ room: RoomSummary }>(`/rooms/${code}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return `No open room with the code ${code}. Ask your friend to check it.`;
    return e instanceof Error ? e.message : 'Could not join that room.';
  }
  router.push({ pathname: '/room', params: { action: 'join', code } });
  return null;
}

// ---------------------------------------------------------------- inviting by link

/**
 * What the Share button sends for a room. When the app was built for a hosted website it carries a link,
 * https://<site>/join/<CODE>, that opens the app in the room. In development there is no such site, and
 * the message is the code alone.
 */
export const inviteText = (code: string): string => inviteMessage(code, inviteLink(WEB, code));

// ---------------------------------------------------------------- the room that is showing

/**
 * The room screen while it is showing. An invite link can arrive at any moment, also while the player sits
 * in a room, and must then not put a second room on top of the first (see app/join/[code].tsx).
 */
export interface OpenRoom {
  /** The room's code, once it has one. A practice game never does. */
  code: string | null;
  practice: boolean;
}

let open: OpenRoom | null = null;
let move: ((code: string) => void) | null = null;
const watchers = new Set<() => void>();
const watch = (fn: () => void) => {
  watchers.add(fn);
  return () => void watchers.delete(fn);
};

/** The room screen says what it is showing, and null when it closes. */
export function setOpenRoom(next: OpenRoom | null): void {
  if (open?.code === next?.code && open?.practice === next?.practice && !open === !next) return;
  open = next;
  watchers.forEach((fn) => fn());
}

export const useOpenRoom = (): OpenRoom | null => useSyncExternalStore(watch, () => open, () => open);

/** The room screen offers a way to take it to another room, and takes the offer back when it closes. */
export function onRoomMove(fn: (code: string) => void): () => void {
  move = fn;
  return () => {
    if (move === fn) move = null;
  };
}

/** Leave the room that is showing and join this one instead, on the same screen. False when no room is showing. */
export function moveOpenRoom(code: string): boolean {
  if (!move) return false;
  move(code);
  return true;
}
