import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { GAMES, LocalSim, type GameDef } from '@retro/engine';
import { CanvasGfx } from '@retro/runtime/src/gfx.ts';
import { api, timeAgo, type LevelCard, type NewsItem } from '../api.ts';
import { useAiOffered } from '../ui/ai.tsx';
import { LevelCardView, StoreLinks, useLoad, useStores } from '../ui/bits.tsx';
import { GameIcon, PixelText } from '../ui/pixel.tsx';

/** Attract mode: computer players run each game for a few seconds, like an arcade cabinet left alone. */
function Attract() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<GameDef>(GAMES[0]);

  useEffect(() => {
    const gfx = new CanvasGfx(ref.current!);
    let raf = 0;
    let idx = Math.floor(Math.random() * GAMES.length);
    let sim!: LocalSim;
    let g!: GameDef;
    let players = 1;
    let started = 0;
    const start = (now: number) => {
      g = GAMES[idx++ % GAMES.length];
      players = g.coop ? Math.min(2, g.maxPlayers) : g.maxPlayers;
      gfx.load(g);
      sim = new LocalSim(g, { level: g.levels[0], players, seed: (Math.random() * 0x7fffffff) | 0 });
      started = now;
      setGame(g);
    };
    const inputs = () => Array.from({ length: players }, (_, i) => g.bot(sim.state, i, sim.level));
    const frame = (now: number) => {
      sim.advance(now, inputs());
      g.draw(sim.state, gfx, 0, sim.level);
      const over = g.status(sim.state).over;
      if (now - started > 15000 || (over && now - started > 5000)) start(now);
      raf = requestAnimationFrame(frame);
    };
    start(performance.now());
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // One still frame from a few seconds in, no animation.
      for (let i = 0; i < 180; i++) sim.advance(i * 17, inputs());
      g.draw(sim.state, gfx, 0, sim.level);
    } else raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="cabinet">
      <canvas ref={ref} className="px" width={256} height={240} aria-label={`Computer players demonstrating ${game.name}`} />
      <div className="marquee">
        <span><b>{game.name.toUpperCase()}</b> · {game.genre}</span>
        <span className="blink">DEMO</span>
      </div>
    </div>
  );
}

