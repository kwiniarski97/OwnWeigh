import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn } from '../src/db/repo';
import { shots } from '../src/db/schema';
import { getOwnShot, updateShot } from '../src/features/log/shot-defaults';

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
