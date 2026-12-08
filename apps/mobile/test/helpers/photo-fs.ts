import type { PhotoFolder, PhotoFs } from '../../src/features/photos/photo-files';
import type { ViewStore } from '../../src/features/photos/view-store';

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
    replace: (folder, id, bytes) => void files[folder].set(id, bytes),
    read,
    readHead: (folder, id, length) => read(folder, id).slice(0, length),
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

/** In-memory ViewStore for tests: name → bytes. */
export function makeMemoryViewStore(): ViewStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    exists: (name) => files.has(name),
    uri: (name) => `mem-view://${name}`,
    write: (name, bytes) => void files.set(name, bytes),
    remove: (name) => void files.delete(name),
    clear: () => files.clear(),
  };
}
