import { MIN_AGE } from '@engine/age';
import { APP_NAME } from '@engine/name';
import { useState } from 'react';
import { Text } from 'react-native';

import { errText } from '@/lib/api';
import { useSession } from '@/lib/session';
import { openSite, type SitePage } from '@/lib/site';
import { C } from '@/lib/theme';
import { Btn, Card, Note, Sheet, T } from './kit';

/** A link inside a sentence. It takes its lettering from the sentence around it, so it suits both looks. */
export function SiteLink({ to, children }: { to: SitePage; children: string }) {
  return (
    <Text accessibilityRole="link" accessibilityHint={`Opens the ${APP_NAME} website`} onPress={() => openSite(to)} style={{ color: C.gold, textDecorationLine: 'underline' }}>
      {children}
    </Text>
  );
}

/** What a guest was about to do when the app stopped to ask. */
export type TermsFor = 'name' | 'voice';

const WHY: Record<TermsFor, string> = {
  name: 'The people you play with see the name you choose. Before you pick one, please agree to the rules.',
  voice: 'Everyone in your room hears you when you talk. Before you do, please agree to the rules.',
};

/**
 * The one time a guest is asked to agree to the terms. The app opens as a guest without a question, so
 * this comes up later, the first time the guest wants to choose a name or talk in a room: the two ways a
 * guest can put something of their own in front of other players. Saving an account counts as agreeing,
 * so an account never sees it. Agreeing is also how a player confirms that they are old enough: the sheet
 * says the age, and nothing checks it. `onAgreed` carries on with what the player was doing.
 */
export function TermsSheet({ about, onClose, onAgreed }: { about: TermsFor | null; onClose: () => void; onAgreed?: () => void }) {
  return (
    <Sheet open={about !== null} title="One thing first" onClose={onClose}>
      {about ? <TermsBody about={about} onClose={onClose} onAgreed={onAgreed} /> : null}
    </Sheet>
  );
}

function TermsBody({ about, onClose, onAgreed }: { about: TermsFor; onClose: () => void; onAgreed?: () => void }) {
  const { agreeToTerms } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const agree = async () => {
    setBusy(true);
    setError(null);
    try {
      await agreeToTerms();
    } catch (e) {
      setError(errText(e));
      setBusy(false);
      return;
    }
    onClose();
    onAgreed?.();
  };

  return (
    <>
      <T>{WHY[about]}</T>
      <Card>
        <T small>{APP_NAME} is for adults. You must be {MIN_AGE} or older.</T>
        <T small>No insults, slurs, threats, sexual content or bullying, in a name or out loud.</T>
        <T small>Other players can block and report you. Moderators can reset a name or suspend a profile.</T>
      </Card>
      <T small dim>
        By tapping I agree you confirm that you are {MIN_AGE} or older and accept the <SiteLink to="/terms">Terms</SiteLink> and the <SiteLink to="/privacy">Privacy policy</SiteLink>. You can read both first.
      </T>
      {error ? <Note tone="error">{error}</Note> : null}
      <Btn label="I agree" onPress={agree} busy={busy} />
      <Btn label="Not now" tone="ghost" onPress={onClose} />
    </>
  );
}
