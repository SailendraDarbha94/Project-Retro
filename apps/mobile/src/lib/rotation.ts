import * as ScreenOrientation from 'expo-screen-orientation';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { useSettings } from './settings';

/** Holds the screen the way the player chose. "auto" follows the phone, including its own rotation lock. */
export function useRotation(): void {
  const { rotation } = useSettings();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const { OrientationLock, lockAsync, unlockAsync } = ScreenOrientation;
    const set = rotation === 'auto' ? unlockAsync() : lockAsync(rotation === 'portrait' ? OrientationLock.PORTRAIT_UP : OrientationLock.LANDSCAPE);
    set.catch(() => undefined);
  }, [rotation]);
}
