import { useEffect, useState } from 'react';
import { useSession } from '../../auth/session';
import { ensurePhotoFile, type PhotoFileStatus, type PhotoRef } from './ensure-file';

/**
 * The photo's file for display: 'loading' until the first ensurePhotoFile for this id settles. A retry
 * keeps showing the last result meanwhile (no spinner flash); a different id never shows the old one.
 */
export function usePhotoFile(photo: PhotoRef): PhotoFileStatus {
  const { db, api, account, photoFs, engine } = useSession();
  const { id, ownerId, fileState } = photo;
  const [result, setResult] = useState<{ id: string; status: PhotoFileStatus } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const status: PhotoFileStatus = result?.id === id ? result.status : { state: 'loading' };
  const failed = status.state === 'offline' || status.state === 'unavailable';
  // After a sync run the server may be reachable again, or the owner's phone may have uploaded the file.
  useEffect(() => {
    if (!failed || !engine) return;
    return engine.onSynced(() => setAttempt((n) => n + 1));
  }, [failed, engine]);
  useEffect(() => {
    if (!db || !api || !account || !photoFs) {
      setResult({ id, status: { state: 'unavailable' } });
      return;
    }
    let alive = true;
    void ensurePhotoFile(
      { db, api, me: account.userId, fs: photoFs },
      { id, ownerId, fileState },
    ).then((s) => {
      if (alive) setResult({ id, status: s });
    });
    return () => {
      alive = false;
    };
  }, [db, api, account, photoFs, id, ownerId, fileState, attempt]);
  return status;
}
