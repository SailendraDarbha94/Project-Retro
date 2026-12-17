import { router } from 'expo-router';

import { ApiError, api, type RoomSummary } from './api';

/** Open a new room, optionally on a chosen game and community level. */
export function createRoom(game?: string, community?: number): void {
  router.push({ pathname: '/room', params: { action: 'create', ...(game ? { game } : {}), ...(community ? { community: String(community) } : {}) } });
}

/** Practise a built-in level alone, with computer players filling in. Works without a connection to friends. */
export function playSolo(game: string, level = 0): void {
  router.push({ pathname: '/room', params: { action: 'local', game, level: String(level) } });
}

/** Join a friend's room by its four-letter code. Resolves to a message for the player if that cannot happen. */
export async function joinRoom(raw: string): Promise<string | null> {
  const code = raw.trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return 'Room codes are four letters.';
  try {
    await api<{ room: RoomSummary }>(`/rooms/${code}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return `No open room with the code ${code}. Ask your friend to check it.`;
    return e instanceof Error ? e.message : 'Could not join that room.';
  }
  router.push({ pathname: '/room', params: { action: 'join', code } });
  return null;
}
