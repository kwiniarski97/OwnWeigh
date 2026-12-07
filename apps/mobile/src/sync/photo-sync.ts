import { and, eq, isNull } from 'drizzle-orm';
import type { ErrorCode } from '@ow/shared';
import { ApiError, OfflineError } from '../api/errors';
import type { ApiClient } from '../api/client';
import { photos } from '../db/schema';
import type { AppDb } from '../db/schema';
import { sweepPhotoFiles, type PhotoFs } from '../features/photos/photo-files';

export type PhotoSync = { run(): Promise<void> };

export type PhotoSyncDeps = { db: AppDb; api: ApiClient; me: string; fs: PhotoFs };

/**
 * The server will never take this file. Decided by HTTP status, not by code: a reverse proxy's
 * 413 has no JSON body and arrives as ApiError('INTERNAL', 413).
 */
function quarantineCode(e: unknown): ErrorCode | null {
  if (!(e instanceof ApiError)) return null;
  if (e.status === 413) return 'PAYLOAD_TOO_LARGE';
  if (e.status === 415) return 'UNSUPPORTED_MEDIA';
  return null;
}

/** The photo step of a sync run (after push and pull): upload, download, sweep. */
export function createPhotoSync({ db, api, me, fs }: PhotoSyncDeps): PhotoSync {
  async function upload(): Promise<void> {
    const queued = db
      .select({ id: photos.id })
      .from(photos)
      .where(
        and(
          eq(photos.ownerId, me),
          isNull(photos.deletedAt),
          eq(photos.fileState, 'pending'),
          eq(photos.dirty, 0),
          isNull(photos.syncError),
        ),
      )
      .all();
    for (const { id } of queued) {
      if (!fs.exists('own', id)) continue;
      try {
        await api.uploadPhoto(id, fs.read('own', id));
      } catch (e) {
        // 404: the record isn't live on the server (yet); try again next run.
        if (e instanceof ApiError && e.status === 404) continue;
        const code = quarantineCode(e);
        if (code === null) throw e;
        db.update(photos).set({ syncError: code }).where(eq(photos.id, id)).run();
        continue;
      }
      db.update(photos)
        .set({ fileState: 'synced' })
        .where(and(eq(photos.id, id), eq(photos.fileState, 'pending')))
        .run();
    }
  }

  /** My photos taken on another phone. Best-effort: a failure leaves them for the next run. */
  async function download(): Promise<void> {
    const queued = db
      .select({ id: photos.id })
      .from(photos)
      .where(and(eq(photos.ownerId, me), isNull(photos.deletedAt), eq(photos.fileState, 'remote')))
      .all();
    for (const { id } of queued) {
      let bytes: Uint8Array | null;
      try {
        bytes = await api.downloadPhoto(id);
      } catch (e) {
        if (e instanceof OfflineError) return;
        continue;
      }
      if (bytes === null) continue;
      // Re-check after the await: the row may have been deleted or purged meanwhile (the sweep then
      // removes a file written here anyway). File and state change in the same tick.
      const still = db
        .select({ id: photos.id })
        .from(photos)
        .where(and(eq(photos.id, id), isNull(photos.deletedAt), eq(photos.fileState, 'remote')))
        .get();
      if (!still) continue;
      fs.write('own', id, bytes);
      db.update(photos).set({ fileState: 'synced' }).where(eq(photos.id, id)).run();
    }
  }

  /** Reads the live rows and sweeps in one synchronous block, so no save can slip in between. */
  function sweep(): void {
    const live = db
      .select({ id: photos.id, ownerId: photos.ownerId })
      .from(photos)
      .where(isNull(photos.deletedAt))
      .all();
    const own = new Set<string>();
    const shared = new Set<string>();
    for (const r of live) (r.ownerId === me ? own : shared).add(r.id);
    sweepPhotoFiles(fs, own, shared);
  }

  return {
    async run() {
      try {
        await upload();
        await download();
      } finally {
        // Always sweep: a failing upload must not keep the files of a revoked share around.
        sweep();
      }
    },
  };
}
