import type { PhotoKeyMode } from '../features/photos/encrypted-photo-fs';

export type KeyMode = PhotoKeyMode;

export type AccountDataDeps<T> = {
  open(dataKey: Uint8Array | null): T;
  close(t: T): void;
  seal(dataKey: Uint8Array): void | Promise<void>;
  unseal(dataKey: Uint8Array): void | Promise<void>;
  onChange(t: T | null): void;
};

export type AccountDataHolder<T> = {
  /** off → open plain, key → open keyed, locked → close. Nothing happens when already in that state. */
  reconcile(mode: KeyMode): Promise<void>;
  /** Closes, seals or unseals, and stays closed until the next reconcile. Rethrows the failure. */
  migrate(dir: 'seal' | 'unseal', dataKey: Uint8Array): Promise<void>;
  close(): Promise<void>;
  current(): T | null;
};

/**
 * Owns an account's data part (database and what is built on it) and opens or closes it as the lock changes.
 * Every call runs on one promise chain, in order, so a migration never races an open.
 */
export function createAccountDataHolder<T>(deps: AccountDataDeps<T>): AccountDataHolder<T> {
  let cur: T | null = null;
  let openAs: 'off' | 'key' | null = null;
  let chain: Promise<unknown> = Promise.resolve();

  function run<R>(fn: () => R | Promise<R>): Promise<R> {
    const next = chain.then(fn);
    chain = next.catch(() => undefined);
    return next;
  }

  function closeNow(): void {
    const t = cur;
    cur = null;
    openAs = null;
    if (t === null) return;
    try {
      deps.close(t);
    } catch {
      // already closed
    }
    deps.onChange(null);
  }

  return {
    reconcile: (mode) =>
      run(() => {
        if (mode.kind === 'locked') return closeNow();
        if (openAs === mode.kind && cur !== null) return;
        closeNow();
        try {
          cur = deps.open(mode.kind === 'key' ? mode.key : null);
          openAs = mode.kind;
        } catch {
          cur = null;
          openAs = null;
        }
        deps.onChange(cur);
      }),
    migrate: (dir, dataKey) =>
      run(async () => {
        closeNow();
        await (dir === 'seal' ? deps.seal(dataKey) : deps.unseal(dataKey));
      }),
    close: () => run(closeNow),
    current: () => cur,
  };
}
