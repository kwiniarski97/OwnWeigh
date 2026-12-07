import { and, asc, eq, isNull } from 'drizzle-orm';
import { softDeleteOwn } from '../../db/repo';
import { photos, type AppDb } from '../../db/schema';

/** Live photos attached to a measurement session, any owner (a shared session shows its photos too). */
export function listSessionPhotos(db: AppDb, sessionId: string) {
  return db
    .select()
    .from(photos)
    .where(and(eq(photos.sessionId, sessionId), isNull(photos.deletedAt)))
    .orderBy(asc(photos.createdAt), asc(photos.id))
    .all();
}

/** Soft-deletes one of my photos, standalone or attached. Throws for someone else's photo or an unknown id. */
export function deletePhoto(db: AppDb, me: string, photoId: string, now: number): void {
  const row = db
    .select({ ownerId: photos.ownerId })
    .from(photos)
    .where(eq(photos.id, photoId))
    .get();
  if (!row || row.ownerId !== me) throw new Error('not my photo');
  softDeleteOwn(db, 'photos', photoId, now);
}
