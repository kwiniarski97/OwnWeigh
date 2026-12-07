import { weightEntryFields } from '@ow/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { insertOwn, updateOwn } from '../../db/repo';
import { weightEntries, type AppDb } from '../../db/schema';
import { parseDecimal } from '../../i18n/format';

export type WeightInput = { weightKg: number; measuredAt: number; note: string | null };

/** Typed weight (decimal comma allowed) -> kg, or null when it is not a valid weight. */
export function validateWeightInput(text: string): number | null {
  const value = parseDecimal(text);
  if (value === null) return null;
  return weightEntryFields.weightKg.safeParse(value).success ? value : null;
}

/** My newest live weight by measuredAt (the default for a new entry), or null. */
export function latestWeightKg(db: AppDb, me: string): number | null {
  const row = db
    .select({ weightKg: weightEntries.weightKg })
    .from(weightEntries)
    .where(and(eq(weightEntries.ownerId, me), isNull(weightEntries.deletedAt)))
    .orderBy(desc(weightEntries.measuredAt))
    .limit(1)
    .all()[0];
  return row?.weightKg ?? null;
}

/** The local db also holds other people's shared rows; only my own live row may be edited. */
export function getOwnWeight(db: AppDb, me: string, id: string) {
  const row = db.select().from(weightEntries).where(eq(weightEntries.id, id)).limit(1).all()[0];
  if (!row || row.deletedAt !== null || row.ownerId !== me) return null;
  return row;
}

/** Inserts a new weight of mine, or updates mine when `editId` is given. Returns the row id. */
export function saveWeight(
  db: AppDb,
  me: string,
  editId: string | undefined,
  input: WeightInput,
  now: number,
): string {
  if (editId === undefined)
    return insertOwn(db, 'weight_entries', { ownerId: me, ...input }, now).id;
  if (getOwnWeight(db, me, editId) === null) throw new Error('weight row not found');
  updateOwn(db, 'weight_entries', editId, input, now);
  return editId;
}
