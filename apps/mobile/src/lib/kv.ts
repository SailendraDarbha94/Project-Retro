import Storage from 'expo-sqlite/kv-store';

/** Small values kept on this phone, readable at once when the app starts. */
export const kv = {
  get: (key: string): string | null => Storage.getItemSync(key),
  set: (key: string, value: string): void => Storage.setItemSync(key, value),
};
