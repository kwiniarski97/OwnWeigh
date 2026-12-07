import type { PhotoFolder, PhotoFs } from '../../src/features/photos/photo-files';

const FOLDERS: PhotoFolder[] = ['own', 'shared', 'staging'];

/** In-memory PhotoFs for tests: one Map per folder, id → bytes. */
export function makeMemoryPhotoFs(): PhotoFs & {
  files: Record<PhotoFolder, Map<string, Uint8Array>>;
} {
  const files: Record<PhotoFolder, Map<string, Uint8Array>> = {
    own: new Map(),
    shared: new Map(),
    staging: new Map(),
  };
  const read = (folder: PhotoFolder, id: string): Uint8Array => {
    const bytes = files[folder].get(id);
    if (!bytes) throw new Error(`no file ${folder}/${id}`);
    return bytes;
  };
  return {
    files,
    exists: (folder, id) => files[folder].has(id),
    uri: (folder, id) => `mem://${folder}/${id}.jpg`,
    write: (folder, id, bytes) => void files[folder].set(id, bytes),
    read,
    move: (from, to, id) => {
      const bytes = read(from, id);
      files[from].delete(id);
      files[to].set(id, bytes);
    },
    remove: (folder, id) => void files[folder].delete(id),
    list: (folder) => [...files[folder].keys()],
    removeAll: () => FOLDERS.forEach((f) => files[f].clear()),
  };
}
