import { and, count, eq, inArray, isNotNull, isNull, ne } from 'drizzle-orm';
import {
  ENTITIES,
  builtinMeasurementTypeId,
  isTombstone,
  isVisibleTo,
  liveRecordSchema,
  newId,
  resolveIncoming,
} from '@ow/shared';
import type { EntityName, LiveRecordOf, PushResult, SyncRecord, VisibilityEntry } from '@ow/shared';
import { FIELD_KEYS, fromSyncRecord, toSyncRecord, type Row } from './mapping';
import { TABLES, kv, photos, weightEntries, type AppDb } from './schema';

// Every table has the same base columns; weight_entries stands in for them all at the type level.
type AnyTable = typeof weightEntries;
const table = (entity: EntityName): AnyTable => TABLES[entity] as unknown as AnyTable;

const writeListeners = new Set<() => void>();

/** Fires after every successful local insert, update or soft delete (the sync triggers debounce it). */
export function onLocalWrite(listener: () => void): () => void {
  writeListeners.add(listener);
  return () => {
    writeListeners.delete(listener);
  };
}

function emitLocalWrite(): void {
  for (const l of [...writeListeners]) {
    try {
      l();
    } catch {
      // a faulty listener must not fail the write
    }
  }
}

/** What a caller supplies on insert: everything except what the repo owns. */
export type OwnFields<E extends EntityName> = Omit<
  LiveRecordOf<E>,
  'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'entity'
>;
export type OwnPatch<E extends EntityName> = Partial<Omit<OwnFields<E>, 'ownerId'>>;

function getRow(db: AppDb, entity: EntityName, id: string): Row | null {
  const t = table(entity);
  const rows = db.select().from(t).where(eq(t.id, id)).limit(1).all();
  return rows[0] ?? null;
}

function pickFields(entity: EntityName, row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of FIELD_KEYS[entity]) out[k] = row[k];
  return out;
}

/** Id by the shared rules: profile = ownerId, built-in type = deterministic, everything else UUIDv7. */
function pickId<E extends EntityName>(entity: E, fields: OwnFields<E>): string {
  if (entity === 'profile') return fields.ownerId;
  if (entity === 'measurement_types') {
    const key = (fields as unknown as OwnFields<'measurement_types'>).key;
    if (key !== null) return builtinMeasurementTypeId(fields.ownerId, key);
  }
  return newId();
}

/** `id` is for a photo, whose id names its file before the row exists; the shared schema still checks it. */
export function insertOwn<E extends EntityName>(
  db: AppDb,
  entity: E,
  fields: OwnFields<E>,
  now: number,
  id?: string,
): SyncRecord {
  const parsed = liveRecordSchema.parse({
    ...fields,
    entity,
    id: id ?? pickId(entity, fields),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  });
  const { row } = fromSyncRecord(parsed);
  // My new photo's file exists only on this phone until the photo step uploads it.
  const local = entity === 'photos' ? { fileState: 'pending' } : {};
  db.insert(table(entity))
    .values({ ...row, ...local, dirty: 1 } as never)
    .run();
  emitLocalWrite();
  return parsed;
}

export function updateOwn<E extends EntityName>(
  db: AppDb,
  entity: E,
  id: string,
  patch: OwnPatch<E>,
  now: number,
): SyncRecord {
  const current = getRow(db, entity, id);
  if (current === null) throw new Error(`${entity} row not found`);
  if (current.deletedAt !== null) throw new Error(`${entity} row is deleted`);
  const allowed: Record<string, unknown> = {};
  for (const k of FIELD_KEYS[entity])
    if (k in patch) allowed[k] = (patch as Record<string, unknown>)[k];
  const parsed = liveRecordSchema.parse({
    ...toSyncRecord(entity, current),
    ...allowed,
    updatedAt: now,
  });
  const { row } = fromSyncRecord(parsed);
  const t = table(entity);
  // Editing a quarantined row puts it back in the push queue with the error cleared.
  db.update(t)
    .set({ ...pickFields(entity, row), updatedAt: now, dirty: 1, syncError: null })
    .where(eq(t.id, id))
    .run();
  emitLocalWrite();
  return parsed;
}

export function softDeleteOwn(db: AppDb, entity: EntityName, id: string, now: number): void {
  // The server rejects tombstones for these (deletes win, so it would be permanent), so never create them.
  if (entity === 'profile') throw new Error('profile cannot be deleted');
  const current = getRow(db, entity, id);
  if (current === null) throw new Error(`${entity} row not found`);
  if (entity === 'measurement_types' && current.key !== null)
    throw new Error('built-in measurement type cannot be deleted');
  if (current.deletedAt !== null) return;
  const t = table(entity);
  db.update(t)
    .set({ deletedAt: now, updatedAt: now, dirty: 1, syncError: null })
    .where(eq(t.id, id))
    .run();
  emitLocalWrite();
}

/** Records waiting to be pushed, as wire records (tombstones for soft-deleted rows). */
export function listDirty(db: AppDb): SyncRecord[] {
  const out: SyncRecord[] = [];
  for (const entity of ENTITIES) {
    const t = table(entity);
    for (const row of db.select().from(t).where(eq(t.dirty, 1)).all())
      out.push(toSyncRecord(entity, row));
  }
  return out;
}

/**
 * Applies push results. Clearing is guarded by the updatedAt that was sent, so a row edited while the
 * request was in flight stays dirty and goes out next time.
 */
