import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { builtinMeasurementTypeId, newId, syncRecordSchema } from '@ow/shared';
import type { SyncRecord } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import {
  applyIncoming,
  getKv,
  insertOwn,
  listDirty,
  markAllOwnDirty,
  rejectedCount,
  markPushed,
  pendingCount,
  purgeInvisible,
  setKv,
  softDeleteOwn,
  updateOwn,
} from '../src/db/repo';
import { toSyncRecord } from '../src/db/mapping';
import { TABLES, weightEntries } from '../src/db/schema';

const alice = newId();
const bob = newId();
const weight = (ownerId: string, kg = 90) => ({
  ownerId,
  measuredAt: 1000,
  weightKg: kg,
  note: null,
});
const shotFields = (ownerId: string) => ({
  ownerId,
  medicationId: newId(),
  takenAt: 5,
  doseMg: 2.5,
  site: 'abdomen_left' as const,
  note: null,
});

describe('local db repo', () => {
  it('insert marks the row dirty and an invalid weight throws a zod error', () => {
    const db = makeTestDb();
    insertOwn(db, 'weight_entries', weight(bob), 10);
    expect(listDirty(db)).toHaveLength(1);
    expect(pendingCount(db, bob)).toBe(1);
    expect(() => insertOwn(db, 'weight_entries', weight(bob, 5), 11)).toThrow(ZodError);
    expect(listDirty(db)).toHaveLength(1);
  });

  it('listDirty emits records that satisfy the shared sync schema', () => {
    const db = makeTestDb();
    insertOwn(
      db,
      'profile',
      {
        ownerId: bob,
        heightCm: 180,
        startWeightKg: 100,
        startDate: '2026-01-01',
        goalWeightKg: 80,
      },
      1,
    );
    insertOwn(
      db,
      'medications',
      {
        ownerId: bob,
        name: 'X',
        schedule: { type: 'weekly', weekday: 7, time: '18:00' },
        active: true,
        startedOn: '2026-01-01',
      },
      2,
    );
    insertOwn(
      db,
      'measurement_types',
      { ownerId: bob, key: null, customName: 'Calf', sortOrder: 1, archived: false },
      3,
    );
    const dirty = listDirty(db);
    expect(dirty).toHaveLength(3);
    for (const r of dirty) expect(syncRecordSchema.safeParse(r).success).toBe(true);
  });

  it('picks ids by the shared rules', () => {
    const db = makeTestDb();
    const p = insertOwn(
      db,
      'profile',
      {
        ownerId: bob,
        heightCm: 180,
        startWeightKg: 100,
        startDate: '2026-01-01',
        goalWeightKg: 80,
      },
      1,
    );
    expect(p.id).toBe(bob);
    const t = insertOwn(
      db,
      'measurement_types',
      { ownerId: bob, key: 'waist', customName: null, sortOrder: 0, archived: false },
      1,
    );
    expect(t.id).toBe(builtinMeasurementTypeId(bob, 'waist'));
    const w = insertOwn(db, 'weight_entries', weight(bob), 1);
    expect(w.id).not.toBe(bob);
  });

  it('updateOwn validates, bumps updatedAt and re-dirties', () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob), 10);
    markPushed(db, [{ id: w.id, status: 'accepted', rev: 1 }], [w]);
    expect(pendingCount(db, bob)).toBe(0);
    updateOwn(db, 'weight_entries', w.id, { weightKg: 89 }, 20);
    const [r] = listDirty(db);
    expect(r).toMatchObject({ weightKg: 89, updatedAt: 20, createdAt: 10 });
    expect(() => updateOwn(db, 'weight_entries', w.id, { weightKg: 1 }, 30)).toThrow(ZodError);
  });

  it('keeps row dirty when edited during push', () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob), 10);
    const sent = listDirty(db);
    updateOwn(db, 'weight_entries', w.id, { weightKg: 88 }, 20);
    markPushed(db, [{ id: w.id, status: 'accepted', rev: 1 }], sent);
    expect(pendingCount(db, bob)).toBe(1);
    expect(listDirty(db)[0]).toMatchObject({ weightKg: 88 });
  });

  it('a pushed tombstone is hard-deleted', () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob), 10);
    softDeleteOwn(db, 'weight_entries', w.id, 20);
    const sent = listDirty(db);
    expect(sent).toHaveLength(1);
    markPushed(db, [{ id: w.id, status: 'ignored' }], sent);
    expect(db.select().from(weightEntries).all()).toHaveLength(0);
  });

  it('tombstones carry exactly the six tombstone keys', () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob), 10);
    softDeleteOwn(db, 'weight_entries', w.id, 20);
    const [t] = listDirty(db);
    expect(Object.keys(t).sort()).toEqual([
      'createdAt',
      'deletedAt',
      'entity',
      'id',
      'ownerId',
      'updatedAt',
    ]);
    expect(syncRecordSchema.safeParse(t).success).toBe(true);
    expect(t).toMatchObject({ createdAt: 10, updatedAt: 20, deletedAt: 20 });
  });

  it('softDeleteOwn refuses profile and built-in measurement types', () => {
    const db = makeTestDb();
    const p = insertOwn(
      db,
      'profile',
      {
        ownerId: bob,
        heightCm: 180,
        startWeightKg: 100,
        startDate: '2026-01-01',
        goalWeightKg: 80,
      },
      1,
    );
    const t = insertOwn(
      db,
      'measurement_types',
      { ownerId: bob, key: 'hips', customName: null, sortOrder: 0, archived: false },
      1,
    );
    const c = insertOwn(
      db,
      'measurement_types',
      { ownerId: bob, key: null, customName: 'Calf', sortOrder: 1, archived: false },
      1,
    );
    expect(() => softDeleteOwn(db, 'profile', p.id, 2)).toThrow();
    expect(() => softDeleteOwn(db, 'measurement_types', t.id, 2)).toThrow();
    softDeleteOwn(db, 'measurement_types', c.id, 2);
    expect(listDirty(db).filter((r) => r.deletedAt !== null)).toHaveLength(1);
  });

  it('rejected quarantines the row; editing it re-queues it', () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob), 10);
    markPushed(db, [{ id: w.id, status: 'rejected', code: 'VALIDATION_FAILED' }], [w]);
    expect(pendingCount(db, bob)).toBe(0);
    const [row] = db.select().from(weightEntries).all();
    expect(row).toMatchObject({ dirty: 0, syncError: 'VALIDATION_FAILED' });
    updateOwn(db, 'weight_entries', w.id, { weightKg: 91 }, 20);
    expect(pendingCount(db, bob)).toBe(1);
    expect(db.select().from(weightEntries).all()[0].syncError).toBeNull();
  });

  it('rejected for a row edited in flight leaves it dirty with no sync_error', () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob), 10);
    const sent = listDirty(db);
    updateOwn(db, 'weight_entries', w.id, { weightKg: 88 }, 20);
    markPushed(db, [{ id: w.id, status: 'rejected', code: 'VALIDATION_FAILED' }], sent);
    expect(pendingCount(db, bob)).toBe(1);
    expect(db.select().from(weightEntries).all()[0].syncError).toBeNull();
  });

  it('softDeleteOwn during the push of the live version keeps the tombstone dirty', () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob), 10);
    const sent = listDirty(db);
    softDeleteOwn(db, 'weight_entries', w.id, 20);
    markPushed(db, [{ id: w.id, status: 'accepted', rev: 1 }], sent);
    const [t] = listDirty(db);
    expect(t).toMatchObject({ id: w.id, deletedAt: 20 });
  });

  it('an incoming tombstone deletes a dirty local row', () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob), 10);
    applyIncoming(db, [
      {
        entity: 'weight_entries',
        id: w.id,
        ownerId: bob,
        createdAt: 10,
        updatedAt: 15,
        deletedAt: 15,
      },
    ]);
    expect(db.select().from(weightEntries).all()).toHaveLength(0);
  });

  it('an incoming tombstone for an unknown row is a no-op', () => {
    const db = makeTestDb();
    applyIncoming(db, [
      {
        entity: 'weight_entries',
        id: newId(),
        ownerId: alice,
        createdAt: 1,
        updatedAt: 2,
        deletedAt: 2,
      },
    ]);
    expect(db.select().from(weightEntries).all()).toHaveLength(0);
  });

  it("an incoming older version doesn't overwrite a dirty newer local row", () => {
    const db = makeTestDb();
    const w = insertOwn(db, 'weight_entries', weight(bob, 90), 100);
    applyIncoming(db, [{ ...(w as object), weightKg: 70, updatedAt: 50 } as SyncRecord]);
    expect(listDirty(db)[0]).toMatchObject({ weightKg: 90, updatedAt: 100 });
  });

  it('applyIncoming upserts clean rows and a newer version replaces a clean one', () => {
    const db = makeTestDb();
    const rec = {
      entity: 'weight_entries',
      id: newId(),
      ownerId: alice,
      createdAt: 1,
      updatedAt: 2,
      deletedAt: null,
      measuredAt: 5,
      weightKg: 80,
      note: null,
    } as SyncRecord;
    applyIncoming(db, [rec]);
    expect(pendingCount(db, bob)).toBe(0);
    applyIncoming(db, [{ ...rec, weightKg: 79, updatedAt: 3 } as SyncRecord]);
    const rows = db.select().from(weightEntries).all();
    expect(rows).toHaveLength(1);
    expect(toSyncRecord('weight_entries', rows[0] as never)).toMatchObject({
      weightKg: 79,
      updatedAt: 3,
    });
  });

  it("purgeInvisible removes Alice's shots from Bob's db, keeps her weight and Bob's own rows", () => {
    const db = makeTestDb();
    insertOwn(db, 'weight_entries', weight(bob), 1);
    insertOwn(db, 'shots', shotFields(bob), 1);
    const w = {
      entity: 'weight_entries',
      id: newId(),
      ownerId: alice,
      createdAt: 1,
      updatedAt: 2,
      deletedAt: null,
      measuredAt: 5,
      weightKg: 80,
      note: null,
    } as SyncRecord;
    const s = {
      entity: 'shots',
      id: newId(),
      createdAt: 1,
      updatedAt: 2,
      deletedAt: null,
      ...shotFields(alice),
    } as SyncRecord;
    applyIncoming(db, [w, s]);
    purgeInvisible(db, bob, [{ ownerId: alice, displayName: 'Alice', categories: ['weight'] }]);
    const ids = (e: 'weight_entries' | 'shots') => listAll(db, e);
    expect(ids('weight_entries')).toHaveLength(2);
    expect(ids('shots')).toHaveLength(1);
    expect(ids('shots')[0].ownerId).toBe(bob);
  });

  it('databases are isolated per account', () => {
    const a = makeTestDb();
    const b = makeTestDb();
    insertOwn(a, 'weight_entries', weight(alice), 1);
    setKv(a, 'cursor', 'x');
    expect(listDirty(b)).toHaveLength(0);
    expect(b.select().from(weightEntries).all()).toHaveLength(0);
    expect(getKv(b, 'cursor')).toBeNull();
    expect(getKv(a, 'cursor')).toBe('x');
  });

  it('kv overwrites', () => {
    const db = makeTestDb();
    setKv(db, 'cursor', '1');
    setKv(db, 'cursor', '2');
    expect(getKv(db, 'cursor')).toBe('2');
  });

  it('markAllOwnDirty re-dirties own rows only and clears sync_error; rejectedCount counts errors', () => {
    const db = makeTestDb();
    const mine = insertOwn(db, 'weight_entries', weight(alice), 10);
    const other = insertOwn(db, 'weight_entries', weight(bob), 10);
    markPushed(
      db,
      [
        { id: mine.id, status: 'rejected', code: 'VALIDATION_FAILED' },
        { id: other.id, status: 'rejected', code: 'VALIDATION_FAILED' },
      ],
      [mine, other],
    );
    expect(pendingCount(db, bob)).toBe(0);
    expect(rejectedCount(db)).toBe(2);
    markAllOwnDirty(db, alice);
    expect(listDirty(db).map((r) => r.id)).toEqual([mine.id]);
    expect(rejectedCount(db)).toBe(1);
  });
});

