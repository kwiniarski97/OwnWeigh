import { and, eq, isNull } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { TABLES, type AppDb } from '../db/schema';
import { toCsv } from './csv';

// Sessions and photos join the export in its schema version 2 (photos plan, Task 17).
type Entity = Exclude<keyof typeof TABLES, 'measurement_sessions' | 'photos'>;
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

/** CSV column order for an entity: own fields with each timestamp followed by its Iso twin, then createdAt / updatedAt. */
export const CSV_COLUMNS: Record<Entity, string[]> = Object.fromEntries(
  (Object.keys(SPEC) as Entity[]).map((e) => {
    const { columns, timestamps } = SPEC[e];
    const cols = columns.flatMap((c) => (timestamps.includes(c) ? [c, `${c}Iso`] : [c]));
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
  schemaVersion: 1;
  exportedAt: string;
  profile: Row | null;
  weightEntries: Row[];
  measurementTypes: Row[];
  measurementEntries: Row[];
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
    schemaVersion: 1,
    exportedAt: iso(now),
    profile: rows('profile')[0] ?? null,
    weightEntries: rows('weight_entries'),
    measurementTypes: rows('measurement_types'),
    measurementEntries: rows('measurement_entries'),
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
  measurement_entries: 'measurementEntries',
  medications: 'medications',
  dose_changes: 'doseChanges',
  shots: 'shots',
  checkins: 'checkins',
  side_effects: 'sideEffects',
  reminder_rules: 'reminderRules',
};

export function buildExportZip(doc: ExportDocument): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  for (const e of Object.keys(SPEC) as Entity[]) {
    const v = doc[DOC_KEY[e]] as Row | Row[] | null;
    const rows = Array.isArray(v) ? v : v ? [v] : [];
    files[`${e}.csv`] = strToU8(toCsv(rows, CSV_COLUMNS[e]));
  }
  files['export.json'] = strToU8(JSON.stringify(doc, null, 2));
  return zipSync(files);
}
