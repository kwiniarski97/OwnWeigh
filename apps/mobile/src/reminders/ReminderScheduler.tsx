import { useEffect } from 'react';
import { useSession, registerSignOutHook } from '../auth/session';
import { onLocalWrite } from '../db/repo';
import { buildReminderPlan } from './plan';
import { loadPlanInput } from './rules-repo';
import {
  cancelAllReminders,
  ensureChannel,
  installForegroundHandler,
  rescheduleAll,
} from './scheduler';

const DEBOUNCE_MS = 1000;

/** Renders nothing. Keeps the scheduled notifications equal to the plan for the signed-in user. */
export function ReminderScheduler() {
  const { account, db, engine } = useSession();
  const me = account?.userId ?? null;

  useEffect(() => {
    installForegroundHandler();
    void ensureChannel().catch(() => undefined);
    return registerSignOutHook(cancelAllReminders);
  }, []);

  useEffect(() => {
    if (!db || !me) return;
    let stale = false;
    let running = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    async function run() {
      // One reschedule at a time; a request during a run triggers one more run.
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        do {
          again = false;
          if (stale || !db || !me) return;
          try {
            const plan = buildReminderPlan(loadPlanInput(db, me, new Date()));
            await rescheduleAll(plan, () => stale);
          } catch {
            // scheduling is best effort; the next trigger tries again
          }
        } while (again);
      } finally {
        running = false;
      }
    }

    function later() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void run(), DEBOUNCE_MS);
    }

    void run();
    const offWrite = onLocalWrite(later);
    const offSynced = engine?.onSynced(later);
    return () => {
      stale = true;
      if (timer) clearTimeout(timer);
      offWrite();
      offSynced?.();
    };
  }, [db, me, engine]);

  return null;
}
