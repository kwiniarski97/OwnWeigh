/** Serialises reschedule runs and lets sign-out stop them and wait until nothing is still being scheduled. */
export type RunnerDeps<P> = {
  plan: () => P;
  apply: (plan: P, isStale: () => boolean) => Promise<void>;
  /** Gets only the error name: never message text, which could carry health data. */
  onError: (name: string) => void;
};

export type ReminderRunner = {
  request(): void;
  /** Marks the runner stale and resolves once its in-flight run has ended. */
  stop(): Promise<void>;
};

const runners = new Set<ReminderRunner>();

/** Stops every runner (also ones already stopped but still finishing a run). */
export async function stopAllReminderRunners(): Promise<void> {
  await Promise.all([...runners].map((r) => r.stop()));
}

export function createReminderRunner<P>(deps: RunnerDeps<P>): ReminderRunner {
  let stale = false;
  let again = false;
  let inflight: Promise<void> | null = null;

  async function loop(): Promise<void> {
    do {
      again = false;
      if (stale) return;
      try {
        await deps.apply(deps.plan(), () => stale);
      } catch (e) {
        deps.onError(e instanceof Error ? e.name : 'Error');
      }
    } while (again);
  }

  const runner: ReminderRunner = {
    request() {
      if (stale) return;
      if (inflight) {
        again = true;
        return;
      }
      inflight = loop().finally(() => {
        inflight = null;
        if (stale) runners.delete(runner);
      });
    },
    async stop() {
      stale = true;
      await inflight;
      runners.delete(runner);
    },
  };
  runners.add(runner);
  return runner;
}
