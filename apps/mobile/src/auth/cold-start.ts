export type ColdStartDeps = {
  account: { serverUrl: string; userId: string };
  fetchConfig(serverUrl: string): Promise<{ ok: true } | { ok: false; error: string }>;
  getMe(): Promise<{ id: string }>;
  onAppTooOld(): void;
  /** The server now belongs to someone else: wipe local data and sign out. */
  onIdentityChanged(): Promise<void>;
};

/**
 * Once per cold start, in the background. Offline, unreachable and signed-out answers are ignored:
 * only a definite "different user" or "app too old" changes anything. Never rejects.
 */
export async function runColdStartChecks(deps: ColdStartDeps): Promise<void> {
  const config = (async () => {
    try {
      const res = await deps.fetchConfig(deps.account.serverUrl);
      if (!res.ok && res.error === 'app_too_old') deps.onAppTooOld();
    } catch {
      // ignore
    }
  })();
  const identity = (async () => {
    let me: { id: string };
    try {
      me = await deps.getMe();
    } catch {
      return;
    }
    if (me.id === deps.account.userId) return;
    try {
      await deps.onIdentityChanged();
    } catch {
      // ignore
    }
  })();
  await Promise.all([config, identity]);
}

/** Waits for `work`, but never longer than `ms`, and never rejects: a hung check must not block syncing. */
export async function settleWithin(work: Promise<unknown>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
