import { measurementEntryFields, measurementTypeFields } from '@wr/shared';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { insertOwn, updateOwn } from '../../db/repo';
import { measurementTypes, type AppDb } from '../../db/schema';
import { parseDecimal } from '../../i18n/format';

export type MeasurementValue = { typeId: string; valueCm: number };

/** Typed centimetres (decimal comma allowed) -> cm, or null when not a valid measurement. */
export function validateCmInput(text: string): number | null {
  const value = parseDecimal(text);
  if (value === null) return null;
  return measurementEntryFields.valueCm.safeParse(value).success ? value : null;
}

/** My live, non-archived measurement types in display order. */
export function listActiveTypes(db: AppDb, me: string) {
  return db
    .select()
    .from(measurementTypes)
    .where(
      and(
        eq(measurementTypes.ownerId, me),
        isNull(measurementTypes.deletedAt),
        eq(measurementTypes.archived, false),
      ),
    )
    .orderBy(asc(measurementTypes.sortOrder))
    .all();
}

/** The local db also holds other people's shared rows; only my own live type may change. */
function getOwnType(db: AppDb, me: string, id: string) {
  const row = db
    .select()
    .from(measurementTypes)
    .where(eq(measurementTypes.id, id))
    .limit(1)
    .all()[0];
  if (!row || row.deletedAt !== null || row.ownerId !== me) return null;
  return row;
}

/** Adds a custom type of mine after all existing ones. Returns its id. */
export function addCustomType(db: AppDb, me: string, name: string, now: number): string {
  const customName = measurementTypeFields.customName.parse(name.trim());
  return db.transaction((tx) => {
    const mine = tx
      .select({ sortOrder: measurementTypes.sortOrder })
      .from(measurementTypes)
      .where(and(eq(measurementTypes.ownerId, me), isNull(measurementTypes.deletedAt)))
      .all();
    const next = mine.reduce((max, r) => Math.max(max, r.sortOrder), -1) + 1;
    return insertOwn(
      tx,
      'measurement_types',
      { ownerId: me, key: null, customName, sortOrder: next, archived: false },
      now,
    ).id;
  });
}

/** Hides one of my types from the log sheet (an update, not a delete). */
export function archiveType(db: AppDb, me: string, id: string, now: number): void {
  if (getOwnType(db, me, id) === null) throw new Error('measurement type not found');
  updateOwn(db, 'measurement_types', id, { archived: true }, now);
}

/** Writes all given values in one transaction with the same measuredAt. */
export function saveMeasurements(
  db: AppDb,
  me: string,
  values: MeasurementValue[],
  measuredAt: number,
  now: number,
): void {
  db.transaction((tx) => {
    for (const v of values) {
      if (getOwnType(tx, me, v.typeId) === null) throw new Error('measurement type not found');
      insertOwn(
        tx,
        'measurement_entries',
        { ownerId: me, typeId: v.typeId, measuredAt, valueCm: v.valueCm },
        now,
      );
    }
  });
}
