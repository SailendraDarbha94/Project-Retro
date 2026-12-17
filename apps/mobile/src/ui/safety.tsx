import { createContext, useContext, useState, type ReactNode } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { api, avatarOf, errText, type LevelCard, type Person } from '@/lib/api';
import { feel } from '@/lib/feel';
import { useInbox } from '@/lib/session';
import { C, useLook } from '@/lib/theme';
import { Avatar, Btn, Field, Label, Note, Sheet, T, Toggle, row } from './kit';

/** Who or what the sheet is about. In a room only a player's id and name are known. */
export type Subject =
  | { kind: 'person'; id: string; name: string; username?: string; accent?: string }
  | { kind: 'level'; level: LevelCard };

export const aboutPerson = (p: Person): Subject => ({ kind: 'person', id: p.id, name: p.displayName, username: p.username, accent: p.accent });

const REASONS = {
  person: ['Abusive voice chat', 'Bullying or threats', 'Offensive name or picture', 'Cheating', 'Something else'],
  level: ['Offensive content', 'Copied from someone', 'Broken or unfair', 'Something else'],
};

type Open = (subject: Subject, onChange?: () => void) => void;
const Ctx = createContext<Open>(() => undefined);
/** Opens the sheet for blocking or reporting. `onChange` runs after a block, so the list behind it can refresh. */
export const useSafety = (): Open => useContext(Ctx);

export function SafetyProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<{ subject: Subject; onChange?: () => void } | null>(null);
  const close = () => setShown(null);
  return (
    <Ctx.Provider value={(subject, onChange) => setShown({ subject, onChange })}>
      {children}
      <Sheet open={!!shown} title={shown?.subject.kind === 'level' ? 'Level' : 'Player'} onClose={close}>
        {shown ? <SafetyBody subject={shown.subject} onChange={shown.onChange} onDone={close} /> : null}
      </Sheet>
    </Ctx.Provider>
  );
}

/** What can be done about a player or a level. Also used inside the room's own sheet. */
export function SafetyBody({ subject, onChange, onDone }: { subject: Subject; onChange?: () => void; onDone: () => void }) {
  // A level's sheet leads on to its creator.
  const [creator, setCreator] = useState<Subject | null>(null);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const about = creator ?? subject;

  if (reporting) {
    return (
      <ReportForm
        about={about}
        onCancel={() => setReporting(false)}
        onSent={(blocked) => {
          setReporting(false);
          setNote('Report sent. Thank you for telling us.');
          if (blocked) onChange?.();
        }}
      />
    );
  }
  const report = () => {
    setNote(null);
    setReporting(true);
  };
  return (
    <>
      {about.kind === 'person' ? (
        <PersonActions person={about} onReport={report} onChange={onChange} onDone={onDone} />
      ) : (
        <>
          <View>
            <T bold>{about.level.name}</T>
            <T small dim>by {about.level.creator}, {about.level.gameName}</T>
          </View>
          <Btn label="Report this level" tone="ghost" onPress={report} />
          <Btn label={`Block or report ${about.level.creator}`} tone="ghost" onPress={() => { setNote(null); setCreator({ kind: 'person', id: about.level.creatorId, name: about.level.creator, username: about.level.creatorUsername }); }} />
        </>
      )}
      {note ? <Note tone="ok">{note}</Note> : null}
    </>
  );
}

const setBlocked = (id: string, on: boolean) => (on ? api('/blocks', { body: { userId: id } }) : api(`/blocks/${id}`, { method: 'DELETE' }));

