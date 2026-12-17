import { Tabs } from 'expo-router/js-tabs';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useInbox } from '@/lib/session';
import { C, MONO } from '@/lib/theme';
import { ICONS, PixelIcon } from '@/ui/pixel';

function tabIcon(rows: string[]) {
  return function TabIcon({ color }: { color: ColorValue }) {
    return <PixelIcon rows={rows} px={3} color={color} />;
  };
}
const HomeIcon = tabIcon(ICONS.home);
const ProfileIcon = tabIcon(ICONS.profile);
const GalleryIcon = tabIcon(ICONS.gallery);
const SocialIcon = tabIcon(ICONS.social);

export default function TabsLayout() {
  const { invites, incoming } = useInbox();
  const insets = useSafeAreaInsets();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: C.bg },
        tabBarActiveTintColor: C.gold,
        tabBarInactiveTintColor: C.dim,
        tabBarStyle: { backgroundColor: C.deep, borderTopColor: C.line, borderTopWidth: 2, height: 64 + insets.bottom, paddingTop: 8, paddingBottom: insets.bottom + 6 },
        tabBarLabelStyle: { fontFamily: MONO, fontSize: 10, letterSpacing: 1, marginTop: 2 },
        tabBarBadgeStyle: { backgroundColor: C.coral, color: C.deep, fontFamily: MONO, fontSize: 10, fontWeight: '700' },
      }}>
      <Tabs.Screen name="index" options={{ title: 'HOME', tabBarAccessibilityLabel: 'Home', tabBarIcon: HomeIcon, tabBarBadge: invites.length || undefined }} />
      <Tabs.Screen name="profile" options={{ title: 'PROFILE', tabBarAccessibilityLabel: 'Profile and settings', tabBarIcon: ProfileIcon }} />
      <Tabs.Screen name="gallery" options={{ title: 'GALLERY', tabBarAccessibilityLabel: 'Gallery', tabBarIcon: GalleryIcon }} />
      <Tabs.Screen name="social" options={{ title: 'SOCIAL', tabBarAccessibilityLabel: 'Social', tabBarIcon: SocialIcon, tabBarBadge: incoming.length || undefined }} />
    </Tabs>
  );
}
