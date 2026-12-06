import { currentDose, nextSite, shotFields, type Site } from '@wr/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { insertOwn, updateOwn } from '../../db/repo';
import { doseChanges, medications, shots, type AppDb } from '../../db/schema';
import { parseDecimal } from '../../i18n/format';

export type ShotDefaults = { doseMg: number | null; site: Site; takenAt: number };
export type ShotInput = {
  medicationId: string;
  takenAt: number;
  doseMg: number;
  site: Site;
  note: string | null;
};

/** The local db also holds other people's shared rows; only my live, active medications count. */
export function listActiveMedications(db: AppDb, me: string) {
  return db
    .select()
    .from(medications)
    .where(
      and(eq(medications.ownerId, me), eq(medications.active, true), isNull(medications.deletedAt)),
    )
    .all();
}

function assertOwnMedication(db: AppDb, me: string, id: string): void {
  const row = db.select().from(medications).where(eq(medications.id, id)).limit(1).all()[0];
  if (!row || row.deletedAt !== null || row.ownerId !== me)
    throw new Error('medication row not found');
}

/** Dose now, the site after my latest shot, and the time of logging. */
export function shotDefaults(
  db: AppDb,
  me: string,
  medicationId: string,
  now: number,
): ShotDefaults {
  const changes = db
    .select()
    .from(doseChanges)
    .where(and(eq(doseChanges.medicationId, medicationId), eq(doseChanges.ownerId, me)))
    .all();
  const last = db
    .select({ site: shots.site })
    .from(shots)
    .where(and(eq(shots.ownerId, me), isNull(shots.deletedAt)))
    .orderBy(desc(shots.takenAt))
    .limit(1)
    .all()[0];
  const lastSite = shotFields.site.safeParse(last?.site);
  return {
    doseMg: currentDose(changes, now),
    site: nextSite(lastSite.success ? lastSite.data : null),
    takenAt: now,
  };
}

/** Typed dose (decimal comma allowed) in mg, or null when it is not a valid dose. */
export function validateDoseInput(text: string): number | null {
  const value = parseDecimal(text);
  if (value === null) return null;
  return shotFields.doseMg.safeParse(value).success ? value : null;
}

/** Logs a shot of mine for one of my own medications. Returns the row id. */
export function saveShot(db: AppDb, me: string, input: ShotInput, now: number): string {
  assertOwnMedication(db, me, input.medicationId);
  return insertOwn(db, 'shots', { ownerId: me, ...input }, now).id;
}

/** The local db also holds other people's shared rows; only my own live shot may be edited. */
export function getOwnShot(db: AppDb, me: string, id: string) {
  const row = db.select().from(shots).where(eq(shots.id, id)).limit(1).all()[0];
  if (!row || row.deletedAt !== null || row.ownerId !== me) return null;
  return row;
}

/** Edits my shot. The medication stays as it was. */
export function updateShot(
  db: AppDb,
  me: string,
  id: string,
  input: Omit<ShotInput, 'medicationId'>,
  now: number,
): void {
  if (getOwnShot(db, me, id) === null) throw new Error('shot row not found');
  updateOwn(db, 'shots', id, input, now);
}
