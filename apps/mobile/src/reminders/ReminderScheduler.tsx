import { useEffect } from 'react';
import { useSession, registerSignOutHook } from '../auth/session';
import { onLocalWrite } from '../db/repo';
import { buildReminderPlan } from './plan';
import { createReminderRunner, stopAllReminderRunners } from './runner';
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
    // Stop every run and wait for it before cancelling, so nothing of this account is scheduled afterwards.
    return registerSignOutHook(async () => {
      await stopAllReminderRunners();
      await cancelAllReminders();
    });
  }, []);

  useEffect(() => {
    if (!db || !me) return;
    const runner = createReminderRunner({
      plan: () => buildReminderPlan(loadPlanInput(db, me, new Date())),
      apply: rescheduleAll,
      // Scheduling is best effort; the next trigger tries again. Only the error name is logged.
      onError: (name) => console.warn('reminder reschedule failed:', name),
    });
    let timer: ReturnType<typeof setTimeout> | null = null;
    function later() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => runner.request(), DEBOUNCE_MS);
    }
    runner.request();
    const offWrite = onLocalWrite(later);
    const offSynced = engine?.onSynced(later);
    return () => {
      if (timer) clearTimeout(timer);
      offWrite();
      offSynced?.();
      void runner.stop();
    };
  }, [db, me, engine]);

  return null;
}
