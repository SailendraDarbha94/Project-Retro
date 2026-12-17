import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errText, type Tip } from '../api.ts';
import { PixelText } from '../ui/pixel.tsx';

/** PayPal sends the supporter back here after they approve a tip; this page completes it. */
export function TipReturn() {
  const [params] = useSearchParams();
  const orderId = params.get('token') ?? '';
  const [tip, setTip] = useState<Tip | null>(null);
  const [error, setError] = useState(orderId ? '' : 'This page is missing the PayPal order reference.');
  const started = useRef(false);

  useEffect(() => {
    if (!orderId || started.current) return;
    started.current = true;
    api<{ tip: Tip }>(`/tips/${encodeURIComponent(orderId)}/capture`, { method: 'POST' })
      .then((r) => setTip(r.tip))
      .catch((e) => setError(errText(e)));
  }, [orderId]);

  return (
    <div className="wrap">
      <div className="card narrow stack">
        {error ? (
          <>
            <PixelText text="TIP NOT SENT" px={4} color="var(--coral)" />
            <p>{error}</p>
          </>
        ) : !tip ? (
          <p className="dim">Finishing your tip with PayPal...</p>
        ) : tip.status === 'COMPLETED' ? (
          <>
            <PixelText text="THANK YOU!" px={5} color="var(--gold)" />
            <p>Your tip of {tip.amountText} {tip.currency} went to {tip.creator}.</p>
          </>
        ) : (
          <>
            <PixelText text="NOT FINISHED" px={4} color="var(--coral)" />
            <p>PayPal reports this payment as {tip.status.toLowerCase()}. If money left your account, PayPal's activity page has the details.</p>
          </>
        )}
        {tip && <Link className="btn ghost" to={`/c/${tip.creatorUsername}`}>Back to {tip.creator}</Link>}
        {!tip && error && <Link className="btn ghost" to="/">Home</Link>}
      </div>
    </div>
  );
}
