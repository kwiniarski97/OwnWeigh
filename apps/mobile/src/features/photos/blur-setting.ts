import { useEffect, useState } from 'react';
import { secureStorage } from '../../auth/secure-storage';
import type { KeyValueStorage } from '../../auth/token-store';

/** Per-phone setting, kept outside the account DB; sign-out leaves it alone. */
export const BLUR_KEY = 'ow.photoBlur';

/** Blur is on unless the stored value is exactly '0'; a read failure counts as on. */
export async function loadBlur(storage: KeyValueStorage): Promise<boolean> {
  try {
    return (await storage.getItem(BLUR_KEY)) !== '0';
  } catch {
    return true;
  }
}

export function saveBlur(storage: KeyValueStorage, on: boolean): Promise<void> {
  return storage.setItem(BLUR_KEY, on ? '1' : '0');
}

let current = true;
let loading: Promise<void> | null = null;
const listeners = new Set<(on: boolean) => void>();

function publish(on: boolean): void {
  current = on;
  for (const l of [...listeners]) l(on);
}

function ensureLoaded(): void {
  loading ??= loadBlur(secureStorage).then(publish);
}

function setBlur(on: boolean): void {
  publish(on);
  // Writes that fail keep the in-memory value for this run; the next start reads the stored one.
  saveBlur(secureStorage, on).catch(() => undefined);
}

/** Shared by every subscriber: loaded once from secure storage, blur on until loaded. */
export function useBlurSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(current);
  useEffect(() => {
    listeners.add(setOn);
    setOn(current);
    ensureLoaded();
    return () => {
      listeners.delete(setOn);
    };
  }, []);
  return [on, setBlur];
}
