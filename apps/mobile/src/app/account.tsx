import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { errText } from '@/lib/api';
import { useSession } from '@/lib/session';
import { openSite, type SitePage } from '@/lib/site';
import { C } from '@/lib/theme';
import { Btn, Card, Field, Note, Screen, Segmented, T } from '@/ui/kit';

type Mode = 'claim' | 'signin';

/** A link inside a sentence. It takes its lettering from the sentence around it, so it suits both looks. */
function SiteLink({ to, children }: { to: SitePage; children: string }) {
  return (
    <Text accessibilityRole="link" accessibilityHint="Opens the Project Retro website" onPress={() => openSite(to)} style={{ color: C.gold, textDecorationLine: 'underline' }}>
      {children}
    </Text>
  );
}

export default function Account() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const { user, claim, signIn } = useSession();
  const canClaim = !!user?.isGuest;
  const [mode, setMode] = useState<Mode>(params.mode === 'signin' || !canClaim ? 'signin' : 'claim');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (mode === 'claim') await claim(username.trim(), password);
      else await signIn(username.trim(), password);
      router.back();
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
          returnKeyType="go"
          onSubmitEditing={() => ready && void submit()}
          placeholder={mode === 'claim' ? 'At least 8 characters' : ''}
        />
        {error ? <Note tone="error">{error}</Note> : null}
        <Btn label={mode === 'claim' ? 'Save my account' : 'Sign in'} onPress={submit} busy={busy} disabled={!ready} />
        {mode === 'claim' ? (
          <T small dim>
            By saving an account you agree to the <SiteLink to="/terms">Terms</SiteLink> and the <SiteLink to="/privacy">Privacy policy</SiteLink>.
          </T>
        ) : null}
      </Card>
    </Screen>
  );
}
