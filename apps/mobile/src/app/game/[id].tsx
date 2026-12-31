import { hintFor } from '@engine/prefs';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { api, type Game, type LeaderEntry, type LevelCard } from '@/lib/api';
import { useCreatorsOpen, useLoad } from '@/lib/hooks';
import { createRoom, playSolo } from '@/lib/play';
import { useSession } from '@/lib/session';
import { useSettings } from '@/lib/settings';
import { C, useLook } from '@/lib/theme';
import { Avatar, Btn, Card, GameIcon, Line, Loading, Note, Screen, Section, T, Tag, row } from '@/ui/kit';
import { LevelRow, players } from '@/ui/parts';

export default function GameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useSession();
  const look = useLook();
  const { steer } = useSettings();
  const key = user ? `${user.id}:${id}` : null;
  const games = useLoad(() => api<{ games: Game[] }>('/games'), key);
  const levels = useLoad(() => api<{ levels: LevelCard[] }>(`/levels?game=${encodeURIComponent(id)}&limit=8`), key);
  const board = useLoad(() => api<{ entries: LeaderEntry[] }>(`/leaderboard?game=${encodeURIComponent(id)}&limit=5`), key);
  const game = games.data?.games.find((g) => g.id === id);
  // Community levels are listed while people can make them on the website, and afterwards for as long as this game has one.
  const creators = useCreatorsOpen();
  const back = () => router.back();

  if (!game) {
    return (
      <Screen title="Game" onBack={back}>
        {games.error ? <Note tone="error">{games.error}</Note> : games.data ? <Note>That game is not available.</Note> : <Loading />}
      </Screen>
    );
  }

  const star = async () => {
    try {
      if (game.bookmarked) await api(`/bookmarks/${game.id}`, { method: 'DELETE' });
      else await api('/bookmarks', { body: { game: game.id } });
    } finally {
      void games.reload();
    }
  };

  return (
    <Screen title={game.name} onBack={back}>
      <View style={[row.row, { alignItems: 'flex-start', gap: 14 }]}>
        <GameIcon url={game.iconUrl} size={96} />
        <View style={[row.grow, { gap: 6 }]}>
          <T>{game.tagline}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Tag label={game.genre} color={C.teal} />
            <Tag label={players(game)} />
          </View>
          {game.best > 0 ? <T small color={C.gold}>Your best {game.best}</T> : null}
        </View>
      </View>

      <View style={{ gap: 10 }}>
        <Btn label="Create a room" onPress={() => createRoom(game.id)} hint="Opens a room on this game and shows a code to share" />
        <Btn label={game.bookmarked ? 'Remove from my games' : 'Add to my games'} tone="ghost" onPress={star} />
      </View>

      <Section title="How to play">
        <Card>
          {game.howTo.map((line) => (
            <View key={line} style={[row.row, { alignItems: 'flex-start' }]}>
              <View style={{ width: 6, height: 6, borderRadius: look.r(3), backgroundColor: C.gold, marginTop: 7 }} />
              <T style={row.grow}>{hintFor(line, steer)}</T>
            </View>
          ))}
        </Card>
      </Section>

      <Section title="Practise alone">
        <T small dim>Try a level on your own before the party starts. {game.coop ? '' : 'Computer players fill the other seats.'}</T>
        {game.levels.map((name, i) => (
          <Line key={name + i}>
            <T bold color={C.dim} style={{ width: 22 }}>{i + 1}</T>
            <T bold lines={1} style={row.grow}>{name}</T>
            <Btn label="Play" small tone="teal" onPress={() => playSolo(game.id, i)} />
          </Line>
        ))}
      </Section>

      {creators || game.communityLevels > 0 || levels.data?.levels.length ? (
        <Section title="Community levels">
          {!levels.data ? (
            levels.error ? <Note tone="error">{levels.error}</Note> : <Loading />
          ) : levels.data.levels.length === 0 ? (
            <Note>Nobody has published a level for this game yet.</Note>
          ) : (
            levels.data.levels.map((l) => <LevelRow key={l.id} level={l} onHide={levels.reload} />)
          )}
        </Section>
      ) : null}

      <Section title="Top scores">
        {!board.data ? (
          board.error ? <Note tone="error">{board.error}</Note> : <Loading />
        ) : board.data.entries.length === 0 ? (
          <Note>No scores yet. Be the first.</Note>
        ) : (
          board.data.entries.map((e) => (
            <Line key={e.user.id} accent={e.me ? C.gold : undefined}>
              <T bold color={C.dim} style={{ width: 22 }}>{e.rank}</T>
              <Avatar user={e.user} size={28} />
              <T bold lines={1} style={row.grow}>{e.user.displayName}</T>
              <T bold color={C.gold}>{e.score}</T>
            </Line>
          ))
        )}
      </Section>
    </Screen>
  );
}
