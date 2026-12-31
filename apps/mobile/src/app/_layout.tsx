import { OPENING_PX } from '@engine/name';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, type ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { API } from '@/lib/api';
import { useRotation } from '@/lib/rotation';
import { InboxProvider, SessionProvider, useSession } from '@/lib/session';
import { C } from '@/lib/theme';
import { Btn, Loading, T } from '@/ui/kit';
import { Wordmark } from '@/ui/pixel';
import { SafetyProvider } from '@/ui/safety';

void SplashScreen.preventAutoHideAsync();
const hideOpeningPicture = () => void SplashScreen.hideAsync();

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: C.bg, card: C.deep, border: C.line, primary: C.gold, text: C.ink } };

/** The size of one pixel of the name on the opening picture, for drawing the name again exactly where the picture has it. */
const NAME_PX = Platform.OS === 'android' ? OPENING_PX.android : OPENING_PX.ios;

/** Its children, a moment late: a start on a good connection is over before a loading mark would show. */
function AfterAMoment({ children }: { children: ReactNode }) {
  const [due, setDue] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDue(true), 400);
    return () => clearTimeout(timer);
  }, []);
  return due ? children : null;
}

/**
 * Covers the app until the player has a profile, and says so plainly when the server cannot be reached.
 *
 * It takes over from the opening picture as soon as it is on the screen, and looks the same: the name in
 * the same pixels at the same place, in either look, so that nothing is seen to change. The picture cannot
 * move, and a phone that showed it for as long as a slow connection takes would look stuck. Here a
 * loading mark can turn under the name. An equal space above and below the name keeps it in the middle
 * whatever is said under it.
 */
function Gate() {
  const { user, error, retry } = useSession();
  // The app's own screens are showing: nothing is left for the opening picture to cover.
  useEffect(() => {
    if (user) hideOpeningPicture();
  }, [user]);
  if (user) return null;
  return (
    <View onLayout={hideOpeningPicture} style={[StyleSheet.absoluteFill, { backgroundColor: C.bg, alignItems: 'center' }]}>
      <View style={{ flex: 1 }} />
      <Wordmark pixels px={NAME_PX} color={C.gold} />
      {/* The space under the name is exactly the space above it. Its padding is on a view inside, because padding on the space itself would make it the larger of the two. */}
      <View style={{ flex: 1, alignSelf: 'stretch' }}>
        <View style={{ alignItems: 'center', paddingHorizontal: 28, paddingTop: 18 + NAME_PX, gap: 18 }}>
          {error ? (
            <>
              <T style={{ textAlign: 'center' }}>{error}</T>
              <T small dim style={{ textAlign: 'center' }}>Server: {API}</T>
              <Btn label="Try again" onPress={retry} />
            </>
          ) : (
            <AfterAMoment>
              <Loading />
            </AfterAMoment>
          )}
        </View>
      </View>
    </View>
  );
}

export default function RootLayout() {
  useRotation();
  return (
    <SessionProvider>
      <InboxProvider>
        <ThemeProvider value={theme}>
          <StatusBar style="light" />
          <SafetyProvider>
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="room" options={{ gestureEnabled: false, animation: 'fade', autoHideHomeIndicator: true }} />
              <Stack.Screen name="game/[id]" />
              <Stack.Screen name="account" />
              <Stack.Screen name="profile" />
              <Stack.Screen name="blocked" />
              <Stack.Screen name="change-password" />
              <Stack.Screen name="recovery-email" />
              <Stack.Screen name="delete-account" />
              <Stack.Screen name="join/[code]" options={{ animation: 'none' }} />
            </Stack>
          </SafetyProvider>
          <Gate />
        </ThemeProvider>
      </InboxProvider>
    </SessionProvider>
  );
}
