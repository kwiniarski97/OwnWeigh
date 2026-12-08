import type { RandomBytes } from '../../lock/crypto';
import { isSealed, openPhoto, PhotoCryptoError, sealPhoto, type Aes } from './photo-cipher';
import type { PhotoFolder, PhotoFs } from './photo-files';
import type { ViewStore } from './view-store';

/** Converts every photo file of an account when the lock is turned on (encrypt) or off (decrypt). */
export type PhotoMigrator = {
  encryptAll(key: Uint8Array): void;
  decryptAll(key: Uint8Array): void;
};

const FOLDERS: PhotoFolder[] = ['own', 'shared', 'staging'];
const MAGIC_BYTES = 4;

/** A plain indexed loop: photos are megabytes, and a callback per byte is slow on Hermes. */
function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * Works on the raw (undecorated) PhotoFs. A file already in the target form is skipped, so a run after a
 * crash just finishes the job. Each file is swapped with `replace`, so its old bytes stay until the new
 * ones are complete. One failing file does not stop the others; the first failure is rethrown at the end.
 */
export function createPhotoMigrator(deps: {
  inner: PhotoFs;
  aes: Aes;
  randomBytes: RandomBytes;
  views: ViewStore;
}): PhotoMigrator {
  const { inner, aes, randomBytes, views } = deps;

  const sealed = (folder: PhotoFolder, id: string) =>
    isSealed(inner.readHead(folder, id, MAGIC_BYTES));

  function run(convert: (folder: PhotoFolder, id: string) => void): void {
    let failed = false;
    let failure: unknown = null;
    const attempt = (f: () => void) => {
      try {
        f();
      } catch (e) {
        if (!failed) failure = e;
        failed = true;
      }
    };
    for (const folder of FOLDERS) {
      let ids: string[] = [];
      attempt(() => (ids = inner.list(folder)));
      for (const id of ids) attempt(() => convert(folder, id));
    }
    // views of either form are stale now; the next display rebuilds them
    attempt(() => views.clear());
    if (failed) throw failure;
  }

  return {
    encryptAll(key) {
      run((folder, id) => {
        if (sealed(folder, id)) return;
        const plain = inner.read(folder, id);
        const data = sealPhoto(aes, key, id, plain, randomBytes);
        // Never swap in bytes that cannot be opened again: that would lose the photo.
        if (!sameBytes(openPhoto(aes, key, id, data), plain)) {
          throw new PhotoCryptoError('sealed photo does not round-trip');
        }
        inner.replace(folder, id, data);
      });
    },
    decryptAll(key) {
      run((folder, id) => {
        if (!sealed(folder, id)) return;
        // GCM authenticates: a wrong key or a damaged file throws here and the file stays sealed.
        inner.replace(folder, id, openPhoto(aes, key, id, inner.read(folder, id)));
      });
    },
  };
}
