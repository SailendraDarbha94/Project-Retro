import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { api, errText, img, type Game, type Invite, type LevelCard } from '@/lib/api';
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

/** "1 play", "2 plays". */
const count = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;

/** `onHide` runs after the player blocks the level's creator, so the list can drop their levels. */
export function LevelRow({ level, showGame, onHide }: { level: LevelCard; showGame?: boolean; onHide?: () => void }) {
  const { user } = useSession();
  const safety = useSafety();
  const look = useLook();
  // The heart and the star follow the server's answer to a tap, and start over when the list is loaded again.
  const [now, setNow] = useState({ of: level, likes: level.likes, liked: level.liked, saved: level.saved });
  if (now.of !== level) setNow({ of: level, likes: level.likes, liked: level.liked, saved: level.saved });
  const [why, setWhy] = useState('');
  const mine = level.creatorId === user?.id;
  const like = async () => {
    try {
      const r = await api<{ liked: boolean; likes: number }>(`/levels/${level.id}/like`, { body: { on: !now.liked } });
      setNow((n) => ({ ...n, liked: r.liked, likes: r.likes }));
      setWhy('');
    } catch (e) {
      // A like has to wait until the player has played the level once. The server says so, and the row shows it.
      setWhy(errText(e));
    }
  };
  const save = async () => {
    // Flip it on screen first; put it back if the server says no.
    const want = !now.saved;
    setNow((n) => ({ ...n, saved: want }));
    try {
      await api(`/levels/${level.id}/save`, { body: { on: want } });
      setWhy('');
    } catch (e) {
      setNow((n) => ({ ...n, saved: !want }));
      setWhy(errText(e));
    }
  };
  const heart = (
    <>
      <Icon name="heart" px={2} color={now.liked ? C.coral : C.dim} />
      <T small dim>{now.likes}</T>
    </>
  );
  return (
    <Card style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
      <Image source={{ uri: img(level.thumbUrl) }} style={{ width: 84, height: 72, borderWidth: look.smooth ? 0 : 2, borderRadius: look.r(10), borderColor: '#000', backgroundColor: C.deep }} contentFit="cover" contentPosition="top left" accessibilityIgnoresInvertColors />
      <View style={[row.grow, { gap: 2 }]}>
        <View style={row.row}>
          <T bold lines={1} style={row.grow}>{level.name}</T>
          {/* The star sits at the top right, where a game's star is. The margins keep its larger touch area from pushing the lines apart. */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={now.saved ? `Take ${level.name} out of your saved levels` : `Save ${level.name}`}
            accessibilityState={{ selected: now.saved }}
            onPressIn={() => feel('tap')}
            onPress={save}
            hitSlop={8}
            style={{ padding: 8, margin: -8, marginLeft: 0 }}>
            <Icon name="star" px={2} color={now.saved ? C.gold : C.dim} />
          </Pressable>
        </View>
        <T small dim lines={1}>by {level.creator}{showGame ? `, ${level.gameName}` : ''}</T>
        <T small dim>{count(level.plays, 'play')}{level.featured ? ', featured' : ''}</T>
        <View style={[row.row, { marginTop: 4 }]}>
          <Btn label="Play" small tone="teal" onPress={() => createRoom(level.game, level.id)} hint="Opens a room on this level" />
          {mine ? (
            // Nobody can like their own level, so here the heart only shows the count.
            <View accessible accessibilityLabel={count(now.likes, 'like')} style={[row.row, { gap: 6, padding: 6 }]}>{heart}</View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${now.liked ? 'Unlike' : 'Like'} ${level.name}, ${count(now.likes, 'like')}`}
              accessibilityHint={now.liked || level.played ? undefined : 'You can like a level after playing it once'}
              accessibilityState={{ selected: now.liked }}
              onPressIn={() => feel('tap')}
              onPress={like}
              hitSlop={10}
              style={[row.row, { gap: 6, padding: 6 }]}>
              {heart}
            </Pressable>
          )}
          <View style={{ flex: 1 }} />
          {mine ? null : <IconBtn icon="more" label={`Report ${level.name} or block its creator`} onPress={() => safety({ kind: 'level', level }, onHide)} />}
        </View>
        {why ? <T small color={C.gold}>{why}</T> : null}
      </View>
    </Card>
  );
}
