/** Small shared pieces: modal, toast, level card, async-data hook. */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { api, errText, type LevelCard } from '../api.ts';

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

/** Where the app can be got. A store it is not in yet is null. Undefined until the server has answered. */
export interface Stores {
  ios: string | null;
  android: string | null;
}

export function useStores(): Stores | undefined {
  const app = useLoad(() => api<{ stores: Stores }>('/app'));
  // If the server cannot say, show what is true without it: no store to point to.
  return app.data?.stores ?? (app.loading ? undefined : { ios: null, android: null });
}

/** One button or one "coming soon" for each store. The addresses come from the server's settings, so the page never invents one. */
export function StoreLinks({ stores }: { stores: Stores | undefined }) {
  if (!stores) return null;
  const store = (name: string, url: string | null) =>
    url ? <a className="badge-store" href={url}>Get it on<b>{name}</b></a> : <span className="badge-soon">Coming soon to<b>{name}</b></span>;
  return (
    <div className="row">
      {store('App Store', stores.ios)}
      {store('Google Play', stores.android)}
    </div>
  );
}
