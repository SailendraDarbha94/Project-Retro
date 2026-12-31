import { MIN_AGE } from '@engine/age';
import { APP_NAME } from '@engine/name';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errText } from '@/lib/api';
import { useSession } from '@/lib/session';
import { openSite, type SitePage } from '@/lib/site';
import { C, useWide } from '@/lib/theme';
import { Btn, Card, Note, T } from './kit';
import { PixelText, Wordmark } from './pixel';

/** A link inside a sentence. It takes its lettering from the sentence around it, so it suits both looks. */
export function SiteLink({ to, children }: { to: SitePage; children: string }) {
  return (
    <Text accessibilityRole="link" accessibilityHint={`Opens the ${APP_NAME} website`} onPress={() => openSite(to)} style={{ color: C.gold, textDecorationLine: 'underline' }}>
      {children}
    </Text>
  );
}

/**
 * What the app shows the first time it opens, before anything else: who it is for, the rules in three
 * lines, and one button. The app needs no account, so without this someone could play as a guest and
 * never be told the age or shown the terms. Tapping the button is how a guest agrees to the terms and
 * confirms that they are old enough; nothing checks an age and none is asked for.
 *
 * The server records the answer on the guest's profile, so it is that profile which is asked, once. A
 * phone that goes back to a fresh guest (signing out, deleting the profile) is asked again, and someone
 * who signs in to an account is not: making the account was agreeing.
 *
 * It fills the screen it is put on. Held sideways it is two columns, so that the button needs no scrolling.
 */
export function AgeNotice() {
  const { agreeToTerms } = useSession();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const agree = async () => {
    setBusy(true);
    setError(null);
    try {
      // Once the server has it, the app's own screens take this one's place.
      await agreeToTerms();
    } catch (e) {
      setError(errText(e));
    }
    setBusy(false);
  };

  const who = (
    <>
      {/* A little more room under the name than between the lines that follow, so that the heading reads as the notice's own. */}
      <Wordmark px={3} color={C.gold} style={{ alignSelf: 'center', marginBottom: 10 }} />
      <PixelText text="Adults only" px={3} color={C.ink} style={{ alignSelf: 'center' }} />
      <T bold style={{ textAlign: 'center' }}>{APP_NAME} is for adults. You must be {MIN_AGE} or older.</T>
    </>
  );
  const rules = (
    <Card>
      <T small>No insults, slurs, threats, sexual content or bullying, in a name or out loud.</T>
      <T small>Other players can block and report you. Moderators can reset a name or suspend a profile.</T>
    </Card>
  );
  const asking = (
    <>
      <T small dim>
        By tapping I agree you confirm that you are {MIN_AGE} or older and accept the <SiteLink to="/terms">Terms</SiteLink> and the <SiteLink to="/privacy">Privacy policy</SiteLink>. You can read both first.
      </T>
      {error ? <Note tone="error">{error}</Note> : null}
      <Btn label="I agree" onPress={agree} busy={busy} />
    </>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingTop: insets.top + (wide ? 12 : 20), paddingBottom: insets.bottom + (wide ? 12 : 20), paddingLeft: insets.left + 28, paddingRight: insets.right + 28 }}>
      {wide ? (
        <View style={{ width: '100%', maxWidth: 720, flexDirection: 'row', alignItems: 'center', gap: 28 }}>
          <View style={{ flex: 1, gap: 16 }}>{who}</View>
          <View style={{ flex: 1, gap: 14 }}>
            {rules}
            {asking}
          </View>
        </View>
      ) : (
        <View style={{ width: '100%', maxWidth: 380, gap: 16 }}>
          {who}
          {rules}
          {asking}
        </View>
      )}
    </ScrollView>
  );
}
