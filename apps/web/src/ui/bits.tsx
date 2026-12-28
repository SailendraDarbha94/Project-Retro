/** Small shared pieces: modal, toast, level card, async-data hook. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { errText, type LevelCard } from '../api.ts';
import { useStores, type Stores } from '../site.tsx';

export function Modal({ children, onClose, wide }: { children: ReactNode; onClose(): void; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`card modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true">{children}</div>
    </div>
  );
}

/** Returns [toastElement, show]. The message disappears after a moment. */
export function useToast(): [ReactNode, (msg: string) => void] {
  const [msg, setMsg] = useState('');
  const timer = useRef(0);
  const show = useCallback((m: string) => {
    setMsg(m);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(''), 2600);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return [msg ? <div className="toast" role="status">{msg}</div> : null, show];
}

/** Load data when the page opens (and again when `deps` change). */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []): { data: T | undefined; error: string; reload(): void; loading: boolean } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    load()
      .then((d) => live && (setData(d), setError('')))
      .catch((e) => live && setError(errText(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { data, error, loading, reload: () => setN((x) => x + 1) };
}

export function LevelCardView({ level, children }: { level: LevelCard; children?: ReactNode }) {
  return (
    <div className="card level-card">
      <div className="thumb"><img src={level.thumbUrl} alt={`Preview of ${level.name}`} loading="lazy" /></div>
      <div className="body">
        <div className="row" style={{ gap: 6 }}>
          <span className="tag">{level.gameName}</span>
          {level.pinned && <span className="tag teal">Pinned</span>}
          {level.featured && <span className="tag gold">Featured</span>}
          {level.status === 'draft' && <span className="tag coral">Draft</span>}
          {level.status === 'pending' && <span className="tag gold">Waiting for approval</span>}
          {level.status === 'refused' && <span className="tag coral">Not approved</span>}
        </div>
        <h3 title={level.name}>{level.name}</h3>
        {level.status === 'refused' && <div className="small" style={{ overflowWrap: 'anywhere' }}>{level.reviewNote || 'No reason was given.'}</div>}
        <div className="small dim">
          {level.creatorUsername ? <>by <Link to={`/c/${level.creatorUsername}`}>{level.creator}</Link> · </> : null}
          {level.plays} {level.plays === 1 ? 'play' : 'plays'} · {level.likes} {level.likes === 1 ? 'like' : 'likes'}
        </div>
        {children && <div className="row" style={{ marginTop: 'auto', paddingTop: 6, gap: 8 }}>{children}</div>}
      </div>
    </div>
  );
}

export { useStores, type Stores };

/** A phone with an arrow coming down into it, eleven pixels wide. Our own drawing: neither store's logo is used. */
const PHONE = ['.#########.', '.#.......#.', '.#...#...#.', '.#...#...#.', '.#.#.#.#.#.', '.#..###..#.', '.#...#...#.', '.#.......#.', '.#########.', '.#..###..#.', '.#########.'];

function PhoneIcon() {
  let d = '';
  PHONE.forEach((row, y) => [...row].forEach((c, x) => {
    if (c === '#') d += `M${x} ${y}h1v1h-1z`;
  }));
  return <svg viewBox="0 0 11 11" width={33} height={33} shapeRendering="crispEdges" aria-hidden="true"><path d={d} fill="currentColor" /></svg>;
}

/**
 * One button or one "coming soon" for each store. The addresses come from the server's settings, so the
 * page never invents one. Until the server has answered, both places are held empty at their full size,
 * so that nothing on the page moves when the answer arrives.
 */
export function StoreLinks({ stores }: { stores: Stores | undefined }) {
  const store = (name: string, url: string | null | undefined) => {
    // "On the App Store", but "on Google Play".
    const words = <span>{url ? 'Get it on' : 'Coming soon to'}{name === 'App Store' ? ' the' : ''}<b>{name}</b></span>;
    if (!stores) return <span className="badge-store waiting" aria-hidden="true"><PhoneIcon />{words}</span>;
    return url ? <a className="badge-store" href={url}><PhoneIcon />{words}</a> : <span className="badge-store soon"><PhoneIcon />{words}</span>;
  };
  return (
    <div className="row store-links">
      {store('App Store', stores?.ios)}
      {store('Google Play', stores?.android)}
    </div>
  );
}