export function Landing() {
  const featured = useLoad(() => api<{ levels: LevelCard[] }>('/levels?limit=8'));
  const news = useLoad(() => api<{ news: NewsItem[] }>('/news'));
  const stores = useStores();
  // False until the server has said that it offers them, and when it cannot be asked.
  const aiOffered = useAiOffered(false);
  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div>
            <PixelText text={'PLAY TOGETHER.\nFROM ANYWHERE.'} px={6} color="var(--gold)" />
            <p className="lede">
              {GAMES.length} original 8-bit party games on your phone. Open a room, share the four-letter code, and up to four friends are in the same match wherever they are.
            </p>
            <div className="row">
              <a className="btn" href="#get">Get the app</a>
              <Link className="btn teal" to="/studio">Build a level</Link>
            </div>
          </div>
          <Attract />
        </div>
      </section>

      <section className="section" id="games">
        <div className="wrap">
          <div className="head">
            <PixelText text="THE GAMES" px={4} />
            <p className="lede">Tanks, platformers, shooters, racers and arena brawls. Every one is built for two to four players and plays just as well alone.</p>
          </div>
          <div className="grid">
            {GAMES.map((g) => (
              <div className="card game-card" key={g.id}>
                <div className="icon"><GameIcon game={g} scale={3} /></div>
                <div>
                  <h3>{g.name}</h3>
                  <div className="meta">{g.genre} · {g.minPlayers === g.maxPlayers ? g.maxPlayers : `${g.minPlayers}-${g.maxPlayers}`} players · {g.coop ? 'co-op' : 'versus'}</div>
                  <div className="small">{g.tagline}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="head"><PixelText text="HOW A PARTY STARTS" px={4} /></div>
          <div className="steps">
            <div className="card">
              <PixelText className="num" text="1" px={6} />
              <h3>Open a room</h3>
              <p className="small dim" style={{ marginTop: 6 }}>Pick a game and a level in the app. You get a room code.</p>
              <div className="code-box" aria-label="Example room code">{'KZPW'.split('').map((c) => <span key={c}>{c}</span>)}</div>
            </div>
            <div className="card">
              <PixelText className="num" text="2" px={6} />
              <h3>Share the invite</h3>
              <p className="small dim" style={{ marginTop: 6 }}>Friends tap the link you send, type the code, or tap your invite in their friends list. No one needs to be in the same room, or the same country.</p>
            </div>
            <div className="card">
              <PixelText className="num" text="3" px={6} />
              <h3>Play, then play another</h3>
              <p className="small dim" style={{ marginTop: 6 }}>The host starts the match. Afterwards the room stays open: next level, rematch or a different game, same crew. Or make it a party night: several games in a row, and the points add up to one winner.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="head">
            <PixelText text="MADE BY PLAYERS" px={4} />
            <p className="lede">Every game takes community levels. The studio runs in your browser: paint tiles, {aiOffered ? 'let the AI rough out an idea' : 'roll a fresh layout'}, test it on the spot, and publish it to every phone.</p>
          </div>
          <div className="features">
            <div className="card"><span className="tag teal">Level editor</span><h3 style={{ margin: '10px 0 6px' }}>Paint, check, play</h3><p className="small dim">A tile editor for each game with the game's own rules built in. It tells you what is wrong before anyone has to find out the hard way, and a test-play window sits next to the canvas.</p></div>
            {/* The AI generators are advertised only where the server offers them. Otherwise the card is about the generator every game has. */}
            {aiOffered
              ? <div className="card"><span className="tag gold">AI generators</span><h3 style={{ margin: '10px 0 6px' }}>Describe it, get a draft</h3><p className="small dim">"A river splits the map with two bridges." The level generator answers with a playable layout to refine. The sprite generator draws pixel art from a sentence.</p></div>
              : <div className="card"><span className="tag gold">Generators</span><h3 style={{ margin: '10px 0 6px' }}>Roll a fresh layout</h3><p className="small dim">Every game has its own generator. One click gives you a new layout at the difficulty you pick, one that already passes the game's checks, ready to refine by hand.</p></div>}
            <div className="card"><span className="tag coral">Custom art</span><h3 style={{ margin: '10px 0 6px' }}>Reskin any level</h3><p className="small dim">Draw your own sprites in the pixel editor and swap them into a level, so your stage looks like nobody else's.</p></div>
            <div className="card"><span className="tag green">Creator profiles</span><h3 style={{ margin: '10px 0 6px' }}>A page of your own</h3><p className="small dim">Your avatar, colours, links and everything you have published. Add your page on Buy Me a Coffee, Ko-fi, PayPal or Patreon and supporters can give to you directly.</p></div>
          </div>
          <div className="row" style={{ marginTop: 22 }}><Link className="btn teal" to="/studio">Open the studio</Link><Link className="btn ghost" to="/levels">Browse levels</Link></div>
        </div>
      </section>

      {!!featured.data?.levels.length && (
        <section className="section">
          <div className="wrap">
            <div className="head spread"><PixelText text="FRESH FROM THE COMMUNITY" px={4} /><Link to="/levels">All levels</Link></div>
            <div className="grid">{featured.data.levels.slice(0, 8).map((l) => <LevelCardView key={l.id} level={l} />)}</div>
          </div>
        </section>
      )}

      {!!news.data?.news.length && (
        <section className="section">
          <div className="wrap">
            <div className="head"><PixelText text="NEWS" px={4} /></div>
            <div className="stack">
              {news.data.news.slice(0, 4).map((n) => (
                <div className="card flat" key={n.id}>
                  <div className="row" style={{ gap: 8, marginBottom: 6 }}>
                    <span className={`tag ${n.kind === 'announcement' ? 'gold' : n.kind === 'promo' ? 'teal' : ''}`}>{n.kind}</span>
                    <span className="small dim">{timeAgo(n.createdAt ?? n.created_at ?? Date.now())}</span>
                  </div>
                  <h3>{n.title}</h3>
                  <p className="small dim" style={{ margin: '6px 0 0' }}>{n.body} {n.link && <a href={n.link} rel="noreferrer">Read more</a>}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="section" id="get">
        <div className="wrap">
          <div className="card" style={{ display: 'grid', gap: 16 }}>
            <PixelText text="GET THE APP" px={4} color="var(--gold)" />
            <p className="dim" style={{ maxWidth: '60ch' }}>
              Project Retro runs on iPhone and Android.
              {stores && !(stores.ios && stores.android) && ' Store listings are on the way; until then the app is installed from a development build.'}
            </p>
            <StoreLinks stores={stores} />
          </div>
        </div>
      </section>
    </>
  );
}
