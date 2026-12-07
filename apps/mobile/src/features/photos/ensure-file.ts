import { useEffect, useState } from 'react';
import { and, eq, isNull } from 'drizzle-orm';
import { OfflineError } from '../../api/errors';
import type { ApiClient } from '../../api/client';
import { useSession } from '../../auth/session';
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

/**
 * Returns the photo's local file, downloading it first when needed: my own photos into `own` (only
 * while the file is still on the server only, then the row becomes synced), anyone else's into the
 * `shared` cache. Concurrent calls for one id share one download.
 */
export function ensurePhotoFile(deps: EnsureDeps, photo: PhotoRef): Promise<PhotoFileStatus> {
  const own = photo.ownerId === deps.me;
  const folder = own ? 'own' : 'shared';
  if (deps.fs.exists(folder, photo.id)) {
    return Promise.resolve({ state: 'ready', uri: deps.fs.uri(folder, photo.id) });
  }
  // An own photo not marked remote should already be on this phone; the server may not have it.
  if (own && photo.fileState !== 'remote') return Promise.resolve({ state: 'unavailable' });
  const running = inFlight.get(photo.id);
  if (running) return running;
  const p = download(deps, photo.id, own).finally(() => inFlight.delete(photo.id));
  inFlight.set(photo.id, p);
  return p;
}

async function download(deps: EnsureDeps, id: string, own: boolean): Promise<PhotoFileStatus> {
  const { db, api, fs } = deps;
  let bytes: Uint8Array | null;
  try {
    bytes = await api.downloadPhoto(id);
  } catch (e) {
    return e instanceof OfflineError ? { state: 'offline' } : { state: 'unavailable' };
  }
  if (bytes === null) return { state: 'unavailable' };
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

/** The photo's file for display: 'loading' until ensurePhotoFile settles. */
export function usePhotoFile(photo: PhotoRef): PhotoFileStatus {
  const { db, api, account, photoFs } = useSession();
  const [status, setStatus] = useState<PhotoFileStatus>({ state: 'loading' });
  const { id, ownerId, fileState } = photo;
  useEffect(() => {
    if (!db || !api || !account || !photoFs) {
      setStatus({ state: 'unavailable' });
      return;
    }
    let alive = true;
    setStatus({ state: 'loading' });
    void ensurePhotoFile(
      { db, api, me: account.userId, fs: photoFs },
      { id, ownerId, fileState },
    ).then((s) => {
      if (alive) setStatus(s);
    });
    return () => {
      alive = false;
    };
  }, [db, api, account, photoFs, id, ownerId, fileState]);
  return status;
}
