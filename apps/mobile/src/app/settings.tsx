import { router } from 'expo-router';

import { SettingsView } from '@/ui/settings';

export default function Settings() {
  return <SettingsView onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} />;
}
