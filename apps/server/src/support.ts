/**
 * Where a creator can be given money. A creator picks sites from this list and types the name they have
 * on each, and their page on the website gets a Support button for each one.
 *
 * The address behind a button is always built here, from the site and that name. A profile can never put
 * an address of its own making under a button that asks for money, and a name can never lead away from
 * the site it was typed for. The money does not come near this server: a button only opens the creator's
 * own page on the other site, and what happens there is between the supporter, the creator and that site.
 */
import { bad } from './util.ts';

interface Site {
  id: string;
  name: string;
  /** The site's address up to where the name goes. Shown in front of the box the name is typed into. */
  at: string;
  /** Other ways the same page is written, so that a pasted address is understood as well as a bare name. */
  also?: string[];
  /** What a name on this site looks like: letters, digits and a few marks at most, so never a path or another address. */
  ok: RegExp;
  /** Said when what was typed does not fit. */
  rule: string;
}

// Three of the sites do not publish what a name may contain, so they share a pattern that allows what
// is commonly seen in their addresses and nothing that could change where the address leads.
const NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,49}$/;
const NAME_RULE = 'Use letters, numbers, dots, dashes and underscores only.';

const SITES: Site[] = [
  { id: 'buymeacoffee', name: 'Buy Me a Coffee', at: 'buymeacoffee.com/', ok: NAME, rule: NAME_RULE },
  { id: 'kofi', name: 'Ko-fi', at: 'ko-fi.com/', ok: NAME, rule: NAME_RULE },
  // PayPal's own rule for a PayPal.Me name.
  { id: 'paypal', name: 'PayPal', at: 'paypal.me/', also: ['paypal.com/paypalme/'], ok: /^[A-Za-z0-9]{1,20}$/, rule: 'A PayPal.Me name is up to 20 letters and numbers. It is not your PayPal email address.' },
  { id: 'patreon', name: 'Patreon', at: 'patreon.com/', also: ['patreon.com/c/'], ok: NAME, rule: NAME_RULE },
  // GitHub's own rule for a username.
  { id: 'github', name: 'GitHub Sponsors', at: 'github.com/sponsors/', ok: /^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/, rule: 'A GitHub username is letters, numbers and single dashes.' },
];

/** What the profile form needs to know about each site. */
export const supportSites = () => SITES.map(({ id, name, at }) => ({ id, name, at }));

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');

/** The name inside what was typed: the bare name, or the page's whole address pasted from a browser. */
function nameOn(site: Site, typed: string): string {
  // Longest first, so that patreon.com/c/ is not read as the name "c".
  const starts = [site.at, ...(site.also ?? [])].sort((a, b) => b.length - a.length).map(escaped).join('|');
  const name = typed
    .trim()
    .replace(new RegExp(`^(?:https?:\\/\\/)?(?:www\\.)?(?:${starts})`, 'i'), '')
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .replace(/^@/, '');
  if (!site.ok.test(name)) throw bad(`That does not look like a ${site.name} name. ${site.rule}`);
  return name;
}

export interface SupportChoice { site: string; handle: string }

/**
 * Checks the support links a profile wants to save: at most one for each site, in the order of the list
 * above. A site whose box was left empty is simply not kept.
 */
export function checkSupport(input: unknown): SupportChoice[] {
  if (!Array.isArray(input) || input.length > SITES.length) throw bad('One support link for each site at most');
  const names = new Map<string, string>();
  for (const row of input) {
    const site = SITES.find((s) => s.id === row?.site);
    if (!site) throw bad('Pick the support site from the list');
    if (names.has(site.id)) throw bad(`Only one ${site.name} link`);
    if (typeof row.handle !== 'string' || row.handle.length > 200) throw bad(`That does not look like a ${site.name} name. ${site.rule}`);
    if (row.handle.trim()) names.set(site.id, nameOn(site, row.handle));
  }
  return SITES.filter((s) => names.has(s.id)).map((s) => ({ site: s.id, handle: names.get(s.id)! }));
}

/**
 * The buttons for a creator's page, from what is stored. Each stored name is checked again on the way
 * out, so an address is only ever built from a name that fits its site as the list stands today.
 */
export function supportLinks(stored: string): { site: string; name: string; handle: string; url: string }[] {
  let rows: unknown;
  try {
    rows = JSON.parse(stored || '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  return SITES.flatMap((s) => {
    const handle = rows.find((r) => r?.site === s.id)?.handle;
    return typeof handle === 'string' && s.ok.test(handle) ? [{ site: s.id, name: s.name, handle, url: `https://${s.at}${handle}` }] : [];
  });
}
