import { ProfileButton } from '@/ui/parts';
import { SettingsView } from '@/ui/settings';

export default function Settings() {
  return <SettingsView right={<ProfileButton />} />;
}
