import type { RandomBytes } from '../../lock/crypto';
import { isSealed, openPhoto, PhotoCryptoError, sealPhoto, type Aes } from './photo-cipher';
import type { PhotoFolder, PhotoFs } from './photo-files';
import type { ViewStore } from './view-store';

/** Called with (0, total) once the files to convert are known, then after each file. */
export type MigrationProgress = (done: number, total: number) => void;

/**
 * Converts every photo file of an account when the lock is turned on (encrypt) or off (decrypt). Runs one
 * file at a time and yields to the UI before each, so a progress bar can render.
 */
export type PhotoMigrator = {
  encryptAll(key: Uint8Array, onProgress?: MigrationProgress): Promise<void>;
  decryptAll(key: Uint8Array, onProgress?: MigrationProgress): Promise<void>;
};

/** One macrotask: lets React render and touches settle between files. */
const nextTick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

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
  yieldNow?: () => Promise<void>;
}): PhotoMigrator {
  const { inner, aes, randomBytes, views } = deps;
  const yieldNow = deps.yieldNow ?? nextTick;

  const sealed = (folder: PhotoFolder, id: string) =>
    isSealed(inner.readHead(folder, id, MAGIC_BYTES));

  /**
   * Lists the files that `needs` converting, then converts them one by one. The app keeps running between
   * files, so each is checked again just before: one deleted or already converted meanwhile is skipped.
   * A single file's check and conversion never yield, so nothing else writes it halfway.
   */
  async function run(
    needs: (folder: PhotoFolder, id: string) => boolean,
    convert: (folder: PhotoFolder, id: string) => void,
    onProgress?: MigrationProgress,
  ): Promise<void> {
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
    const todo: [PhotoFolder, string][] = [];
    for (const folder of FOLDERS) {
      let ids: string[] = [];
      attempt(() => (ids = inner.list(folder)));
      for (const id of ids) attempt(() => void (needs(folder, id) && todo.push([folder, id])));
    }
    onProgress?.(0, todo.length);
    for (let i = 0; i < todo.length; i++) {
      await yieldNow();
      const [folder, id] = todo[i];
      attempt(() => {
        if (inner.exists(folder, id) && needs(folder, id)) convert(folder, id);
      });
      onProgress?.(i + 1, todo.length);
    }
    // views of either form are stale now; the next display rebuilds them
    attempt(() => views.clear());
    if (failed) throw failure;
  }

  return {
    encryptAll: (key, onProgress) =>
      run(
        (folder, id) => !sealed(folder, id),
        (folder, id) => {
          const plain = inner.read(folder, id);
          const data = sealPhoto(aes, key, id, plain, randomBytes);
          // Never swap in bytes that cannot be opened again: that would lose the photo.
          if (!sameBytes(openPhoto(aes, key, id, data), plain)) {
            throw new PhotoCryptoError('sealed photo does not round-trip');
          }
          inner.replace(folder, id, data);
        },
        onProgress,
      ),
    decryptAll: (key, onProgress) =>
      run(
        sealed,
        // GCM authenticates: a wrong key or a damaged file throws here and the file stays sealed.
        (folder, id) => inner.replace(folder, id, openPhoto(aes, key, id, inner.read(folder, id))),
        onProgress,
      ),
  };
}
