/** What a creator is told beside the AI generators: how many AI generations their account has left today. */
import { useEffect, useState } from 'react';
import { api } from '../api.ts';

/** What the server says about the AI generators for the signed-in account: at GET /ai/status, and with every generation. */
export interface AiStatus {
  /** False where AI is not set up or is switched off: the built-in generators answer. */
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

/** The account's allowance, asked for when the page opens. Each generation answers with a newer one to put in its place. */
export function useAiStatus(): [AiStatus | undefined, (status: AiStatus) => void] {
  const [status, setStatus] = useState<AiStatus>();
  useEffect(() => {
    let live = true;
    // Without it the line below the button is simply not shown; the generators work the same.
    api<AiStatus>('/ai/status').then((s) => live && setStatus(s)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return [status, setStatus];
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
