import { roomCode } from '@engine/invite';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError, api, errText, type RoomSummary } from '@/lib/api';
import { moveOpenRoom, useOpenRoom, type OpenRoom } from '@/lib/play';
import { C } from '@/lib/theme';
import { Btn, Loading, Note, T } from '@/ui/kit';
import { PixelText } from '@/ui/pixel';

/**
 * Where an invite link lands in the app: https://<site>/join/KZPW once the app is built for a hosted site
 * (see app.config.ts), or the app's own projectretro://join/KZPW. It looks up the room and goes into it.
 *
 * A link can be tapped at any moment, so the player may already be in a room when it arrives. Then this
 * screen sits on top of that room: it steps aside if the link is for the same room, and otherwise asks
 * before taking the player out of the one they are in.
 */
export default function JoinLink() {
  const code = roomCode(useLocalSearchParams<{ code: string }>().code);
  if (!code) return <Redirect href="/" />;
  // A second link tapped while this one is still showing starts over.
  return <Invite key={code} code={code} />;
}

/** Back to whatever was showing before the link was tapped, or to Home when the link opened the app. */
function stepAside(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

type Found = 'checking' | 'closed' | { error: string } | { players: number };

function Invite({ code }: { code: string }) {
  const open = useOpenRoom();
  const alreadyThere = open?.code === code;
  const [found, setFound] = useState<Found>('checking');
  const [tries, setTries] = useState(0);
  /** The player has chosen to move rooms. From then on this screen only waits to be closed. */
  const [moving, setMoving] = useState(false);
  const left = useRef(false);

  useEffect(() => {
    if (alreadyThere) {
      // The link is for the room that is already showing. Once only: a second step back would close that room.
      if (!left.current) stepAside();
      left.current = true;
      return;
    }
    let live = true;
    // Asked before going in, so that nobody leaves a room they are in for one that has closed.
    api<{ room: RoomSummary }>(`/rooms/${code}`).then(
      (r) => void (live && setFound({ players: r.room.players })),
      (e) => void (live && setFound(e instanceof ApiError && e.status === 404 ? 'closed' : { error: errText(e) })),
    );
    return () => {
      live = false;
    };
  }, [code, alreadyThere, tries]);

  // Android's back button means "never mind" here. Without this the room underneath would ask about leaving.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      stepAside();
      return true;
    });
    return () => sub.remove();
  }, []);

  if (alreadyThere || moving) return <Page />;
  if (found === 'checking') {
    return (
      <Page>
        <Loading />
      </Page>
    );
  }
  if (found === 'closed') {
    return (
      <Page title={`Room ${code} has closed`}>
        <T style={center}>Ask your friend to open a new room and send you its invite.</T>
        <Btn label={open ? 'Back to my room' : 'OK'} onPress={stepAside} />
      </Page>
    );
  }
  if ('error' in found) {
    return (
      <Page title={`Room ${code}`}>
        <Note tone="error">{found.error}</Note>
        <Btn
          label="Try again"
          onPress={() => {
            setFound('checking');
            setTries((n) => n + 1);
          }}
        />
        <Btn label={open ? 'Back to my room' : 'Not now'} tone="ghost" onPress={stepAside} />
      </Page>
    );
  }
  if (!open) return <Redirect href={{ pathname: '/room', params: { action: 'join', code } }} />;
  return (
    <Page title={`Join room ${code}?`}>
      <T style={center}>{whereNow(open)} Joining room {code} takes you out of it.</T>
      {found.players >= 4 ? <Note>Room {code} has four players in it right now, so there may be no seat for you.</Note> : null}
      <Btn
        label={`Join ${code}`}
        onPress={() => {
          // The room screen underneath does the moving, and for a moment it then shows no room at all:
          // without this, that moment would look like "no room is open" and put a second room on top.
          setMoving(true);
          // If the room screen has gone in the meantime, go in the ordinary way.
          if (moveOpenRoom(code)) stepAside();
          else router.replace({ pathname: '/room', params: { action: 'join', code } });
        }}
      />
      <Btn label="Stay here" tone="ghost" onPress={stepAside} />
    </Page>
  );
}

function whereNow(open: OpenRoom): string {
  if (open.practice) return 'You are in a practice game.';
  return open.code ? `You are in room ${open.code}.` : 'You are opening a room of your own.';
}

const center = { textAlign: 'center' } as const;

/** One short message in the middle of the screen, whichever way the phone is held. */
function Page({ title, children }: { title?: string; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20, paddingLeft: insets.left + 28, paddingRight: insets.right + 28 }}>
      <View style={{ width: '100%', maxWidth: 380, gap: 16, alignItems: 'stretch' }}>
        {title ? <PixelText text={title} px={title.length > 12 ? 2 : 3} color={C.gold} style={{ alignSelf: 'center' }} /> : null}
        {children}
      </View>
    </ScrollView>
  );
}
