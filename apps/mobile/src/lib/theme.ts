import { Platform } from 'react-native';

/** The same night-arcade palette as the creator website. */
export const C = {
  bg: '#12122a',
  bg2: '#1b1b3a',
  bg3: '#27274f',
  deep: '#0b0b1c',
  ink: '#f4ecd8',
  dim: '#a9a5c6',
  line: '#3b3b6e',
  gold: '#f2c14e',
  teal: '#3ec6b8',
  coral: '#ef6f6c',
  green: '#63c74d',
  blue: '#6fb3ff',
  pink: '#ff77a8',
} as const;

export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
export const ACCENTS = [C.gold, C.teal, C.coral, C.green, C.blue, C.pink, '#b48cff', '#ff9f43'];
