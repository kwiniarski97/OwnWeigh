import { allowScreenCaptureAsync, preventScreenCaptureAsync } from 'expo-screen-capture';

const KEY = 'ow-lock';

/** FLAG_SECURE: hides the recents thumbnail and blocks screenshots while on. */
export function setSecureWindow(on: boolean): void {
  (on ? preventScreenCaptureAsync(KEY) : allowScreenCaptureAsync(KEY)).catch(() => undefined);
}
