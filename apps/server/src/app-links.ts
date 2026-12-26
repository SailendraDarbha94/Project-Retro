/**
 * What lets a room's invite link, https://<site>/join/<CODE>, open the app instead of the website.
 *
 * A phone only hands a web address to an app when the site at that address vouches for the app. Apple
 * asks the site for /.well-known/apple-app-site-association and Google for /.well-known/assetlinks.json,
 * when the app is installed and again now and then. Each file names the app in a way nobody else can
 * copy: Apple by the developer team the app was signed for, Google by the certificate it was signed with.
 *
 * Neither exists until the store accounts do, so both come from settings and each file is answered with
 * "not found" until its setting is filled in. Until then a link opens the website's page for the code,
 * which works on every phone. The store addresses for that page come from here too.
 */
import { invitePath } from '@retro/engine';

/** The app's name on each system. A test keeps these the same as "bundleIdentifier" and "package" in apps/mobile/app.json. */
export const IOS_BUNDLE_ID = 'com.projectretro.party';
export const ANDROID_PACKAGE = 'com.projectretro.party';

/** The four settings as they were typed, empty when unset. */
export interface AppLinkSettings {
  /** APPLE_TEAM_ID: the ten letters and digits Apple gives a developer account. */
  appleTeamId: string;
  /** ANDROID_CERT_SHA256: the SHA-256 fingerprint of each certificate the Android app is signed with, separated by commas. */
  androidCerts: string;
  /** APP_STORE_URL and PLAY_STORE_URL: where the app can be got, once it can. */
  appStoreUrl: string;
  playStoreUrl: string;
}

export interface AppLinks {
  /** The file Apple asks for, or null while there is no team to name. */
  apple: object | null;
  /** The file Google asks for, or null while there is no certificate to name. */
  android: object[] | null;
  /** Where to get the app, for the website. Null for a store the app is not in yet. */
  stores: { ios: string | null; android: string | null };
  /** One line for each side that is switched on, for the server's first lines. */
  on: string[];
  /** Settings that were filled in but cannot be right. A setting with a problem counts as unset. */
  problems: string[];
}

/** 32 bytes as Android prints them: AB:CD:... Colons, spaces and lower case are forgiven. Null when it is not a fingerprint. */
function fingerprint(raw: string): string | null {
  const hex = raw.replace(/[:\s]/g, '').toUpperCase();
  return /^[0-9A-F]{64}$/.test(hex) ? hex.match(/../g)!.join(':') : null;
}

function storeAddress(raw: string, name: string, problems: string[]): string | null {
  if (!raw) return null;
  let url: URL | null = null;
  try {
    url = new URL(raw);
  } catch {
    /* reported below */
  }
  if (url?.protocol === 'https:') return url.href;
  problems.push(`${name} is not an https address, so the website shows no link for that store.`);
  return null;
}

export function readAppLinks(s: AppLinkSettings): AppLinks {
  const problems: string[] = [];
  const on: string[] = [];

  let apple: AppLinks['apple'] = null;
  const team = s.appleTeamId.trim().toUpperCase();
  if (team && !/^[A-Z0-9]{10}$/.test(team)) {
    problems.push('APPLE_TEAM_ID is not a team id (ten letters and digits), so invite links do not open the app on iPhones.');
  } else if (team) {
    apple = {
      applinks: {
        // Only an invite opens the app. Every other page of the site stays in the browser.
        details: [{ appIDs: [`${team}.${IOS_BUNDLE_ID}`], components: [{ '/': invitePath('????'), comment: 'A room invite: /join/ and the four-letter code' }] }],
      },
    };
    on.push(`iPhone (team ${team})`);
  }

  let android: AppLinks['android'] = null;
  const typed = s.androidCerts.split(',').map((c) => c.trim()).filter(Boolean);
  const certs = typed.map(fingerprint);
  if (certs.some((c) => !c)) {
    problems.push('ANDROID_CERT_SHA256 holds something that is not a SHA-256 fingerprint (64 hex digits, usually written AB:CD:...), so invite links do not open the app on Android.');
  } else if (certs.length) {
    // An app can be signed by more than one certificate: Google's own for the store, another for test builds.
    const unique = [...new Set(certs)];
    android = [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: unique } }];
    on.push(`Android (${unique.length} ${unique.length === 1 ? 'certificate' : 'certificates'})`);
  }

  const stores = {
    ios: storeAddress(s.appStoreUrl.trim(), 'APP_STORE_URL', problems),
    android: storeAddress(s.playStoreUrl.trim(), 'PLAY_STORE_URL', problems),
  };
  return { apple, android, stores, on, problems };
}
