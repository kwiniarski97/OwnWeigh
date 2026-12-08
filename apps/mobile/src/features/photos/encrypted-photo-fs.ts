import type { RandomBytes } from '../../lock/crypto';
import { isSealed, openPhoto, sealPhoto, type Aes } from './photo-cipher';
import type { PhotoFolder, PhotoFs } from './photo-files';
import type { ViewStore } from './view-store';

/** off: lock disabled (plaintext files); locked: lock on, key not in memory; key: unlocked. */
export type PhotoKeyMode = { kind: 'off' } | { kind: 'locked' } | { kind: 'key'; key: Uint8Array };

/** The photo is sealed (or must be written sealed) but no key is available. */
export class PhotoLockedError extends Error {
  override name = 'PhotoLockedError';
}

const FOLDERS: PhotoFolder[] = ['own', 'shared', 'staging'];
const viewName = (folder: PhotoFolder, id: string) => `${folder}-${id}.jpg`;

/**
 * PhotoFs decorator that seals files while the lock is on. A read accepts sealed or plaintext files
 * whatever the mode (mixed folders are legal mid-migration). `uri` of a sealed file is a decrypted
 * view file, which `views` holds until the lock purges it.
 */
export function createEncryptedPhotoFs(deps: {
  inner: PhotoFs;
  mode: () => PhotoKeyMode;
  aes: Aes;
  randomBytes: RandomBytes;
  views: ViewStore;
}): PhotoFs {
  const { inner, mode, aes, randomBytes, views } = deps;

  const dropViews = (id: string) => {
    for (const folder of FOLDERS) views.remove(viewName(folder, id));
  };

  const MAGIC_BYTES = 4;
  const sealedOnDisk = (folder: PhotoFolder, id: string) =>
    isSealed(inner.readHead(folder, id, MAGIC_BYTES));

  const open = (id: string, raw: Uint8Array): Uint8Array => {
    const m = mode();
    if (m.kind !== 'key') throw new PhotoLockedError('photo is locked');
    return openPhoto(aes, m.key, id, raw);
  };

  /** The bytes to put on disk for a write in mode `off` or `key`. */
  const stored = (m: Exclude<PhotoKeyMode, { kind: 'locked' }>, id: string, bytes: Uint8Array) =>
    m.kind === 'key' ? sealPhoto(aes, m.key, id, bytes, randomBytes) : bytes;

  return {
    exists: (folder, id) => inner.exists(folder, id),
    readHead: (folder, id, length) => inner.readHead(folder, id, length),
    list: (folder) => inner.list(folder),
    uri: (folder, id) => {
      if (!inner.exists(folder, id)) return inner.uri(folder, id);
      if (!sealedOnDisk(folder, id)) return inner.uri(folder, id);
      const name = viewName(folder, id);
      if (mode().kind !== 'key') throw new PhotoLockedError('photo is locked');
      if (!views.exists(name)) views.write(name, open(id, inner.read(folder, id)));
      return views.uri(name);
    },
    write: (folder, id, bytes) => {
      const m = mode();
      if (m.kind === 'locked') throw new PhotoLockedError('photo is locked');
      dropViews(id);
      inner.write(folder, id, stored(m, id, bytes));
    },
    replace: (folder, id, bytes) => {
      const m = mode();
      dropViews(id);
      if (m.kind === 'locked') throw new PhotoLockedError('photo is locked');
      inner.replace(folder, id, stored(m, id, bytes));
    },
    read: (folder, id) => {
      if (!sealedOnDisk(folder, id)) return inner.read(folder, id);
      return open(id, inner.read(folder, id));
    },
    move: (from, to, id) => {
      inner.move(from, to, id);
      views.remove(viewName(from, id));
      views.remove(viewName(to, id));
    },
    remove: (folder, id) => {
      inner.remove(folder, id);
      dropViews(id);
    },
    removeAll: () => {
      inner.removeAll();
      views.clear();
    },
  };
}
