import { Platform, useWindowDimensions } from 'react-native';

import { useSettings } from './settings';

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

export interface Look {
  smooth: boolean;
  /** Typeface for running text; the smooth look uses the phone's own. */
  font: string | undefined;
  /** Corner radius: square in the pixel look. */
  r(n: number): number;
  /** Border width. */
  bw: number;
}
export const LOOKS: Record<'pixel' | 'smooth', Look> = {
  pixel: { smooth: false, font: MONO, r: () => 0, bw: 2 },
  smooth: { smooth: true, font: undefined, r: (n) => n, bw: 1 },
};

/** How things are drawn: hard-edged pixels by default, or rounded and softer when the player prefers that. */
export const useLook = (): Look => LOOKS[useSettings().look];

/** True on a phone held sideways, where height is precious. */
export function useWide(): boolean {
  const { width, height } = useWindowDimensions();
  return width > height && height < 520;
}
