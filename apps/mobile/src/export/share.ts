import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import type { AppDb } from '../db/schema';
import { EXPORT_PREFIX } from '../privacy/purge';
import { buildExportJson, buildExportZip } from './build';

export type ExportKind = 'json' | 'zip';

const MIME: Record<ExportKind, string> = { json: 'application/json', zip: 'application/zip' };

/** Local calendar date, so the file name matches the day the user sees. */
function localDate(now: number): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Writes the signed-in user's export to the cache directory and opens the system share sheet. */
export async function shareExport(db: AppDb, me: string, kind: ExportKind): Promise<void> {
  const now = Date.now();
  const doc = buildExportJson(db, me, now);
  // Earlier exports are removed before writing, never right after sharing: the receiving app may still be reading.
  for (const item of Paths.cache.list()) {
    if (item instanceof File && item.name.startsWith(EXPORT_PREFIX)) item.delete();
  }
  const file = new File(Paths.cache, `${EXPORT_PREFIX}${localDate(now)}.${kind}`);
  file.create({ overwrite: true });
  await file.write(kind === 'json' ? JSON.stringify(doc, null, 2) : buildExportZip(doc));
  await shareAsync(file.uri, { mimeType: MIME[kind] });
}
