import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet, type ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { feel } from '@/lib/feel';
import { useInbox } from '@/lib/session';
import { C, useLook, useWide } from '@/lib/theme';
import { Icon, type IconName } from '@/ui/pixel';

function tabIcon(name: IconName) {
  return function TabIcon({ color }: { color: ColorValue }) {
    const wide = useWide();
    return <Icon name={name} px={wide ? 2 : 3} color={color} />;
  };
}
const HomeIcon = tabIcon('home');
const ProfileIcon = tabIcon('profile');
const GalleryIcon = tabIcon('gallery');
const SocialIcon = tabIcon('social');

const onTap = { tabPress: () => feel('tap') };

export default function TabsLayout() {
  const { invites, incoming } = useInbox();
  const insets = useSafeAreaInsets();
  const { smooth, font } = useLook();
  // Held sideways the bar is slimmer, with each label beside its icon.
  const wide = useWide();
  const title = (t: string) => (smooth ? t : t.toUpperCase());
  return (
    <Tabs
      screenListeners={onTap}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: C.bg },
        tabBarActiveTintColor: C.gold,
        tabBarInactiveTintColor: C.dim,
        tabBarLabelPosition: wide ? 'beside-icon' : 'below-icon',
        tabBarStyle: {
          backgroundColor: C.deep, borderTopColor: C.line, borderTopWidth: smooth ? StyleSheet.hairlineWidth : 2,
          height: (wide ? 44 : 68) + insets.bottom, paddingTop: wide ? 0 : 8, paddingBottom: insets.bottom + (wide ? 0 : 6),
        },
        tabBarLabelStyle: { fontFamily: font, fontSize: smooth ? 11 : 10, fontWeight: smooth ? '600' : undefined, letterSpacing: smooth ? 0 : 1, marginTop: wide ? 0 : 2 },
        tabBarBadgeStyle: { backgroundColor: C.coral, color: C.deep, fontFamily: font, fontSize: 10, fontWeight: '700' },
      }}>
      <Tabs.Screen name="index" options={{ title: title('Home'), tabBarAccessibilityLabel: 'Home', tabBarIcon: HomeIcon, tabBarBadge: invites.length || undefined }} />
      <Tabs.Screen name="profile" options={{ title: title('Profile'), tabBarAccessibilityLabel: 'Profile and settings', tabBarIcon: ProfileIcon }} />
      <Tabs.Screen name="gallery" options={{ title: title('Gallery'), tabBarAccessibilityLabel: 'Gallery', tabBarIcon: GalleryIcon }} />
      <Tabs.Screen name="social" options={{ title: title('Social'), tabBarAccessibilityLabel: 'Social', tabBarIcon: SocialIcon, tabBarBadge: incoming.length || undefined }} />
    </Tabs>
  );
}
