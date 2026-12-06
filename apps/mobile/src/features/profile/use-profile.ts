import { eq } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import type { AppDb } from '../../db/schema';
import { profile } from '../../db/schema';

/** Live profile row for an owner (own or shared). `loaded` is false until the first result. */
export function useProfile(db: AppDb, ownerId: string) {
  const result = useLiveQuery(db.select().from(profile).where(eq(profile.id, ownerId)).limit(1), [
    ownerId,
  ]);
  return {
    profile: result.data[0] ?? null,
    loaded: !result.error && result.updatedAt !== undefined,
  };
}
