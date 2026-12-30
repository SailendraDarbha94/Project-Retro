import { APP_NAME } from '@engine/name';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { errText } from '@/lib/api';
import { JUNK_HINT, useEmailOn } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Btn, Card, Field, Loading, Note, Screen, T, type FieldInput } from '@/ui/kit';

/**
 * The email address a reset link goes to when the password is forgotten. Adding, changing or removing it
 * asks for the password again: whoever sets this address can get into the account, so a phone left
 * unlocked must not be enough. The address is confirmed by a link in an email, which opens in a browser.
 */
export default function RecoveryEmail() {
  const { user, setEmail, sendConfirmation, refresh } = useSession();
  const emailOn = useEmailOn();
  // What is being typed, or null while the field simply shows the saved address.
  const [draft, setDraft] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'save' | 'remove' | 'again' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const passwordField = useRef<FieldInput>(null);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

  // The link in the email is followed outside the app. Coming back here, ask whether the address is confirmed now.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  if (!user) return null; // The gate covers the app until there is a profile again.

  if (user.isGuest) {
    return (
      <Screen title="Recovery email" onBack={back}>
        <Card>
          <T>A guest profile has no password to reset. Save your account first, and you can give an email address in the same step.</T>
          <Btn label="Save my account" onPress={() => router.replace({ pathname: '/account', params: { mode: 'claim' } })} />
        </Card>
      </Screen>
    );
  }

  const email = draft ?? user.email;
  const typed = email.trim();
  const act = async (what: 'save' | 'remove' | 'again', fn: () => Promise<string>) => {
    setBusy(what);
    setError(null);
    setDone(null);
    try {
      setDone(await fn());
    } catch (e) {
      setError(errText(e));
    }
    setBusy(null);
  };
  const save = (next: string) =>
    act(next ? 'save' : 'remove', async () => {
      const now = await setEmail(next, password);
      setDraft(null);
      setPassword('');
      if (!now.email) return 'The address was removed.';
      return now.emailConfirmed ? 'Nothing changed: that address is already confirmed.' : `We sent an email to ${now.email}. Open the link in it to confirm the address. The link works for 24 hours. ${JUNK_HINT}`;
    });
  const again = () =>
    act('again', async () => {
      await sendConfirmation();
      return `We sent the email to ${user.email} again.`;
    });
  const unchanged = typed.toLowerCase() === user.email && user.emailConfirmed;

  return (
    <Screen title="Recovery email" onBack={back}>
      <Card>
        <T>If you forget your password, we send a link to this address, and the link lets you choose a new one. Only you see the address, and it is used for nothing else.</T>
        {!user.email ? (
          <Note>This account has no email address, so a forgotten password cannot be reset.</Note>
        ) : user.emailConfirmed ? (
          <Note tone="ok">{user.email} is confirmed.</Note>
        ) : (
          <>
            <Note>{user.email} is waiting to be confirmed. Open the link in the email we sent to it. Until then no reset link is sent there. {JUNK_HINT}</Note>
            {emailOn ? <Btn label="Send the email again" tone="ghost" onPress={again} busy={busy === 'again'} disabled={busy !== null} /> : null}
          </>
        )}
      </Card>
      {emailOn === undefined ? <Loading /> : (
        <Card>
          {emailOn ? (
            <Field
              label="Email address"
              value={email}
              onChangeText={setDraft}
              autoCapitalize="none"
              autoComplete="email"
              textContentType="emailAddress"
              keyboardType="email-address"
              maxLength={254}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordField.current?.focus()}
            />
          ) : (
            <T>This copy of {APP_NAME} cannot send email, so an address cannot be added{user.email ? ' or changed. It can be removed.' : '.'}</T>
          )}
          {emailOn || user.email ? (
            <>
              <Field
                ref={passwordField}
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
              {error ? <Note tone="error">{error}</Note> : null}
              {done ? <Note tone="ok">{done}</Note> : null}
              {emailOn ? <Btn label={user.email ? 'Change address' : 'Add address'} onPress={() => save(typed)} busy={busy === 'save'} disabled={busy !== null || !password || !typed || unchanged} /> : null}
              {user.email ? <Btn label="Remove address" tone="ghost" onPress={() => save('')} busy={busy === 'remove'} disabled={busy !== null || !password} /> : null}
            </>
          ) : null}
        </Card>
      )}
    </Screen>
  );
}
