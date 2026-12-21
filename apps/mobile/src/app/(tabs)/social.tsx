import { useState } from 'react';
import { View } from 'react-native';

import { api, avatarOf, errText, timeAgo, type Friend, type Game, type LeaderEntry, type Person } from '@/lib/api';
import { useLoad } from '@/lib/hooks';
import { useMet, type Met } from '@/lib/met';
import { joinRoom } from '@/lib/play';
import { useInbox, useSession } from '@/lib/session';
import { C, useLook } from '@/lib/theme';
import { Avatar, Btn, Card, Chips, Field, IconBtn, Line, Loading, Note, Screen, Section, Segmented, T, row } from '@/ui/kit';
import { InviteRows, ProfileButton } from '@/ui/parts';
import { aboutPerson, useSafety } from '@/ui/safety';

type Tab = 'friends' | 'leaderboard';

function status(f: Friend): { text: string; color: string } {
  if (f.room) return { text: f.room.phase === 'play' ? `Playing ${f.room.gameName}` : `In a ${f.room.gameName} lobby`, color: C.teal };
  return f.online ? { text: 'Online', color: C.green } : { text: 'Offline', color: C.dim };
}

/** The three dots beside someone: remove, report or block. */
function More({ person, onChange }: { person: Person; onChange?: () => void }) {
  const safety = useSafety();
  return <IconBtn icon="more" label={`More about ${person.displayName}`} onPress={() => safety(aboutPerson(person), onChange)} />;
}

function Friends() {
  const { user } = useSession();
  const look = useLook();
  const inbox = useInbox();
  const safety = useSafety();
  const met = useMet(user?.id);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) setMessage({ text: ok, tone: 'ok' });
    } catch (e) {
      setMessage({ text: errText(e), tone: 'error' });
    }
    await inbox.refresh();
  };

  const search = async () => {
    const q = query.trim().replace(/^@/, '');
    if (q.length < 2) return;
    setBusy(true);
    setMessage(null);
    try {
      setFound((await api<{ users: Person[] }>(`/users/search?q=${encodeURIComponent(q)}`)).users);
    } catch (e) {
      setMessage({ text: errText(e), tone: 'error' });
    }
    setBusy(false);
  };

  const add = (p: Person) =>
    act(async () => {
      const r = await api<{ status: string }>('/friends/request', { body: { username: p.username } });
      setFound(null);
      setQuery('');
      setMessage({ text: r.status === 'accepted' ? `You and ${p.displayName} are now friends.` : `Request sent to ${p.displayName}.`, tone: 'ok' });
    });

  const addMet = (m: Met) =>
    act(async () => {
      const r = await api<{ status: string }>('/friends/request', { body: { userId: m.id } });
      setMessage({ text: r.status === 'accepted' ? `You and ${m.name} are now friends.` : `Request sent to ${m.name}.`, tone: 'ok' });
    });

  const join = async (f: Friend) => {
    const err = f.room ? await joinRoom(f.room.code) : null;
    if (err) setMessage({ text: err, tone: 'error' });
  };

  const known = new Set([...inbox.friends, ...inbox.outgoing].map((f) => f.id));
  const skip = new Set([...inbox.friends.map((f) => f.id), ...inbox.blocked]);
  const lately = met.filter((m) => !skip.has(m.id));

  return (
    <>
      <Card>
        <T bold>Add a friend</T>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field accessibilityLabel="Friend's username" value={query} onChangeText={setQuery} placeholder="Their username" autoCapitalize="none" returnKeyType="search" onSubmitEditing={search} maxLength={20} />
          </View>
          <Btn label="Find" tone="teal" onPress={search} busy={busy} disabled={query.trim().length < 2} />
        </View>
        {found?.length === 0 ? <T small dim>No player found with that name.</T> : null}
        {found?.map((p) => (
          <View key={p.id} style={row.row}>
            <Avatar user={p} size={34} />
            <View style={row.grow}>
              <T bold lines={1}>{p.displayName}</T>
              <T small dim lines={1}>@{p.username}</T>
            </View>
            {known.has(p.id) ? <T small dim>Added</T> : <Btn label="Add" small onPress={() => add(p)} />}
            <More person={p} onChange={() => setFound(null)} />
          </View>
        ))}
        {message ? <Note tone={message.tone}>{message.text}</Note> : null}
        {user ? <T small dim>Friends can find you as @{user.username}</T> : null}
      </Card>

      {inbox.invites.length > 0 ? (
        <Section title="Game invites">
          <InviteRows invites={inbox.invites} />
        </Section>
      ) : null}

      {inbox.incoming.length > 0 ? (
        <Section title="Friend requests">
          {inbox.incoming.map((f) => (
            <Card key={f.id} accent={C.gold}>
              <View style={row.row}>
                <Avatar user={f} />
                <View style={row.grow}>
                  <T bold lines={1}>{f.displayName}</T>
                  <T small dim lines={1}>@{f.username} wants to be friends</T>
                </View>
                <More person={f} />
              </View>
              <View style={row.row}>
                <Btn label="Accept" small onPress={() => act(() => api('/friends/accept', { body: { userId: f.id } }))} style={{ flex: 1 }} />
                <Btn label="Decline" small tone="ghost" onPress={() => act(() => api(`/friends/${f.id}`, { method: 'DELETE' }))} />
              </View>
            </Card>
          ))}
        </Section>
      ) : null}

      <Section title="Friends">
        {!inbox.loaded ? (
          <Loading />
        ) : inbox.friends.length === 0 ? (
          <Note>No friends yet. Find someone by their username above, or share a room code: the people you play with show up here afterwards.</Note>
        ) : (
          inbox.friends.map((f) => {
            const st = status(f);
            return (
              <Card key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Avatar user={f} />
                <View style={row.grow}>
                  <T bold lines={1}>{f.displayName}</T>
                  <View style={[row.row, { gap: 6 }]}>
                    <View style={{ width: 8, height: 8, borderRadius: look.r(4), backgroundColor: st.color }} />
                    <T small color={st.color} lines={1}>{st.text}</T>
                  </View>
                </View>
                {f.room && f.room.players < 4 ? <Btn label="Join" small tone="teal" onPress={() => join(f)} /> : null}
                <More person={f} />
              </Card>
            );
          })
        )}
        {inbox.friends.length > 0 ? <T small dim>Invite friends from inside a room.</T> : null}
      </Section>

      {lately.length > 0 ? (
        <Section title="Played with lately">
          {lately.map((m) => (
            <Card key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Avatar user={{ avatarUrl: avatarOf(m.id), accent: C.line }} size={34} />
              <View style={row.grow}>
                <T bold lines={1}>{m.name}</T>
                <T small dim lines={1}>{timeAgo(m.at)}</T>
              </View>
              {known.has(m.id) ? <T small dim>Added</T> : <Btn label="Add" small onPress={() => addMet(m)} />}
              <IconBtn icon="more" label={`More about ${m.name}`} onPress={() => safety({ kind: 'person', id: m.id, name: m.name })} />
            </Card>
          ))}
        </Section>
      ) : null}

      {inbox.outgoing.length > 0 ? (
        <Section title="Waiting for a reply">
          {inbox.outgoing.map((f) => (
            <Card key={f.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Avatar user={f} size={34} />
              <View style={row.grow}>
                <T bold lines={1}>{f.displayName}</T>
                <T small dim lines={1}>@{f.username}</T>
              </View>
              <Btn label="Cancel" small tone="ghost" onPress={() => act(() => api(`/friends/${f.id}`, { method: 'DELETE' }))} />
            </Card>
          ))}
        </Section>
      ) : null}
    </>
  );
}

