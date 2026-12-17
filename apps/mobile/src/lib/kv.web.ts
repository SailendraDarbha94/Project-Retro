/** The browser build (used only while developing) keeps settings in the page's own storage. */
export const kv = {
  get: (key: string): string | null => (typeof localStorage === 'undefined' ? null : localStorage.getItem(key)),
  set: (key: string, value: string): void => localStorage.setItem(key, value),
};
