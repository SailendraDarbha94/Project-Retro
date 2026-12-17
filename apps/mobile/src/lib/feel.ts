import type { Buzz } from '@engine/prefs';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { getSettings } from './settings';

const { AndroidHaptics: A, ImpactFeedbackStyle: Impact, NotificationFeedbackType: Notice } = Haptics;

// Android's own effects are crisper than imitating Apple's, and follow the phone's touch-feedback setting.
const PLAY: Record<Buzz, () => Promise<void>> = {
  tap: () => (Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(A.Clock_Tick) : Haptics.selectionAsync()),
  press: () => (Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(A.Keyboard_Tap) : Haptics.impactAsync(Impact.Light)),
  light: () => Haptics.impactAsync(Impact.Soft),
  heavy: () => Haptics.impactAsync(Impact.Heavy),
  good: () => Haptics.notificationAsync(Notice.Success),
  bad: () => Haptics.notificationAsync(Notice.Warning),
};
const KINDS = Object.keys(PLAY) as Buzz[];

/** A small vibration, if the player's settings allow that kind. */
export function feel(kind: Buzz): void {
  const level = getSettings().haptics;
  if (Platform.OS === 'web' || level === 'off' || (level === 'buttons' && kind !== 'tap' && kind !== 'press')) return;
  PLAY[kind]().catch(() => undefined);
}

export const asBuzz = (v: unknown): Buzz | undefined => KINDS.find((k) => k === v);
