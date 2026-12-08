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
      // Write the new bytes next to the old file, then rename over it: a crash leaves either the old
      // file or the new one, plus at worst a stray .tmp that list() deletes.
      // A fresh File per step: moveSync repoints its File at the target, which cleanup must never delete.
      const tmp = () => new File(dir(folder, true), `${id}${EXT}${TMP}`);
      try {
        if (tmp().exists) tmp().delete();
        const t = tmp();
        t.create();
        t.writeSync(bytes);
        t.moveSync(file(folder, id), { overwrite: true });
      } catch (e) {
        try {
          const t = tmp();
          if (t.exists) t.delete();
        } catch {
          // keep the original failure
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
      const ids: string[] = [];
      for (const i of d.list()) {
        if (!(i instanceof File)) continue;
        if (i.name.endsWith(`${EXT}${TMP}`)) {
          // left by a replace that was killed before its rename; the real file is intact
          try {
            i.delete();
          } catch {
            // the next list retries
          }
        } else if (i.name.endsWith(EXT)) ids.push(i.name.slice(0, -EXT.length));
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
