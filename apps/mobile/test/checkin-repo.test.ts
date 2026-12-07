import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn, listDirty } from '../src/db/repo';
import { checkins, sideEffects } from '../src/db/schema';
import { getOwnCheckin, saveCheckin, updateCheckin } from '../src/features/log/checkin-repo';

const me = newId();
const other = newId();
const base = { at: 5000, mood: 4, note: null };

describe('saveCheckin', () => {
  it('inserts the check-in and its side effects, all dirty and mine', () => {
    const db = makeTestDb();
    const id = saveCheckin(
      db,
      me,
      {
        ...base,
        sideEffects: [
          { tag: 'nausea', severity: 2 },
          { tag: 'custom', customName: 'Szum w uszach', severity: 1 },
        ],
      },
      10,
    );
    const rows = db.select().from(sideEffects).all();
    expect(db.select().from(checkins).all()).toHaveLength(1);
    expect(rows).toHaveLength(2);
    expect(rows.every((r) => r.checkinId === id && r.ownerId === me)).toBe(true);
    expect(rows.find((r) => r.tag === 'nausea')?.customName).toBeNull();
    expect(listDirty(db)).toHaveLength(3);
  });

  it('writes nothing when a side effect is invalid', () => {
    const db = makeTestDb();
    expect(() =>
      saveCheckin(db, me, { ...base, sideEffects: [{ tag: 'custom', severity: 1 }] }, 10),
    ).toThrow();
    expect(db.select().from(checkins).all()).toHaveLength(0);
  });
});

describe('updateCheckin', () => {
  const two = [
    { tag: 'nausea' as const, severity: 2 as const },
    { tag: 'fatigue' as const, severity: 1 as const },
  ];

  it('soft-deletes removed side effects, keeps unchanged ones and updates changed severity', () => {
    const db = makeTestDb();
    const id = saveCheckin(db, me, { ...base, sideEffects: two }, 10);
    updateCheckin(
      db,
      me,
      id,
      { ...base, mood: 2, sideEffects: [{ tag: 'nausea', severity: 3 }] },
      20,
    );
    const rows = db.select().from(sideEffects).all();
    expect(rows).toHaveLength(2);
    const nausea = rows.find((r) => r.tag === 'nausea')!;
    expect(nausea).toMatchObject({ severity: 3, deletedAt: null, updatedAt: 20 });
    expect(rows.find((r) => r.tag === 'fatigue')).toMatchObject({ deletedAt: 20, dirty: 1 });
    expect(db.select().from(checkins).all()[0]?.mood).toBe(2);
  });

  it('does not rewrite a side effect whose severity is unchanged', () => {
    const db = makeTestDb();
    const id = saveCheckin(db, me, { ...base, sideEffects: two }, 10);
    updateCheckin(db, me, id, { ...base, sideEffects: two }, 20);
    const rows = db.select().from(sideEffects).all();
    expect(rows.every((r) => r.updatedAt === 10 && r.deletedAt === null)).toBe(true);
  });

  it('inserts new side effects and matches custom ones by name', () => {
    const db = makeTestDb();
    const id = saveCheckin(
      db,
      me,
      { ...base, sideEffects: [{ tag: 'custom', customName: 'A', severity: 1 }] },
      10,
    );
    updateCheckin(
      db,
      me,
      id,
      {
        ...base,
        sideEffects: [
          { tag: 'custom', customName: 'B', severity: 1 },
          { tag: 'headache', severity: 2 },
        ],
      },
      20,
    );
    const live = db
      .select()
      .from(sideEffects)
      .all()
      .filter((r) => r.deletedAt === null);
    expect(live.map((r) => r.customName ?? r.tag).sort()).toEqual(['B', 'headache']);
    expect(db.select().from(sideEffects).all()).toHaveLength(3);
  });

  it('refuses a missing, deleted or foreign check-in', () => {
    const db = makeTestDb();
    const foreign = insertOwn(db, 'checkins', { ownerId: other, ...base }, 1);
    expect(() => updateCheckin(db, me, foreign.id, { ...base, sideEffects: [] }, 5)).toThrow();
    expect(() => updateCheckin(db, me, newId(), { ...base, sideEffects: [] }, 5)).toThrow();
    expect(getOwnCheckin(db, me, foreign.id)).toBeNull();
    expect(db.select().from(checkins).all()[0]?.updatedAt).toBe(1);
  });

  it('is atomic: a bad side effect leaves everything unchanged', () => {
    const db = makeTestDb();
    const id = saveCheckin(db, me, { ...base, sideEffects: two }, 10);
    expect(() =>
      updateCheckin(
        db,
        me,
        id,
        { ...base, mood: 1, sideEffects: [{ tag: 'custom', severity: 1 }] },
        20,
      ),
    ).toThrow();
    expect(db.select().from(checkins).all()[0]?.mood).toBe(4);
    expect(
      db
        .select()
        .from(sideEffects)
        .all()
        .every((r) => r.deletedAt === null),
    ).toBe(true);
  });
});
