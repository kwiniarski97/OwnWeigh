import { and, eq, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import type { AppDb } from '../../db/schema';
import { doseChanges, medications } from '../../db/schema';

/** Live list of an owner's medications (not deleted). */
export function useMedications(db: AppDb, ownerId: string) {
  const result = useLiveQuery(
    db
      .select()
      .from(medications)
      .where(and(eq(medications.ownerId, ownerId), isNull(medications.deletedAt))),
    [ownerId],
  );
  return { medications: result.data, loaded: !result.error && result.updatedAt !== undefined };
}

/** Live dose history of one medication (not deleted). */
export function useDoseChanges(db: AppDb, medicationId: string) {
  const result = useLiveQuery(
    db
      .select()
      .from(doseChanges)
      .where(and(eq(doseChanges.medicationId, medicationId), isNull(doseChanges.deletedAt))),
    [medicationId],
  );
  return { doseChanges: result.data, loaded: !result.error && result.updatedAt !== undefined };
}