function Leaderboard() {
  const { user } = useSession();
  const key = user ? user.id : null;
  const [scope, setScope] = useState<'all' | 'friends'>('all');
  const [game, setGame] = useState('all');
  const games = useLoad(() => api<{ games: Game[] }>('/games'), key);
  const board = useLoad(() => api<{ entries: LeaderEntry[] }>(`/leaderboard?game=${game}${scope === 'friends' ? '&scope=friends' : ''}`), key ? `${key}:${game}:${scope}` : null);
  return (
    <>
      <Segmented value={scope} onChange={setScope} options={[['all', 'Everyone'], ['friends', 'Friends']]} />
      <Chips value={game} onChange={setGame} options={[['all', 'Overall'], ...(games.data?.games ?? []).map((g): [string, string] => [g.id, g.name])]} />
      {!board.data ? (
        board.error ? <Note tone="error">{board.error}</Note> : <Loading />
      ) : board.data.entries.length === 0 ? (
        <Note>{scope === 'friends' ? 'Neither you nor your friends have a score here yet.' : 'No scores here yet. Be the first.'}</Note>
      ) : (
        <View style={{ gap: 6 }}>
          {board.data.entries.map((e) => (
            <Line key={e.user.id} accent={e.me ? C.gold : undefined} lit={e.me}>
              <T bold color={e.rank <= 3 ? C.gold : C.dim} style={{ width: 30, textAlign: 'right' }}>{e.rank}</T>
              <Avatar user={e.user} size={30} />
              <View style={row.grow}>
                <T bold lines={1}>{e.user.displayName}{e.me ? ' (you)' : ''}</T>
                <T small dim>{e.plays} {e.plays === 1 ? 'match' : 'matches'}</T>
              </View>
              <T bold color={C.gold}>{e.score}</T>
              {e.me ? null : <More person={e.user} onChange={board.reload} />}
            </Line>
          ))}
        </View>
      )}
      {game === 'all' ? <T small dim>Overall rank adds up your best score in every game.</T> : null}
    </>
  );
}

export default function Social() {
  const inbox = useInbox();
  const [tab, setTab] = useState<Tab>('friends');
  const [refreshing, setRefreshing] = useState(false);
  const pull = async () => {
    setRefreshing(true);
    await inbox.refresh();
    setRefreshing(false);
  };
  return (
    <Screen title="Social" right={<ProfileButton />} refreshing={refreshing} onRefresh={tab === 'friends' ? pull : undefined}>
      <Segmented value={tab} onChange={setTab} options={[['friends', 'Friends'], ['leaderboard', 'Leaderboard']]} />
      {tab === 'friends' ? <Friends /> : <Leaderboard />}
    </Screen>
  );
}
