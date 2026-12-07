import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn } from '../src/db/repo';
import { measurementTypes } from '../src/db/schema';
import {
  addCustomType,
  archiveType,
  listActiveTypes,
  listOwnTypes,
  restoreType,
  validateCmInput,
} from '../src/features/measurements/types-repo';

const me = newId();
const other = newId();

function seedBuiltins(db: ReturnType<typeof makeTestDb>, ownerId: string) {
  (['waist', 'hips', 'chest', 'neck', 'upper_arm', 'thigh'] as const).forEach((key, i) =>
    insertOwn(
      db,
      'measurement_types',
      { ownerId, key, customName: null, sortOrder: i, archived: false },
      1,
    ),
  );
}

describe('types-repo', () => {
  it('addCustomType puts the new type last, trimmed, owned by me', () => {
    const db = makeTestDb();
    seedBuiltins(db, me);
    const id = addCustomType(db, me, '  Łydka ', 5);
    const list = listActiveTypes(db, me);
    expect(list).toHaveLength(7);
    expect(list[6]).toMatchObject({
      id,
      customName: 'Łydka',
      key: null,
      sortOrder: 6,
      ownerId: me,
    });
  });

  it('rejects empty and over-long names', () => {
    const db = makeTestDb();
    expect(() => addCustomType(db, me, '   ', 1)).toThrow();
    expect(() => addCustomType(db, me, 'x'.repeat(61), 1)).toThrow();
  });

  it('excludes archived, deleted and other owners types', () => {
    const db = makeTestDb();
    seedBuiltins(db, me);
    seedBuiltins(db, other);
    const id = addCustomType(db, me, 'Łydka', 5);
    archiveType(db, me, id, 6);
    const list = listActiveTypes(db, me);
    expect(list).toHaveLength(6);
    expect(list.every((t) => t.ownerId === me)).toBe(true);
  });

  it('archiveType refuses missing, deleted and foreign rows', () => {
    const db = makeTestDb();
    seedBuiltins(db, other);
    const foreign = db.select().from(measurementTypes).all()[0].id;
    expect(() => archiveType(db, me, foreign, 2)).toThrow();
    expect(() => archiveType(db, me, newId(), 2)).toThrow();
    const id = addCustomType(db, me, 'A', 1);
    db.update(measurementTypes).set({ deletedAt: 3 }).where(eq(measurementTypes.id, id)).run();
    expect(() => archiveType(db, me, id, 4)).toThrow();
    const foreignRow = db
      .select()
      .from(measurementTypes)
      .where(eq(measurementTypes.id, foreign))
      .all()[0];
    expect(foreignRow.archived).toBe(false);
  });

  it('validateCmInput uses decimal comma and shared limits', () => {
    expect(validateCmInput('90,5')).toBe(90.5);
    for (const s of ['', 'abc', '0', '-1', '300,1']) expect(validateCmInput(s)).toBeNull();
  });
});

describe('restoreType and listOwnTypes', () => {
  it('restores an archived type of mine', () => {
    const db = makeTestDb();
    seedBuiltins(db, me);
    const id = addCustomType(db, me, 'Łydka', 5);
    archiveType(db, me, id, 6);
    expect(listActiveTypes(db, me)).toHaveLength(6);
    expect(listOwnTypes(db, me)).toHaveLength(7);
    restoreType(db, me, id, 7);
    expect(listActiveTypes(db, me)).toHaveLength(7);
    const row = db.select().from(measurementTypes).where(eq(measurementTypes.id, id)).get()!;
    expect(row).toMatchObject({ archived: false, updatedAt: 7, dirty: 1 });
  });

  it('refuses another owner and unknown ids', () => {
    const db = makeTestDb();
    seedBuiltins(db, other);
    const theirs = listOwnTypes(db, other)[0];
    archiveType(db, other, theirs.id, 2);
    expect(listOwnTypes(db, me)).toHaveLength(0);
    expect(() => restoreType(db, me, theirs.id, 3)).toThrow();
    expect(() => restoreType(db, me, newId(), 3)).toThrow();
  });
});
