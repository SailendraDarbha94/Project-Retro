/** Invite links: what the site tells Apple and Google about the app, what the app is built to accept, where the app can be got, and what a store build is given. */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { APP_SCHEME, inviteHost, inviteLink } from '@retro/engine';
import { fetchFrom, ok } from './testkit.ts';

const { createApp } = await import('./app.ts');
const { ANDROID_PACKAGE, IOS_BUNDLE_ID, readAppLinks } = await import('./app-links.ts');
const { env } = await import('./env.ts');

// A stand-in for the built website, in a folder of its own that is removed at the end.
const tmp = mkdtempSync(join(tmpdir(), 'retro-links-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const PAGE = '<!doctype html><title>stand-in website</title><div id="root"></div>';
mkdirSync(join(tmp, 'web'));
writeFileSync(join(tmp, 'web', 'index.html'), PAGE);
const site = createApp({ webDir: join(tmp, 'web'), runtimeDir: join(tmp, 'never-built') });

const APPLE = '/.well-known/apple-app-site-association';
const GOOGLE = '/.well-known/assetlinks.json';
const NOTHING_SET = { appleTeamId: '', androidCerts: '', appStoreUrl: '', playStoreUrl: '' };
// Made up: no real team or certificate.
const TEAM = 'A1B2C3D4E5';
const CERT_ONE = Array.from({ length: 32 }, (_, i) => (i * 7 + 16).toString(16).padStart(2, '0').toUpperCase()).join(':');
const CERT_TWO = Array.from({ length: 32 }, (_, i) => (255 - i * 3).toString(16).padStart(2, '0').toUpperCase()).join(':');

// A developer's own .env may already name a team or a store. Every test starts from nothing set.
Object.assign(env.app, NOTHING_SET);
afterEach(() => void Object.assign(env.app, NOTHING_SET));

// ---------------------------------------------------------------- what the site tells Apple and Google

test('until its setting is filled in, each file is "not found", and never the website\'s page', async () => {
  for (const path of [APPLE, GOOGLE, '/.well-known/', '/.well-known/security.txt', '/.well-known/apple-app-site-association.json']) {
    const r = await fetchFrom(site, path);
    assert.equal(r.status, 404, path);
    assert.notEqual(r.text, PAGE, path);
    assert.match(String(r.headers['content-type']), /^application\/json/, path);
  }
  assert.deepEqual(readAppLinks(NOTHING_SET), { apple: null, android: null, stores: { ios: null, android: null }, on: [], problems: [] });
});

test('with the Apple team set, the site names the app and hands it invite addresses only', async () => {
  env.app.appleTeamId = ` ${TEAM.toLowerCase()} `;
  const r = await fetchFrom(site, APPLE);
  assert.equal(r.status, 200);
  // Apple refuses the file when it arrives as anything but JSON, or by way of a redirect.
  assert.match(String(r.headers['content-type']), /^application\/json/);
  assert.equal(r.headers['cache-control'], 'no-cache');
  assert.deepEqual(JSON.parse(r.text), {
    applinks: { details: [{ appIDs: [`${TEAM}.${IOS_BUNDLE_ID}`], components: [{ '/': '/join/????', comment: 'A room invite: /join/ and the four-letter code' }] }] },
  });
  // Setting one side says nothing about the other.
  assert.equal((await fetchFrom(site, GOOGLE)).status, 404);
  assert.deepEqual(readAppLinks(env.app).on, [`iPhone (team ${TEAM})`]);
});

test('with the Android certificates set, the site names the app and each certificate once', async () => {
  // As people paste them: with or without colons, in either case, with spaces, and the same one twice.
  env.app.androidCerts = `${CERT_ONE.toLowerCase()}, ${CERT_TWO.replaceAll(':', '')} ,${CERT_ONE},`;
  const r = await fetchFrom(site, GOOGLE);
  assert.equal(r.status, 200);
  assert.match(String(r.headers['content-type']), /^application\/json/);
  assert.deepEqual(JSON.parse(r.text), [
    { relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: [CERT_ONE, CERT_TWO] } },
  ]);
  assert.equal((await fetchFrom(site, APPLE)).status, 404);
  assert.deepEqual(readAppLinks(env.app).on, ['Android (2 certificates)']);
  assert.deepEqual(readAppLinks({ ...NOTHING_SET, androidCerts: CERT_ONE }).on, ['Android (1 certificate)']);
});

test('a setting that cannot be right leaves that side off and says why, rather than vouching for the wrong app', async () => {
  for (const team of ['A1B2C3D4E', 'A1B2C3D4E5F', 'A1B2-C3D4E', `${TEAM}.${IOS_BUNDLE_ID}`]) {
    const links = readAppLinks({ ...NOTHING_SET, appleTeamId: team });
    assert.equal(links.apple, null, team);
    assert.match(links.problems.join(), /^APPLE_TEAM_ID is not a team id/, team);
  }
  for (const certs of ['AB:CD', CERT_ONE.slice(3), `${CERT_ONE},not a fingerprint`, `${CERT_ONE} ${CERT_TWO}`, CERT_ONE.replace('1', 'G')]) {
    const links = readAppLinks({ ...NOTHING_SET, androidCerts: certs });
    assert.equal(links.android, null, certs);
    assert.match(links.problems.join(), /^ANDROID_CERT_SHA256 holds something that is not a SHA-256 fingerprint/, certs);
  }
  env.app.appleTeamId = 'not a team';
  env.app.androidCerts = 'AB:CD';
  assert.equal((await fetchFrom(site, APPLE)).status, 404);
  assert.equal((await fetchFrom(site, GOOGLE)).status, 404);
  assert.deepEqual(readAppLinks(env.app).on, []);
});

test('the invite address itself is a page of the website, for a phone that does not have the app', async () => {
  for (const path of ['/join/KZPW', '/join/kzpw', '/join/KZPW/', '/join/nonsense']) {
    const r = await fetchFrom(site, path);
    assert.equal(r.status, 200, path);
    assert.equal(r.text, PAGE, path);
  }
});

// ---------------------------------------------------------------- where the app can be got

test('the website is told where the app can be got, and nothing for a store the app is not in', async () => {
  // The same answer also says whether the server can send email, which recovery.test.ts looks at.
  assert.deepEqual((await ok(null, 'GET', '/app')).stores, { ios: null, android: null });
  env.app.appStoreUrl = 'https://apps.apple.com/app/id0000000000';
  assert.deepEqual((await ok(null, 'GET', '/app')).stores, { ios: 'https://apps.apple.com/app/id0000000000', android: null });
  env.app.playStoreUrl = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
  assert.deepEqual((await ok(null, 'GET', '/app')).stores.android, `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`);
  // Nothing but reading it is offered.
  assert.equal((await fetchFrom(site, '/api/app', 'POST')).status, 404);
});

test('a store address that is not https is left out and reported', () => {
  for (const bad of ['http://apps.apple.com/app/id0000000000', 'apps.apple.com/app/id0000000000', 'javascript:alert(1)', 'itms-apps://apps.apple.com/app/id0000000000']) {
    const links = readAppLinks({ ...NOTHING_SET, appStoreUrl: bad, playStoreUrl: bad });
    assert.deepEqual(links.stores, { ios: null, android: null }, bad);
    assert.deepEqual(links.problems.map((p) => p.split(' ')[0]), ['APP_STORE_URL', 'PLAY_STORE_URL'], bad);
  }
});

// ---------------------------------------------------------------- the app and the site agree

const mobile = fileURLToPath(new URL('../../mobile/', import.meta.url));
const appJson = JSON.parse(readFileSync(join(mobile, 'app.json'), 'utf8')).expo;
type Built = { ios: { associatedDomains?: string[] }; android: { intentFilters?: unknown[] } };
// The app's own config file. Its address is worked out here so that the server's type check does not follow it into the app.
const { default: appConfig } = (await import(pathToFileURL(join(mobile, 'app.config.ts')).href)) as { default(ctx: { config: unknown }): Built };
/** The app's config as a build would get it, with the build's two settings as given. Undefined is "not set". */
function builtFor(webUrl: string | undefined, appleTeam?: string): Built {
  const names = ['EXPO_PUBLIC_WEB_URL', 'APPLE_TEAM_ID'];
  const before = names.map((n) => process.env[n]);
  const set = (values: (string | undefined)[]) => names.forEach((n, i) => (values[i] === undefined ? delete process.env[n] : (process.env[n] = values[i])));
  set([webUrl, appleTeam]);
  try {
    return appConfig({ config: structuredClone(appJson) });
  } finally {
    set(before);
  }
}
const ANDROID_FILTER = (host: string) => ({ action: 'VIEW', autoVerify: true, data: [{ scheme: 'https', host, pathPattern: '/join/....' }], category: ['BROWSABLE', 'DEFAULT'] });

test('the site vouches for the app under the names the app is built with', () => {
  assert.equal(appJson.ios.bundleIdentifier, IOS_BUNDLE_ID);
  assert.equal(appJson.android.package, ANDROID_PACKAGE);
  assert.equal(appJson.scheme, APP_SCHEME);
});

test('built for a hosted site and an Apple team, the app accepts that site\'s invite addresses and nothing else of it', () => {
  const built = builtFor('https://Retro.Example.com/', TEAM);
  assert.deepEqual(built.ios.associatedDomains, ['applinks:retro.example.com']);
  assert.deepEqual(built.android.intentFilters, [ANDROID_FILTER('retro.example.com')]);
  // Everything else about the app is as app.json has it.
  const { associatedDomains: _domains, ...ios } = built.ios;
  const { intentFilters: _filters, ...android } = built.android;
  assert.deepEqual({ ...built, ios, android }, appJson);
});

test('without an Apple team the iPhone app claims no site, so a free Apple account can still sign it', () => {
  for (const team of [undefined, '', 'not a team', 'A1B2C3D4E', `${TEAM}X`]) {
    const built = builtFor('https://retro.example.com', team);
    assert.deepEqual(built.ios, appJson.ios, String(team));
    // Android needs no account for its half.
    assert.deepEqual(built.android.intentFilters, [ANDROID_FILTER('retro.example.com')], String(team));
  }
});

test('built without a hosted site, as in development, the app is exactly what app.json says', () => {
  for (const webUrl of [undefined, '', 'http://192.168.1.20:5173', 'http://localhost:5173', 'http://retro.example.com', 'https://retro.example.com:8443', 'https://retro.example.com/app']) {
    assert.deepEqual(builtFor(webUrl), appJson, String(webUrl));
    assert.deepEqual(builtFor(webUrl, TEAM), appJson, String(webUrl));
  }
});

test('the app is built for a site exactly when the Share button makes links to it', () => {
  for (const webUrl of ['https://retro.example.com', 'https://retro.example.com/', ' HTTPS://PLAY.retro-games.example.co.uk ', 'http://retro.example.com', 'https://localhost', 'https://retro.example.com:8443', 'https://retro.example.com/app', 'http://10.0.0.5:5173', '']) {
    const host = inviteHost(webUrl);
    const built = builtFor(webUrl, TEAM);
    assert.deepEqual(built.ios.associatedDomains, host ? [`applinks:${host}`] : undefined, webUrl);
    assert.deepEqual(built.android.intentFilters, host ? [ANDROID_FILTER(host)] : undefined, webUrl);
    assert.equal(inviteLink(webUrl, 'KZPW'), host ? `https://${host}/join/KZPW` : null, webUrl);
  }
});

// ---------------------------------------------------------------- the store build

// What Expo's cloud is told when it makes the build for the stores: the "production" profile in apps/mobile/eas.json.
const storeBuild = JSON.parse(readFileSync(join(mobile, 'eas.json'), 'utf8')).build.production as { env: Record<string, string | undefined> };

test('a store build is given one hosted site, as the game server and as the website', () => {
  const { EXPO_PUBLIC_API_URL: api, EXPO_PUBLIC_WEB_URL: web } = storeBuild.env;
  // An installed app has no bundler to find a server through. Built without an address it looks for the server on the phone itself.
  assert.ok(inviteHost(api ?? ''), `EXPO_PUBLIC_API_URL has to be an https address on a domain, with no port and nothing after it: ${api}`);
  // One process serves the API, the play page, the sockets and the website, and the site vouches for the app at that same address.
  assert.equal(web, api);
});

test('a store build accepts the invite addresses of the site it is given', () => {
  const { EXPO_PUBLIC_WEB_URL: web, APPLE_TEAM_ID: team } = storeBuild.env;
  const host = inviteHost(web ?? '');
  assert.ok(host);
  const built = builtFor(web, team);
  assert.deepEqual(built.android.intentFilters, [ANDROID_FILTER(host)]);
  // The iPhone app claims the site only when the build names the Apple team that signs it. Without the team, or with a
  // value that is not a team id, an invite link opens the website's page on an iPhone and not the app.
  assert.deepEqual(built.ios.associatedDomains, [`applinks:${host}`], `APPLE_TEAM_ID in eas.json has to be the team's ten letters and digits: ${team}`);
});

test('a store build goes to the Expo project that keeps its build numbers and its signing', () => {
  // The build tool finds the project by this id. Without it the tool offers to make a new project, and a new
  // project counts build numbers from 1 again, which Apple refuses for a version it already has a build 1 of.
  assert.match(appJson.extra?.eas?.projectId ?? '', /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
});

test('the first release is for iPhones only', () => {
  // The app has never been tried on an iPad. Support can be added in a later version; by developers' reports on
  // Apple's forum, an upload that drops a kind of device the released version supports is refused.
  assert.equal(appJson.ios.supportsTablet, false);
});
