import { Directory, File, Paths } from 'expo-file-system';
import { VIEW_ROOT } from '../features/photos/view-store';
import { EXPORT_PREFIX } from '../privacy/purge';

export type DecryptedTempsDeps = {
  /** Deletes the decrypted photo views of every account. */
  clearViews(): void;
  listCacheFiles(): { name: string; delete(): void }[];
};

/**
 * Deletes every decrypted copy on disk: photo views and export files. Every step runs even if one
 * throws; the first failure is rethrown.
 */
export function purgeDecryptedTemps(deps: DecryptedTempsDeps): void {
  let failure: unknown = null;
  const step = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      failure ??= e;
    }
  };
  step(() => deps.clearViews());
  let files: ReturnType<DecryptedTempsDeps['listCacheFiles']> = [];
  step(() => {
    files = deps.listCacheFiles();
  });
  for (const f of files) {
    if (f.name.startsWith(EXPORT_PREFIX)) step(() => f.delete());
  }
  if (failure !== null) throw failure instanceof Error ? failure : new Error('purge failed');
}

export function purgeDecryptedTempsNative(): void {
  purgeDecryptedTemps({
    clearViews: () => {
      const d = new Directory(Paths.cache, VIEW_ROOT);
      if (d.exists) d.delete();
    },
    listCacheFiles: () => Paths.cache.list().filter((i): i is File => i instanceof File),
  });
}
