import { useEffect, useState } from 'react';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { reachedMilestones, type Milestone } from '@wr/shared';
import type { AppDb } from '../../db/schema';
import { profile, shots, weightEntries } from '../../db/schema';
import { getSeenMilestones, setSeenMilestones } from '../../db/repo';
import { pickMilestone } from './milestone-pick';

/**
 * The milestone to react to, from MY data only (profile, latest weight, earliest shot), never someone else's.
 * Every reached id is stored as seen the moment one is picked, so it shows once.
 */
export function useMilestone(db: AppDb, me: string, now: number): [Milestone | null, () => void] {
  const profileQ = useLiveQuery(
    db
      .select()
      .from(profile)
      .where(and(eq(profile.id, me), isNull(profile.deletedAt)))
      .limit(1),
    [me],
  );
  const weightQ = useLiveQuery(
    db
      .select()
      .from(weightEntries)
      .where(and(eq(weightEntries.ownerId, me), isNull(weightEntries.deletedAt)))
      .orderBy(desc(weightEntries.measuredAt))
      .limit(1),
    [me],
  );
  const shotQ = useLiveQuery(
    db
      .select()
      .from(shots)
      .where(and(eq(shots.ownerId, me), isNull(shots.deletedAt)))
      .orderBy(asc(shots.takenAt))
      .limit(1),
    [me],
  );
  const [shown, setShown] = useState<Milestone | null>(null);

  const loaded = [profileQ, weightQ, shotQ].every((q) => !q.error && q.updatedAt !== undefined);
  const p = profileQ.data[0];
  const currentKg = weightQ.data[0]?.weightKg ?? null;
  const firstShotAt = shotQ.data[0]?.takenAt ?? null;

  useEffect(() => {
    if (!loaded || !p) return;
    const reached = reachedMilestones({
      startWeightKg: p.startWeightKg,
      goalWeightKg: p.goalWeightKg,
      currentKg,
      firstShotAt,
      now,
    });
    const picked = pickMilestone(reached, getSeenMilestones(db));
    if (!picked.show) return;
    setSeenMilestones(db, picked.seen);
    setShown(picked.show);
  }, [db, loaded, p?.startWeightKg, p?.goalWeightKg, currentKg, firstShotAt, now]);

  return [shown, () => setShown(null)];
}
