import { categoryOf, isTombstone, syncRecordSchema, type SyncRecord } from '@wr/shared';
import type { records } from '../db/schema';

export type RecordRow = typeof records.$inferSelect;
export type RecordRowWithoutRev = Omit<RecordRow, 'rev'>;

const BASE_KEYS = ['entity', 'id', 'ownerId', 'createdAt', 'updatedAt', 'deletedAt'] as const;

/** Live records keep only their entity fields in `data`; tombstones have `data = NULL`. */
export function toRow(rec: SyncRecord): RecordRowWithoutRev {
  let data: string | null = null;
  if (!isTombstone(rec)) {
    const fields: Record<string, unknown> = { ...rec };
    for (const k of BASE_KEYS) delete fields[k];
    data = JSON.stringify(fields);
  }
  return {
    id: rec.id,
    entity: rec.entity,
    ownerId: rec.ownerId,
    category: categoryOf(rec),
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
    deletedAt: rec.deletedAt,
    data,
  };
}

export function fromRow(row: RecordRow): SyncRecord {
  const base = { entity: row.entity, id: row.id, ownerId: row.ownerId, createdAt: row.createdAt, updatedAt: row.updatedAt };
  if (row.data === null) return syncRecordSchema.parse({ ...base, deletedAt: row.deletedAt });
  return syncRecordSchema.parse({ ...(JSON.parse(row.data) as object), ...base, deletedAt: null });
}
