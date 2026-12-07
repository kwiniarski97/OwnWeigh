import { and, asc, eq, isNull } from 'drizzle-orm';
import type { PhotoPose } from '@ow/shared';
import { insertOwn, softDeleteOwn, updateOwn } from '../../db/repo';
import { photos, type AppDb } from '../../db/schema';
import type { NewPhoto } from '../measurements/sessions-repo';
import type { PhotoFs } from './photo-files';

export type PhotoGroupEdit = {
  takenAt: number;
  /** New pose by photo id; photos not mentioned keep theirs. */
  poses: Record<string, PhotoPose | null>;
  removePhotoIds: string[];
  addPhotos: NewPhoto[];
};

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

function insertStandalone(db: AppDb, me: string, list: NewPhoto[], takenAt: number, now: number) {
  for (const p of list)
    insertOwn(
      db,
      'photos',
      { ownerId: me, takenAt, pose: p.pose, sessionId: null, width: p.width, height: p.height },
      now,
      p.id,
    );
}

/** Writes standalone photos (no session) sharing one takenAt, in one transaction. Throws if empty. */
export function savePhotos(
  db: AppDb,
  me: string,
  list: NewPhoto[],
  takenAt: number,
  now: number,
): void {
  if (list.length === 0) throw new Error('no photos');
  db.transaction((tx) => insertStandalone(tx, me, list, takenAt, now));
}

/**
 * My live standalone photos with the same takenAt as that photo, or null when the photo is not my live
 * standalone photo.
 */
export function getOwnPhotoGroup(db: AppDb, me: string, photoId: string) {
  const photo = db.select().from(photos).where(eq(photos.id, photoId)).get();
  if (!photo || photo.ownerId !== me || photo.deletedAt !== null || photo.sessionId !== null)
    return null;
  const list = db
    .select()
    .from(photos)
    .where(
      and(
        eq(photos.ownerId, me),
        eq(photos.takenAt, photo.takenAt),
        isNull(photos.sessionId),
        isNull(photos.deletedAt),
      ),
    )
    .orderBy(asc(photos.createdAt), asc(photos.id))
    .all();
  return { takenAt: photo.takenAt, photos: list };
}

/** Edits my standalone group in one transaction. Throws (and changes nothing) if no photo would remain. */
export function updatePhotoGroup(
  db: AppDb,
  me: string,
  photoId: string,
  edit: PhotoGroupEdit,
  now: number,
): { removedPhotoIds: string[] } {
  return db.transaction((tx) => {
    const group = getOwnPhotoGroup(tx, me, photoId);
    if (group === null) throw new Error('photo group not found');
    const removing = new Set(edit.removePhotoIds);
    const kept = group.photos.filter((p) => !removing.has(p.id));
    if (kept.length + edit.addPhotos.length === 0) throw new Error('no photos');
    const removedPhotoIds: string[] = [];
    for (const p of group.photos) {
      if (removing.has(p.id)) {
        softDeleteOwn(tx, 'photos', p.id, now);
        removedPhotoIds.push(p.id);
        continue;
      }
      const pose = edit.poses[p.id];
      const patch: { pose?: PhotoPose | null; takenAt?: number } = {};
      if (pose !== undefined && pose !== p.pose) patch.pose = pose;
      if (edit.takenAt !== p.takenAt) patch.takenAt = edit.takenAt;
      if (Object.keys(patch).length > 0) updateOwn(tx, 'photos', p.id, patch, now);
    }
    insertStandalone(tx, me, edit.addPhotos, edit.takenAt, now);
    return { removedPhotoIds };
  });
}

/** Soft-deletes my whole standalone group in one transaction; the caller removes the files. */
export function deletePhotoGroup(
  db: AppDb,
  me: string,
  photoId: string,
  now: number,
): { removedPhotoIds: string[] } {
  return db.transaction((tx) => {
    const group = getOwnPhotoGroup(tx, me, photoId);
    if (group === null) throw new Error('photo group not found');
    for (const p of group.photos) softDeleteOwn(tx, 'photos', p.id, now);
    return { removedPhotoIds: group.photos.map((p) => p.id) };
  });
}

/** Moves saved captures from staging to own (call in the same synchronous block as the DB write). */
export function commitStagedPhotos(fs: PhotoFs, ids: string[]): void {
  for (const id of ids) fs.move('staging', 'own', id);
}

function moveBack(fs: PhotoFs, ids: string[]): void {
  for (const id of ids) {
    try {
      fs.move('own', 'staging', id);
    } catch {
      // the form still lists it; a later save or cancel deals with what is left
    }
  }
}

/**
 * The save flow of the photo forms, in one synchronous block: moves the staged files to own, then runs the
 * DB write. If a move or the write throws, the files already moved go back to staging and the error is
 * rethrown, so the form can show it and still save or cancel later.
 */
export function commitWithWrite<T>(fs: PhotoFs, ids: string[], write: () => T): T {
  const moved: string[] = [];
  try {
    for (const id of ids) {
      fs.move('staging', 'own', id);
      moved.push(id);
    }
    return write();
  } catch (err) {
    moveBack(fs, moved);
    throw err;
  }
}

/** After a save: deletes the files of photos it removed. Best effort; the sync sweep removes leftovers. */
export function removeOwnFiles(fs: PhotoFs, ids: string[]): void {
  for (const id of ids) {
    try {
      fs.remove('own', id);
    } catch {
      // the row is already deleted, so the next sweep deletes the file
    }
  }
}

/** Deletes captures that were never saved. A missing file is fine. */
export function discardStagedPhotos(fs: PhotoFs, ids: string[]): void {
  for (const id of ids) {
    try {
      fs.remove('staging', id);
    } catch {
      // staging is cleared on the next activation anyway
    }
  }
}
