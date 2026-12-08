import { Directory, File, FileMode, Paths } from 'expo-file-system';
import type { PhotoFolder, PhotoFs } from './photo-files';
import { VIEW_ROOT } from './view-store';

const EXT = '.jpg';
const TMP = '.tmp';

/**
 * PhotoFs on app-private storage. Only the synchronous File API is used, so a
 * move followed by a DB transaction runs in one JS tick and a sweep can't interleave.
 */
export function createNativePhotoFs(accountKey: string): PhotoFs {
  const dirs: Record<PhotoFolder, () => Directory> = {
    own: () => new Directory(Paths.document, 'photos', accountKey),
    shared: () => new Directory(Paths.cache, 'photos', accountKey),
    staging: () => new Directory(Paths.cache, 'photo-staging', accountKey),
  };

  function dir(folder: PhotoFolder, create: boolean): Directory {
    const d = dirs[folder]();
    if (create && !d.exists) d.create({ intermediates: true, idempotent: true });
    return d;
  }

  const file = (folder: PhotoFolder, id: string, create = false): File =>
    new File(dir(folder, create), `${id}${EXT}`);
  // A fresh File per use: moveSync repoints the File it is called on at the target.
  const tmpFile = (folder: PhotoFolder, id: string, create = false): File =>
    new File(dir(folder, create), `${id}${EXT}${TMP}`);

  /**
   * Resolves a leftover `<id>.jpg.tmp` from an unfinished replace. With `<id>.jpg` present the .tmp is a
   * spare (the old file was never deleted) and goes. With `<id>.jpg` missing, the move had already
   * deleted the target, which happens only after the .tmp was fully written, so the .tmp is the photo
   * and is renamed into place. No fsync is available in expo-file-system, so a power cut right after a
   * write can still lose bytes the OS had not flushed; this only covers app kills and thrown errors.
   */
  function settleTmp(folder: PhotoFolder, id: string): void {
    const t = tmpFile(folder, id);
    if (!t.exists) return;
    if (file(folder, id).exists) t.delete();
    else t.moveSync(file(folder, id));
  }

  return {
    exists: (folder, id) => file(folder, id).exists,
    uri: (folder, id) => file(folder, id).uri,
    write: (folder, id, bytes) => {
      const f = file(folder, id, true);
      if (!f.exists) f.create();
      f.writeSync(bytes);
    },
    read: (folder, id) => file(folder, id).bytesSync(),
    readHead: (folder, id, length) => {
      const handle = file(folder, id).open(FileMode.ReadOnly);
      try {
        return handle.readBytesSync(length);
      } finally {
        handle.close();
      }
    },
    replace: (folder, id, bytes) => {
      // moveSync with overwrite is NOT an atomic rename: iOS and Android both delete the target first,
      // then move. So the complete .tmp may be the only copy for a moment (and after a crash there);
      // settleTmp, here and in list(), promotes it instead of deleting it.
      let written = false;
      try {
        settleTmp(folder, id);
        const t = tmpFile(folder, id, true);
        t.create();
        t.writeSync(bytes);
        written = true; // from here on the .tmp is a complete copy of the new bytes
        t.moveSync(file(folder, id), { overwrite: true });
      } catch (e) {
        try {
          if (written) settleTmp(folder, id);
          else if (file(folder, id).exists) {
            // the target was never touched by this call: the .tmp is a partial write or a spare
            const t = tmpFile(folder, id);
            if (t.exists) t.delete();
          }
          // target missing and .tmp not ours: it may be the only copy (a promotion that failed); keep it
        } catch {
          // keep the original failure; list() settles the .tmp later
        }
        throw e;
      }
    },
    move: (from, to, id) => {
      // overwrite instead of delete-first: a missing source must not cost the existing target.
      file(from, id).moveSync(file(to, id, true), { overwrite: true });
    },
    remove: (folder, id) => {
      const f = file(folder, id);
      if (f.exists) f.delete();
    },
    list: (folder) => {
      const d = dir(folder, false);
      if (!d.exists) return [];
      const files = d.list().filter((i): i is File => i instanceof File);
      const names = new Set(files.map((f) => f.name));
      const ids: string[] = [];
      for (const f of files) {
        if (f.name.endsWith(`${EXT}${TMP}`)) {
          // left by a replace that did not finish (see settleTmp)
          const id = f.name.slice(0, -(EXT.length + TMP.length));
          if (names.has(`${id}${EXT}`)) continue; // ids come from the .jpg entry; settled below
          try {
            settleTmp(folder, id);
            ids.push(id);
          } catch {
            // the next list retries
          }
        } else if (f.name.endsWith(EXT)) {
          const id = f.name.slice(0, -EXT.length);
          ids.push(id);
          if (names.has(`${id}${EXT}${TMP}`)) {
            try {
              settleTmp(folder, id);
            } catch {
              // the next list retries
            }
          }
        }
      }
      return ids;
    },
    removeAll: () => {
      for (const folder of Object.keys(dirs) as PhotoFolder[]) {
        const d = dir(folder, false);
        if (d.exists) d.delete();
      }
    },
  };
}

/**
 * Deletes the photo folders of every account: own files, the shared cache, staging and decrypted views. Used by the
 * sign-out purge. Tries all of them, then rethrows the first failure.
 */
export function removeAllPhotoFolders(): void {
  let failure: unknown = null;
  for (const d of [
    new Directory(Paths.document, 'photos'),
    new Directory(Paths.cache, 'photos'),
    new Directory(Paths.cache, 'photo-staging'),
    new Directory(Paths.cache, VIEW_ROOT),
  ]) {
    try {
      if (d.exists) d.delete();
    } catch (e) {
      failure ??= e;
    }
  }
  if (failure !== null) throw failure instanceof Error ? failure : new Error('photo purge failed');
}
