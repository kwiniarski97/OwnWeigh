import { and, eq, isNull } from 'drizzle-orm';
import { OfflineError } from '../../api/errors';
import type { ApiClient } from '../../api/client';
import { photos, type AppDb, type FileState } from '../../db/schema';
import type { PhotoFs } from './photo-files';

export type PhotoFileStatus =
  | { state: 'ready'; uri: string }
  | { state: 'loading' }
  | { state: 'offline' }
  | { state: 'unavailable' };

export type EnsureDeps = {
  db: AppDb;
  api: Pick<ApiClient, 'downloadPhoto'>;
  me: string;
  fs: PhotoFs;
};

export type PhotoRef = { id: string; ownerId: string; fileState?: FileState | null };

const inFlight = new Map<string, Promise<PhotoFileStatus>>();
/** Bumped by cancelPhotoDownloads: a download started before it never writes. */
let epoch = 0;

/**
 * Sign-out: downloads still in flight write nothing, and later calls start fresh. Call before the
 * photo folders are purged, so no file of the old account reappears after the purge.
 */
export function cancelPhotoDownloads(): void {
  epoch++;
  inFlight.clear();
}

/**
 * Returns the photo's local file, downloading it first when needed: my own photos into `own` (only
 * while the file is still on the server only, then the row becomes synced), anyone else's into the
 * `shared` cache. Concurrent calls for one id share one download. Never rejects: any file, database
 * or network error other than offline is 'unavailable'.
 */
export function ensurePhotoFile(deps: EnsureDeps, photo: PhotoRef): Promise<PhotoFileStatus> {
  try {
    const own = photo.ownerId === deps.me;
    const folder = own ? 'own' : 'shared';
    if (deps.fs.exists(folder, photo.id)) {
      return Promise.resolve({ state: 'ready', uri: deps.fs.uri(folder, photo.id) });
    }
    // An own photo not marked remote should already be on this phone; the server may not have it.
    if (own && photo.fileState !== 'remote') return Promise.resolve({ state: 'unavailable' });
    const running = inFlight.get(photo.id);
    if (running) return running;
    const started = epoch;
    const p = download(deps, photo.id, own, started)
      .catch((): PhotoFileStatus => ({ state: 'unavailable' }))
      .finally(() => {
        if (inFlight.get(photo.id) === p) inFlight.delete(photo.id);
      });
    inFlight.set(photo.id, p);
    return p;
  } catch {
    return Promise.resolve({ state: 'unavailable' });
  }
}

/** Downloads every one of my photos whose file is still only on the server (export). Best effort, never rejects. */
export async function ensureOwnPhotoFiles(deps: EnsureDeps): Promise<void> {
  try {
    const rows = deps.db
      .select({ id: photos.id, ownerId: photos.ownerId, fileState: photos.fileState })
      .from(photos)
      .where(
        and(eq(photos.ownerId, deps.me), isNull(photos.deletedAt), eq(photos.fileState, 'remote')),
      )
      .all();
    for (const r of rows) {
      // Offline: every further download would wait for its own timeout; the export screen reports what is missing.
      if ((await ensurePhotoFile(deps, r)).state === 'offline') break;
    }
  } catch {
    // best effort: the export screen counts what is still missing
  }
}

async function download(
  deps: EnsureDeps,
  id: string,
  own: boolean,
  started: number,
): Promise<PhotoFileStatus> {
  const { db, api, fs } = deps;
  let bytes: Uint8Array | null;
  try {
    bytes = await api.downloadPhoto(id);
  } catch (e) {
    return e instanceof OfflineError ? { state: 'offline' } : { state: 'unavailable' };
  }
  if (bytes === null || started !== epoch) return { state: 'unavailable' };
  const folder = own ? 'own' : 'shared';
  // Re-check after the await: the row may have been deleted or purged (revoke) meanwhile.
  // The sync run may also have fetched it already; file and state change in the same tick.
  const still = db
    .select({ fileState: photos.fileState })
    .from(photos)
    .where(and(eq(photos.id, id), isNull(photos.deletedAt)))
    .get();
  if (!still) return { state: 'unavailable' };
  if (!fs.exists(folder, id)) fs.write(folder, id, bytes);
  if (own && still.fileState === 'remote') {
    db.update(photos)
      .set({ fileState: 'synced' })
      .where(and(eq(photos.id, id), eq(photos.fileState, 'remote')))
      .run();
  }
  return { state: 'ready', uri: fs.uri(folder, id) };
}
