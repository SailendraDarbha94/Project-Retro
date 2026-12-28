/**
 * What a creator can put on their public page: links to their own pages on a fixed list of sites, a banner
 * pattern and the order of their levels. The website's form and the server both read this, so they cannot
 * drift apart.
 *
 * A link is never a free address. The creator picks a site and types their name there, and the address is
 * built from the two, so a link cannot lead anywhere but to a profile on one of these sites. The list holds
 * places where people show their work in public. Chat invites and direct-message apps are left out on purpose.
 */

export interface SocialSite {
  id: string;
  /** The site's name as it is written on the page. */
  name: string;
  /** A made-up name in the form the creator types it, for the form's hint. */
  example: string;
  /** What a name on this site may look like. Looser than the site's own rules, and never a slash, a space or a question mark. */
  handle: RegExp;
  /** Finds the name in a pasted address of this site, once `https://` and `www.` are off it. */
  from: RegExp;
  /** True where the site itself ignores capitals in an address that holds the name, so the name is kept in small letters. */
  lower?: boolean;
  /** The name as it is shown on the page. */
  show(handle: string): string;
  /** The address of that profile. */
  url(handle: string): string;
}

const at = (handle: string): string => `@${handle}`;

export const SOCIAL_SITES: SocialSite[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    example: '@pixelpat',
    // Handles come in many scripts, with _ - . and a middle dot inside but not at either end.
    handle: /^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}_.\-·]{0,28}[\p{L}\p{M}\p{N}])?$/u,
    from: /^youtube\.com\/@([^/?#]+)/i,
    show: at,
    url: (h) => `https://www.youtube.com/@${encodeURIComponent(h)}`,
  },
  {
    id: 'twitch',
    name: 'Twitch',
    example: 'pixelpat',
    handle: /^[a-z0-9][a-z0-9_]{2,24}$/i,
    from: /^twitch\.tv\/([^/?#]+)/i,
    show: (h) => h,
    url: (h) => `https://www.twitch.tv/${h}`,
  },
  {
    id: 'tiktok',
    name: 'TikTok',
    example: '@pixelpat',
    handle: /^[a-z0-9_](?:[a-z0-9_.]{0,22}[a-z0-9_])?$/i,
    from: /^tiktok\.com\/@([^/?#]+)/i,
    show: at,
    url: (h) => `https://www.tiktok.com/@${h}`,
  },
  {
    id: 'instagram',
    name: 'Instagram',
    example: '@pixelpat',
    handle: /^[a-z0-9_.]{1,30}$/i,
    from: /^instagram\.com\/([^/?#]+)/i,
    show: at,
    url: (h) => `https://www.instagram.com/${h}`,
  },
  {
    id: 'x',
    name: 'X',
    example: '@pixelpat',
    handle: /^[a-z0-9_]{1,15}$/i,
    from: /^(?:x|twitter)\.com\/([^/?#]+)/i,
    show: at,
    url: (h) => `https://x.com/${h}`,
  },
  {
    id: 'threads',
    name: 'Threads',
    example: '@pixelpat',
    handle: /^[a-z0-9_.]{1,30}$/i,
    from: /^threads\.(?:com|net)\/@([^/?#]+)/i,
    show: at,
    url: (h) => `https://www.threads.com/@${h}`,
  },
  {
    id: 'bluesky',
    name: 'Bluesky',
    example: 'pixelpat.bsky.social',
    // A name there is a domain name: labels of letters, digits and hyphens with dots between, the last one not a number.
    handle: /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i,
    from: /^bsky\.app\/profile\/([^/?#]+)/i,
    lower: true,
    show: at,
    url: (h) => `https://bsky.app/profile/${h}`,
  },
  {
    id: 'reddit',
    name: 'Reddit',
    example: 'u/pixelpat',
    handle: /^[a-z0-9_-]{3,20}$/i,
    // Also the short form people write, u/name.
    from: /^(?:(?:old\.)?reddit\.com\/)?(?:user|u)\/([^/?#]+)/i,
    show: (h) => `u/${h}`,
    url: (h) => `https://www.reddit.com/user/${h}`,
  },
  {
    id: 'github',
    name: 'GitHub',
    example: 'pixelpat',
    handle: /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/i,
    from: /^github\.com\/([^/?#]+)/i,
    show: (h) => h,
    url: (h) => `https://github.com/${h}`,
  },
  {
    id: 'itch',
    name: 'itch.io',
    example: 'pixelpat',
    handle: /^[a-z0-9][a-z0-9_-]{1,39}$/i,
    // There the name is the first part of the address: pixelpat.itch.io.
    from: /^([^/.?#]+)\.itch\.io(?:[/?#]|$)/i,
    lower: true,
    show: (h) => `${h}.itch.io`,
    url: (h) => `https://${h}.itch.io`,
  },
];

/** The most links one page can carry. */
export const MAX_LINKS = 6;

export const socialSite = (id: unknown): SocialSite | undefined => SOCIAL_SITES.find((s) => s.id === id);

/**
 * The creator's name on a site, from what they typed: the bare name, the name with its @, or the address of
 * their profile there pasted whole. Null when it is none of these, such as an address of some other site.
 */
export function readHandle(site: SocialSite, typed: string): string | null {
  let text = typed.trim();
  const pasted = site.from.exec(text.replace(/^https?:\/\//i, '').replace(/^(?:www|m|mobile)\./i, ''));
  if (pasted) {
    try {
      text = decodeURIComponent(pasted[1]);
    } catch {
      return null;
    }
  }
  text = text.replace(/^@/, '');
  if (site.lower) text = text.toLowerCase();
  return site.handle.test(text) ? text : null;
}

export interface ProfileLink {
  /** A site's id from SOCIAL_SITES. */
  site: string;
  handle: string;
}

/** The patterns a creator can choose for the band across the top of their page, drawn in their own colour. */
export const BANNERS = [
  { id: 'plain', name: 'Plain' },
  { id: 'stripes', name: 'Stripes' },
  { id: 'checks', name: 'Checks' },
  { id: 'dots', name: 'Dots' },
  { id: 'bricks', name: 'Bricks' },
  { id: 'zigzag', name: 'Zigzag' },
  { id: 'sparks', name: 'Sparks' },
] as const;
export type BannerId = (typeof BANNERS)[number]['id'];
export const isBanner = (v: unknown): v is BannerId => BANNERS.some((b) => b.id === v);

/** The orders a creator can show their levels in. A pinned level comes first in all of them. */
export const LEVEL_ORDERS = [
  { id: 'popular', name: 'Most played first' },
  { id: 'new', name: 'Newest first' },
  { id: 'name', name: 'A to Z' },
] as const;
export type LevelOrderId = (typeof LEVEL_ORDERS)[number]['id'];
export const isLevelOrder = (v: unknown): v is LevelOrderId => LEVEL_ORDERS.some((o) => o.id === v);
