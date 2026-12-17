/**
 * PayPal checkout for creator tips (Orders v2).
 *
 * The tip is paid straight to the creator's own PayPal account (the order names
 * them as payee), so the platform never holds anyone's money. The server only
 * creates the order, sends the supporter to PayPal to approve it, and captures
 * it when they come back.
 *
 * Needs PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in apps/server/.env. Uses the
 * sandbox unless PAYPAL_ENV=live.
 */
import { env } from './env.ts';
import { HttpError } from './util.ts';

const BASE = env.paypal.env === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
const ZERO_DECIMAL = new Set(['JPY', 'HUF', 'TWD']);

export const paypalEnabled = () => !!(env.paypal.clientId && env.paypal.secret);

/** Minor units (cents) → the decimal string PayPal expects. */
export function amountText(minor: number, currency: string): string {
  return ZERO_DECIMAL.has(currency) ? String(Math.round(minor / 100)) : (minor / 100).toFixed(2);
}

let token: { value: string; expires: number } | null = null;

async function accessToken(): Promise<string> {
  if (token && token.expires > Date.now() + 60_000) return token.value;
  const res = await fetch(`${BASE}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${env.paypal.clientId}:${env.paypal.secret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    console.error('PayPal sign-in failed:', res.status, (await res.text()).slice(0, 300));
    throw new HttpError(502, 'PayPal rejected the server credentials.');
  }
  const body = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: body.access_token, expires: Date.now() + body.expires_in * 1000 };
  return token.value;
}

async function call(path: string, requestId: string, body?: unknown): Promise<any> {
  if (!paypalEnabled()) throw new HttpError(503, 'Tips are not set up on this server yet.');
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        'Content-Type': 'application/json',
        // Makes a retried request safe: PayPal returns the first result instead of acting twice.
        'PayPal-Request-Id': requestId,
        Prefer: 'return=representation',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, 'PayPal could not be reached. Nothing was charged.');
  }
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const issue = json?.details?.[0]?.issue ?? json?.name ?? `HTTP ${res.status}`;
    console.error('PayPal call failed:', path, res.status, JSON.stringify(json).slice(0, 400));
    if (issue === 'PAYEE_ACCOUNT_INVALID' || issue === 'PAYEE_ACCOUNT_RESTRICTED' || issue === 'PAYEE_ACCOUNT_LOCKED_OR_CLOSED')
      throw new HttpError(409, 'This creator\'s PayPal account cannot receive tips right now.');
    if (issue === 'ORDER_NOT_APPROVED') throw new HttpError(409, 'The payment was not approved on PayPal.');
    if (issue === 'INSTRUMENT_DECLINED') throw new HttpError(402, 'PayPal declined the payment method.');
    throw new HttpError(502, `PayPal returned an error (${issue}).`);
  }
  return json;
}

export interface NewOrder {
  /** Our own id for this tip; doubles as the idempotency key. */
  ref: string;
  amountMinor: number;
  currency: string;
  payeeEmail: string;
  description: string;
  returnUrl: string;
  cancelUrl: string;
}

/** Create an order and return where to send the supporter to approve it. */
export async function createOrder(o: NewOrder): Promise<{ id: string; approveUrl: string }> {
  const json = await call('/v2/checkout/orders', `create-${o.ref}`, {
    intent: 'CAPTURE',
    purchase_units: [
      {
        custom_id: o.ref,
        description: o.description.slice(0, 127),
        amount: { currency_code: o.currency, value: amountText(o.amountMinor, o.currency) },
        payee: { email_address: o.payeeEmail },
      },
    ],
    payment_source: {
      paypal: {
        experience_context: {
          brand_name: 'Project Retro',
          user_action: 'PAY_NOW',
          shipping_preference: 'NO_SHIPPING',
          return_url: o.returnUrl,
          cancel_url: o.cancelUrl,
        },
      },
    },
  });
  const link = (json.links as { rel: string; href: string }[] | undefined)?.find((l) => l.rel === 'payer-action' || l.rel === 'approve');
  if (!json.id || !link) throw new HttpError(502, 'PayPal did not return a checkout link.');
  return { id: json.id, approveUrl: link.href };
}

/** Capture an approved order. Returns PayPal's order status ('COMPLETED' when the money moved). */
export async function captureOrder(orderId: string): Promise<{ status: string }> {
  const json = await call(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, `capture-${orderId}`);
  return { status: String(json.status ?? 'UNKNOWN') };
}
