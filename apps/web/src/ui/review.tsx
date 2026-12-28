/**
 * A new creator's first level waits for an admin's approval. This file holds what the website shows about
 * that: what Publish will do for the person signed in, and the admin's Approve and Refuse buttons. The
 * rules themselves are the server's, in apps/server/src/review.ts.
 */
import { useState, type FormEvent } from 'react';
import { api, errText } from '../api.ts';
import { Modal, useLoad } from './bits.tsx';
import { REPORTS_CHANGED } from './Layout.tsx';

export interface Publishing {
  /** True when this person's levels go live the moment they publish them. */
  free: boolean;
  /** Their level on the waiting list, if one is there. One waits at a time. */
  waiting: { id: number; name: string } | null;
}

/** What Publish will do for the person signed in. Asked afresh by each page, since an admin may have decided meanwhile. */
export function usePublishing(): { data: Publishing | undefined; reload(): void } {
  return useLoad(() => api<Publishing>('/me/publishing'));
}

/** Said wherever a new creator is about to send their first level. */
export const FIRST_LEVEL_NOTE = 'Your first level is looked at by a moderator before it goes live. Once one is approved, everything you publish is live at once.';

export const SENT_FOR_APPROVAL = 'Sent for approval. It goes live once a moderator has looked at it.';

/** How a level's state is worded for its creator, with the colour of its tag. */
export const STATUS_TAG: Record<string, [string, string]> = {
  draft: ['Draft', 'coral'],
  pending: ['Waiting for approval', 'gold'],
  refused: ['Not approved', 'coral'],
  published: ['Published', 'green'],
};

/**
 * Approve and Refuse for one waiting level. Refusing asks for a reason first, which the creator reads beside
 * their level. `onDone` runs after either, and the count beside the Admin link is asked again.
 */
export function Decide({ level, say, onDone }: { level: { id: number; name: string }; say(m: string): void; onDone(): void }) {
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (what: 'approve' | 'refuse', body: object, done: string) => {
    setBusy(true);
    try {
      await api(`/admin/levels/${level.id}/${what}`, { body });
      say(done);
      setRefusing(false);
      window.dispatchEvent(new Event(REPORTS_CHANGED));
      onDone();
    } catch (e) {
      say(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button className="btn small teal" disabled={busy} onClick={() => void act('approve', {}, `"${level.name}" is live. Its creator now publishes without waiting.`)}>Approve</button>
      <button className="btn small danger" disabled={busy} onClick={() => setRefusing(true)}>Refuse</button>
      {refusing && (
        <Modal onClose={() => setRefusing(false)}>
          <form className="stack" onSubmit={(e: FormEvent) => { e.preventDefault(); void act('refuse', { reason: reason.trim() }, `"${level.name}" was refused`); }}>
            <h3>Refuse &quot;{level.name}&quot;?</h3>
            <p className="small dim" style={{ margin: 0 }}>It goes back to its creator, who can change it and send it again. Their next level waits for approval too.</p>
            <label className="field">What should they change? They will read this.
              <textarea rows={3} maxLength={300} value={reason} autoFocus placeholder="Too empty to be fun yet. Add enemies and a way to win." onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="row">
              <button className="btn danger" disabled={busy}>Refuse</button>
              <button type="button" className="btn ghost" onClick={() => setRefusing(false)}>Cancel</button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
