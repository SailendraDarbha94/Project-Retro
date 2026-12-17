import { VOICE_RATE, VoiceEncoder } from '@engine/voice';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync, useAudioStream } from 'expo-audio';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

export type MicMessage = { type: 'voice'; d: string } | { type: 'mic-off'; n: number; reason?: 'denied' | 'failed' };

/** Sound reaches us in pieces of about this length, so the last one is still on its way when the button is let go. */
const TAIL_MS = 130;

async function allowed(): Promise<boolean> {
  const now = await getRecordingPermissionsAsync();
  return now.granted || (now.canAskAgain && (await requestRecordingPermissionsAsync()).granted);
}

/**
 * The walkie-talkie's microphone. It runs only between `talk(n)` and `hush()`, never otherwise.
 * Each press has a number, and every press ends with one `mic-off` carrying it.
 */
export function useMic(send: (m: MicMessage) => void): { talk(n: number): void; hush(): void } {
  const encoder = useRef<VoiceEncoder | null>(null);
  const state = useRef<'off' | 'opening' | 'on'>('off');
  /** The press being held, or 0. */
  const held = useRef(0);
  const last = useRef(0);
  const tail = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const out = useRef(send);
  useEffect(() => {
    out.current = send;
  });

  const { stream } = useAudioStream({
    sampleRate: VOICE_RATE,
    channels: 1,
    encoding: 'int16',
    onBuffer: (b) => {
      if (state.current !== 'on' || !encoder.current) return;
      // Some Android phones cannot record at the rate asked for; the encoder converts from whatever they give.
      for (const d of encoder.current.push(new Int16Array(b.data), b.sampleRate, b.channels)) out.current({ type: 'voice', d });
    },
  });

  const close = useCallback((reason?: 'denied' | 'failed') => {
    clearTimeout(tail.current);
    tail.current = undefined;
    held.current = 0;
    const was = state.current;
    state.current = 'off';
    if (was === 'off') return;
    if (was === 'on') {
      try {
        stream.stop();
      } catch {
        // Already stopped by the phone.
      }
      for (const d of encoder.current?.flush() ?? []) out.current({ type: 'voice', d });
    }
    out.current({ type: 'mic-off', n: last.current, reason });
  }, [stream]);

  const talk = useCallback((n: number) => {
    held.current = last.current = n;
    // Pressed again before the last press had finished closing: just carry on.
    clearTimeout(tail.current);
    tail.current = undefined;
    if (state.current !== 'off') return;
    state.current = 'opening';
    const open = async () => {
      if (!(await allowed())) return close('denied');
      // The finger may be long gone by the time a permission question has been answered.
      if (!held.current || state.current !== 'opening') return close();
      await stream.start();
      encoder.current = new VoiceEncoder();
      state.current = 'on';
      if (!held.current) close();
    };
    open().catch(() => close('failed'));
  }, [stream, close]);

  const hush = useCallback(() => {
    held.current = 0;
    if (state.current === 'on' && tail.current === undefined) tail.current = setTimeout(() => close(), TAIL_MS);
  }, [close]);

  // Never keep listening once the app is in the background or the room is closed.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'background') close();
    });
    return () => {
      sub.remove();
      close();
    };
  }, [close]);

  return { talk, hush };
}

/** Whether the microphone may be used, for the settings screen. `null` until known. */
export function useMicPermission(): { status: 'granted' | 'ask' | 'blocked' | null; ask(): Promise<void> } {
  const [status, setStatus] = useState<'granted' | 'ask' | 'blocked' | null>(null);
  const read = useCallback(
    () =>
      getRecordingPermissionsAsync().then(
        (p) => setStatus(p.granted ? 'granted' : p.canAskAgain ? 'ask' : 'blocked'),
        () => setStatus(null),
      ),
    [],
  );
  useEffect(() => {
    void read();
    // The player may come back from the phone's own settings having changed it there.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void read();
    });
    return () => sub.remove();
  }, [read]);
  return {
    status,
    ask: async () => {
      await requestRecordingPermissionsAsync().catch(() => undefined);
      await read();
    },
  };
}
