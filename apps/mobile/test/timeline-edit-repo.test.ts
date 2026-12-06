import { describe, expect, it } from 'vitest';
import { newId } from '@wr/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn } from '../src/db/repo';
import { measurementEntries, measurementTypes, shots } from '../src/db/schema';
import { getOwnShot, updateShot } from '../src/features/log/shot-defaults';
import {
  getOwnMeasurementGroup,
  updateMeasurementGroup,
} from '../src/features/measurements/types-repo';

const me = newId();
const other = newId();
const shotRow = (ownerId: string) => ({
  ownerId,
  medicationId: newId(),
  takenAt: 100,
  doseMg: 0.5,
  site: 'arm_left' as const,
  note: null,
});

describe('shot edit', () => {
  it('getOwnShot returns only my live shot', () => {
    const db = makeTestDb();
    const mine = insertOwn(db, 'shots', shotRow(me), 1);
    const theirs = insertOwn(db, 'shots', shotRow(other), 1);
    expect(getOwnShot(db, me, mine.id)?.id).toBe(mine.id);
    expect(getOwnShot(db, me, theirs.id)).toBeNull();
    expect(getOwnShot(db, me, newId())).toBeNull();
  });

  it('updateShot changes fields, keeps the medication, marks dirty', () => {
    const db = makeTestDb();
    const s = insertOwn(db, 'shots', shotRow(me), 1);
    updateShot(db, me, s.id, { takenAt: 300, doseMg: 1, site: 'thigh_left', note: 'x' }, 9);
    const row = db.select().from(shots).get()!;
    expect(row).toMatchObject({
      takenAt: 300,
      doseMg: 1,
      site: 'thigh_left',
      note: 'x',
      updatedAt: 9,
      dirty: 1,
    });
    expect(row.medicationId).toBe((s as unknown as { medicationId: string }).medicationId);
  });

  it("updateShot refuses someone else's shot", () => {
    const db = makeTestDb();
    const s = insertOwn(db, 'shots', shotRow(other), 1);
    expect(() =>
      updateShot(db, me, s.id, { takenAt: 1, doseMg: 1, site: 'arm_left', note: null }, 9),
    ).toThrow();
    expect(db.select().from(shots).get()?.doseMg).toBe(0.5);
  });
});

describe('measurement group edit', () => {
  const mk = (ownerId: string, typeId: string, measuredAt: number, valueCm: number) =>
    insertOwn(db0(), 'measurement_entries', { ownerId, typeId, measuredAt, valueCm }, 1);
  let current = makeTestDb();
  function db0() {
    return current;
  }
  const fresh = () => {
    current = makeTestDb();
    return current;
  };

  it('getOwnMeasurementGroup loads my live entries at that time only', () => {
    const db = fresh();
    const [t1, t2] = [newId(), newId()];
    const a = mk(me, t1, 100, 80);
    mk(me, t2, 100, 90);
    mk(me, t1, 200, 79);
    mk(other, t1, 100, 50);
    const group = getOwnMeasurementGroup(db, me, a.id)!;
    expect(group.measuredAt).toBe(100);
    expect(group.entries.map((e) => e.valueCm).sort()).toEqual([80, 90]);
  });

  it('refuses a group whose entry is not mine', () => {
    const db = fresh();
    const x = mk(other, newId(), 100, 50);
    expect(getOwnMeasurementGroup(db, me, x.id)).toBeNull();
    expect(() => updateMeasurementGroup(db, me, x.id, [], 100, 9)).toThrow();
  });

  it('updates changed, clears null, inserts new, all with the new measuredAt', () => {
    const db = fresh();
    const [t1, t2, t3] = [newId(), newId(), newId()];
    const a = mk(me, t1, 100, 80);
    mk(me, t2, 100, 90);
    // t3 type must exist for insert
    insertOwn(
      db,
      'measurement_types',
      { ownerId: me, key: null, customName: 'X', sortOrder: 0, archived: false },
      1,
    );
    const typeX = db.select().from(measurementTypes).get()!.id;
    updateMeasurementGroup(
      db,
      me,
      a.id,
      [
        { typeId: t1, valueCm: 81 },
        { typeId: t2, valueCm: null },
        { typeId: typeX, valueCm: 33 },
      ],
      500,
      9,
    );
    const rows = db.select().from(measurementEntries).all();
    const live = rows.filter((r) => r.deletedAt === null);
    expect(
      live
        .map((r) => [
          r.typeId === t1 ? 't1' : r.typeId === typeX ? 'x' : '?',
          r.valueCm,
          r.measuredAt,
        ])
        .sort(),
    ).toEqual([
      ['t1', 81, 500],
      ['x', 33, 500],
    ]);
    expect(rows.find((r) => r.typeId === t2)?.deletedAt).toBe(9);
    void t3;
  });

  it('moves untouched entries to the new time', () => {
    const db = fresh();
    const a = mk(me, newId(), 100, 80);
    updateMeasurementGroup(db, me, a.id, [], 700, 9);
    expect(db.select().from(measurementEntries).get()?.measuredAt).toBe(700);
  });
});
