import { pendingCount, rejectedCount } from '../db/repo';
import type { AppDb } from '../db/schema';
import type { LockController } from '../lock/controller';
import { createAccountDataHolder } from './account-data';

/** The part of a signed-in account that needs the database: open only while the lock is off or unlocked. */
export type DataPart = {
  engine: { dispose(): void };
  /** Starts the sync triggers (once); they sync on start. */
  startTriggers(): void;
  stopTriggers(): void;
  triggersStarted(): boolean;
};

export type AccountDataLink<D> = {
  current(): D | null;
  /** Waits until the data follows the lock's current mode, then gives it (null while locked or loading). */
  ready(): Promise<D | null>;
  /** The cold-start checks settled: the triggers of the open data part (and of every later one) start. */
  markChecksSettled(): void;
  /** Stops following the lock and unregisters the db migrator (idempotent). The data stays as it is. */
  release(): void;
  close(): Promise<void>;
};

/**
 * Opens and closes an account's data part as the lock's dbMode changes, and registers the lock's database
 * migrator, which closes the data before converting the files. Pure: the native parts are injected.
 */
export function linkAccountData<D extends DataPart>(deps: {
  lock: Pick<
    LockController,
    'getState' | 'dbMode' | 'subscribe' | 'setDbMigrator' | 'getDbMigrator'
  >;
  /** Opens the database (`dataKey` null: plain) and builds what runs on it. */
  open(dataKey: Uint8Array | null): D;
  /** Closes the database, after the data part's triggers and engine stopped. */
  closeDb(): void;
  seal(dataKey: Uint8Array): void | Promise<void>;
  unseal(dataKey: Uint8Array): void | Promise<void>;
  onChange(d: D | null): void;
  checksSettled: boolean;
}): AccountDataLink<D> {
  const { lock } = deps;
  let settled = deps.checksSettled;
  const holder = createAccountDataHolder<D>({
    open: (k) => {
      const d = deps.open(k);
      if (settled) d.startTriggers();
      return d;
    },
    close: (d) => {
      try {
        d.stopTriggers();
        d.engine.dispose();
      } finally {
        deps.closeDb();
      }
    },
    seal: (k) => deps.seal(k),
    unseal: (k) => deps.unseal(k),
    onChange: (d) => deps.onChange(d),
  });

  const migrator = {
    seal: (k: Uint8Array) => holder.migrate('seal', k),
    unseal: (k: Uint8Array) => holder.migrate('unseal', k),
  };
  lock.setDbMigrator(migrator);

  const reconcile = (): Promise<void> => {
    if (lock.getState().status === 'loading') return Promise.resolve();
    const mode = lock.dbMode();
    if (mode.kind !== 'key') return holder.reconcile(mode);
    // A copy: the job may run after a lock has wiped the controller's key.
    const key = mode.key.slice();
    return holder.reconcile({ kind: 'key', key }).finally(() => key.fill(0));
  };
  let unsubscribe: (() => void) | null = lock.subscribe(() => void reconcile());
  void reconcile();

  return {
    current: () => holder.current(),
    async ready() {
      await reconcile();
      return holder.current();
    },
    markChecksSettled() {
      settled = true;
      holder.current()?.startTriggers();
    },
    release() {
      unsubscribe?.();
      unsubscribe = null;
      if (lock.getDbMigrator() === migrator) lock.setDbMigrator(null);
    },
    close: () => holder.close(),
  };
}

/** Sign-out's counts; with the data closed (locked) they cannot be read, so they count as pending. */
export function signOutCounts(
  db: AppDb | null,
  me: string,
): { pendingCount(): number; rejectedCount(): number } {
  return {
    pendingCount: () => (db ? pendingCount(db, me) : 1),
    rejectedCount: () => (db ? rejectedCount(db) : 0),
  };
}
