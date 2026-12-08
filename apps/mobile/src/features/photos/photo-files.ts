/**
 * Where photo files live on the phone:
 * - own: my photos (kept until deleted or sign-out),
 * - shared: other people's photos (a purgeable cache),
 * - staging: captures not yet saved with a form (the sweep never touches it).
 */
export type PhotoFolder = 'own' | 'shared' | 'staging';

/** Minimal file system used by photo code; native impl uses expo-file-system File/Directory/Paths. */
export type PhotoFs = {
  exists(folder: PhotoFolder, id: string): boolean;
  uri(folder: PhotoFolder, id: string): string;
  write(folder: PhotoFolder, id: string, bytes: Uint8Array): void;
  read(folder: PhotoFolder, id: string): Uint8Array;
  /** The first `length` bytes (fewer if the file is shorter), without reading the whole file. */
  readHead(folder: PhotoFolder, id: string, length: number): Uint8Array;
  /**
   * Overwrites an existing file with new bytes without ever leaving it missing or half-written: the old
   * bytes stay until the new ones are complete. Used by the lock migrations.
   */
  replace(folder: PhotoFolder, id: string, bytes: Uint8Array): void;
  /** Moves a file between folders (staging → own). */
  move(from: PhotoFolder, to: PhotoFolder, id: string): void;
  /** A missing file is fine. */
  remove(folder: PhotoFolder, id: string): void;
  /** Ids (file names without .jpg). */
  list(folder: PhotoFolder): string[];
  /** All three folders for this account. */
  removeAll(): void;
};

/** Deletes own and shared files that have no live photo row. Never touches staging. */
export function sweepPhotoFiles(
  fs: PhotoFs,
  liveOwnIds: ReadonlySet<string>,
  liveSharedIds: ReadonlySet<string>,
): void {
  for (const id of fs.list('own')) if (!liveOwnIds.has(id)) fs.remove('own', id);
  for (const id of fs.list('shared')) if (!liveSharedIds.has(id)) fs.remove('shared', id);
}
