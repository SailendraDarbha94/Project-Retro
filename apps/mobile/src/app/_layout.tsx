import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { API } from '@/lib/api';
import { InboxProvider, SessionProvider, useSession } from '@/lib/session';
import { C } from '@/lib/theme';
import { Btn, Loading, T } from '@/ui/kit';
import { PixelText } from '@/ui/pixel';

void SplashScreen.preventAutoHideAsync();

const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: C.bg, card: C.deep, border: C.line, primary: C.gold, text: C.ink } };

/** Covers the app until the player has a profile, and says so plainly when the server cannot be reached. */
function Gate() {
  const { user, error, retry } = useSession();
  useEffect(() => {
    if (user || error) void SplashScreen.hideAsync();
  }, [user, error]);
  if (user) return null;
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 18 }]}>
      <PixelText text="PROJECT RETRO" px={3} color={C.gold} />
      {error ? (
        <>
          <T style={{ textAlign: 'center' }}>{error}</T>
          <T small dim style={{ textAlign: 'center' }}>Server: {API}</T>
          <Btn label="Try again" onPress={retry} />
        </>
      ) : (
        <Loading />
      )}
    </View>
  );
}

export default function RootLayout() {
  return (
    <SessionProvider>
      <InboxProvider>
        <ThemeProvider value={theme}>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="room" options={{ gestureEnabled: false, animation: 'fade' }} />
            <Stack.Screen name="game/[id]" />
            <Stack.Screen name="account" />
            <Stack.Screen name="join/[code]" options={{ animation: 'none' }} />
          </Stack>
          <Gate />
        </ThemeProvider>
      </InboxProvider>
    </SessionProvider>
  );
}