function PersonActions({ person, onReport, onChange, onDone }: { person: Extract<Subject, { kind: 'person' }>; onReport: () => void; onChange?: () => void; onDone: () => void }) {
  const inbox = useInbox();
  const isFriend = inbox.friends.some((f) => f.id === person.id);
  const blocked = inbox.blocked.includes(person.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (fn: () => Promise<unknown>, then?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await inbox.refresh();
      onChange?.();
      then?.();
    } catch (e) {
      setError(errText(e));
    }
    setBusy(false);
  };
  const unfriend = () =>
    Alert.alert(`Remove ${person.name}?`, 'They will no longer be on your friends list.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => void act(() => api(`/friends/${person.id}`, { method: 'DELETE' }), onDone) },
    ]);

  return (
    <>
      <View style={row.row}>
        <Avatar user={{ avatarUrl: avatarOf(person.id), accent: person.accent ?? C.line }} size={48} />
        <View style={row.grow}>
          <T bold lines={1}>{person.name}</T>
          {person.username ? <T small dim lines={1}>@{person.username}</T> : null}
        </View>
      </View>
      {isFriend ? <Btn label="Remove friend" tone="ghost" onPress={unfriend} /> : null}
      <Btn label="Report" tone="ghost" onPress={onReport} />
      {blocked ? (
        <>
          <Note>You have blocked {person.name}. You do not hear each other, and they cannot find you, invite you or join rooms you host.</Note>
          <Btn label="Unblock" tone="ghost" busy={busy} onPress={() => act(() => setBlocked(person.id, false))} />
        </>
      ) : (
        <>
          <Btn label="Block" tone="danger" busy={busy} disabled={!inbox.loaded} onPress={() => act(() => setBlocked(person.id, true))} />
          <T small dim>Blocking stops you hearing each other and hides their levels and scores from you. They cannot find you, invite you or join rooms you host.{isFriend ? ' It also ends your friendship.' : ''} They are not told.</T>
        </>
      )}
      {error ? <Note tone="error">{error}</Note> : null}
    </>
  );
}

function ReportForm({ about, onCancel, onSent }: { about: Subject; onCancel: () => void; onSent: (blocked: boolean) => void }) {
  const inbox = useInbox();
  const look = useLook();
  const person = about.kind === 'person' ? about : null;
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [alsoBlock, setAlsoBlock] = useState(() => !!person && !inbox.friends.some((f) => f.id === person.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const path = about.kind === 'person' ? `/users/${about.id}/report` : `/levels/${about.level.id}/report`;
      await api(path, { body: { reason: details.trim() ? `${reason}: ${details.trim()}` : reason } });
      const block = !!person && alsoBlock;
      if (block) {
        await setBlocked(person.id, true);
        await inbox.refresh();
      }
      onSent(block);
    } catch (e) {
      setError(errText(e));
      setBusy(false);
    }
  };

  return (
    <>
      <Label>{`Why are you reporting ${about.kind === 'person' ? about.name : `"${about.level.name}"`}?`}</Label>
      <View style={{ gap: 8 }} accessibilityRole="radiogroup">
        {REASONS[about.kind].map((r) => (
          <Pressable
            key={r}
            accessibilityRole="radio"
            accessibilityLabel={r}
            accessibilityState={{ checked: reason === r }}
            onPress={() => {
              feel('tap');
              setReason(r);
            }}
            style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderWidth: look.bw, borderRadius: look.r(12), borderColor: reason === r ? C.gold : C.line, backgroundColor: reason === r ? C.bg3 : C.bg2 }}>
            <T bold color={reason === r ? C.gold : C.ink}>{r}</T>
          </Pressable>
        ))}
      </View>
      <Field label="What happened? (optional)" value={details} onChangeText={setDetails} maxLength={240} multiline style={{ minHeight: 72, paddingTop: 10, textAlignVertical: 'top' }} autoCapitalize="sentences" />
      {reason === 'Abusive voice chat' ? <T small dim>Voices are never recorded, so please say what you heard.</T> : null}
      {person ? <Toggle label="Block them too" value={alsoBlock} onChange={setAlsoBlock} /> : null}
      {error ? <Note tone="error">{error}</Note> : null}
      <Btn label="Send report" onPress={send} busy={busy} disabled={!reason} />
      <Btn label="Back" tone="ghost" onPress={onCancel} disabled={busy} />
    </>
  );
}
