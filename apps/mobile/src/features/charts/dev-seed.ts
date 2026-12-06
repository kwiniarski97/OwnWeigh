import { insertOwn } from '../../db/repo';
import type { AppDb } from '../../db/schema';

const DAY_MS = 86_400_000;

/** Dev only: ~30 weigh-ins of mine over ~60 days, drifting down with a little noise, in one transaction. */
export function seedWeights(db: AppDb, me: string, now: number): number {
  const count = 30;
  db.transaction((tx) => {
    for (let i = 0; i < count; i++) {
      const daysAgo = 60 - i * 2;
      const noise = Math.sin(i * 1.7) * 0.6;
      insertOwn(
        tx,
        'weight_entries',
        {
          ownerId: me,
          measuredAt: now - daysAgo * DAY_MS,
          weightKg: Math.round((98 - i * 0.25 + noise) * 10) / 10,
          note: null,
        },
        now,
      );
    }
  });
  return count;
}
