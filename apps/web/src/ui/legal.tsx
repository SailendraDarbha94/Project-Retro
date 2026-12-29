/** Shared pieces of the privacy, terms and contact pages. */
import { useEffect, type ReactNode } from 'react';
import { APP_NAME } from '@retro/engine';
import { operator } from '../operator.ts';
import { PixelText } from './pixel.tsx';

/** When the wording of the privacy policy or the terms last changed. Change it with every edit to either text. */
export const LAST_CHANGED = '29 December 2026';

/** Stands where one of the operator's details belongs while it has not been set. */
function Unset({ what }: { what: string }) {
  return <span className="unset">[{what} not set]</span>;
}

export function OperatorName() {
  return operator.name ? <>{operator.name}</> : <Unset what="operator name" />;
}

export function SupportEmail() {
  return operator.email ? <a href={`mailto:${operator.email}`}>{operator.email}</a> : <Unset what="support email" />;
}

export function LegalRegion() {
  return operator.region ? <>{operator.region}</> : <Unset what="legal region" />;
}

/** Shown at the top of the privacy policy and the terms until the operator's details are all filled in. */
export function DraftNote() {
  if (operator.missing.length === 0) return null;
  return (
    <div className="notice warn draft" role="note">
      <b>Draft, not final.</b> Whoever runs this copy of {APP_NAME} has not filled in their details yet (missing: {operator.missing.join(', ')}).
      Before release they must set them and have this text reviewed by a lawyer.
    </div>
  );
}

/** One of the three pages: a heading in the games' own lettering over a column of text that is comfortable to read. */
export function LegalPage({ title, dated, children }: { title: string; dated?: boolean; children: ReactNode }) {
  // The links to these pages sit in the footer, so without this a new page would open scrolled to its end.
  // (In braces on purpose: newer browsers return a promise from scrollTo, which an effect must not hand back.)
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
  return (
    <div className="wrap">
      <article className="card doc">
        <PixelText text={title} px={4} color="var(--gold)" />
        {dated && <p className="dim small">Last changed on {LAST_CHANGED}.</p>}
        {dated && <DraftNote />}
        {children}
      </article>
    </div>
  );
}
