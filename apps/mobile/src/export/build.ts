import { and, eq, isNull } from 'drizzle-orm';
import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { photos, TABLES, type AppDb } from '../db/schema';
import { toCsv } from './csv';

type Entity = keyof typeof TABLES;
type Row = Record<string, unknown>;

/** Per entity: the exported columns in CSV order, and which of them are epoch-ms timestamps. */
const SPEC: Record<Entity, { columns: string[]; timestamps: string[] }> = {
  profile: {
    columns: ['id', 'heightCm', 'startWeightKg', 'startDate', 'goalWeightKg'],
    timestamps: [],
  },
  weight_entries: { columns: ['id', 'measuredAt', 'weightKg', 'note'], timestamps: ['measuredAt'] },
  measurement_types: {
    columns: ['id', 'key', 'customName', 'sortOrder', 'archived'],
    timestamps: [],
  },
  measurement_sessions: {
    columns: ['id', 'measuredAt'],
    timestamps: ['measuredAt'],
  },
  photos: {
    columns: ['id', 'takenAt', 'pose', 'sessionId', 'width', 'height'],
    timestamps: ['takenAt'],
  },
  measurement_entries: {
    columns: ['id', 'sessionId', 'typeId', 'valueCm'],
    timestamps: [],
  },
  medications: {
    columns: ['id', 'name', 'schedule', 'active', 'startedOn'],
    timestamps: [],
  },
  dose_changes: {
    columns: ['id', 'medicationId', 'doseMg', 'effectiveFrom'],
    timestamps: ['effectiveFrom'],
  },
  shots: {
    columns: ['id', 'medicationId', 'takenAt', 'doseMg', 'site', 'note'],
    timestamps: ['takenAt'],
  },
  checkins: { columns: ['id', 'at', 'mood', 'note'], timestamps: ['at'] },
  side_effects: {
    columns: ['id', 'checkinId', 'tag', 'customName', 'severity'],
    timestamps: [],
  },
  reminder_rules: { columns: ['id', 'kind', 'schedule', 'enabled'], timestamps: [] },
};

/** The exported image of a photo, relative to the zip root. */
export const photoFileName = (id: string) => `photos/${id}.jpg`;

/** CSV column order for an entity: own fields with each timestamp followed by its Iso twin, then createdAt / updatedAt. The photos CSV also lists the image `file` after `height`. */
export const CSV_COLUMNS: Record<Entity, string[]> = Object.fromEntries(
  (Object.keys(SPEC) as Entity[]).map((e) => {
    const { columns, timestamps } = SPEC[e];
    const own = e === 'photos' ? [...columns, 'file'] : columns;
    const cols = own.flatMap((c) => (timestamps.includes(c) ? [c, `${c}Iso`] : [c]));
    return [e, [...cols, 'createdAt', 'createdAtIso', 'updatedAt', 'updatedAtIso']];
  }),
) as Record<Entity, string[]>;

const iso = (ms: number) => new Date(ms).toISOString();

function shape(entity: Entity, row: Row): Row {
  const out: Row = {};
  for (const c of SPEC[entity].columns) {
    out[c] = row[c];
    if (SPEC[entity].timestamps.includes(c)) out[`${c}Iso`] = iso(row[c] as number);
  }
  out.createdAt = row.createdAt;
  out.createdAtIso = iso(row.createdAt as number);
  out.updatedAt = row.updatedAt;
  out.updatedAtIso = iso(row.updatedAt as number);
  return out;
}

function ownRows(db: AppDb, entity: Entity, me: string): Row[] {
  const t = TABLES[entity] as (typeof TABLES)['weight_entries'];
  return db
    .select()
    .from(t)
    .where(and(eq(t.ownerId, me), isNull(t.deletedAt)))
    .all()
    .map((r) => shape(entity, r as Row));
}

export type ExportDocument = {
  app: 'ownweigh';
  schemaVersion: 2;
  exportedAt: string;
  profile: Row | null;
  weightEntries: Row[];
  measurementTypes: Row[];
  measurementSessions: Row[];
  measurementEntries: Row[];
  photos: Row[];
  medications: Row[];
  doseChanges: Row[];
  shots: Row[];
  checkins: Row[];
  sideEffects: Row[];
  reminderRules: Row[];
};

/** Everything the signed-in user owns, without deleted rows and without sync bookkeeping. */
export function buildExportJson(db: AppDb, me: string, now: number): ExportDocument {
  const rows = (e: Entity) => ownRows(db, e, me);
  return {
    app: 'ownweigh',
    schemaVersion: 2,
    exportedAt: iso(now),
    profile: rows('profile')[0] ?? null,
    weightEntries: rows('weight_entries'),
    measurementTypes: rows('measurement_types'),
    measurementSessions: rows('measurement_sessions'),
    measurementEntries: rows('measurement_entries'),
    photos: rows('photos'),
    medications: rows('medications'),
    doseChanges: rows('dose_changes'),
    shots: rows('shots'),
    checkins: rows('checkins'),
    sideEffects: rows('side_effects'),
    reminderRules: rows('reminder_rules'),
  };
}

const DOC_KEY: Record<Entity, keyof ExportDocument> = {
  profile: 'profile',
  weight_entries: 'weightEntries',
  measurement_types: 'measurementTypes',
  measurement_sessions: 'measurementSessions',
  measurement_entries: 'measurementEntries',
  photos: 'photos',
  medications: 'medications',
  dose_changes: 'doseChanges',
  shots: 'shots',
  checkins: 'checkins',
  side_effects: 'sideEffects',
  reminder_rules: 'reminderRules',
};

/** My live photos whose image is still only on the server (so this phone can't export it yet). */
export function missingOwnPhotoCount(db: AppDb, me: string): number {
  return db
    .select({ id: photos.id })
    .from(photos)
    .where(and(eq(photos.ownerId, me), isNull(photos.deletedAt), eq(photos.fileState, 'remote')))
    .all().length;
}

/**
 * Streams the export ZIP to `sink`: JSON and CSVs deflated, then each image stored uncompressed, one at
 * a time (`read` is called when its turn comes), so memory stays flat with many photos. An image that
 * isn't listed gets an empty `file` in photos.csv and no entry.
 */
export function writeExportZip(
  doc: ExportDocument,
  images: { id: string; read: () => Uint8Array }[],
  sink: (chunk: Uint8Array, final: boolean) => void,
): void {
  const zip = new Zip((err, chunk, final) => {
    if (err) throw err;
    sink(chunk, final);
  });
  const addDeflated = (name: string, data: Uint8Array) => {
    const f = new ZipDeflate(name);
    zip.add(f);
    f.push(data, true);
  };
  const have = new Set(images.map((i) => i.id));
  for (const e of Object.keys(SPEC) as Entity[]) {
    const v = doc[DOC_KEY[e]] as Row | Row[] | null;
    let rows = Array.isArray(v) ? v : v ? [v] : [];
    if (e === 'photos') {
      rows = rows.map((r) => ({
        ...r,
        file: have.has(r.id as string) ? photoFileName(r.id as string) : '',
      }));
    }
    addDeflated(`${e}.csv`, strToU8(toCsv(rows, CSV_COLUMNS[e])));
  }
  addDeflated('export.json', strToU8(JSON.stringify(doc, null, 2)));
  for (const img of images) {
    const f = new ZipPassThrough(photoFileName(img.id));
    zip.add(f);
    f.push(img.read(), true);
  }
  zip.end();
}
