import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * app.json, plus what lets a room's invite link open the app.
 *
 * An invite is a web address on the site: https://<site>/join/<CODE>. A phone hands such an address to the
 * app only when the app was built naming the site it belongs to, and the site vouches for the app in
 * return (apps/server/src/app-links.ts). The site is EXPO_PUBLIC_WEB_URL, the setting the app already
 * uses to find the website, as it is when the app is built.
 *
 * While that is unset, or is not an https address on a real domain (as in development), nothing is added
 * and this is app.json unchanged. Expo Go takes no notice of either addition.
 *
 * The iPhone half is added only when the build is also given APPLE_TEAM_ID, the same value the server is
 * given. Apple lets an app claim a website only when a paid developer team signs it, and a build signed
 * with a free Apple account fails outright if it asks for this. Naming the team is how a build says that
 * it will be signed by one. Android has no such limit, so its half needs the site alone.
 *
 * The rule for the address is inviteHost in packages/engine/src/invite.ts, repeated here because this file
 * cannot read code from outside the app's folder. A test on the server holds the two together.
 */
function inviteHost(site: string | undefined): string | null {
  return /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/?$/i.exec((site ?? '').trim())?.[1].toLowerCase() ?? null;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  // app.json gives the name and everything else a build needs.
  const base = config as ExpoConfig;
  const host = inviteHost(process.env.EXPO_PUBLIC_WEB_URL);
  if (!host) return base;
  const signedByTeam = /^[A-Z0-9]{10}$/i.test((process.env.APPLE_TEAM_ID ?? '').trim());
  return {
    ...base,
    ios: signedByTeam ? { ...base.ios, associatedDomains: [...(base.ios?.associatedDomains ?? []), `applinks:${host}`] } : base.ios,
    android: {
      ...base.android,
      intentFilters: [
        ...(base.android?.intentFilters ?? []),
        // Only an invite, /join/ and four characters, comes to the app. Every other page of the site stays in the browser.
        { action: 'VIEW', autoVerify: true, data: [{ scheme: 'https', host, pathPattern: '/join/....' }], category: ['BROWSABLE', 'DEFAULT'] },
      ],
    },
  };
};
