import { and, eq } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import {
  checkins,
  doseChanges,
  measurementEntries,
  measurementSessions,
  measurementTypes,
  medications,
  photos,
  shots,
  sideEffects,
  weightEntries,
  type AppDb,
} from '../../db/schema';
import type { ItemRows } from './items';

/** Live rows of every kind for one owner (deleted ones are skipped by buildItems), plus type, side effect and medication names. */
export function useTimelineRows(db: AppDb, ownerId: string) {
  const w = useLiveQuery(
    db.select().from(weightEntries).where(eq(weightEntries.ownerId, ownerId)),
    [ownerId],
  );
  const ms = useLiveQuery(
    db.select().from(measurementSessions).where(eq(measurementSessions.ownerId, ownerId)),
    [ownerId],
  );
  const ph = useLiveQuery(db.select().from(photos).where(eq(photos.ownerId, ownerId)), [ownerId]);
  const m = useLiveQuery(
    db.select().from(measurementEntries).where(eq(measurementEntries.ownerId, ownerId)),
    [ownerId],
  );
  const s = useLiveQuery(db.select().from(shots).where(eq(shots.ownerId, ownerId)), [ownerId]);
  const c = useLiveQuery(db.select().from(checkins).where(eq(checkins.ownerId, ownerId)), [
    ownerId,
  ]);
  const d = useLiveQuery(db.select().from(doseChanges).where(eq(doseChanges.ownerId, ownerId)), [
    ownerId,
  ]);
  const types = useLiveQuery(
    db
      .select()
      .from(measurementTypes)
      .where(and(eq(measurementTypes.ownerId, ownerId))),
    [ownerId],
  );
  const se = useLiveQuery(
    db.select().from(sideEffects).where(eq(sideEffects.ownerId, ownerId)),
    [ownerId],
  );
  const meds = useLiveQuery(db.select().from(medications).where(eq(medications.ownerId, ownerId)), [
    ownerId,
  ]);
  const all = [w, ms, ph, m, s, c, d, types, se, meds];
  const rows: ItemRows = {
    weights: w.data,
    sessions: ms.data,
    photos: ph.data,
    measurements: m.data,
    shots: s.data,
    checkins: c.data,
    doseChanges: d.data,
    sideEffects: se.data,
  };
  return {
    rows,
    types: types.data,
    medications: meds.data,
    error: all.find((q) => q.error)?.error ?? null,
    loaded: all.every((q) => !q.error && q.updatedAt !== undefined),
  };
}
