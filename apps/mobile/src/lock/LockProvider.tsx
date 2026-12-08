import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { subscribeAppStateChange } from '../sync/native-sources';
import { purgeDecryptedTempsNative } from './decrypted-temps';
import { createLockController, type LockController, type LockState } from './controller';
import { setSecureWindow } from './screen-capture';
import { nativeVault } from './vault-native';

export type LockApi = LockState &
  Omit<LockController, 'getState' | 'subscribe' | 'init' | 'dispose'>;

const LockContext = createContext<LockController | null>(null);

/** A failing purge must not break the start; the next lock or background retries. */
function safePurge(): void {
  try {
    purgeDecryptedTempsNative();
  } catch {
    // ignore
  }
}

export function LockProvider({ children }: { children: ReactNode }) {
  const ref = useRef<LockController | null>(null);
  ref.current ??= createLockController({
    vault: nativeVault,
    appState: subscribeAppStateChange,
    now: Date.now,
    // Runs synchronously inside lockNow and the background handler, so a fast freeze cannot skip it.
    purgeTemps: purgeDecryptedTempsNative,
  });
  const controller = ref.current;
  const status = useSyncExternalStore(controller.subscribe, () => controller.getState().status);

  useEffect(() => {
    safePurge(); // cold start, before the first unlock can happen
    void controller.init();
    return () => controller.dispose();
  }, [controller]);

  useEffect(() => {
    if (status === 'loading') return;
    setSecureWindow(status !== 'off');
  }, [status]);

  return <LockContext.Provider value={controller}>{children}</LockContext.Provider>;
}

export function useLock(): LockApi {
  const controller = useContext(LockContext);
  if (!controller) throw new Error('useLock outside LockProvider');
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  return { ...controller, ...state };
}

/** The controller itself, for code outside React that follows it (the session's data link). No re-render on change. */
export function useLockController(): LockController {
  const controller = useContext(LockContext);
  if (!controller) throw new Error('useLockController outside LockProvider');
  return controller;
}
