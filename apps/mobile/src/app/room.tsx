import * as Clipboard from 'expo-clipboard';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactElement, type Ref } from 'react';
import { Alert, BackHandler, Modal, Platform, Share, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';

import { API, api, avatarOf, errText, getToken } from '@/lib/api';
import { asBuzz, feel } from '@/lib/feel';
import { rememberMet } from '@/lib/met';
import { useMic } from '@/lib/mic';
import { inviteText, onRoomMove, setOpenRoom } from '@/lib/play';
import { useInbox, useSession } from '@/lib/session';
import { getSettings, setSettings, useSettings } from '@/lib/settings';
import { C, useWide } from '@/lib/theme';
import { ANY_WAY_UP, Avatar, Btn, IconBtn, Line, Loading, Note, Sheet, T, row } from '@/ui/kit';
import { PixelText } from '@/ui/pixel';
import { SafetyBody } from '@/ui/safety';
import { SettingsView } from '@/ui/settings';
import { TermsSheet } from '@/ui/terms';

const PLAY_URL = `${API}/play/`;

// react-native-webview 14's own prop types collapse to `never` against this React Native version,
// so the props this screen uses are spelled out here instead.
interface WebProps {
  ref: Ref<{ injectJavaScript(js: string): void }>;
  source: { uri: string };
  originWhitelist: string[];
  onShouldStartLoadWithRequest(req: { url: string }): boolean;
  injectedJavaScriptBeforeContentLoaded: string;
  onMessage(e: WebViewMessageEvent): void;
  onError(): void;
  onHttpError(e: { nativeEvent: { statusCode: number } }): void;
  startInLoadingState: boolean;
  renderLoading(): ReactElement;
  style: StyleProp<ViewStyle>;
  containerStyle: StyleProp<ViewStyle>;
  javaScriptEnabled: boolean;
  domStorageEnabled: boolean;
  allowsInlineMediaPlayback: boolean;
  mediaPlaybackRequiresUserAction: boolean;
  bounces: boolean;
  scrollEnabled: boolean;
  overScrollMode: 'never';
  textZoom: number;
  setSupportMultipleWindows: boolean;
  allowsLinkPreview: boolean;
  allowsBackForwardNavigationGestures: boolean;
  automaticallyAdjustContentInsets: boolean;
  contentInsetAdjustmentBehavior: 'never';
  hideKeyboardAccessoryView: boolean;
  webviewDebuggingEnabled: boolean;
}
const WebView = RNWebView as unknown as ComponentType<WebProps>;
const ACTIONS = ['create', 'join', 'local'] as const;

/** Someone else who is, or was, in this room. */
interface RoomMate {
  id: string;
  name: string;
  here: boolean;
}

function readPlayers(v: unknown): { id: string; name: string }[] {
  if (!Array.isArray(v)) return [];
  return v.filter((p) => typeof p?.id === 'string' && typeof p?.name === 'string').slice(0, 4).map((p) => ({ id: p.id, name: p.name }));
}

/**
 * A room. The games themselves run in the shared web runtime, loaded from the game server in a web view,
 * so every phone runs exactly the same rules. This screen hands it the player's session and listens for
 * what it needs from the phone: leaving, inviting friends, blocking and reporting, copying the code, the
 * microphone and vibration.
 */
export default function Room() {
  const { user } = useSession();
  // An invite link tapped while this screen is showing can send it on to that link's room (join/[code].tsx
  // asks first). The room is then loaded afresh with the new code, which also takes the player out of the old one.
  const [moved, setMoved] = useState<{ n: number; code: string } | null>(null);
  useEffect(() => onRoomMove((code) => setMoved((m) => ({ n: (m?.n ?? 0) + 1, code }))), []);
  // Opened from an invite link, the app may still be fetching the player's profile (the gate covers this).
  if (!user) return <View style={{ flex: 1, backgroundColor: C.deep }} />;
  return <RoomView key={moved?.n ?? 0} userId={user.id} name={user.displayName} mayTalk={user.agreedToTerms} movedTo={moved?.code} />;
}

function RoomView({ userId, name, mayTalk, movedTo }: { userId: string; name: string; mayTalk: boolean; movedTo?: string }) {
  const opened = useLocalSearchParams<{ action?: string; code?: string; game?: string; level?: string; community?: string }>();
  // Sent on to another room, nothing of how this screen was first opened applies any more.
  const params: typeof opened = movedTo ? { action: 'join', code: movedTo } : opened;
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const settings = useSettings();
  /** '1' when the Home tab opened this room for a party night. Only a room made here starts that way. */
  const { party } = useLocalSearchParams<{ party?: string }>();
  const [code, setCode] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'invite' | 'settings' | 'people' | 'terms' | null>(null);
  /** Everyone met in this room, so someone who leaves in a hurry can still be reported. */
  const [mates, setMates] = useState<RoomMate[]>([]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const web = useRef<{ injectJavaScript(js: string): void } | null>(null);
  useKeepAwake();

  /** Hand the page a message. JSON is valid script once "<" cannot close a tag. */
  const tell = useCallback((m: object) => {
    web.current?.injectJavaScript(`window.__retroHost && window.__retroHost(${JSON.stringify(m).replace(/</g, '\\u003c')}); true;`);
  }, []);
  const mic = useMic(tell);

  // Settings changed from the sheet take effect in the open room.
  useEffect(() => tell({ type: 'prefs', prefs: settings }), [tell, settings]);

  const action = ACTIONS.find((a) => a === params.action) ?? 'create';
  const joining = action === 'join' ? String(params.code ?? '').toUpperCase().slice(0, 4) : undefined;

  // Says which room is showing, so that an invite link arriving now does not open a second room on top.
  // A room being joined is known by its code from the start, a new one once the server has named it.
  const showing = code ?? joining ?? null;
  useEffect(() => {
    setOpenRoom({ code: showing, practice: action === 'local' });
    return () => setOpenRoom(null);
  }, [showing, action]);

  // The session goes in through a script that runs before the page does, never through the address.
  const makeBoot = () => `window.__RETRO__ = ${JSON.stringify({
    api: API,
    token: getToken(),
    name,
    action,
    code: joining,
    game: params.game ? String(params.game).slice(0, 40) : undefined,
    level: Number(params.level) || 0,
    community: Number(params.community) || undefined,
    party: (action === 'create' && party === '1') || undefined,
    prefs: getSettings(),
    mic: Platform.OS !== 'web',
  })}; true;`;
  const [boot, setBoot] = useState(makeBoot);
  const retry = () => {
    setBoot(makeBoot());
    setFailed(false);
  };

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);

  // Android's back button should not drop a player out of a match by accident.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      Alert.alert('Leave the room?', undefined, [
        { text: 'Stay', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: leave },
      ]);
      return true;
    });
    return () => sub.remove();
  }, [leave]);

  const onMessage = (e: WebViewMessageEvent) => {
    if (!e.nativeEvent.url.startsWith(PLAY_URL)) return;
    let m: { type?: string; code?: unknown; kind?: unknown; on?: unknown; n?: unknown; key?: unknown; value?: unknown; id?: unknown; players?: unknown };
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    switch (m.type) {
      case 'room': {
        const here = readPlayers(m.players);
        setCode(typeof m.code === 'string' ? m.code : null);
        setMates((old) => [...here.map((p) => ({ ...p, here: true })), ...old.filter((o) => !here.some((p) => p.id === o.id)).map((o) => ({ ...o, here: false }))]);
        rememberMet(userId, here);
        break;
      }
      case 'people':
        setChosen(typeof m.id === 'string' ? m.id : null);
        setSheet('people');
        break;
      case 'exit':
        leave();
        break;
      case 'invite':
        setSheet('invite');
        break;
      case 'settings':
        setSheet('settings');
        break;
      case 'copy':
        if (typeof m.code === 'string') {
          void Clipboard.setStringAsync(m.code);
        }
        break;
      case 'haptic': {
        const kind = asBuzz(m.kind);
        if (kind) feel(kind);
        break;
      }
      case 'talk':
        if (m.on !== true || !getSettings().voiceOn) mic.hush();
        else if (mayTalk) mic.talk(Number(m.n) || 1);
        else {
          // A guest who has not agreed to the terms yet is asked now, before the microphone is. The server
          // would not pass their voice on anyway. Ending the press puts the page's talk button back at rest.
          tell({ type: 'mic-off', n: Number(m.n) || 1 });
          setSheet('terms');
        }
        break;
      case 'pref':
        // The speaker button in a room is the only setting the page changes by itself.
        if (m.key === 'hear' && typeof m.value === 'boolean') setSettings({ hear: m.value });
        break;
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.deep, paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}>
      <StatusBar hidden={wide} />
      {failed ? (
        <View style={s.center}>
          <PixelText text="No signal" px={3} color={C.coral} />
          <T style={{ textAlign: 'center' }}>The game could not be loaded from the server. Check your connection and try again.</T>
          <T small dim>{API}</T>
          <Btn label="Try again" onPress={retry} />
          <Btn label="Leave" tone="ghost" onPress={leave} />
        </View>
      ) : (
        <WebView
          ref={web}
          source={{ uri: PLAY_URL }}
          originWhitelist={[API]}
          onShouldStartLoadWithRequest={(req) => req.url.startsWith(PLAY_URL)}
          injectedJavaScriptBeforeContentLoaded={boot}
          onMessage={onMessage}
          onError={() => setFailed(true)}
          onHttpError={(e) => {
            if (e.nativeEvent.statusCode >= 400) setFailed(true);
          }}
          startInLoadingState
          renderLoading={() => (
            <View style={[StyleSheet.absoluteFill, s.center]}>
              <Loading />
            </View>
          )}
          style={{ flex: 1, backgroundColor: C.deep }}
          containerStyle={{ backgroundColor: C.deep }}
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          bounces={false}
          scrollEnabled={false}
          overScrollMode="never"
          textZoom={100}
          setSupportMultipleWindows={false}
          allowsLinkPreview={false}
          allowsBackForwardNavigationGestures={false}
          automaticallyAdjustContentInsets={false}
          contentInsetAdjustmentBehavior="never"
          hideKeyboardAccessoryView
          webviewDebuggingEnabled={__DEV__}
        />
      )}
      <Sheet open={sheet === 'invite'} title="Invite friends" onClose={() => setSheet(null)}>
        <InviteBody code={code} />
      </Sheet>
      <Sheet open={sheet === 'people'} title="In this room" onClose={() => setSheet(null)}>
        <PeopleBody mates={mates} chosen={chosen} onChoose={setChosen} onDone={() => setSheet(null)} />
      </Sheet>
      <TermsSheet about={sheet === 'terms' ? 'voice' : null} onClose={() => setSheet(null)} />
      <Modal visible={sheet === 'settings'} animationType="slide" onRequestClose={() => setSheet(null)} statusBarTranslucent supportedOrientations={ANY_WAY_UP}>
        {sheet === 'settings' ? <SettingsView onBack={() => setSheet(null)} /> : null}
      </Modal>
    </View>
  );
}

