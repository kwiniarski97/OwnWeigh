import { describe, expect, it } from 'vitest';
import { currentDose, newId } from '@wr/shared';
import { makeTestDb } from './helpers/test-db';
import { applyIncoming, listDirty } from '../src/db/repo';
import { doseChanges, medications } from '../src/db/schema';
import {
  changeDose,
  deleteDoseChange,
  listDoseChanges,
  setMedicationActive,
  sortDoseHistory,
  updateDoseChange,
  validateDoseInput,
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

describe('dose history management', () => {
  const day = 86_400_000;
  function seed() {
    const db = makeTestDb();
    const medId = createMedication(db, me, input, 1000);
    const first = db.select().from(doseChanges).all()[0];
    const secondId = changeDose(db, me, medId, 0.5, startMs + 7 * day, 2000);
    return { db, medId, first, secondId };
  }

  it('listDoseChanges returns live changes newest first', () => {
    const { db, medId, first, secondId } = seed();
    expect(listDoseChanges(db, medId).map((d) => d.id)).toEqual([secondId, first.id]);
  });

  it('updateDoseChange edits dose and date and marks the row dirty', () => {
    const { db, secondId } = seed();
    updateDoseChange(db, me, secondId, { doseMg: 0.75, effectiveFrom: startMs + 3 * day }, 3000);
    const row = db
      .select()
      .from(doseChanges)
      .all()
      .find((d) => d.id === secondId)!;
    expect(row).toMatchObject({
      doseMg: 0.75,
      effectiveFrom: startMs + 3 * day,
      updatedAt: 3000,
      dirty: 1,
    });
  });

  it('updateDoseChange refuses another owner and an invalid dose', () => {
    const { db, secondId } = seed();
    expect(() => updateDoseChange(db, newId(), secondId, { doseMg: 1 }, 3000)).toThrow();
    expect(() => updateDoseChange(db, me, secondId, { doseMg: -1 }, 3000)).toThrow();
  });

  it('deleteDoseChange soft-deletes a later change', () => {
    const { db, medId, first, secondId } = seed();
    deleteDoseChange(db, me, secondId, 3000);
    expect(listDoseChanges(db, medId).map((d) => d.id)).toEqual([first.id]);
    const row = db
      .select()
      .from(doseChanges)
      .all()
      .find((d) => d.id === secondId)!;
    expect(row.deletedAt).toBe(3000);
  });

  it('deleteDoseChange refuses the earliest change and another owner', () => {
    const { db, first, secondId } = seed();
    expect(() => deleteDoseChange(db, me, first.id, 3000)).toThrow();
    expect(() => deleteDoseChange(db, newId(), secondId, 3000)).toThrow();
  });

  it('after deleting later changes the remaining one is the earliest and stays', () => {
    const { db, first, secondId } = seed();
    deleteDoseChange(db, me, secondId, 3000);
    expect(() => deleteDoseChange(db, me, first.id, 4000)).toThrow();
  });
});

describe('setMedicationActive', () => {
  it('marks inactive and active again', () => {
    const db = makeTestDb();
    const id = createMedication(db, me, input, 1000);
    setMedicationActive(db, me, id, false, 2000);
    expect(db.select().from(medications).all()[0]).toMatchObject({ active: false, dirty: 1 });
    setMedicationActive(db, me, id, true, 3000);
    expect(db.select().from(medications).all()[0]).toMatchObject({ active: true, updatedAt: 3000 });
  });

  it('refuses another owner', () => {
    const db = makeTestDb();
    const id = createMedication(db, me, input, 1000);
    expect(() => setMedicationActive(db, newId(), id, false, 2000)).toThrow();
  });
});

describe('validateDoseInput', () => {
  it('accepts a decimal comma and rejects zero and text', () => {
    expect(validateDoseInput('0,5')).toBe(0.5);
    expect(validateDoseInput('0')).toBeNull();
    expect(validateDoseInput('abc')).toBeNull();
  });
});

describe('same-day dose correction', () => {
  const day = 86_400_000;
  it('one ordering for current dose, history and the protected earliest row', () => {
    const db = makeTestDb();
    const medId = createMedication(db, me, input, 1000);
    const original = db.select().from(doseChanges).all()[0]!;
    const correctionId = changeDose(db, me, medId, 0.5, startMs, 2000);
    const rows = db.select().from(doseChanges).all();
    // the later-created (higher id) row wins the current dose, whatever the row order
    expect(currentDose(rows, startMs + day)).toBe(0.5);
    expect(currentDose([...rows].reverse(), startMs + day)).toBe(0.5);
    // the history screen's order is the repo's order, so both agree on the earliest row
    const ui = sortDoseHistory([...rows].reverse());
    expect(ui.map((d) => d.id)).toEqual(listDoseChanges(db, medId).map((d) => d.id));
    const earliestId = ui[ui.length - 1]!.id;
    expect(earliestId).toBe(original.id);
    // that is the row the repo refuses to delete, and the correction can be deleted
    expect(() => deleteDoseChange(db, me, earliestId, 3000)).toThrow();
    deleteDoseChange(db, me, correctionId, 3000);
  });
});