function listAll(db: ReturnType<typeof makeTestDb>, e: 'weight_entries' | 'shots') {
  return db.select().from(TABLES[e]).all();
}

const photo = (ownerId: string) => ({
  ownerId,
  takenAt: 1000,
  pose: null,
  sessionId: null,
  width: 1500,
  height: 2000,
});
const fileStateOf = (db: ReturnType<typeof makeTestDb>, id: string) =>
  db.select().from(TABLES.photos).where(eq(TABLES.photos.id, id)).get()?.fileState;

describe('photo file state', () => {
  it('own photo insert is pending; incoming photo is remote; incoming update keeps file_state', () => {
    const db = makeTestDb();
    const mine = insertOwn(db, 'photos', photo(alice), 10);
    expect(fileStateOf(db, mine.id)).toBe('pending');

    const src = makeTestDb();
    const theirs = insertOwn(src, 'photos', photo(bob), 10);
    applyIncoming(db, [theirs]);
    expect(fileStateOf(db, theirs.id)).toBe('remote');

    db.update(TABLES.photos)
      .set({ fileState: 'synced' })
      .where(eq(TABLES.photos.id, theirs.id))
      .run();
    applyIncoming(db, [{ ...theirs, updatedAt: 20, pose: 'side' } as SyncRecord]);
    expect(fileStateOf(db, theirs.id)).toBe('synced');
  });

  it("pendingCount counts my pending and remote photos, not other people's", () => {
    const db = makeTestDb();
    const src = makeTestDb();
    const mine = insertOwn(db, 'photos', photo(alice), 10);
    markPushed(db, [{ id: mine.id, status: 'accepted', rev: 1 }], [mine]);
    expect(pendingCount(db, alice)).toBe(1); // record pushed, file still pending

    applyIncoming(db, [insertOwn(src, 'photos', photo(bob), 10)]);
    expect(pendingCount(db, alice)).toBe(1); // bob's remote photo is not mine to send

    applyIncoming(db, [insertOwn(src, 'photos', photo(alice), 10)]);
    expect(pendingCount(db, alice)).toBe(2); // my photo from another phone, not downloaded yet

    db.update(TABLES.photos).set({ fileState: 'synced' }).run();
    expect(pendingCount(db, alice)).toBe(0);
  });

  it('markAllOwnDirty re-queues my synced photos, not remote ones', () => {
    const db = makeTestDb();
    const src = makeTestDb();
    const synced = insertOwn(db, 'photos', photo(alice), 10);
    db.update(TABLES.photos)
      .set({ fileState: 'synced' })
      .where(eq(TABLES.photos.id, synced.id))
      .run();
    const remote = insertOwn(src, 'photos', photo(alice), 10);
    applyIncoming(db, [remote]);
    const theirs = insertOwn(src, 'photos', photo(bob), 10);
    applyIncoming(db, [theirs]);
    db.update(TABLES.photos)
      .set({ fileState: 'synced' })
      .where(eq(TABLES.photos.id, theirs.id))
      .run();

    markAllOwnDirty(db, alice);
    expect(fileStateOf(db, synced.id)).toBe('pending');
    expect(fileStateOf(db, remote.id)).toBe('remote');
    expect(fileStateOf(db, theirs.id)).toBe('synced');
  });
});
