import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { appLink, roomCode } from '@retro/engine';
import { ApiError, api } from '../api.ts';
import { StoreLinks, useStores } from '../ui/bits.tsx';
import { PixelText } from '../ui/pixel.tsx';

/** A phone or a tablet, where the app can be. An iPad says it is a Mac, so it is told apart by its touch screen. */
const ON_PHONE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

type Found = 'checking' | 'closed' | 'unknown' | { players: number };

/**
 * Where a room's invite link, /join/<CODE>, lands when the phone did not open the app for it: the app is
 * not installed, the phone has not checked the site yet, or the link was opened on a computer.
 * Games are not played on the website, so all this page does is lead to the app: a button for the app's
 * own address, where to get the app, and the code to type if all else fails.
 */
export function Join() {
  const code = roomCode(useParams().code);
  const stores = useStores();
  const [found, setFound] = useState<Found>('checking');

  // Is the room still there? Anyone may ask this of a code. The answer never says who is in it.
  useEffect(() => {
    if (!code) return;
    let live = true;
    setFound('checking');
    api<{ room: { players: number } }>(`/rooms/${code}`).then(
      (r) => void (live && setFound({ players: r.room.players })),
      (e) => void (live && setFound(e instanceof ApiError && e.status === 404 ? 'closed' : 'unknown')),
    );
    return () => {
      live = false;
    };
  }, [code]);

  if (!code) {
    return (
      <div className="wrap">
        <div className="card narrow stack join">
          <PixelText text="NOT AN INVITE" px={4} color="var(--gold)" />
          <p style={{ margin: 0 }}>An invite to a Project Retro room ends in the room's four-letter code. This link does not, so part of it may have been cut off. Ask your friend to send it again.</p>
          <Link className="btn ghost" to="/">What is Project Retro?</Link>
        </div>
      </div>
    );
  }

  const players = typeof found === 'object' ? found.players : 0;
  return (
    <div className="wrap">
      <div className="card narrow stack join">
        <PixelText text="JOIN THE ROOM" px={4} color="var(--gold)" />
        <p style={{ margin: 0 }}>You are invited to a room in Project Retro, the party games app. The room's code is:</p>
        <div className="code-box big" role="img" aria-label={`Room code ${code.split('').join(' ')}`}>
          {code.split('').map((letter, i) => <span key={i} aria-hidden="true">{letter}</span>)}
        </div>

        {found === 'closed' && <div className="notice bad" role="status">This room has closed. Ask your friend to open a new one and send you its invite.</div>}
        {typeof found === 'object' && (players >= 4
          ? <div className="notice warn" role="status">The room is full right now: four players are in it.</div>
          : <div className="notice good" role="status">The room is open{players > 0 && `, with ${players} ${players === 1 ? 'player' : 'players'} in it`}.</div>)}

        {found !== 'closed' && (ON_PHONE ? (
          <>
            <a className="btn block" href={appLink(code)}>Open in the app</a>
            <p className="dim small" style={{ margin: 0 }}>Nothing happens? Then the app is not on this phone yet.</p>
          </>
        ) : (
          <div className="notice">Project Retro is played on a phone. Open this link on yours, or type the code in the app.</div>
        ))}

        <hr />
        <b>Get the app</b>
        <StoreLinks stores={stores} />
        <p className="dim small" style={{ margin: 0 }}>
          Once it is on your phone, tap the invite again. Or open the app and type the code on its Home tab, under "Got a code from a friend?".
        </p>
        <p className="small" style={{ margin: 0 }}><Link to="/">What is Project Retro?</Link></p>
      </div>
    </div>
  );
}
