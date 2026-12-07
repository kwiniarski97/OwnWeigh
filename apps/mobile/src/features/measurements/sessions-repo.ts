import { and, count, eq, isNull } from 'drizzle-orm';
import type { PhotoPose } from '@ow/shared';
import { insertOwn, softDeleteOwn, updateOwn } from '../../db/repo';
import { measurementEntries, measurementSessions, photos, type AppDb } from '../../db/schema';
import { listSessionPhotos } from '../photos/photo-repo';
import { getOwnType, type MeasurementValue } from './types-repo';

/** A photo captured in the form. The id is generated before capture, so the file name matches it. */
export type NewPhoto = { id: string; pose: PhotoPose | null; width: number; height: number };

export type SessionEdit = {
  /** A value updates or inserts the entry for its type, null clears it; types not mentioned keep theirs. */
  values: { typeId: string; valueCm: number | null }[];
  measuredAt: number;
  addPhotos: NewPhoto[];
  removePhotoIds: string[];
  /** New pose by attached photo id; photos not mentioned keep theirs. */
  poses?: Record<string, PhotoPose | null>;
};

function insertPhotos(
  db: AppDb,
  me: string,
  sessionId: string,
  takenAt: number,
  list: NewPhoto[],
  now: number,
): void {
  for (const p of list)
    insertOwn(
      db,
      'photos',
      { ownerId: me, takenAt, pose: p.pose, sessionId, width: p.width, height: p.height },
      now,
      p.id,
    );
}

function requireOwnType(db: AppDb, me: string, typeId: string): void {
  if (getOwnType(db, me, typeId) === null) throw new Error('measurement type not found');
}

/** Writes one session, its entries and its attached photos in one transaction. Returns the session id. */
export function saveMeasurementSession(
  db: AppDb,
  me: string,
  values: MeasurementValue[],
  measuredAt: number,
  photoList: NewPhoto[],
  now: number,
): string {
  if (values.length === 0) throw new Error('no values');
  return db.transaction((tx) => {
    const sessionId = insertOwn(tx, 'measurement_sessions', { ownerId: me, measuredAt }, now).id;
    for (const v of values) {
      requireOwnType(tx, me, v.typeId);
      insertOwn(
        tx,
        'measurement_entries',
        { ownerId: me, sessionId, typeId: v.typeId, valueCm: v.valueCm },
        now,
      );
    }
    insertPhotos(tx, me, sessionId, measuredAt, photoList, now);
    return sessionId;
  });
}

/** My live session with its live entries and photos, or null when it is not my live session. */
export function getOwnSession(db: AppDb, me: string, sessionId: string) {
  const session = db
    .select()
    .from(measurementSessions)
    .where(eq(measurementSessions.id, sessionId))
    .get();
  if (!session || session.deletedAt !== null || session.ownerId !== me) return null;
  const entries = db
    .select()
    .from(measurementEntries)
    .where(and(eq(measurementEntries.sessionId, sessionId), isNull(measurementEntries.deletedAt)))
    .all();

  // Only my rows: another person's record could name my session, and I must never edit or delete it.
  const own = listSessionPhotos(db, sessionId).filter((p) => p.ownerId === me);
  const mine = entries.filter((e) => e.ownerId === me);
  return { session, entries: mine, photos: own };
}

/**
 * Edits my session in one transaction. A new time moves the session and every attached photo; entries keep
 * their own rows. Throws 'no values' (and changes nothing) when no live entry would remain.
 */
export function updateMeasurementSession(
  db: AppDb,
  me: string,
  sessionId: string,
  edit: SessionEdit,
  now: number,
): { removedPhotoIds: string[] } {
  return db.transaction((tx) => {
    const current = getOwnSession(tx, me, sessionId);
    if (current === null) throw new Error('measurement session not found');
    const { session, entries } = current;

    const byType = new Map(entries.map((e) => [e.typeId, e]));
    const wanted = new Map(edit.values.map((v) => [v.typeId, v.valueCm]));
    for (const e of entries) {
      const next = wanted.get(e.typeId);
      if (next === null) softDeleteOwn(tx, 'measurement_entries', e.id, now);
      else if (next !== undefined && next !== e.valueCm)
        updateOwn(tx, 'measurement_entries', e.id, { valueCm: next }, now);
    }
    for (const [typeId, valueCm] of wanted) {
      if (valueCm === null || byType.has(typeId)) continue;
      requireOwnType(tx, me, typeId);
      insertOwn(tx, 'measurement_entries', { ownerId: me, sessionId, typeId, valueCm }, now);
    }

    const removing = new Set(edit.removePhotoIds);
    const removedPhotoIds: string[] = [];
    for (const p of current.photos) {
      if (removing.has(p.id)) {
        softDeleteOwn(tx, 'photos', p.id, now);
        removedPhotoIds.push(p.id);
      } else {
        const pose = edit.poses?.[p.id];
        const patch: { pose?: PhotoPose | null; takenAt?: number } = {};
        if (pose !== undefined && pose !== p.pose) patch.pose = pose;
        if (edit.measuredAt !== session.measuredAt) patch.takenAt = edit.measuredAt;
        if (Object.keys(patch).length > 0) updateOwn(tx, 'photos', p.id, patch, now);
      }
    }
    if (edit.measuredAt !== session.measuredAt)
      updateOwn(tx, 'measurement_sessions', sessionId, { measuredAt: edit.measuredAt }, now);
    insertPhotos(tx, me, sessionId, edit.measuredAt, edit.addPhotos, now);

    const left = tx
      .select({ n: count() })
      .from(measurementEntries)
      .where(
        and(
          eq(measurementEntries.sessionId, sessionId),
          eq(measurementEntries.ownerId, me),
          isNull(measurementEntries.deletedAt),
        ),
      )
      .get();
    if ((left?.n ?? 0) === 0) throw new Error('no values');
    return { removedPhotoIds };
  });
}

/** Soft-deletes my session with its entries and attached photos in one transaction. */
export function deleteMeasurementSession(
  db: AppDb,
  me: string,
  sessionId: string,
  now: number,
): { removedPhotoIds: string[] } {
  return db.transaction((tx) => {
    const current = getOwnSession(tx, me, sessionId);
    if (current === null) throw new Error('measurement session not found');
    for (const e of current.entries) softDeleteOwn(tx, 'measurement_entries', e.id, now);
    for (const p of current.photos) softDeleteOwn(tx, 'photos', p.id, now);
    softDeleteOwn(tx, 'measurement_sessions', sessionId, now);
    return { removedPhotoIds: current.photos.map((p) => p.id) };
  });
}

/** How many live photos my session has (for the delete confirmation). */
export function countSessionPhotos(db: AppDb, me: string, sessionId: string): number {
  return (
    db
      .select({ n: count() })
      .from(photos)
      .where(and(eq(photos.sessionId, sessionId), eq(photos.ownerId, me), isNull(photos.deletedAt)))
      .get()?.n ?? 0
  );
}
