import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn } from '../src/db/repo';
import {
  checkins,
  measurementEntries,
  measurementSessions,
  photos,
  shots,
  sideEffects,
  weightEntries,
} from '../src/db/schema';
import { savePhotos } from '../src/features/photos/photo-repo';
import { saveMeasurementSession } from '../src/features/measurements/sessions-repo';
import { deleteOwnItem } from '../src/features/timeline/delete-item';
import type { TimelineItem } from '../src/features/timeline/items';

const me = newId();
const other = newId();
const item = (
  kind: TimelineItem['kind'],
  entity: TimelineItem['entity'],
  id: string,
  ownerId: string,
  at = 1000,
): TimelineItem => ({ key: `${kind}:${id}`, kind, entity, id, ownerId, at, summary: {} });

describe('deleteOwnItem', () => {
  it('soft-deletes a weight and a shot', () => {
    const db = makeTestDb();
    const w = insertOwn(
      db,
      'weight_entries',
      { ownerId: me, weightKg: 90, measuredAt: 1, note: null },
      1,
    );
    const s = insertOwn(
      db,
      'shots',
      { ownerId: me, medicationId: newId(), takenAt: 2, doseMg: 0.5, site: 'arm_left', note: null },
      1,
    );
    deleteOwnItem(db, me, item('weight', 'weight_entries', w.id, me), 5);
    deleteOwnItem(db, me, item('shot', 'shots', s.id, me), 5);
    expect(db.select().from(weightEntries).where(eq(weightEntries.id, w.id)).get()?.deletedAt).toBe(
      5,
    );
    expect(db.select().from(shots).where(eq(shots.id, s.id)).get()?.deletedAt).toBe(5);
  });

  it('soft-deletes a check-in with its side effects', () => {
    const db = makeTestDb();
    const c = insertOwn(db, 'checkins', { ownerId: me, at: 1, mood: 3, note: null }, 1);
    const se = insertOwn(
      db,
      'side_effects',
      { ownerId: me, checkinId: c.id, tag: 'nausea', customName: null, severity: 2 },
      1,
    );
    deleteOwnItem(db, me, item('checkin', 'checkins', c.id, me), 5);
    expect(db.select().from(checkins).get()?.deletedAt).toBe(5);
    expect(db.select().from(sideEffects).where(eq(sideEffects.id, se.id)).get()?.deletedAt).toBe(5);
  });

  it('deleting a measurement item deletes the session, entries and photos', () => {
    const db = makeTestDb();
    const typeId = insertOwn(
      db,
      'measurement_types',
      { ownerId: me, key: null, customName: 'A', sortOrder: 0, archived: false },
      1,
    ).id;
    const photo = { id: newId(), pose: null, width: 10, height: 10 };
    const id = saveMeasurementSession(db, me, [{ typeId, valueCm: 80 }], 100, [photo], 1);
    const later = saveMeasurementSession(db, me, [{ typeId, valueCm: 79 }], 200, [], 1);
    const res = deleteOwnItem(db, me, item('measurement', 'measurement_sessions', id, me, 100), 5);
    expect(res.removedPhotoIds).toEqual([photo.id]);
    expect(
      db.select().from(measurementSessions).where(eq(measurementSessions.id, id)).get(),
    ).toMatchObject({ deletedAt: 5 });
    const entries = db.select().from(measurementEntries).all();
    expect(entries.find((e) => e.sessionId === id)?.deletedAt).toBe(5);
    expect(entries.find((e) => e.sessionId === later)?.deletedAt).toBeNull();
    expect(db.select().from(photos).get()?.deletedAt).toBe(5);
  });

  it('deleting a photo item deletes the whole group and returns ids', () => {
    const db = makeTestDb();
    const a = { id: newId(), pose: null, width: 30, height: 40 };
    const b = { id: newId(), pose: null, width: 30, height: 40 };
    const c = { id: newId(), pose: null, width: 30, height: 40 };
    savePhotos(db, me, [a, b], 100, 1);
    savePhotos(db, me, [c], 200, 1);
    const res = deleteOwnItem(db, me, item('photo', 'photos', a.id, me, 100), 5);
    expect([...res.removedPhotoIds].sort()).toEqual([a.id, b.id].sort());
    const rows = db.select().from(photos).all();
    expect(rows.find((r) => r.id === a.id)?.deletedAt).toBe(5);
    expect(rows.find((r) => r.id === b.id)?.deletedAt).toBe(5);
    expect(rows.find((r) => r.id === c.id)?.deletedAt).toBeNull();
    expect(
      deleteOwnItem(
        db,
        me,
        item(
          'weight',
          'weight_entries',
          insertOwn(
            db,
            'weight_entries',
            { ownerId: me, weightKg: 80, measuredAt: 1, note: null },
            1,
          ).id,
          me,
        ),
        5,
      ),
    ).toEqual({ removedPhotoIds: [] });
  });

  it('refuses rows that are not mine, changing nothing', () => {
    const db = makeTestDb();
    const w = insertOwn(
      db,
      'weight_entries',
      { ownerId: other, weightKg: 70, measuredAt: 1, note: null },
      1,
    );
    const c = insertOwn(db, 'checkins', { ownerId: other, at: 1, mood: 3, note: null }, 1);
    const m = insertOwn(db, 'measurement_sessions', { ownerId: other, measuredAt: 9 }, 1);
    expect(() => deleteOwnItem(db, me, item('weight', 'weight_entries', w.id, other), 5)).toThrow();
    // even when the item claims to be mine, the row is checked
    expect(() => deleteOwnItem(db, me, item('weight', 'weight_entries', w.id, me), 5)).toThrow();
    expect(() => deleteOwnItem(db, me, item('checkin', 'checkins', c.id, me), 5)).toThrow();
    expect(() =>
      deleteOwnItem(db, me, item('measurement', 'measurement_sessions', m.id, me, 9), 5),
    ).toThrow();
    expect(db.select().from(weightEntries).get()?.deletedAt).toBeNull();
    expect(db.select().from(checkins).get()?.deletedAt).toBeNull();
    expect(db.select().from(measurementSessions).get()?.deletedAt).toBeNull();
  });

  it('refuses dose changes', () => {
    const db = makeTestDb();
    expect(() =>
      deleteOwnItem(db, me, item('dose_change', 'dose_changes', newId(), me), 5),
    ).toThrow();
  });
});
