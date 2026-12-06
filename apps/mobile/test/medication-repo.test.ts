import { describe, expect, it } from 'vitest';
import { currentDose, newId } from '@wr/shared';
import { makeTestDb } from './helpers/test-db';
import { applyIncoming, listDirty } from '../src/db/repo';
import { doseChanges, medications } from '../src/db/schema';
import {
  changeDose,
  createMedication,
  updateMedication,
  validateMedicationForm,
} from '../src/features/medication/medication-repo';

const me = newId();
const schedule = { type: 'weekly', weekday: 7, time: '18:00' } as const;
const input = { name: 'Ozempic', schedule, startedOn: '2026-12-06', doseMg: 0.25 };
const startMs = new Date(2026, 11, 6, 0, 0, 0, 0).getTime();

describe('createMedication', () => {
  it('creates one active medication and one initial dose change at startedOn 00:00 local', () => {
    const db = makeTestDb();
    const id = createMedication(db, me, input, 1000);
    const meds = db.select().from(medications).all();
    expect(meds).toHaveLength(1);
    expect(meds[0]).toMatchObject({ id, name: 'Ozempic', active: true, schedule, ownerId: me });
    const changes = db.select().from(doseChanges).all();
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ medicationId: id, doseMg: 0.25, effectiveFrom: startMs });
    expect(currentDose(changes, startMs + 1000)).toBe(0.25);
    expect(listDirty(db)).toHaveLength(2);
  });

  it('writes nothing when invalid', () => {
    const db = makeTestDb();
    expect(() => createMedication(db, me, { ...input, name: '' }, 1000)).toThrow();
    expect(db.select().from(medications).all()).toHaveLength(0);
    expect(db.select().from(doseChanges).all()).toHaveLength(0);
  });
});

describe('changeDose', () => {
  it('adds a history row; a future effectiveFrom does not change the current dose', () => {
    const db = makeTestDb();
    const id = createMedication(db, me, input, 1000);
    const future = startMs + 14 * 86_400_000;
    changeDose(db, me, id, 0.5, future, 2000);
    const changes = db.select().from(doseChanges).all();
    expect(changes).toHaveLength(2);
    expect(currentDose(changes, startMs + 86_400_000)).toBe(0.25);
    expect(currentDose(changes, future)).toBe(0.5);
  });
});

describe('updateMedication', () => {
  it('patches name, schedule and active', () => {
    const db = makeTestDb();
    const id = createMedication(db, me, input, 1000);
    const next = { type: 'every_n_days', n: 3, anchorDate: '2026-12-06', time: '09:30' } as const;
    updateMedication(db, me, id, { name: 'Mounjaro', schedule: next, active: false }, 2000);
    expect(db.select().from(medications).all()[0]).toMatchObject({
      name: 'Mounjaro',
      schedule: next,
      active: false,
      updatedAt: 2000,
    });
  });
});

describe('validateMedicationForm', () => {
  const form = { name: ' Ozempic ', doseMg: '0,25', startedOn: '2026-12-06', schedule };
  it('accepts a decimal comma and trims the name', () => {
    expect(validateMedicationForm(form)).toEqual({ ok: true, value: input });
  });
  it('maps problems to i18n keys', () => {
    expect(validateMedicationForm({ ...form, name: ' ', doseMg: 'x' })).toEqual({
      ok: false,
      errors: {
        name: 'onboarding.medication.errors.name',
        doseMg: 'onboarding.medication.errors.number',
      },
    });
    expect(validateMedicationForm({ ...form, doseMg: '0' })).toEqual({
      ok: false,
      errors: { doseMg: 'onboarding.medication.errors.dose' },
    });
    expect(
      validateMedicationForm({
        ...form,
        schedule: { type: 'every_n_days', n: 0, anchorDate: '2026-12-06', time: '09:00' },
      }),
    ).toEqual({ ok: false, errors: { schedule: 'onboarding.medication.errors.schedule' } });
  });
});

describe('rows owned by someone else', () => {
  it('updateMedication and changeDose refuse and write nothing', () => {
    const db = makeTestDb();
    const other = newId();
    const medId = newId();
    applyIncoming(db, [
      {
        entity: 'medications',
        id: medId,
        ownerId: other,
        createdAt: 1,
        updatedAt: 1,
        deletedAt: null,
        name: 'Cudzy',
        schedule,
        active: true,
        startedOn: '2026-12-06',
      },
    ]);
    expect(() => updateMedication(db, me, medId, { name: 'X' }, 2000)).toThrow();
    expect(() => changeDose(db, me, medId, 0.5, startMs, 2000)).toThrow();
    expect(db.select().from(medications).all()[0]?.name).toBe('Cudzy');
    expect(db.select().from(doseChanges).all()).toHaveLength(0);
  });
  it('refuse unknown ids', () => {
    const db = makeTestDb();
    expect(() => changeDose(db, me, newId(), 0.5, startMs, 2000)).toThrow();
  });
});
