import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { newId } from '@wr/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn, listDirty } from '../src/db/repo';
import { weightEntries } from '../src/db/schema';
import {
  getOwnWeight,
  latestWeightKg,
  saveWeight,
  validateWeightInput,
} from '../src/features/log/weight-repo';

const me = newId();
const other = newId();
const w = (ownerId: string, weightKg: number, measuredAt: number) => ({
  ownerId,
  weightKg,
  measuredAt,
  note: null,
});

describe('validateWeightInput', () => {
  it('accepts a decimal comma', () => {
    expect(validateWeightInput('91,8')).toBe(91.8);
    expect(validateWeightInput(' 92.4 ')).toBe(92.4);
  });
  it('rejects junk, empty and out-of-range values', () => {
    for (const s of ['abc', '', '0', '-5', '19,9', '400,1', '9e2'])
      expect(validateWeightInput(s)).toBeNull();
  });
});

describe('latestWeightKg', () => {
  it('is my newest non-deleted weight by measuredAt, ignoring other owners', () => {
    const db = makeTestDb();
    insertOwn(db, 'weight_entries', w(me, 90, 1000), 1);
    const newest = insertOwn(db, 'weight_entries', w(me, 92.4, 3000), 2);
    insertOwn(db, 'weight_entries', w(other, 70, 9000), 3);
    expect(latestWeightKg(db, me)).toBe(92.4);
    db.update(weightEntries).set({ deletedAt: 5 }).where(eq(weightEntries.id, newest.id)).run();
    expect(latestWeightKg(db, me)).toBe(90);
  });
  it('is null with no weights', () => {
    expect(latestWeightKg(makeTestDb(), me)).toBeNull();
  });
});

describe('getOwnWeight / saveWeight', () => {
  it('inserts a new own row', () => {
    const db = makeTestDb();
    const id = saveWeight(db, me, undefined, { weightKg: 91.8, measuredAt: 5000, note: 'x' }, 10);
    expect(db.select().from(weightEntries).all()[0]).toMatchObject({
      id,
      ownerId: me,
      weightKg: 91.8,
      note: 'x',
    });
    expect(listDirty(db)).toHaveLength(1);
  });
  it('updates an own row', () => {
    const db = makeTestDb();
    const row = insertOwn(db, 'weight_entries', w(me, 90, 1000), 1);
    saveWeight(db, me, row.id, { weightKg: 89.5, measuredAt: 1000, note: null }, 20);
    expect(getOwnWeight(db, me, row.id)).toMatchObject({ weightKg: 89.5, updatedAt: 20 });
  });
  it('refuses missing, deleted and foreign rows', () => {
    const db = makeTestDb();
    const foreign = insertOwn(db, 'weight_entries', w(other, 80, 1000), 1);
    const input = { weightKg: 79, measuredAt: 1000, note: null };
    expect(() => saveWeight(db, me, foreign.id, input, 2)).toThrow();
    expect(() => saveWeight(db, me, newId(), input, 2)).toThrow();
    expect(getOwnWeight(db, me, foreign.id)).toBeNull();
    const mine = insertOwn(db, 'weight_entries', w(me, 80, 1000), 1);
    db.update(weightEntries).set({ deletedAt: 5 }).where(eq(weightEntries.id, mine.id)).run();
    expect(() => saveWeight(db, me, mine.id, input, 2)).toThrow();
    expect(getOwnWeight(db, me, mine.id)).toBeNull();
    expect(
      db
        .select()
        .from(weightEntries)
        .all()
        .find((r) => r.id === foreign.id)?.weightKg,
    ).toBe(80);
  });
});
