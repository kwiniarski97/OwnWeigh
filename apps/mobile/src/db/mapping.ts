import {
  checkinFields,
  doseChangeFields,
  measurementEntryFields,
  measurementSessionFields,
  measurementTypeFields,
  medicationFields,
  photoFields,
  profileFields,
  reminderRuleFields,
  shotFields,
  sideEffectFields,
  weightEntryFields,
} from '@ow/shared';
import type { EntityName, SyncRecord } from '@ow/shared';

/** Entity-specific field names, shared with the wire schema so the two cannot drift. */
export const FIELD_KEYS: Record<EntityName, readonly string[]> = {
  profile: Object.keys(profileFields),
  weight_entries: Object.keys(weightEntryFields),
  measurement_types: Object.keys(measurementTypeFields),
  measurement_sessions: Object.keys(measurementSessionFields),
  measurement_entries: Object.keys(measurementEntryFields),
  medications: Object.keys(medicationFields),
  dose_changes: Object.keys(doseChangeFields),
  shots: Object.keys(shotFields),
  checkins: Object.keys(checkinFields),
  side_effects: Object.keys(sideEffectFields),
  // fileState is local-only and deliberately absent, so it never goes on the wire.
  photos: Object.keys(photoFields),
  reminder_rules: Object.keys(reminderRuleFields),
};

/** A stored row as plain data: base columns, bookkeeping columns and the entity's own fields. */
export type Row = Record<string, unknown> & {
  id: string;
  ownerId: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  dirty: number;
  syncError: string | null;
};

/** A soft-deleted row becomes a tombstone with exactly the six tombstone keys; health fields never leave the phone. */
export function toSyncRecord(entity: EntityName, row: Row): SyncRecord {
  if (row.deletedAt !== null) {
    return {
      entity,
      id: row.id,
      ownerId: row.ownerId,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      deletedAt: row.deletedAt,
    };
  }
  const rec: Record<string, unknown> = {
    entity,
    id: row.id,
    ownerId: row.ownerId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: null,
  };
  for (const k of FIELD_KEYS[entity]) rec[k] = row[k];
  return rec as SyncRecord;
}

/** A pulled record as a clean (dirty = 0) row. A tombstone carries only the base columns. */
export function fromSyncRecord(rec: SyncRecord): { entity: EntityName; row: Row } {
  const raw = rec as Record<string, unknown>;
  const row: Record<string, unknown> = {
    id: rec.id,
    ownerId: rec.ownerId,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    deletedAt: rec.deletedAt,
    dirty: 0,
    syncError: null,
  };
  if (rec.deletedAt === null) for (const k of FIELD_KEYS[rec.entity]) row[k] = raw[k];
  return { entity: rec.entity, row: row as Row };
}
