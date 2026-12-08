import { Directory, File, Paths } from 'expo-file-system';

/** Cache folder holding every account's view files. */
export const VIEW_ROOT = 'photo-view';

/** Decrypted copies of sealed photos, for display. `name` is `<folder>-<id>.jpg`. */
export type ViewStore = {
  exists(name: string): boolean;
  uri(name: string): string;
  write(name: string, bytes: Uint8Array): void;
  remove(name: string): void;
  /** Deletes every view file. */
  clear(): void;
};

/** View files in `cache/photo-view/<accountKey>`. Sync File API only, like the native PhotoFs. */
export function createNativeViewStore(accountKey: string): ViewStore {
  const dir = () => new Directory(Paths.cache, VIEW_ROOT, accountKey);
  const file = (name: string) => new File(dir(), name);
  return {
    exists: (name) => file(name).exists,
    uri: (name) => file(name).uri,
    write: (name, bytes) => {
      const d = dir();
      if (!d.exists) d.create({ intermediates: true, idempotent: true });
      const f = file(name);
      try {
        if (!f.exists) f.create();
        f.writeSync(bytes);
      } catch (e) {
        // a partial view would be reused forever
        try {
          if (f.exists) f.delete();
        } catch {
          // keep the original failure
        }
        throw e;
      }
    },
    remove: (name) => {
      const f = file(name);
      if (f.exists) f.delete();
    },
    clear: () => {
      const d = dir();
      if (d.exists) d.delete();
    },
  };
}
