import { useState } from 'react';

import { api, type Game, type LevelCard } from '@/lib/api';
import { useLoad } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Chips, Loading, Note, Screen, Segmented } from '@/ui/kit';
import { GameRow, LevelRow, ProfileButton } from '@/ui/parts';

type Tab = 'games' | 'levels';

export default function Gallery() {
  const { user } = useSession();
  const key = user ? user.id : null;
  const [tab, setTab] = useState<Tab>('games');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState<'top' | 'new'>('top');
  const games = useLoad(() => api<{ games: Game[] }>('/games'), key);
  const levels = useLoad(
    () => api<{ levels: LevelCard[] }>(`/levels?limit=40${filter === 'all' ? '' : `&game=${filter}`}${sort === 'new' ? '&sort=new' : ''}`),
    key && tab === 'levels' ? `${key}:${filter}:${sort}` : null,
  );

  const star = async (g: Game) => {
    // Flip it on screen first; put it back if the server says no.
    const flip = (on: boolean) => games.setData((d) => (d ? { games: d.games.map((x) => (x.id === g.id ? { ...x, bookmarked: on } : x)) } : d));
    flip(!g.bookmarked);
    try {
      if (g.bookmarked) await api(`/bookmarks/${g.id}`, { method: 'DELETE' });
      else await api('/bookmarks', { body: { game: g.id } });
    } catch {
      flip(g.bookmarked);
    }
  };

  return (
    <Screen title="Gallery" right={<ProfileButton />} refreshing={tab === 'games' ? games.refreshing : levels.refreshing} onRefresh={tab === 'games' ? games.pull : levels.pull}>
      <Segmented value={tab} onChange={setTab} options={[['games', 'Games'], ['levels', 'Community levels']]} />
      {tab === 'games' ? (
        !games.data ? (
          games.error ? <Note tone="error">{games.error}</Note> : <Loading />
        ) : (
          games.data.games.map((g) => <GameRow key={g.id} game={g} onStar={() => star(g)} />)
        )
      ) : (
        <>
          <Chips value={filter} onChange={setFilter} options={[['all', 'All games'], ...(games.data?.games ?? []).map((g): [string, string] => [g.id, g.name])]} />
          <Segmented value={sort} onChange={setSort} options={[['top', 'Popular'], ['new', 'Newest']]} />
          {!levels.data ? (
            levels.error ? <Note tone="error">{levels.error}</Note> : <Loading />
          ) : levels.data.levels.length === 0 ? (
            <Note>No community levels here yet. Anyone can build one in the creator studio on the website.</Note>
          ) : (
            levels.data.levels.map((l) => <LevelRow key={l.id} level={l} showGame={filter === 'all'} onHide={levels.reload} />)
          )}
        </>
      )}
    </Screen>
  );
}