/** The other people in the room, each leading to what can be done about them. */
function PeopleBody({ mates, chosen, onChoose, onDone }: { mates: RoomMate[]; chosen: string | null; onChoose(id: string | null): void; onDone(): void }) {
  const { blocked } = useInbox();
  const one = mates.find((m) => m.id === chosen);
  if (one) {
    return (
      <>
        <SafetyBody key={one.id} subject={{ kind: 'person', id: one.id, name: one.name }} onDone={onDone} />
        {mates.length > 1 ? <Btn label="Everyone in this room" tone="ghost" onPress={() => onChoose(null)} /> : null}
      </>
    );
  }
  if (mates.length === 0) return <Note>Nobody else has been here yet.</Note>;
  return mates.map((m) => (
    <Line key={m.id}>
      <Avatar user={{ avatarUrl: avatarOf(m.id), accent: C.line }} size={32} />
      <View style={row.grow}>
        <T bold lines={1}>{m.name}</T>
        {blocked.includes(m.id) ? <T small color={C.coral}>Blocked</T> : <T small color={m.here ? C.green : C.dim}>{m.here ? 'Here now' : 'Has left'}</T>}
      </View>
      <IconBtn icon="more" label={`Block or report ${m.name}`} onPress={() => onChoose(m.id)} />
    </Line>
  ));
}

