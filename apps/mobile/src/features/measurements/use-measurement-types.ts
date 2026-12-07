import { and, asc, eq, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { measurementTypes, type AppDb } from '../../db/schema';

/** Live list of my active (live, non-archived) measurement types in display order. */
export function useActiveMeasurementTypes(db: AppDb, me: string) {
  const result = useLiveQuery(
    db
      .select()
      .from(measurementTypes)
      .where(
        and(
          eq(measurementTypes.ownerId, me),
          isNull(measurementTypes.deletedAt),
          eq(measurementTypes.archived, false),
        ),
      )
      .orderBy(asc(measurementTypes.sortOrder)),
    [me],
  );
  return { types: result.data, loaded: !result.error && result.updatedAt !== undefined };
}

/** Live list of all my live measurement types, archived ones included, in display order. */
export function useOwnMeasurementTypes(db: AppDb, me: string) {
  const result = useLiveQuery(
    db
      .select()
      .from(measurementTypes)
      .where(and(eq(measurementTypes.ownerId, me), isNull(measurementTypes.deletedAt)))
      .orderBy(asc(measurementTypes.sortOrder)),
    [me],
  );
  return { types: result.data, loaded: !result.error && result.updatedAt !== undefined };
}
