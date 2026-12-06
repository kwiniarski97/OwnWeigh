import { useMemo } from 'react';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import type { AppDb } from '../../db/schema';
import {
  checkins,
  doseChanges,
  measurementEntries,
  medications,
  profile,
  shots,
  weightEntries,
} from '../../db/schema';
import { buildItems } from '../timeline/items';
import { buildTodayModel, TODAY_LATEST_COUNT, type TodayModel } from './today-model';

/** Rows read per kind for "latest"; measurements get extra since several rows merge into one item. */
const RECENT = TODAY_LATEST_COUNT;
const RECENT_MEASUREMENTS = TODAY_LATEST_COUNT * 12;

/** Live Today model for one owner (me or someone who shares with me), from the local database. */
export function useToday(
  db: AppDb,
  ownerId: string,
  now: Date,
): { model: TodayModel; loaded: boolean } {
  const profileQ = useLiveQuery(
    db
      .select()
      .from(profile)
      .where(and(eq(profile.id, ownerId), isNull(profile.deletedAt)))
      .limit(1),
    [ownerId],
  );
  const weightsQ = useLiveQuery(
    db
      .select()
      .from(weightEntries)
      .where(and(eq(weightEntries.ownerId, ownerId), isNull(weightEntries.deletedAt)))
      .orderBy(desc(weightEntries.measuredAt))
      .limit(RECENT),
    [ownerId],
  );
  const medsQ = useLiveQuery(
    db
      .select()
      .from(medications)
      .where(and(eq(medications.ownerId, ownerId), isNull(medications.deletedAt))),
    [ownerId],
  );
  const shotsQ = useLiveQuery(
    db
      .select()
      .from(shots)
      .where(and(eq(shots.ownerId, ownerId), isNull(shots.deletedAt)))
      .orderBy(desc(shots.takenAt)),
    [ownerId],
  );
  const doseQ = useLiveQuery(
    db
      .select()
      .from(doseChanges)
      .where(and(eq(doseChanges.ownerId, ownerId), isNull(doseChanges.deletedAt))),
    [ownerId],
  );
  const checkinsQ = useLiveQuery(
    db
      .select()
      .from(checkins)
      .where(and(eq(checkins.ownerId, ownerId), isNull(checkins.deletedAt)))
      .orderBy(desc(checkins.at))
      .limit(RECENT),
    [ownerId],
  );
  const measQ = useLiveQuery(
    db
      .select()
      .from(measurementEntries)
      .where(and(eq(measurementEntries.ownerId, ownerId), isNull(measurementEntries.deletedAt)))
      .orderBy(desc(measurementEntries.measuredAt))
      .limit(RECENT_MEASUREMENTS),
    [ownerId],
  );

  const all = [profileQ, weightsQ, medsQ, shotsQ, doseQ, checkinsQ, measQ];
  const loaded = all.every((q) => !q.error && q.updatedAt !== undefined);

  const model = useMemo(() => {
    const shotsByMed: Record<string, typeof shotsQ.data> = {};
    for (const s of shotsQ.data) (shotsByMed[s.medicationId] ??= []).push(s);
    const p = profileQ.data[0];
    const w = weightsQ.data[0];
    return buildTodayModel({
      profile: p ?? null,
      latestWeight: w ? { weightKg: w.weightKg, measuredAt: w.measuredAt } : null,
      medications: medsQ.data,
      shotsByMed,
      doseChanges: doseQ.data,
      entries: buildItems({
        weights: weightsQ.data,
        measurements: measQ.data,
        shots: shotsQ.data.slice(0, RECENT),
        checkins: checkinsQ.data,
        doseChanges: doseQ.data,
      }),
      now,
    });
  }, [
    profileQ.data,
    weightsQ.data,
    medsQ.data,
    shotsQ.data,
    doseQ.data,
    checkinsQ.data,
    measQ.data,
    now,
  ]);

  return { model, loaded };
}
