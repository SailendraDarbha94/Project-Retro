import * as WebBrowser from 'expo-web-browser';
import { Alert } from 'react-native';

import { WEB } from './api';

/** The pages of the website that the app links to: who runs Project Retro and under which rules, and where a forgotten password is reset. */
export type SitePage = '/privacy' | '/terms' | '/contact' | '/forgot-password';

/** Shows one of those pages in the in-app browser, the way the profile screen opens the creator studio. */
export function openSite(page: SitePage): void {
  const url = `${WEB}${page}`;
  // A phone with no browser to show it in still gets told where the page is.
  WebBrowser.openBrowserAsync(url).catch(() => Alert.alert('Could not open that page', `You can read it at ${url}`));
}
