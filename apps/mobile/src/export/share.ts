import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import type { AppDb } from '../db/schema';
import { EXPORT_PREFIX } from '../privacy/purge';
import type { PhotoFs } from '../features/photos/photo-files';
import { buildExportJson, writeExportZip } from './build';

export type ExportKind = 'json' | 'zip';

const MIME: Record<ExportKind, string> = { json: 'application/json', zip: 'application/zip' };

/** Local calendar date, so the file name matches the day the user sees. */
function localDate(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export type ExportDeps = {
  fs: PhotoFs;
  /** Best-effort download of my photos still on the server only; runs before a ZIP is written. */
  ensureOwn: () => Promise<void>;
  /** The lock's holdWhile: the share sheet puts the app in the background, which must not lock or purge. */
  hold: <T>(p: Promise<T>) => Promise<T>;
};

/** Writes the signed-in user's export to the cache directory and opens the system share sheet. JSON has metadata only. */
export async function shareExport(
  db: AppDb,
  me: string,
  kind: ExportKind,
  deps: ExportDeps,
): Promise<void> {
  if (kind === 'zip') await deps.ensureOwn();
  const now = Date.now();
  const doc = buildExportJson(db, me, now);
  // Earlier exports are removed before writing, never right after sharing: the receiving app may still be reading.
  for (const item of Paths.cache.list()) {
    if (item instanceof File && item.name.startsWith(EXPORT_PREFIX)) item.delete();
  }
  const file = new File(Paths.cache, `${EXPORT_PREFIX}${localDate(now)}.${kind}`);
  file.create({ overwrite: true });
  if (kind === 'json') {
    await file.write(JSON.stringify(doc, null, 2));
  } else {
    const { fs } = deps;
    const images = doc.photos
      .map((p) => p.id as string)
      .filter((id) => fs.exists('own', id))
      .map((id) => ({ id, read: () => fs.read('own', id) }));
    const handle = file.open();
    try {
      writeExportZip(doc, images, (chunk) => handle.writeBytesSync(chunk));
    } finally {
      handle.close();
    }
  }
  await deps.hold(shareAsync(file.uri, { mimeType: MIME[kind] }));
}
