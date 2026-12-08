import type { RandomBytes } from '../lock/crypto';
import type { LockController } from '../lock/controller';
import { createEncryptedPhotoFs } from '../features/photos/encrypted-photo-fs';
import type { Aes } from '../features/photos/photo-cipher';
import type { PhotoFs } from '../features/photos/photo-files';
import { createPhotoMigrator } from '../features/photos/photo-migration';
import type { ViewStore } from '../features/photos/view-store';

export type AccountPhotos = {
  /** The account's photo files, sealed while the app lock is on. Every caller uses this one. */
  fs: PhotoFs;
  /** Unregisters the account's migrator from the lock (sign-out, provider unmount). */
  release: () => void;
};

/**
 * Wires an account's raw photo folders to the app lock: the encrypting fs reads the lock's photo mode at
 * each call, and the lock gets a migrator over the raw folders for enable, disable and crash resume.
 * Pure (everything native is injected), so it runs under vitest.
 */
export function attachAccountPhotos(deps: {
  inner: PhotoFs;
  views: ViewStore;
  aes: Aes;
  randomBytes: RandomBytes;
  lock: Pick<LockController, 'photoMode' | 'setPhotoMigrator' | 'getPhotoMigrator'>;
}): AccountPhotos {
  const { inner, views, aes, randomBytes, lock } = deps;
  const fs = createEncryptedPhotoFs({
    inner,
    mode: () => lock.photoMode(),
    aes,
    randomBytes,
    views,
  });
  // The migrator gets the raw folders: it decides itself which files to seal or open.
  const migrator = createPhotoMigrator({ inner, aes, randomBytes, views });
  lock.setPhotoMigrator(migrator);
  let released = false;
  return {
    fs,
    release: () => {
      if (released) return;
      released = true;
      // Compare and clear: a late release must not unregister the next account's migrator.
      if (lock.getPhotoMigrator() === migrator) lock.setPhotoMigrator(null);
    },
  };
}
