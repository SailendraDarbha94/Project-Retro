import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';

import { errText } from '@/lib/api';
import { useSession } from '@/lib/session';
import { C } from '@/lib/theme';
import { Btn, Card, Field, Note, Screen, T, type FieldInput } from '@/ui/kit';

/** The server's rule for a password. It drops spaces at either end, so they do not count here either. */
const MIN = 8;

function signedOut(n: number): string {
  if (n === 0) return 'This account was not signed in anywhere else.';
  return `This account was signed out everywhere else: ${n} other ${n === 1 ? 'sign-in' : 'sign-ins'}. Use the new password to sign in there again.`;
}

export default function ChangePassword() {
  const { user, changePassword } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextField = useRef<FieldInput>(null);
  const againField = useRef<FieldInput>(null);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));
  if (!user) return null; // The gate covers the app until there is a profile again.

  if (user.isGuest) {
    return (
      <Screen title="Change password" onBack={back}>
        <Card>
          <T>A guest profile has no password yet. Save your account first to choose one.</T>
          <Btn label="Save my account" onPress={() => router.replace({ pathname: '/account', params: { mode: 'claim' } })} />
        </Card>
      </Screen>
    );
  }

  const fresh = next.trim();
  // What still stands in the way, said only once the player has got that far and not while they are typing towards it.
  const hint =
    fresh.length < MIN ? (again ? `The new password needs at least ${MIN} characters.` : null)
    : fresh === current.trim() ? 'The new password must be different from the current one.'
    : again !== next && !next.startsWith(again) ? 'The two new passwords do not match.'
    : null;
  const ready = current.trim().length > 0 && fresh.length >= MIN && fresh !== current.trim() && again === next;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const n = await changePassword(current, next);
      back();
      Alert.alert('Password changed', signedOut(n));
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };

  return (
    <Screen title="Change password" onBack={back}>
      <Card>
        <T>Choose a new password for this account. Every other phone and browser signed in to it is signed out, and this phone stays signed in.</T>
        {user.emailConfirmed ? null : <T small dim>This account has no confirmed email address, so a forgotten password cannot be reset. Keep the new one somewhere safe, or add an address under Recovery email in your profile.</T>}
      </Card>
      <Card>
        {/* Not for typing in: it tells a password manager which saved sign-in to update. */}
        <Field label="Username" value={user.username} editable={false} autoComplete="username" textContentType="username" style={{ color: C.dim }} />
        <Field
          label="Current password"
          value={current}
          onChangeText={setCurrent}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="current-password"
          textContentType="password"
          maxLength={200}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => nextField.current?.focus()}
        />
        <Field
          ref={nextField}
          label="New password"
          value={next}
          onChangeText={setNext}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          maxLength={200}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => againField.current?.focus()}
          placeholder={`At least ${MIN} characters`}
        />
        <Field
          ref={againField}
          label="New password again"
          value={again}
          onChangeText={setAgain}
          secureTextEntry
          autoCapitalize="none"
          autoComplete="new-password"
          textContentType="newPassword"
          maxLength={200}
          returnKeyType="go"
          onSubmitEditing={() => ready && void submit()}
        />
        {hint ? <Note>{hint}</Note> : null}
        {error ? <Note tone="error">{error}</Note> : null}
        <Btn label="Change password" onPress={submit} busy={busy} disabled={!ready} />
      </Card>
    </Screen>
  );
}