export function markPushed(db: AppDb, results: PushResult[], sentRecords: SyncRecord[]): void {
  const sent = new Map(sentRecords.map((r) => [r.id, r]));
  db.transaction((tx) => {
    for (const result of results) {
      const rec = sent.get(result.id);
      if (rec === undefined) continue;
      const t = table(rec.entity);
      if (result.status === 'rejected') {
        tx.update(t)
          .set({ dirty: 0, syncError: result.code })
          .where(and(eq(t.id, rec.id), eq(t.updatedAt, rec.updatedAt)))
          .run();
      } else if (isTombstone(rec)) {
        tx.delete(t)
          .where(and(eq(t.id, rec.id), isNotNull(t.deletedAt)))
          .run();
      } else {
        tx.update(t)
          .set({ dirty: 0, syncError: null })
          .where(and(eq(t.id, rec.id), eq(t.updatedAt, rec.updatedAt)))
          .run();
      }
    }
  });
}

export function applyIncoming(db: AppDb, records: SyncRecord[]): void {
  db.transaction((tx) => {
    for (const rec of records) {
      const t = table(rec.entity);
      const found = tx.select().from(t).where(eq(t.id, rec.id)).limit(1).all()[0] as
        Row | undefined;
      const action = resolveIncoming(
        found
          ? {
              updatedAt: found.updatedAt,
              dirty: found.dirty === 1,
              deleted: found.deletedAt !== null,
            }
          : null,
        rec,
      );
      if (action === 'skip') continue;
      // A tombstone for a row we never had is a no-op: never store tombstone rows from the server.
      if (action === 'delete') {
        tx.delete(t).where(eq(t.id, rec.id)).run();
        continue;
      }
      // Intended: an incoming live row replaces a quarantined local edit and clears sync_error.
      // The server rejected that edit, so it would never sync anyway.
      const { row } = fromSyncRecord(rec);
      tx.insert(t)
        .values(row as never)
        .onConflictDoUpdate({ target: t.id, set: row })
        .run();
    }
  });
}

/** Drops other people's rows that the current visibility no longer allows (revoked or narrowed shares). */
export function purgeInvisible(db: AppDb, me: string, visibility: VisibilityEntry[]): void {
  db.transaction((tx) => {
    for (const entity of ENTITIES) {
      const t = table(entity);
      const owners = tx
        .selectDistinct({ ownerId: t.ownerId })
        .from(t)
        .where(ne(t.ownerId, me))
        .all();
      for (const { ownerId } of owners) {
        if (!isVisibleTo({ ownerId, entity }, me, visibility))
          tx.delete(t).where(eq(t.ownerId, ownerId)).run();
      }
    }
  });
}

/** Unsynced work: dirty rows, plus my live photos whose file still has to upload (pending) or download (remote). */
export function pendingCount(db: AppDb, me: string): number {
  let total = 0;
  for (const entity of ENTITIES) {
    const t = table(entity);
    total += db.select({ n: count() }).from(t).where(eq(t.dirty, 1)).get()?.n ?? 0;
  }
  total +=
    db
      .select({ n: count() })
      .from(photos)
      .where(
        and(
          eq(photos.ownerId, me),
          isNull(photos.deletedAt),
          // A quarantined photo (413/415) counts as rejected instead.
          isNull(photos.syncError),
          inArray(photos.fileState, ['pending', 'remote']),
        ),
      )
      .get()?.n ?? 0;
  return total;
}

export function getKv(db: AppDb, key: string): string | null {
  return db.select().from(kv).where(eq(kv.key, key)).get()?.value ?? null;
}

export function setKv(db: AppDb, key: string, value: string): void {
  db.insert(kv).values({ key, value }).onConflictDoUpdate({ target: kv.key, set: { value } }).run();
}

const SEEN_MILESTONES_KEY = 'seenMilestones';

/** Ids of the milestone reactions already shown on this account; anything unreadable counts as none. */
export function getSeenMilestones(db: AppDb): string[] {
  try {
    const v: unknown = JSON.parse(getKv(db, SEEN_MILESTONES_KEY) ?? '[]');
    return Array.isArray(v) && v.every((x) => typeof x === 'string') ? v : [];
  } catch {
    return [];
  }
}

export function setSeenMilestones(db: AppDb, ids: string[]): void {
  setKv(db, SEEN_MILESTONES_KEY, JSON.stringify(ids));
}

/** Rows that the server (or the size guard) refused; they are kept locally but not pushed. */
export function rejectedCount(db: AppDb): number {
  let total = 0;
  for (const entity of ENTITIES) {
    const t = table(entity);
    total += db.select({ n: count() }).from(t).where(isNotNull(t.syncError)).get()?.n ?? 0;
  }
  return total;
}

/** After a server restore: every row of mine goes back into the push queue, errors cleared. Caller owns the transaction. */
export function markAllOwnDirty(db: AppDb, me: string): void {
  for (const entity of ENTITIES) {
    const t = table(entity);
    db.update(t).set({ dirty: 1, syncError: null }).where(eq(t.ownerId, me)).run();
  }
  // The restored server may lack the files too: upload every photo file this phone holds again.
  db.update(photos)
    .set({ fileState: 'pending' })
    .where(and(eq(photos.ownerId, me), isNull(photos.deletedAt), eq(photos.fileState, 'synced')))
    .run();
}

/** Whether the profile row for this user exists locally (a returning user has it after the first sync). */
export function hasOwnProfile(db: AppDb, me: string): boolean {
  const t = table('profile');
  return (
    db
      .select({ id: t.id })
      .from(t)
      .where(and(eq(t.id, me), isNull(t.deletedAt)))
      .get() !== undefined
  );
}

/** Live (not deleted) rows per table; for the placeholder home screen. */
export function liveRowCounts(db: AppDb): Record<EntityName, number> {
  const out = {} as Record<EntityName, number>;
  for (const entity of ENTITIES) {
    const t = table(entity);
    out[entity] = db.select({ n: count() }).from(t).where(isNull(t.deletedAt)).get()?.n ?? 0;
  }
  return out;
}
