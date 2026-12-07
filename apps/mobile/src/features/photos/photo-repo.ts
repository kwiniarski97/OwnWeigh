import { and, asc, eq, isNull } from 'drizzle-orm';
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
