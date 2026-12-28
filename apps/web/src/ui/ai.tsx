/**
 * The AI generators on the website: whether to show them at all, and what a creator is told beside them
 * about how many AI generations their account has left today.
 */
import { useEffect, useState } from 'react';
import { api } from '../api.ts';

/** What the server says about the AI generators for the signed-in account: at GET /ai/status, and with every generation. */
export interface AiStatus {
  /**
   * Whether this server offers making things from a typed description at all. It does not unless its
   * AI_GENERATORS setting is on: then nothing of it is shown, and the server refuses requests for it.
   */
  offered: boolean;
  /** False where Claude is not set up or a limit is at zero: the built-in generators answer. */
  enabled: boolean;
  /** How many AI generations an account gets in any 24 hours. */
  limit: number;
  /** How many of them this account has left. Null for a guest, who gets none. */
  left: number | null;
  /** When the next one comes back, if none is left. */
  nextAt: number | null;
  /** False once the server has spent its AI budget for the month. */
  budgetLeft: boolean;
}

/**
 * What the server says about the generators, asked for when the page opens. Each generation answers with a
 * newer one to put in its place. Until the server has said that it offers them, a page shows nothing of them.
 */
export function useAiStatus(): [AiStatus | undefined, (status: AiStatus) => void] {
  const [status, setStatus] = useState<AiStatus>();
  useEffect(() => {
    let live = true;
    api<AiStatus>('/ai/status').then((s) => live && setStatus(s)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return [status, setStatus];
}

/**
 * Whether this server offers the AI generators, for a page that only needs to know that. Undefined until
 * the server has answered. `ifUnreachable` is what to go by when it cannot be asked: false for a page
 * that would advertise them, true for a text that must not leave out what the server may be doing.
 */
export function useAiOffered(ifUnreachable: boolean): boolean | undefined {
  const [offered, setOffered] = useState<boolean>();
  useEffect(() => {
    let live = true;
    api<AiStatus>('/ai/status').then((s) => live && setOffered(s.offered)).catch(() => live && setOffered(ifUnreachable));
    return () => {
      live = false;
    };
  }, [ifUnreachable]);
  return offered;
}

/** "5 minutes", "1 hour", "3 hours": a wait, rounded up. */
function wait(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.ceil(minutes / 60);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

/**
 * One line below a generator's button. It says nothing where the server has no AI, because there the
 * answer itself says that the built-in generator made it.
 */
export function AiLeft({ status }: { status: AiStatus | undefined }) {
  if (!status?.enabled || status.left === null) return null;
  let text: string;
  if (!status.budgetLeft) text = "This server has used up its AI budget for the month. Until next month the built-in generator answers.";
  else if (status.left > 0) text = `AI generations left today: ${status.left} of ${status.limit}.`;
  else text = `No AI generations left today (${status.limit} a day).${status.nextAt ? ` The next one is free in about ${wait(status.nextAt - Date.now())}.` : ''} Until then the built-in generator answers.`;
  return <span className="small dim ai-left">{text}</span>;
}
