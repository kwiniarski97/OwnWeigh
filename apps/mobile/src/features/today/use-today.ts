import { useMemo } from 'react';
import { and, asc, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import type { AppDb } from '../../db/schema';
import {
  checkins,
  doseChanges,
  measurementEntries,
  measurementSessions,
  medications,
  photos,
  profile,
  shots,
  weightEntries,
} from '../../db/schema';
import { buildItems } from '../timeline/items';
import { buildTodayModel, TODAY_LATEST_COUNT, TREND_DAYS, type TodayModel } from './today-model';

/** Rows read per kind for "latest" (a measurement session is one item). */
const RECENT = TODAY_LATEST_COUNT;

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
  // Earliest reading of the last week: one row, cut off at a local midnight so the query keeps
  // its identity between minute ticks. Midnight TREND_DAYS calendar days back keeps the label
  // (calendar days to the latest reading, which is at most today) at TREND_DAYS or less.
  const weekStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - TREND_DAYS,
  ).getTime();
  const weekStartQ = useLiveQuery(
    db
      .select()
      .from(weightEntries)
      .where(
        and(
          eq(weightEntries.ownerId, ownerId),
          isNull(weightEntries.deletedAt),
          gte(weightEntries.measuredAt, weekStart),
        ),
      )
      .orderBy(asc(weightEntries.measuredAt))
      .limit(1),
    [ownerId, weekStart],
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
  const sessionsQ = useLiveQuery(
    db
      .select()
      .from(measurementSessions)
      .where(and(eq(measurementSessions.ownerId, ownerId), isNull(measurementSessions.deletedAt)))
      .orderBy(desc(measurementSessions.measuredAt))
      .limit(RECENT),
    [ownerId],
  );
  const photosQ = useLiveQuery(
    db
      .select()
      .from(photos)
      .where(and(eq(photos.ownerId, ownerId), isNull(photos.sessionId), isNull(photos.deletedAt)))
      .orderBy(desc(photos.takenAt))
      .limit(RECENT),
    [ownerId],
  );
  const sessionIds = sessionsQ.data.map((x) => x.id);
  const measQ = useLiveQuery(
    db
      .select()
      .from(measurementEntries)
      .where(
        and(
          eq(measurementEntries.ownerId, ownerId),
          inArray(measurementEntries.sessionId, sessionIds),
          isNull(measurementEntries.deletedAt),
        ),
      ),
    [ownerId, sessionIds.join(',')],
  );

  const all = [
    profileQ,
    weightsQ,
    weekStartQ,
    medsQ,
    shotsQ,
    doseQ,
    checkinsQ,
    sessionsQ,
    measQ,
    photosQ,
  ];
  const loaded = all.every((q) => !q.error && q.updatedAt !== undefined);

  const model = useMemo(() => {
    const shotsByMed: Record<string, typeof shotsQ.data> = {};
    for (const s of shotsQ.data) (shotsByMed[s.medicationId] ??= []).push(s);
    const p = profileQ.data[0];
    const w = weightsQ.data[0];
    const ws = weekStartQ.data[0];
    return buildTodayModel({
      profile: p ?? null,
      latestWeight: w ? { weightKg: w.weightKg, measuredAt: w.measuredAt } : null,
      weightCount: weightsQ.data.length,
      weekStartWeight: ws ? { weightKg: ws.weightKg, measuredAt: ws.measuredAt } : null,
      medications: medsQ.data,
      shotsByMed,
      doseChanges: doseQ.data,
      entries: buildItems({
        weights: weightsQ.data,
        sessions: sessionsQ.data,
        photos: photosQ.data,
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
    weekStartQ.data,
    medsQ.data,
    shotsQ.data,
    doseQ.data,
    checkinsQ.data,
    sessionsQ.data,
    measQ.data,
    photosQ.data,
    now,
  ]);

  return { model, loaded };
}
