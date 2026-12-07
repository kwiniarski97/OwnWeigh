import { describe, expect, it } from 'vitest';
import { MEASUREMENT_KEYS, builtinMeasurementTypeId, newId } from '@wr/shared';
import { makeTestDb } from './helpers/test-db';
import { hasOwnProfile, insertOwn, listDirty } from '../src/db/repo';
import { measurementTypes, profile, weightEntries } from '../src/db/schema';
import {
  saveProfile,
  validateProfileForm,
  todayLocalDate,
} from '../src/features/profile/profile-repo';

const me = newId();
const input = {
  heightCm: 178,
  startWeightKg: 92.4,
  startDate: '2026-12-06',
  goalWeightKg: 80,
};

describe('saveProfile', () => {
  it('twice gives one profile, six types and one start weight; second call updates the goal', () => {
    const db = makeTestDb();
    saveProfile(db, me, input, 1000);
    saveProfile(db, me, { ...input, goalWeightKg: 78 }, 2000);

    const profiles = db.select().from(profile).all();
    expect(profiles).toHaveLength(1);
    expect(profiles[0]).toMatchObject({
      id: me,
      goalWeightKg: 78,
      createdAt: 1000,
      updatedAt: 2000,
    });

    const types = db.select().from(measurementTypes).all();
    expect(types).toHaveLength(6);
    MEASUREMENT_KEYS.forEach((key, i) => {
      expect(types.find((t) => t.key === key)).toMatchObject({
        id: builtinMeasurementTypeId(me, key),
        sortOrder: i,
        archived: false,
        customName: null,
        ownerId: me,
      });
    });

    const weights = db.select().from(weightEntries).all();
    expect(weights).toHaveLength(1);
    expect(weights[0]).toMatchObject({
      weightKg: 92.4,
      measuredAt: new Date(2026, 11, 6, 8, 0, 0, 0).getTime(),
      ownerId: me,
    });
    expect(hasOwnProfile(db, me)).toBe(true);
  });

  it('editing every field updates the profile only and leaves the start weight entry alone', () => {
    const db = makeTestDb();
    saveProfile(db, me, input, 1000);
    saveProfile(
      db,
      me,
      { heightCm: 180, startWeightKg: 95, startDate: '2026-12-01', goalWeightKg: 75 },
      2000,
    );
    expect(db.select().from(profile).all()[0]).toMatchObject({
      heightCm: 180,
      startWeightKg: 95,
      startDate: '2026-12-01',
      goalWeightKg: 75,
      dirty: 1,
    });
    const weights = db.select().from(weightEntries).all();
    expect(weights).toHaveLength(1);
    expect(weights[0]).toMatchObject({ weightKg: 92.4, updatedAt: 1000 });
  });

  it('first save keeps a built-in type that already arrived by sync (no conflict, no un-archiving)', () => {
    const db = makeTestDb();
    const existing = insertOwn(
      db,
      'measurement_types',
      { ownerId: me, key: 'hips', customName: null, sortOrder: 9, archived: true },
      500,
    );
    expect(() => saveProfile(db, me, input, 1000)).not.toThrow();
    const rows = db.select().from(measurementTypes).all();
    expect(rows).toHaveLength(MEASUREMENT_KEYS.length);
    const hips = rows.find((r) => r.id === existing.id)!;
    expect(hips).toMatchObject({ archived: true, sortOrder: 9, updatedAt: 500 });
    expect(rows.filter((r) => r.id !== existing.id).every((r) => !r.archived)).toBe(true);
    expect(hasOwnProfile(db, me)).toBe(true);
  });

  it('marks everything dirty for sync', () => {
    const db = makeTestDb();
    saveProfile(db, me, input, 1000);
    expect(listDirty(db)).toHaveLength(8);
  });

  it('writes nothing when the input is invalid', () => {
    const db = makeTestDb();
    expect(() => saveProfile(db, me, { ...input, heightCm: 5 }, 1000)).toThrow();
    expect(db.select().from(profile).all()).toHaveLength(0);
    expect(db.select().from(measurementTypes).all()).toHaveLength(0);
    expect(db.select().from(weightEntries).all()).toHaveLength(0);
  });
});

describe('validateProfileForm', () => {
  const form = {
    heightCm: '178',
    startWeightKg: '92,4',
    startDate: '2026-12-06',
    goalWeightKg: '80',
  };
  it('accepts decimal commas', () => {
    expect(validateProfileForm(form)).toEqual({
      ok: true,
      value: { heightCm: 178, startWeightKg: 92.4, startDate: '2026-12-06', goalWeightKg: 80 },
    });
  });
  it('maps problems to i18n keys per field', () => {
    const r = validateProfileForm({
      heightCm: 'abc',
      startWeightKg: '5',
      startDate: '2026-02-30',
      goalWeightKg: '',
    });
    expect(r).toEqual({
      ok: false,
      errors: {
        heightCm: 'onboarding.profile.errors.number',
        startWeightKg: 'onboarding.profile.errors.startWeightKg.range',
        startDate: 'onboarding.profile.errors.date',
        goalWeightKg: 'onboarding.profile.errors.number',
      },
    });
  });
  it('todayLocalDate formats local YYYY-MM-DD', () => {
    expect(todayLocalDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});
