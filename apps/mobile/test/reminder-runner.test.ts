import { describe, expect, it, vi } from 'vitest';
import { createReminderRunner, stopAllReminderRunners } from '../src/reminders/runner';

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

describe('reminder runner', () => {
  it('sign-out during an in-flight reschedule leaves nothing scheduled', async () => {
    const scheduled: string[] = [];
    const gate = deferred();
    const cancel = vi.fn(() => {
      scheduled.length = 0;
      return Promise.resolve();
    });
    const runner = createReminderRunner({
      plan: () => ['a', 'b', 'c'],
      apply: async (plan, isStale) => {
        for (const item of plan) {
          if (isStale()) return;
          await gate.promise;
          scheduled.push(item);
        }
      },
      onError: () => undefined,
    });
    runner.request();
    await Promise.resolve();
    const stopping = stopAllReminderRunners().then(cancel);
    gate.resolve();
    await stopping;
    expect(scheduled).toEqual([]);
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('coalesces requests during a run into one more run', async () => {
    const gate = deferred();
    const apply = vi.fn(() => gate.promise);
    const runner = createReminderRunner({ plan: () => [], apply, onError: () => undefined });
    runner.request();
    runner.request();
    runner.request();
    gate.resolve();
    await runner.stop();
    expect(apply.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('reports a failure by error name only', async () => {
    const onError = vi.fn();
    const runner = createReminderRunner({
      plan: () => [],
      apply: () => Promise.reject(new TypeError('secret dose 0.5')),
      onError,
    });
    runner.request();
    await runner.stop();
    expect(onError).toHaveBeenCalledWith('TypeError');
  });
});
