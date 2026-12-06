/** Pure sign-out core: every side effect is injected, so it runs under vitest without native modules. */
export type SignOutDeps = {
  pendingCount(): number;
  stopTriggers(): void;
  disposeEngine(): void;
  resetStatus(): void;
  deleteDb(): void;
  clearTokens(): Promise<void>;
  clearAccount(): Promise<void>;
  /** Defaults to the registered hooks (Task 29 cancels notifications here). */
  /** Called once teardown has started, even if a later step throws: the session is gone either way. */
  release?(): void;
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
 * With unsynced changes and no `force` nothing changes and 'has_pending' comes back. Otherwise every
 * step runs even if an earlier one fails; the first failure is rethrown at the end.
 */
export async function performSignOut(
  deps: SignOutDeps,
  opts: { force: boolean },
): Promise<'done' | 'has_pending'> {
  if (!opts.force && deps.pendingCount() > 0) return 'has_pending';
  let failure: unknown = null;
  let started = false;
  const step = async (fn: () => void | Promise<void>): Promise<void> => {
    try {
      await fn();
    } catch (e) {
      failure ??= e;
    }
  };
  started = true;
  await step(() => deps.stopTriggers());
  await step(() => deps.disposeEngine());
  await step(() => deps.resetStatus());
  await step(() => deps.deleteDb());
  await step(() => deps.clearTokens());
  await step(() => deps.clearAccount());
  await step(() => (deps.runHooks ?? runSignOutHooks)());
  if (started) await step(() => deps.release?.());
  if (failure !== null) throw failure instanceof Error ? failure : new Error('sign-out failed');
  return 'done';
}
