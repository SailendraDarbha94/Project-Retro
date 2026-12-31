import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { APP_NAME, GAMES, LocalSim, stepGame, type GameDef } from '@retro/engine';
import { CanvasGfx } from '@retro/runtime/src/gfx.ts';
import { api, timeAgo, type LevelCard, type NewsItem } from '../api.ts';
import { useCreatorsOpen } from '../site.tsx';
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

/**
 * Where each game's picture is taken: this many ticks into its first level, with every seat played by the
 * computer and always the same match, so the page shows the same moment to everyone. A game that is not
 * listed gets a moment six seconds in.
 */
const STILL_AT: Record<string, number> = { tanks: 240, swarm: 900, boom: 480, neon: 480, island: 240, bounce: 120, lift: 480, racer: 360, rift: 600, bigtop: 480 };

/** One real moment of a game, drawn by the game itself. Nothing here is a made-up picture. */
function Still({ game }: { game: GameDef }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const draw = () => {
      const level = game.levels[0];
      const players = game.maxPlayers;
      const s = game.init({ level, players, seed: 1 });
      const ticks = STILL_AT[game.id] ?? 360;
      for (let t = 0; t < ticks; t++) stepGame(game, s, Array.from({ length: players }, (_, i) => game.bot(s, i, level) | 0), level);
      const gfx = new CanvasGfx(canvas);
      gfx.load(game);
      game.draw(s, gfx, 0, level);
    };
    // Played only when the picture is about to come into view, so the page opens without waiting for ten matches.
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      seen.disconnect();
      draw();
    }, { rootMargin: '400px' });
    seen.observe(canvas);
    return () => seen.disconnect();
  }, [game]);
  return <canvas ref={ref} className="px" width={game.view.w} height={game.view.h} role="img" aria-label={`A moment from ${game.name}, played by computer players`} />;
}

/** What you do in each game, in the words the game itself uses for its controls and its goal. */
const ABOUT: Record<string, string> = {
  tanks: 'Keep the enemy tanks away from your tower, and grab the crates the flashing ones drop.',
  swarm: 'Fly, fire, and set off a pulse that wipes shots and scares the divers. Pop the green pods for power-ups.',
  boom: 'Drop a bomb, then get round a corner. Crack crates for more bombs, longer blasts and speed. Last robot ticking wins the round.',
  neon: 'Steer your dart, boost while the meter lasts and leap a trail once a round. Last dart gliding wins the round.',
  island: 'Run, jump and throw coconuts. Eat fruit before your energy runs out. Whoever reaches the conch wins it for the team.',
  bounce: 'Every bounce takes you a floor higher. Dazzle the guards with glitter, take every gem, then grab the rope.',
  lift: 'Ride the lifts, search the vault doors, duck the high shots and hop the low ones. Take every disc, then reach the van.',
  racer: 'Dodge the traffic, the oil and the scenery. Grab fuel cans, hit the boost pads and fire the nitro.',
  rift: 'Run, jump and aim eight ways. Shoot the supply pods for new weapons, and seal the rift together.',
  bigtop: 'Pedal, jump through the hoops, duck and slide. Clean stunts in a row multiply your score.',
};

const players = (g: GameDef) => (g.minPlayers === g.maxPlayers ? `${g.maxPlayers} players` : `${g.minPlayers} to ${g.maxPlayers} players`);

/** What the app does besides the games. Every line is something the app does today. */
const IN_THE_APP: { tag: string; tone: string; title: string; text: string }[] = [
  { tag: 'Party night', tone: 'gold', title: 'Several games, one winner', text: 'Line up a run of games for the evening. The points from each one add up, and the room has one winner at the end.' },
  { tag: 'Computer players', tone: 'teal', title: 'Never a seat short', text: 'The host can fill empty seats with computer players, so two friends still get a four-player match. You can also practise any level alone.' },
  { tag: 'Voice', tone: 'coral', title: 'Hold to talk', text: 'Hold the talk button to speak to the room, like a walkie-talkie. Voices are passed straight on and never stored, and one button silences everyone.' },
  { tag: 'Guests first', tone: 'green', title: 'Play before you sign up', text: 'The app opens straight into a guest profile. Save an account later, when you want to keep your friends and your scores.' },
  { tag: 'Friends', tone: 'teal', title: 'Invites and leaderboards', text: 'Add friends, see who is online and invite them from inside your room. Every game has a leaderboard for everyone and one for your friends.' },
  { tag: 'Two looks', tone: 'gold', title: 'Pixel or smooth', text: 'Hard pixels, or the same art redrawn with rounded shapes. Hold the phone upright or sideways: the picture and the controls rearrange to fit.' },
  { tag: 'Your controls', tone: 'green', title: 'Set them up your way', text: 'A d-pad or a round thumb knob that slides any way, three sizes each for it and the buttons, a left-handed layout, eight colours for A and B, and vibration you can turn down or off.' },
  { tag: 'Fair play', tone: 'coral', title: 'Block and report', text: 'Block or report a player from the three dots beside their name. After a block neither of you hears the other, and they are not told.' },
];

