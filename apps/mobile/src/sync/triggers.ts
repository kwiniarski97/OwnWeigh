import { onLocalWrite } from '../db/repo';
import type { SyncEngine } from './engine';

export const LOCAL_WRITE_DEBOUNCE_MS = 2000;

export type TriggerDeps = {
  /** Calls back whenever the app comes to the foreground. */
  subscribeAppState?: (onActive: () => void) => () => void;
  /** Calls back with the connectivity on every network state change. */
  subscribeNetwork?: (onChange: (connected: boolean) => void) => () => void;
  subscribeLocalWrite?: (listener: () => void) => () => void;
  /** False while syncing must not happen (the app is too old for the server). */
  shouldSync?: () => boolean;
  debounceMs?: number;
};

/** Syncs on start, on foreground, on reconnect and 2 s after the last local write. Returns the stop function. */
export function startSyncTriggers(engine: SyncEngine, deps: TriggerDeps = {}): () => void {
  const {
    subscribeAppState,
    subscribeNetwork,
    subscribeLocalWrite = onLocalWrite,
    shouldSync = () => true,
    debounceMs = LOCAL_WRITE_DEBOUNCE_MS,
  } = deps;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let wasConnected: boolean | null = null;

  const sync = (): void => {
    if (stopped || !shouldSync()) return;
    void engine.syncNow();
  };

  const offs: Array<() => void> = [];
  offs.push(
    subscribeLocalWrite(() => {
      if (stopped) return;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        sync();
      }, debounceMs);
    }),
  );
  if (subscribeAppState) offs.push(subscribeAppState(sync));
  if (subscribeNetwork)
    offs.push(
      subscribeNetwork((connected) => {
        const reconnected = wasConnected === false && connected;
        wasConnected = connected;
        if (reconnected) sync();
      }),
    );

  sync();

  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    for (const off of offs) off();
  };
}
