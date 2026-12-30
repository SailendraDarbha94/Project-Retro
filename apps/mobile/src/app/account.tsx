import { MIN_AGE } from '@engine/age';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert } from 'react-native';

import { errText } from '@/lib/api';
import { JUNK_HINT, useEmailOn } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Btn, Card, Field, Note, Screen, Segmented, T, type FieldInput } from '@/ui/kit';
import { SiteLink } from '@/ui/terms';

type Mode = 'claim' | 'signin';

export default function Account() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const { user, claim, signIn } = useSession();
  const canClaim = !!user?.isGuest;
  const [mode, setMode] = useState<Mode>(params.mode === 'signin' || !canClaim ? 'signin' : 'claim');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // An address is only asked for, and a forgotten password only offered a way back, where the server can send email.
  const emailOn = useEmailOn();
  const emailField = useRef<FieldInput>(null);
  const askEmail = mode === 'claim' && !!emailOn;

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const address = askEmail ? email.trim() : '';
      if (mode === 'claim') await claim(username.trim(), password, address);
      else await signIn(username.trim(), password);
      router.back();
      if (mode === 'claim' && address) Alert.alert('Check your email', `We sent a link to ${address}. Open it to confirm the address. Until then a forgotten password cannot be reset.\n\n${JUNK_HINT}`);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };
  const ready = username.trim().length >= 3 && password.length >= (mode === 'claim' ? 8 : 1);

  return (
    <Screen title="Account" onBack={() => router.back()}>
      {canClaim ? <Segmented value={mode} onChange={(m) => { setMode(m); setError(null); }} options={[['claim', 'Save this profile'], ['signin', 'Sign in']]} /> : null}
      <Card>
        <T>
          {mode === 'claim'
            ? 'Choose a username and password. Your friends, scores and name on this phone are kept.'
            : 'Sign in to an account you already have. This phone switches to that account and the guest profile you are using now is left behind.'}
        </T>
        <Field label="Username" value={username} onChangeText={setUsername} autoCapitalize="none" autoComplete="username" textContentType="username" maxLength={20} returnKeyType="next" placeholder="Letters, numbers and underscores" />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoComplete={mode === 'claim' ? 'new-password' : 'current-password'}
          textContentType={mode === 'claim' ? 'newPassword' : 'password'}
          maxLength={200}
          returnKeyType={askEmail ? 'next' : 'go'}
          submitBehavior={askEmail ? 'submit' : undefined}
          onSubmitEditing={() => (askEmail ? emailField.current?.focus() : ready && void submit())}
          placeholder={mode === 'claim' ? 'At least 8 characters' : ''}
        />
        {askEmail ? (
          <>
            <Field
              ref={emailField}
              label="Email address (optional)"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              keyboardType="email-address"
              maxLength={254}
              returnKeyType="go"
              onSubmitEditing={() => ready && void submit()}
            />
            <T small dim>Only for sending you a link if you forget your password. Nobody else sees it. We send one email first, to confirm it is yours.</T>
          </>
        ) : null}
        {error ? <Note tone="error">{error}</Note> : null}
        <Btn label={mode === 'claim' ? 'Save my account' : 'Sign in'} onPress={submit} busy={busy} disabled={!ready} />
        {mode === 'signin' && emailOn ? (
          <T small dim>
            <SiteLink to="/forgot-password">Forgot your password?</SiteLink> The website sends a link to the email address on your account.
          </T>
        ) : null}
        {mode === 'claim' ? (
          <T small dim>
            By saving an account you confirm that you are {MIN_AGE} or older and agree to the <SiteLink to="/terms">Terms</SiteLink> and the <SiteLink to="/privacy">Privacy policy</SiteLink>.
          </T>
        ) : null}
      </Card>
    </Screen>
  );
}
