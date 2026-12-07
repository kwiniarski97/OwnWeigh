import { compareDoseChanges, doseChangeFields, medicationFields, type Schedule } from '@ow/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { insertOwn, softDeleteOwn, updateOwn } from '../../db/repo';
import { doseChanges, medications, type AppDb } from '../../db/schema';
import { parseDecimal } from '../../i18n/format';

export type MedicationInput = {
  name: string;
  schedule: Schedule;
  startedOn: string;
  doseMg: number;
};

export type MedicationForm = {
  name: string;
  doseMg: string;
  startedOn: string;
  schedule: Schedule;
};
export type MedicationErrors = Partial<
  Record<'name' | 'doseMg' | 'startedOn' | 'schedule', string>
>;

/** 00:00 local on a YYYY-MM-DD date, in epoch ms. */
export function startOfDay(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

/** Creates an active medication and its first dose (effective from the start date), in one transaction. */
export function createMedication(
  db: AppDb,
  me: string,
  input: MedicationInput,
  now: number,
): string {
  const med = medicationFields;
  const parsed = {
    name: med.name.parse(input.name),
    schedule: med.schedule.parse(input.schedule),
    startedOn: med.startedOn.parse(input.startedOn),
    doseMg: doseChangeFields.doseMg.parse(input.doseMg),
  };
  return db.transaction((tx) => {
    const created = insertOwn(
      tx,
      'medications',
      {
        ownerId: me,
        name: parsed.name,
        schedule: parsed.schedule,
        active: true,
        startedOn: parsed.startedOn,
      },
      now,
    );
    insertOwn(
      tx,
      'dose_changes',
      {
        ownerId: me,
        medicationId: created.id,
        doseMg: parsed.doseMg,
        effectiveFrom: startOfDay(parsed.startedOn),
      },
      now,
    );
    return created.id;
  });
}

/** The local db also holds other people's shared rows; writes are only for the user's own live medication. */
function assertOwnMedication(db: AppDb, me: string, id: string): void {
  const row = db.select().from(medications).where(eq(medications.id, id)).limit(1).all()[0];
  if (!row || row.deletedAt !== null || row.ownerId !== me)
    throw new Error('medication row not found');
}

/** Records a dose change as a new history row; earlier rows are never edited. */
export function changeDose(
  db: AppDb,
  me: string,
  medicationId: string,
  doseMg: number,
  effectiveFrom: number,
  now: number,
): string {
  assertOwnMedication(db, me, medicationId);
  return insertOwn(db, 'dose_changes', { ownerId: me, medicationId, doseMg, effectiveFrom }, now)
    .id;
}

export function updateMedication(
  db: AppDb,
  me: string,
  id: string,
  patch: Partial<Pick<MedicationInput, 'name' | 'schedule'> & { active: boolean }>,
  now: number,
): void {
  assertOwnMedication(db, me, id);
  updateOwn(db, 'medications', id, patch, now);
}

/** Parses the typed form (decimal comma allowed) and maps problems to i18n keys, per field. */
export function validateMedicationForm(
  form: MedicationForm,
): { ok: true; value: MedicationInput } | { ok: false; errors: MedicationErrors } {
  const errors: MedicationErrors = {};
  const name = form.name.trim();
  if (!medicationFields.name.safeParse(name).success)
    errors.name = 'onboarding.medication.errors.name';
  const dose = parseDecimal(form.doseMg);
  if (dose === null) errors.doseMg = 'onboarding.medication.errors.number';
  else if (!doseChangeFields.doseMg.safeParse(dose).success)
    errors.doseMg = 'onboarding.medication.errors.dose';
  if (!medicationFields.startedOn.safeParse(form.startedOn).success)
    errors.startedOn = 'onboarding.medication.errors.date';
  if (!medicationFields.schedule.safeParse(form.schedule).success)
    errors.schedule = 'onboarding.medication.errors.schedule';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    value: { name, schedule: form.schedule, startedOn: form.startedOn, doseMg: dose as number },
  };
}

/** Marks a medication inactive or active again (there is no archived column). */
export function setMedicationActive(
  db: AppDb,
  me: string,
  id: string,
  active: boolean,
  now: number,
): void {
  updateMedication(db, me, id, { active }, now);
}

/** The one dose ordering, newest first: (effectiveFrom, id) descending. The last item is the protected earliest. */
export function sortDoseHistory<T extends { id: string; effectiveFrom: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => compareDoseChanges(b, a));
}

/** Live dose changes of one medication, newest effective date first. */
export function listDoseChanges(db: AppDb, medicationId: string) {
  return db
    .select()
    .from(doseChanges)
    .where(and(eq(doseChanges.medicationId, medicationId), isNull(doseChanges.deletedAt)))
    .orderBy(desc(doseChanges.effectiveFrom), desc(doseChanges.id))
    .all();
}

function getOwnDoseChange(db: AppDb, me: string, id: string) {
  const row = db.select().from(doseChanges).where(eq(doseChanges.id, id)).limit(1).all()[0];
  if (!row || row.deletedAt !== null || row.ownerId !== me)
    throw new Error('dose change row not found');
  return row;
}

/** Edits the dose or the effective date of one of my dose changes. */
export function updateDoseChange(
  db: AppDb,
  me: string,
  id: string,
  patch: { doseMg?: number; effectiveFrom?: number },
  now: number,
): void {
  getOwnDoseChange(db, me, id);
  updateOwn(db, 'dose_changes', id, patch, now);
}

/** Removes one of my dose changes. The earliest one stays: a medication always has a dose. */
export function deleteDoseChange(db: AppDb, me: string, id: string, now: number): void {
  db.transaction((tx) => {
    const row = getOwnDoseChange(tx, me, id);
    const history = listDoseChanges(tx, row.medicationId);
    // listDoseChanges is newest first, so the last item is the earliest.
    if (history[history.length - 1]?.id === id)
      throw new Error('the earliest dose change cannot be deleted');
    softDeleteOwn(tx, 'dose_changes', id, now);
  });
}

/** Typed dose in mg (decimal comma allowed) -> mg, or null when not a valid dose. */
export function validateDoseInput(text: string): number | null {
  const value = parseDecimal(text);
  if (value === null) return null;
  return doseChangeFields.doseMg.safeParse(value).success ? value : null;
}
