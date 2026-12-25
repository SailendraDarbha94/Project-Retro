/**
 * Who runs this copy of Project Retro, for the privacy, terms and contact pages.
 *
 * The values come from the website's own settings (apps/web/.env, described in .env.example) and are
 * never made up here. Vite reads them when the site is built or the dev server starts. A value that is
 * missing stays empty, and the pages then show a placeholder in its place.
 */
const read = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const name = read(import.meta.env.VITE_OPERATOR_NAME);
const email = read(import.meta.env.VITE_SUPPORT_EMAIL);
const region = read(import.meta.env.VITE_LEGAL_REGION);

export const operator = {
  /** The person or company responsible for the service. */
  name,
  /** Where players write for help and for questions about their data. */
  email,
  /** The country or state whose law the terms fall under. */
  region,
  /** What still has to be filled in, in words. Empty once all three are set. */
  missing: [!name && 'operator name', !email && 'support email', !region && 'legal region'].filter((m): m is string => !!m),
};
