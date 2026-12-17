import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { api, errText, type Person } from '@/lib/api';
import { useLoad } from '@/lib/hooks';
import { useInbox, useSession } from '@/lib/session';
import { Avatar, Btn, Line, Loading, Note, Screen, T, row } from '@/ui/kit';

export default function Blocked() {
  const { user } = useSession();
  const inbox = useInbox();
  const list = useLoad(() => api<{ users: Person[] }>('/blocks'), user ? user.id : null);
  const [error, setError] = useState<string | null>(null);

  const unblock = async (p: Person) => {
    try {
      await api(`/blocks/${p.id}`, { method: 'DELETE' });
      setError(null);
    } catch (e) {
      setError(errText(e));
    }
    await Promise.all([list.reload(), inbox.refresh()]);
  };

  return (
    <Screen title="Blocked players" onBack={() => (router.canGoBack() ? router.back() : router.replace('/profile'))} refreshing={list.refreshing} onRefresh={list.pull}>
      {error ? <Note tone="error">{error}</Note> : null}
      {!list.data ? (
        list.error ? <Note tone="error">{list.error}</Note> : <Loading />
      ) : list.data.users.length === 0 ? (
        <Note>You have not blocked anyone. To block a player, tap the three dots beside them in a room, in Social or on a level they made.</Note>
      ) : (
        <View style={{ gap: 8 }}>
          {list.data.users.map((p) => (
            <Line key={p.id}>
              <Avatar user={p} size={34} />
              <View style={row.grow}>
                <T bold lines={1}>{p.displayName}</T>
                <T small dim lines={1}>@{p.username}</T>
              </View>
              <Btn label="Unblock" small tone="ghost" onPress={() => unblock(p)} />
            </Line>
          ))}
        </View>
      )}
    </Screen>
  );
}
