import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { newId } from '@wr/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn } from '../src/db/repo';
import { checkins, measurementEntries, shots, sideEffects, weightEntries } from '../src/db/schema';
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

  it('soft-deletes the whole measurement group but not other times', () => {
    const db = makeTestDb();
    const mk = (typeId: string, measuredAt: number) =>
      insertOwn(db, 'measurement_entries', { ownerId: me, typeId, measuredAt, valueCm: 80 }, 1);
    const a = mk(newId(), 100);
    mk(newId(), 100);
    const later = mk(newId(), 200);
    deleteOwnItem(db, me, item('measurement', 'measurement_entries', a.id, me, 100), 5);
    const rows = db.select().from(measurementEntries).all();
    expect(rows.filter((r) => r.measuredAt === 100).every((r) => r.deletedAt === 5)).toBe(true);
    expect(rows.find((r) => r.id === later.id)?.deletedAt).toBeNull();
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
    const m = insertOwn(
      db,
      'measurement_entries',
      { ownerId: other, typeId: newId(), measuredAt: 9, valueCm: 1 },
      1,
    );
    expect(() => deleteOwnItem(db, me, item('weight', 'weight_entries', w.id, other), 5)).toThrow();
    // even when the item claims to be mine, the row is checked
    expect(() => deleteOwnItem(db, me, item('weight', 'weight_entries', w.id, me), 5)).toThrow();
    expect(() => deleteOwnItem(db, me, item('checkin', 'checkins', c.id, me), 5)).toThrow();
    expect(() =>
      deleteOwnItem(db, me, item('measurement', 'measurement_entries', m.id, me, 9), 5),
    ).toThrow();
    expect(db.select().from(weightEntries).get()?.deletedAt).toBeNull();
    expect(db.select().from(checkins).get()?.deletedAt).toBeNull();
    expect(db.select().from(measurementEntries).get()?.deletedAt).toBeNull();
  });

  it('refuses dose changes', () => {
    const db = makeTestDb();
    expect(() =>
      deleteOwnItem(db, me, item('dose_change', 'dose_changes', newId(), me), 5),
    ).toThrow();
  });
});
