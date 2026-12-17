import { router } from 'expo-router';
import { useState } from 'react';
import { Alert } from 'react-native';

import { errText } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Btn, Card, Field, Note, Screen, T, Toggle } from '@/ui/kit';

export default function DeleteAccount() {
  const { user, deleteAccount } = useSession();
  const [password, setPassword] = useState('');
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!user) return null; // The gate covers the app until there is a profile again.

  const what = user.isGuest ? 'profile' : 'account';
  const ready = sure && (user.isGuest || password.length > 0);
  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(user.isGuest ? undefined : password);
      router.dismissTo('/');
      Alert.alert(`Your ${what} was deleted`, 'You are now playing as a new guest.');
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };

  return (
    <Screen title={`Delete ${what}`} onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}>
      <Card>
        <T bold>This deletes {user.isGuest ? 'the guest profile on this phone' : `@${user.username}`} for good.</T>
        <T>Gone from the server: your name and picture, friends, scores, invites, and every level and sprite you made, including published ones. Nobody can bring them back.</T>
        {user.isCreator ? <T>Your creator page and its list of tips go too. Money already paid to your PayPal account is not affected.</T> : null}
        <T small dim>A report you sent about someone is kept, without your name on it. The app then starts over with a new guest profile.</T>
      </Card>
      <Card>
        {user.isGuest ? null : (
          <Field
            label="Your password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            textContentType="password"
            maxLength={200}
            returnKeyType="done"
          />
        )}
        <Toggle label="I understand this cannot be undone" value={sure} onChange={setSure} />
        {error ? <Note tone="error">{error}</Note> : null}
        <Btn label={`Delete my ${what}`} tone="danger" onPress={submit} busy={busy} disabled={!ready} />
      </Card>
    </Screen>
  );
}
