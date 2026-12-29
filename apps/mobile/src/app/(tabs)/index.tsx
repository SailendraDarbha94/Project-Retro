import { APP_NAME } from '@engine/name';
import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { api, timeAgo, type Game, type NewsItem } from '@/lib/api';
import { feel } from '@/lib/feel';
import { useLoad } from '@/lib/hooks';
import { createPartyRoom, createRoom, joinRoom } from '@/lib/play';
import { useInbox, useSession } from '@/lib/session';
import { C } from '@/lib/theme';
import { Btn, Card, Field, GameIcon, Loading, Note, Screen, Section, T, Tag } from '@/ui/kit';
import { InviteRows, ProfileButton } from '@/ui/parts';

const KIND_COLOR: Record<string, string> = { announcement: C.gold, promo: C.teal };

export default function Home() {
  const { user } = useSession();
  const inbox = useInbox();
  const key = user ? user.id : null;
  const games = useLoad(() => api<{ games: Game[] }>('/games'), key);
  const news = useLoad(() => api<{ news: NewsItem[] }>('/news?limit=12'), key);
  const [code, setCode] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const join = async () => {
    setJoining(true);
    const err = await joinRoom(code);
    setJoining(false);
    setJoinError(err);
    if (!err) setCode('');
  };
  const refresh = () => {
    void inbox.refresh();
    void news.reload();
    return games.pull();
  };
  const mine = games.data?.games.filter((g) => g.bookmarked) ?? [];

  return (
    <Screen
      title={APP_NAME}
      brand
      refreshing={games.refreshing}
      onRefresh={refresh}
      right={<ProfileButton />}>
      <Card accent={C.gold}>
        <T bold>Got a code from a friend?</T>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
          <View style={{ flex: 1 }}>
            <Field
              accessibilityLabel="Room code"
              value={code}
              onChangeText={(t) => {
                setCode(t.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4));
                setJoinError(null);
              }}
              placeholder="KXRT"
              autoCapitalize="characters"
              maxLength={4}
              returnKeyType="go"
              onSubmitEditing={join}
              style={{ fontSize: 24, letterSpacing: 10, textAlign: 'center', minHeight: 54 }}
            />
          </View>
          <Btn label="Join" onPress={join} busy={joining} disabled={code.length !== 4} style={{ minHeight: 54, minWidth: 96 }} />
        </View>
        {joinError ? <Note tone="error">{joinError}</Note> : null}
        <View style={{ height: 2, backgroundColor: C.line, marginVertical: 4 }} />
        <Btn label="Create a room" tone="teal" onPress={() => createRoom()} />
        <T small dim>You get a four-letter code to share. Up to four friends can join from anywhere.</T>
      </Card>

      <Card accent={C.teal}>
        <T bold>Party night</T>
        <T small dim>Several games in a row with the same friends. The points from each game add up to one winner at the end.</T>
        <Btn label="Start a party night" onPress={createPartyRoom} hint="Opens a room with a list of games and shows a code to share" />
      </Card>

      {inbox.invites.length > 0 ? (
        <Section title="Game invites">
          <InviteRows invites={inbox.invites} />
        </Section>
      ) : null}

      <Section title="Your games">
        {!games.data ? (
          games.error ? <Note tone="error">{games.error}</Note> : <Loading />
        ) : mine.length === 0 ? (
          <>
            <Note>Star a game in the Gallery and it is pinned here for a quick start.</Note>
            <Btn label="Browse the games" tone="ghost" onPress={() => router.navigate('/gallery')} />
          </>
        ) : (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
            {mine.map((g) => (
              <Pressable key={g.id} accessibilityRole="button" accessibilityLabel={g.name} onPressIn={() => feel('tap')} onPress={() => router.push({ pathname: '/game/[id]', params: { id: g.id } })} style={{ width: 104, gap: 6 }}>
                <GameIcon url={g.iconUrl} size={104} />
                <T small bold lines={2}>{g.name}</T>
              </Pressable>
            ))}
          </ScrollView>
        )}
      </Section>

      <Section title="News">
        {!news.data ? (
          news.error ? <Note tone="error">{news.error}</Note> : <Loading />
        ) : news.data.news.length === 0 ? (
          <Note>Nothing new yet.</Note>
        ) : (
          news.data.news.map((n) => (
            <Card key={n.id} accent={n.pinned ? C.gold : undefined}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Tag label={n.kind} color={KIND_COLOR[n.kind] ?? C.dim} />
                <T small dim>{timeAgo(n.createdAt)}</T>
              </View>
              <T bold>{n.title}</T>
              {n.body ? <T small dim>{n.body}</T> : null}
              {/^https?:\/\//i.test(n.link) ? <Btn label="Read more" small tone="ghost" onPress={() => void WebBrowser.openBrowserAsync(n.link)} style={{ alignSelf: 'flex-start' }} /> : null}
            </Card>
          ))
        )}
      </Section>
    </Screen>
  );
}