export function Landing() {
  // Undefined until the server has said whether the creator side is open, false if it cannot be asked.
  const creators = useCreatorsOpen();
  const featured = useLoad(() => (creators ? api<{ levels: LevelCard[] }>('/levels?limit=8') : Promise.resolve({ levels: [] })), [creators]);
  const news = useLoad(() => api<{ news: NewsItem[] }>('/news'));
  const stores = useStores();
  // False until the server has said that it offers them, and when it cannot be asked.
  const aiOffered = useAiOffered(false);
  const levels = GAMES.reduce((n, g) => n + g.levels.length, 0);
  const inStores = [stores?.ios && 'the App Store', stores?.android && 'Google Play'].filter(Boolean);

  // The links at the top of every page lead to places on this one.
  const { hash, key } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash, key]);

  return (
    <>
      <section className="hero">
        <div className="wrap">
          <div>
            <PixelText text={'PLAY TOGETHER.\nFROM ANYWHERE.'} px={6} color="var(--gold)" />
            <p className="lede">
              {GAMES.length} original 8-bit party games for your phone. Open a room, share the four-letter code, and up to four of you are in the same match, wherever you are.
            </p>
            <StoreLinks stores={stores} />
            <p className="small dim under">No sign-up needed: the app opens with a guest profile, ready to play.</p>
            {creators && <div className="row"><Link className="btn teal" to="/studio">Build a level</Link></div>}
          </div>
          <Attract />
        </div>
      </section>

      <section className="facts" aria-label={`${APP_NAME} in numbers`}>
        <div className="wrap">
          <div className="stat"><div className="n">{GAMES.length}</div><div className="l">original games</div></div>
          <div className="stat"><div className="n">{levels}</div><div className="l">levels built in</div></div>
          <div className="stat"><div className="n">4</div><div className="l">players in a room</div></div>
          <div className="stat"><div className="n">0</div><div className="l">sign-ups before you play</div></div>
        </div>
      </section>

      <section className="section" id="games">
        <div className="wrap">
          <div className="head">
            <PixelText text="THE GAMES" px={4} />
            <p className="lede">Tanks, platformers, shooters, racers and arena brawls, every one built for up to four players. Short of a friend? Computer players take the empty seats.</p>
          </div>
          <div className="games">
            {GAMES.map((g) => (
              <div className="card game-card" key={g.id}>
                <Still game={g} />
                <div className="about">
                  <div className="name"><GameIcon game={g} scale={2} /><h3>{g.name}</h3></div>
                  <div className="tags">
                    <span className="tag">{g.genre}</span>
                    <span className={`tag ${g.coop ? 'teal' : 'coral'}`}>{g.coop ? 'Together' : 'Versus'}</span>
                  </div>
                  <p className="tagline">{g.tagline}</p>
                  {ABOUT[g.id] && <p className="small dim">{ABOUT[g.id]}</p>}
                  <div className="meta">{players(g)} · {g.levels.length} levels</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section" id="how">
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

      <section className="section" id="app">
        <div className="wrap">
          <div className="head">
            <PixelText text="IN THE APP" px={4} />
            <p className="lede">Everything around the games is there to get a room of friends playing, and to keep it friendly.</p>
          </div>
          <div className="grid">
            {IN_THE_APP.map((f) => (
              <div className="card" key={f.tag}><span className={`tag ${f.tone}`}>{f.tag}</span><h3 style={{ margin: '10px 0 6px' }}>{f.title}</h3><p className="small dim" style={{ margin: 0 }}>{f.text}</p></div>
            ))}
          </div>
        </div>
      </section>

      {/* The creator side, shown only while the server has it switched on. */}
      {creators && (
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
      )}

      {creators && !!featured.data?.levels.length && (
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
          <div className="card get">
            <div>
              <PixelText text="GET THE APP" px={4} color="var(--gold)" />
              {/* Says only what the server's settings show: a store is named as open once its link is set. */}
              <p className="dim">
                {!stores ? ' '
                  : inStores.length === 2 ? `${APP_NAME} is on the App Store and Google Play. Install it, open a room and send the code round.`
                    : inStores.length === 1 ? `${APP_NAME} is on ${inStores[0]}. ${stores.ios ? 'Google Play' : 'The App Store'} is on the way.`
                      : `${APP_NAME} is on its way to the App Store and Google Play. These two turn into links the day it is there.`}
              </p>
            </div>
            <StoreLinks stores={stores} />
          </div>
        </div>
      </section>
    </>
  );
}
