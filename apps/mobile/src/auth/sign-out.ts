/** Pure sign-out core: every side effect is injected, so it runs under vitest without native modules. */
export type SignOutDeps = {
  /** Rows not yet accepted by the server (dirty). */
  pendingCount(): number;
  /** Rows the server rejected: never stored there, so they would be lost too. */
  rejectedCount(): number;
  stopTriggers(): void;
  disposeEngine(): void;
  /** Unregisters the account's photo migrator from the lock, before its photo folders are purged. */
  releasePhotos(): void;
  /** Removes this account's data outside the DB (export files, scheduled and delivered reminders). Runs before deleteDb. */
  purgeTraces(): Promise<void>;
  resetStatus(): void;
  /** Closes the database if open, then deletes every file of it. */
  deleteDb(): void | Promise<void>;
  clearTokens(): Promise<void>;
  clearAccount(): Promise<void>;
  /** Called once teardown has started, even if a later step throws: the session is gone either way. */
  release?(): void;
  /** Defaults to the registered hooks (Task 29 cancels notifications here). */
  runHooks?: () => Promise<void>;
};

type Hook = () => void | Promise<void>;
const hooks = new Set<Hook>();

/** Registers something to run after sign-out has cleared everything (e.g. cancel reminders). */
export function registerSignOutHook(hook: Hook): () => void {
  hooks.add(hook);
  return () => {
    hooks.delete(hook);
  };
}

export async function runSignOutHooks(): Promise<void> {
  for (const h of [...hooks]) {
    try {
      await h();
    } catch {
      // a failing hook must not leave the account half signed out
    }
  }
}

/**
 * With unsynced or rejected changes and no `force` nothing changes and 'has_pending' comes back. Otherwise every
 * step runs even if an earlier one fails; the first failure is rethrown at the end.
 */
export async function performSignOut(
  deps: SignOutDeps,
  opts: { force: boolean },
): Promise<'done' | 'has_pending'> {
  if (!opts.force && deps.pendingCount() + deps.rejectedCount() > 0) return 'has_pending';
  let failure: unknown = null;
  const step = async (fn: () => void | Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      failure ??= e;
    }
  };
  await step(() => deps.stopTriggers());
  await step(() => deps.disposeEngine());
  await step(() => deps.releasePhotos());
  await step(() => deps.purgeTraces());
  await step(() => deps.resetStatus());
  await step(() => deps.deleteDb());
  await step(() => deps.clearTokens());
  await step(() => deps.clearAccount());
  await step(() => (deps.runHooks ?? runSignOutHooks)());
  await step(() => deps.release?.());
  if (failure !== null) throw failure instanceof Error ? failure : new Error('sign-out failed');
  return 'done';
}
