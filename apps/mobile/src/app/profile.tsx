import { router, useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { WEB, api, errText, type Game } from '@/lib/api';
import { feel } from '@/lib/feel';
import { JUNK_HINT, useCreatorsOpen, useEmailOn, useLoad } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { ACCENTS, C, useLook } from '@/lib/theme';
import { Avatar, Btn, Card, Field, GameIcon, Label, Line, Loading, Note, Screen, Section, T, Tag, row } from '@/ui/kit';
import { TermsSheet } from '@/ui/terms';

export default function Profile() {
  const { user, update, signOut, refresh } = useSession();
  const look = useLook();
  const emailOn = useEmailOn();
  // The studio on the website is pointed to only where the server offers it.
  const creators = useCreatorsOpen();
  // An email address is confirmed in a browser, so what the server knows may be newer than what the app holds.
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  const games = useLoad(() => api<{ games: Game[] }>('/games'), user ? user.id : null);
  // What is being typed, or null while the field simply shows the saved name.
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const name = draft ?? user?.displayName ?? '';
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));
  if (!user) return <Screen title="Profile" onBack={back}><Loading /></Screen>;

  const save = async (patch: { displayName?: string; accent?: string }) => {
    setSaving(true);
    setError(null);
    try {
      await update(patch);
      if (patch.displayName) setDraft(null);
    } catch (e) {
      setError(errText(e));
    }
    setSaving(false);
  };
  // A guest has not been shown the terms yet. Other players see this name, so the terms come first.
  const saveName = () => (user.agreedToTerms ? void save({ displayName: name.trim() }) : setAsking(true));
  const leave = () =>
    Alert.alert('Sign out?', 'This phone goes back to a fresh guest profile. Your account stays safe and you can sign in again any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  const scored = games.data?.games.filter((g) => g.best > 0) ?? [];

  return (
    <Screen title="Profile" onBack={back} refreshing={games.refreshing} onRefresh={games.pull}>
      <Card accent={user.accent}>
        <View style={row.row}>
          <Avatar user={user} size={72} />
          <View style={[row.grow, { gap: 4 }]}>
            <T bold lines={1} style={{ fontSize: 18 }}>{user.displayName}</T>
            <T small dim lines={1}>@{user.username}</T>
            <View style={[row.row, { gap: 6 }]}>
              {user.isGuest ? <Tag label="Guest" /> : null}
              {user.isCreator ? <Tag label="Creator" color={C.teal} /> : null}
            </View>
          </View>
        </View>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field label="Name shown in rooms" value={name} onChangeText={setDraft} maxLength={24} autoCapitalize="words" returnKeyType="done" />
          </View>
          <Btn label="Save" onPress={saveName} busy={saving} disabled={!name.trim() || name.trim() === user.displayName} />
        </View>
        <Label>Your colour</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {ACCENTS.map((c) => (
            <Pressable key={c} accessibilityRole="button" accessibilityLabel={`Colour ${c}`} accessibilityState={{ selected: user.accent === c }} onPressIn={() => feel('tap')} onPress={() => save({ accent: c })} hitSlop={4}
              style={{ width: 36, height: 36, backgroundColor: c, borderWidth: 3, borderRadius: look.r(18), borderColor: user.accent === c ? C.ink : look.smooth ? c : '#000' }} />
          ))}
        </View>
        {error ? <Note tone="error">{error}</Note> : null}
      </Card>

      <Section title="Account">
        {user.isGuest ? (
          <Card>
            <T>You are playing as a guest. Pick a username and password to keep your friends and scores, and to sign in on another phone{creators ? ' or the creator website' : ''}.</T>
            <Btn label="Save my account" onPress={() => router.push({ pathname: '/account', params: { mode: 'claim' } })} />
            <Btn label="I already have an account" tone="ghost" onPress={() => router.push({ pathname: '/account', params: { mode: 'signin' } })} />
          </Card>
        ) : (
          <Card>
            <T>Signed in as @{user.username}.</T>
            <Btn label="Change password" tone="ghost" onPress={() => router.push('/change-password')} />
            {emailOn || user.email ? (
              <>
                <Btn label="Recovery email" tone="ghost" onPress={() => router.push('/recovery-email')} />
                {user.emailConfirmed ? null : (
                  <T small dim>
                    {user.email
                      ? `${user.email} is waiting to be confirmed. Open the link in the email we sent to it. ${JUNK_HINT}`
                      : 'No email address yet. Add one, or a forgotten password cannot be reset.'}
                  </T>
                )}
              </>
            ) : null}
            <Btn label="Sign out" tone="ghost" onPress={leave} />
          </Card>
        )}
        <Btn label="Blocked players" tone="ghost" onPress={() => router.push('/blocked')} />
        <Btn label={user.isGuest ? 'Delete this profile' : 'Delete my account'} tone="ghost" onPress={() => router.push('/delete-account')} />
      </Section>

      <Section title="Best scores">
        {!games.data ? (
          games.error ? <Note tone="error">{games.error}</Note> : <Loading />
        ) : scored.length === 0 ? (
          <Note>Finish a match and your best score for each game shows up here.</Note>
        ) : (
          scored.map((g) => (
            <Line key={g.id}>
              <GameIcon url={g.iconUrl} size={34} />
              <T bold lines={1} style={row.grow}>{g.name}</T>
              <T bold color={C.gold}>{g.best}</T>
            </Line>
          ))
        )}
      </Section>

      {creators ? (
        <Section title="Make your own">
          <Card>
            <T>Build levels, draw sprites and your own avatar, and set up a creator page on the website. Levels you publish there can be played here by everyone.</T>
            <Btn label="Open the creator studio" tone="teal" onPress={() => void WebBrowser.openBrowserAsync(`${WEB}/studio`)} />
          </Card>
        </Section>
      ) : null}
      <TermsSheet about={asking ? 'name' : null} onClose={() => setAsking(false)} onAgreed={() => void save({ displayName: name.trim() })} />
    </Screen>
  );
}
