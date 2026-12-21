import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { api, img, type Game, type Invite, type LevelCard } from '@/lib/api';
import { feel } from '@/lib/feel';
import { createRoom, joinRoom } from '@/lib/play';
import { useInbox, useSession } from '@/lib/session';
import { C, useLook } from '@/lib/theme';
import { Avatar, Btn, Card, GameIcon, IconBtn, Note, T, row } from './kit';
import { Icon } from './pixel';
import { useSafety } from './safety';

export function players(g: Pick<Game, 'minPlayers' | 'maxPlayers' | 'coop'>): string {
  const n = g.minPlayers === g.maxPlayers ? `${g.maxPlayers}` : `${g.minPlayers}-${g.maxPlayers}`;
  return `${n} players, ${g.coop ? 'co-op' : 'versus'}`;
}

/** The player's own picture, at the top right of every tab. Opens their profile. */
export function ProfileButton() {
  const { user } = useSession();
  if (!user) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Your profile" onPressIn={() => feel('tap')} onPress={() => router.navigate('/profile')} hitSlop={10} style={({ pressed }) => pressed && { opacity: 0.6 }}>
      <Avatar user={user} size={34} />
    </Pressable>
  );
}

/** Game invites from friends, with join and dismiss. Shown on Home and Social. */
export function InviteRows({ invites }: { invites: Invite[] }) {
  const inbox = useInbox();
  const [error, setError] = useState<string | null>(null);
  const join = async (i: Invite) => {
    const err = await joinRoom(i.code);
    setError(err);
    if (err) void inbox.refresh();
  };
  const dismiss = (i: Invite) => api(`/invites/${i.id}`, { method: 'DELETE' }).finally(inbox.refresh);
  return (
    <View style={{ gap: 10 }}>
      {invites.map((i) => (
        <Card key={i.id} accent={C.teal}>
          <View style={row.row}>
            <Avatar user={i.from} />
            <View style={row.grow}>
              <T bold lines={1}>{i.from.displayName} invited you</T>
              <T small dim lines={1}>{i.room.gameName}, room {i.code}, {i.room.players} in</T>
            </View>
          </View>
          <View style={row.row}>
            <Btn label="Join" tone="teal" small onPress={() => join(i)} style={{ flex: 1 }} />
            <Btn label="Not now" tone="ghost" small onPress={() => dismiss(i)} />
          </View>
        </Card>
      ))}
      {error ? <Note tone="error">{error}</Note> : null}
    </View>
  );
}

export function GameRow({ game, onStar }: { game: Game; onStar?: () => void }) {
  // The row and the star are side by side, not nested, so each is its own button for screen readers.
  return (
    <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 0 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${game.name}. ${game.tagline}`}
        onPress={() => router.push({ pathname: '/game/[id]', params: { id: game.id } })}
        style={({ pressed }) => [{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }, pressed && { backgroundColor: C.bg3 }]}>
        <GameIcon url={game.iconUrl} size={60} />
        <View style={[row.grow, { gap: 2 }]}>
          <T bold lines={1}>{game.name}</T>
          <T small color={C.teal} lines={1}>{game.genre}, {players(game)}</T>
          <T small dim lines={2}>{game.tagline}</T>
          {game.best > 0 ? <T small color={C.gold}>Your best {game.best}</T> : null}
        </View>
      </Pressable>
      {onStar ? (
        <Pressable accessibilityRole="button" accessibilityLabel={game.bookmarked ? `Remove ${game.name} from your games` : `Add ${game.name} to your games`} accessibilityState={{ selected: game.bookmarked }} onPressIn={() => feel('tap')} onPress={onStar} hitSlop={8} style={{ padding: 14 }}>
          <Icon name="star" px={3} color={game.bookmarked ? C.gold : C.line} />
        </Pressable>
      ) : null}
    </Card>
  );
}

/** `onHide` runs after the player blocks the level's creator, so the list can drop their levels. */
export function LevelRow({ level, showGame, onHide }: { level: LevelCard; showGame?: boolean; onHide?: () => void }) {
  const { user } = useSession();
  const safety = useSafety();
  const [likes, setLikes] = useState(level.likes);
  const [liked, setLiked] = useState(false);
  const look = useLook();
  const like = async () => {
    try {
      const r = await api<{ liked: boolean }>(`/levels/${level.id}/like`, { body: {} });
      setLiked(r.liked);
      setLikes((n) => Math.max(0, n + (r.liked ? 1 : -1)));
    } catch {
      // Liking is a nicety; a failure here is not worth interrupting the player.
    }
  };
  return (
    <Card style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
      <Image source={{ uri: img(level.thumbUrl) }} style={{ width: 84, height: 72, borderWidth: look.smooth ? 0 : 2, borderRadius: look.r(10), borderColor: '#000', backgroundColor: C.deep }} contentFit="cover" contentPosition="top left" accessibilityIgnoresInvertColors />
      <View style={[row.grow, { gap: 2 }]}>
        <T bold lines={1}>{level.name}</T>
        <T small dim lines={1}>by {level.creator}{showGame ? `, ${level.gameName}` : ''}</T>
        <T small dim>{level.plays} plays{level.featured ? ', featured' : ''}</T>
        <View style={[row.row, { marginTop: 4 }]}>
          <Btn label="Play" small tone="teal" onPress={() => createRoom(level.game, level.id)} hint="Opens a room on this level" />
          <Pressable accessibilityRole="button" accessibilityLabel={`${liked ? 'Unlike' : 'Like'} ${level.name}, ${likes} likes`} onPressIn={() => feel('tap')} onPress={like} hitSlop={10} style={[row.row, { gap: 6, padding: 6 }]}>
            <Icon name="heart" px={2} color={liked ? C.coral : C.dim} />
            <T small dim>{likes}</T>
          </Pressable>
          <View style={{ flex: 1 }} />
          {level.creatorId !== user?.id ? <IconBtn icon="more" label={`Report ${level.name} or block its creator`} onPress={() => safety({ kind: 'level', level }, onHide)} /> : null}
        </View>
      </View>
    </Card>
  );
}
