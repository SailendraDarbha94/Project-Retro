import { useState } from 'react';

import { api, type Game, type LevelCard } from '@/lib/api';
import { useCreatorsOpen, useLoad } from '@/lib/hooks';
import { useSession } from '@/lib/session';
import { Chips, Loading, Note, Screen, Segmented, T } from '@/ui/kit';
import { GameRow, LevelRow, ProfileButton } from '@/ui/parts';

type Tab = 'games' | 'levels';
type Order = 'popular' | 'top' | 'new' | 'saved';

/** What each order of the community levels means, said under the buttons that choose it. */
const ORDER_NOTE: Record<Order, string> = {
  popular: 'Most played, liked and saved in the last two weeks.',
  top: 'Most played, liked and saved of all time.',
  new: 'The latest levels first.',
  saved: 'The levels you starred, last one first.',
};

export default function Gallery() {
  const { user } = useSession();
  const key = user ? user.id : null;
  const [picked, setTab] = useState<Tab>('games');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState<Order>('popular');
  const games = useLoad(() => api<{ games: Game[] }>('/games'), key);
  // Community levels have a list of their own while people can make them on the website, and afterwards
  // for as long as there is one to play. Otherwise the tab is the games alone, with nothing to switch between.
  const creators = useCreatorsOpen();
  const hasLevels = !!creators || (games.data?.games ?? []).some((g) => g.communityLevels > 0);
  const tab: Tab = hasLevels ? picked : 'games';
  const levels = useLoad(
    () => api<{ levels: LevelCard[] }>(`/levels?limit=40${filter === 'all' ? '' : `&game=${filter}`}${sort === 'saved' ? '&saved=1' : sort === 'popular' ? '' : `&sort=${sort}`}`),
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
      {hasLevels ? <Segmented value={tab} onChange={setTab} options={[['games', 'Games'], ['levels', 'Community levels']]} /> : null}
      {tab === 'games' ? (
        !games.data ? (
          games.error ? <Note tone="error">{games.error}</Note> : <Loading />
        ) : (
          games.data.games.map((g) => <GameRow key={g.id} game={g} onStar={() => star(g)} />)
        )
      ) : (
        <>
          <Chips value={filter} onChange={setFilter} options={[['all', 'All games'], ...(games.data?.games ?? []).map((g): [string, string] => [g.id, g.name])]} />
          <Segmented value={sort} onChange={setSort} options={[['popular', 'Popular'], ['top', 'Top'], ['new', 'Newest'], ['saved', 'Saved']]} />
          <T small dim>{ORDER_NOTE[sort]}</T>
          {!levels.data ? (
            levels.error ? <Note tone="error">{levels.error}</Note> : <Loading />
          ) : levels.data.levels.length === 0 ? (
            sort === 'saved' ? (
              <Note>No saved levels here yet. Tap the star on a level to keep it in this list.</Note>
            ) : (
              <Note>No community levels here yet.{creators ? ' Anyone can build one in the creator studio on the website.' : ''}</Note>
            )
          ) : (
            levels.data.levels.map((l) => <LevelRow key={l.id} level={l} showGame={filter === 'all'} onHide={levels.reload} />)
          )}
        </>
      )}
    </Screen>
  );
}