/** Mounted afresh each time the sheet opens, so "Invited" marks never carry over. */
function InviteBody({ code }: { code: string | null }) {
  const inbox = useInbox();
  const [sent, setSent] = useState<Record<string, 'sending' | 'sent'>>({});
  const [error, setError] = useState<string | null>(null);
  const refresh = inbox.refresh;

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const invite = async (userId: string) => {
    if (!code) return;
    setSent((m) => ({ ...m, [userId]: 'sending' }));
    try {
      await api('/invites', { body: { userId, code } });
      setSent((m) => ({ ...m, [userId]: 'sent' }));
      setError(null);
    } catch (e) {
      setSent(({ [userId]: _gone, ...rest }) => rest);
      setError(errText(e));
    }
  };
  const copy = async () => {
    if (!code) return;
    await Clipboard.setStringAsync(code);
  };
  // The message carries a link that opens the app in this room, when the app was built for a hosted website.
  const share = () => code && void Share.share({ message: inviteText(code) }).catch(() => undefined);

  return (
    <>
      {code ? (
        <View style={[row.row, { justifyContent: 'space-between' }]}>
          <View accessible accessibilityLabel={`Room code ${code.split('').join(' ')}`}>
            <T small dim>ROOM CODE</T>
            <PixelText text={code} px={5} color={C.ink} style={{ marginTop: 4 }} />
          </View>
          <View style={row.row}>
            <Btn label="Copy" small tone="ghost" onPress={copy} />
            <Btn label="Share" small tone="teal" onPress={share} />
          </View>
        </View>
      ) : null}
      {error ? <Note tone="error">{error}</Note> : null}
      <View style={{ gap: 8 }}>
        {inbox.friends.length === 0 ? (
          <Note>Your friends list is empty. Share the code, then add each other in the Social tab after the match, under Played with lately.</Note>
        ) : (
          inbox.friends.map((f) => (
            <Line key={f.id}>
              <Avatar user={f} size={32} />
              <View style={row.grow}>
                <T bold lines={1}>{f.displayName}</T>
                <T small color={f.online ? C.green : C.dim}>{f.room ? 'In a room' : f.online ? 'Online' : 'Offline'}</T>
              </View>
              {sent[f.id] === 'sent' ? <T small color={C.green}>Invited</T> : <Btn label="Invite" small busy={sent[f.id] === 'sending'} disabled={!code} onPress={() => invite(f.id)} />}
            </Line>
          ))
        )}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 28, backgroundColor: C.deep },
});
