import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState, type ComponentType, type ReactElement } from 'react';
import { Alert, BackHandler, Modal, Pressable, ScrollView, Share, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView as RNWebView, type WebViewMessageEvent } from 'react-native-webview';

import { API, api, errText, getToken } from '@/lib/api';
import { useInbox, useSession } from '@/lib/session';
import { C } from '@/lib/theme';
import { Avatar, Btn, Loading, Note, T, row } from '@/ui/kit';
import { ICONS, PixelIcon, PixelText } from '@/ui/pixel';

const PLAY_URL = `${API}/play/`;

// react-native-webview 14's own prop types collapse to `never` against this React Native version,
// so the props this screen uses are spelled out here instead.
interface WebProps {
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

/**
 * A room. The games themselves run in the shared web runtime, loaded from the game server in a web view,
 * so every phone runs exactly the same rules. This screen hands it the player's session and listens for
 * what it needs from the phone: leaving, inviting friends, copying the code.
 */
export default function Room() {
  const params = useLocalSearchParams<{ action?: string; code?: string; game?: string; level?: string; community?: string }>();
  const { user } = useSession();
  const insets = useSafeAreaInsets();
  const [code, setCode] = useState<string | null>(null);
  const [inviting, setInviting] = useState(false);
  const [failed, setFailed] = useState(false);
  useKeepAwake();

  const action = ACTIONS.find((a) => a === params.action) ?? 'create';
  // The session goes in through a script that runs before the page does, never through the address.
  const boot = {
    api: API,
    token: getToken(),
    name: user?.displayName,
    action,
    code: action === 'join' ? String(params.code ?? '').toUpperCase().slice(0, 4) : undefined,
    game: params.game ? String(params.game).slice(0, 40) : undefined,
    level: Number(params.level) || 0,
    community: Number(params.community) || undefined,
  };
  const injected = `window.__RETRO__ = ${JSON.stringify(boot)}; true;`;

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
    let m: { type?: string; code?: unknown; won?: unknown };
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    switch (m.type) {
      case 'room':
        setCode(typeof m.code === 'string' ? m.code : null);
        break;
      case 'exit':
        leave();
        break;
      case 'invite':
        setInviting(true);
        break;
      case 'copy':
        if (typeof m.code === 'string') {
          void Clipboard.setStringAsync(m.code);
          void Haptics.selectionAsync().catch(() => undefined);
        }
        break;
      case 'result':
        void Haptics.notificationAsync(m.won ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
        break;
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: C.deep, paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right }}>
      {failed ? (
        <View style={s.center}>
          <PixelText text="NO SIGNAL" px={3} color={C.coral} />
          <T style={{ textAlign: 'center' }}>The game could not be loaded from the server. Check your connection and try again.</T>
          <T small dim>{API}</T>
          <Btn label="Try again" onPress={() => setFailed(false)} />
          <Btn label="Leave" tone="ghost" onPress={leave} />
        </View>
      ) : (
        <WebView
          source={{ uri: PLAY_URL }}
          originWhitelist={[API]}
          onShouldStartLoadWithRequest={(req) => req.url.startsWith(PLAY_URL)}
          injectedJavaScriptBeforeContentLoaded={injected}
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
      <InviteSheet open={inviting} code={code} onClose={() => setInviting(false)} />
    </View>
  );
}

function InviteSheet({ open, code, onClose }: { open: boolean; code: string | null; onClose(): void }) {
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {open ? <InviteBody code={code} onClose={onClose} /> : null}
    </Modal>
  );
}

/** Mounted afresh each time the sheet opens, so "Invited" marks never carry over. */
function InviteBody({ code, onClose }: { code: string | null; onClose(): void }) {
  const inbox = useInbox();
  const insets = useSafeAreaInsets();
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
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const share = () => code && void Share.share({ message: `Join my Project Retro room. The code is ${code}` }).catch(() => undefined);

  return (
    <>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={row.spread}>
          <PixelText text="INVITE FRIENDS" px={2} color={C.gold} />
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={14} style={{ padding: 6 }}>
            <PixelIcon rows={ICONS.close} px={3} color={C.ink} />
          </Pressable>
        </View>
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
        <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ gap: 8 }}>
          {inbox.friends.length === 0 ? (
            <Note>Your friends list is empty. Share the code, then add each other in the Social tab after the match.</Note>
          ) : (
            inbox.friends.map((f) => (
              <View key={f.id} style={[row.row, { padding: 8, borderWidth: 2, borderColor: C.line, backgroundColor: C.bg2 }]}>
                <Avatar user={f} size={32} />
                <View style={row.grow}>
                  <T bold lines={1}>{f.displayName}</T>
                  <T small color={f.online ? C.green : C.dim}>{f.room ? 'In a room' : f.online ? 'Online' : 'Offline'}</T>
                </View>
                {sent[f.id] === 'sent' ? <T small color={C.green}>Invited</T> : <Btn label="Invite" small busy={sent[f.id] === 'sending'} disabled={!code} onPress={() => invite(f.id)} />}
              </View>
            ))
          )}
        </ScrollView>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 28, backgroundColor: C.deep },
  scrim: { flex: 1, backgroundColor: '#000000a0' },
  sheet: { backgroundColor: C.bg, borderTopWidth: 2, borderColor: C.gold, padding: 16, gap: 14 },
});
