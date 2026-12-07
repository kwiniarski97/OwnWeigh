import { describe, expect, it, vi } from 'vitest';
import { newId, shouldServerAccept, isTombstone, PUSH_MAX_RECORDS } from '@ow/shared';
import type { PullResponse, PushResult, SyncRecord, VisibilityEntry } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { ApiError, OfflineError, SignedOutError } from '../src/api/errors';
import type { ApiClient } from '../src/api/client';
import {
  applyIncoming,
  getKv,
  insertOwn,
  listDirty,
  pendingCount,
  updateOwn,
} from '../src/db/repo';
import { photos, weightEntries } from '../src/db/schema';
import { createSyncEngine } from '../src/sync/engine';
import { createPhotoSync } from '../src/sync/photo-sync';
import { makeMemoryPhotoFs } from './helpers/photo-fs';
import { getSyncStatus, resetSyncStatus } from '../src/sync/status';

const alice = newId();
const bob = newId();
const weight = (ownerId: string, kg = 90) => ({
  ownerId,
  measuredAt: 1000,
  weightKg: kg,
  note: null,
});

type Stored = { rec: SyncRecord; rev: number };

function makeFakeApi(opts: { pageSize?: number; visibility?: VisibilityEntry[] } = {}) {
  const store = new Map<string, Stored>();
  let rev = 0;
  const state = {
    instanceId: 'inst-1',
    visibility: opts.visibility ?? [],
    pageSize: opts.pageSize ?? 500,
    pushErr: null as Error | null,
    pullErr: null as Error | null,
    maxBatch: Infinity,
    onPush: null as null | (() => void | Promise<void>),
    failPullAt: 0,
  };
  const calls = { push: [] as number[], pull: [] as string[] };
  const api = {
    push: vi.fn(async ({ records }: { records: Record<string, unknown>[] }) => {
      calls.push.push(records.length);
      await state.onPush?.();
      if (state.pushErr) throw state.pushErr;
      if (records.length > state.maxBatch) throw new ApiError('PAYLOAD_TOO_LARGE', 413);
      const results: PushResult[] = records.map((r) => {
        const rec = r as unknown as SyncRecord;
        const cur = store.get(rec.id);
        if (
          !shouldServerAccept(
            cur ? { updatedAt: cur.rec.updatedAt, deleted: isTombstone(cur.rec) } : null,
            rec,
          )
        )
          return { id: rec.id, status: 'ignored' };
        store.set(rec.id, { rec, rev: ++rev });
        return { id: rec.id, status: 'accepted', rev };
      });
      return { results };
    }),
    pull: vi.fn(async ({ since }: { since: string }): Promise<PullResponse> => {
      calls.pull.push(since);
      if (state.failPullAt === calls.pull.length) throw new OfflineError();
      if (state.pullErr) throw state.pullErr;
      const s = Number(since);
      const all = [...store.values()].filter((x) => x.rev > s).sort((a, b) => a.rev - b.rev);
      const page = all.slice(0, state.pageSize);
      return {
        records: page.map((x) => x.rec),
        visibility: state.visibility,
        cursor: page.length ? String(page[page.length - 1].rev) : since,
        hasMore: all.length > page.length,
        instanceId: state.instanceId,
      };
    }),
  };
  return { api: api as unknown as ApiClient, store, state, calls, wipe: () => store.clear() };
}

const setup = (
  o: Parameters<typeof makeFakeApi>[0] = {},
  extra: { isOnline?: () => Promise<boolean> } = {},
) => {
  resetSyncStatus();
  const db = makeTestDb();
  const fake = makeFakeApi(o);
  const engine = createSyncEngine({ db, api: fake.api, me: alice, now: () => 5000, ...extra });
  return { db, fake, engine };
};

describe('sync engine', () => {
  it('push then pull round-trips; pending 0 and cursor stored', async () => {
    const { db, fake, engine } = setup();
    insertOwn(db, 'weight_entries', weight(alice), 10);
    expect(await engine.syncNow()).toEqual({ ok: true });
    expect(pendingCount(db, alice)).toBe(0);
    expect(getKv(db, 'cursor')).toBe('1');
    expect(getKv(db, 'lastSyncedAt')).toBe('5000');
    // second device of the same account
    const db2 = makeTestDb();
    const e2 = createSyncEngine({ db: db2, api: fake.api, me: alice, now: () => 6000 });
    await e2.syncNow();
    expect(db2.select().from(weightEntries).all()).toHaveLength(1);
    expect(getSyncStatus().pending).toBe(0);
  });

  it('single-flight: two calls at once → one run plus one follow-up', async () => {
    const { db, fake, engine } = setup();
    insertOwn(db, 'weight_entries', weight(alice), 10);
    let n = 0;
    fake.state.onPush = () => {
      if (n++ === 0) insertOwn(db, 'weight_entries', { ...weight(alice), measuredAt: 2000 }, 11);
    };
    const a = engine.syncNow();
    const b = engine.syncNow();
    const c = engine.syncNow();
    expect(b).toBe(a);
    expect(c).toBe(a);
    await a;
    await vi.waitFor(() => expect(fake.api.push).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(getSyncStatus().state).toBe('idle'));
    expect(pendingCount(db, alice)).toBe(0);
    expect(fake.api.push).toHaveBeenCalledTimes(2);
  });

  it('pulls 3 pages and the cursor equals the last page cursor', async () => {
    const { db, fake, engine } = setup({ pageSize: 2 });
    const other = makeTestDb();
    for (let i = 0; i < 5; i++)
      insertOwn(other, 'weight_entries', { ...weight(alice), measuredAt: i + 1 }, 10 + i);
    await createSyncEngine({ db: other, api: fake.api, me: alice, now: () => 1 }).syncNow();
    await engine.syncNow();
    expect(db.select().from(weightEntries).all()).toHaveLength(5);
    expect(getKv(db, 'cursor')).toBe('5');
    expect(fake.calls.pull.slice(-3)).toEqual(['0', '2', '4']);
  });

  it('empty page keeps the existing cursor', async () => {
    const { db, engine } = setup();
    insertOwn(db, 'weight_entries', weight(alice), 10);
    await engine.syncNow();
    await engine.syncNow();
    expect(getKv(db, 'cursor')).toBe('1');
  });

  it('OfflineError → offline, rows stay dirty, status offline', async () => {
    const { db, fake, engine } = setup();
    insertOwn(db, 'weight_entries', weight(alice), 10);
    fake.state.pushErr = new OfflineError();
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'offline' });
    expect(listDirty(db)).toHaveLength(1);
    expect(getSyncStatus().state).toBe('offline');
    expect(getSyncStatus().pending).toBe(1);
  });

  it('OfflineError while the device is online → unreachable', async () => {
    const { fake, engine } = setup({}, { isOnline: async () => true });
    fake.state.pullErr = new OfflineError();
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'unreachable' });
    expect(getSyncStatus().state).toBe('unreachable');
  });

  it('OfflineError with isOnline false or throwing → offline', async () => {
    const a = setup({}, { isOnline: async () => false });
    a.fake.state.pullErr = new OfflineError();
    expect(await a.engine.syncNow()).toEqual({ ok: false, reason: 'offline' });
    const b = setup(
      {},
      {
        isOnline: async () => {
          throw new Error('x');
        },
      },
    );
    b.fake.state.pullErr = new OfflineError();
    expect(await b.engine.syncNow()).toEqual({ ok: false, reason: 'offline' });
  });

  it('SignedOutError → signed_out', async () => {
    const { fake, engine } = setup();
    fake.state.pullErr = new SignedOutError();
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'signed_out' });
    expect(getSyncStatus().state).toBe('signed_out');
  });

  it('502/503/504 → unreachable; other errors → error', async () => {
    for (const s of [502, 503, 504]) {
      const { fake, engine } = setup();
      fake.state.pullErr = new ApiError('INTERNAL', s);
      expect(await engine.syncNow()).toEqual({ ok: false, reason: 'unreachable' });
    }
    const { fake, engine } = setup();
    fake.state.pullErr = new ApiError('INTERNAL', 500);
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'error' });
    fake.state.pullErr = new Error('boom');
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'error' });
    expect(getSyncStatus().state).toBe('error');
  });

  it('stores visibility in status and kv, and purges invisible rows', async () => {
    const { db, fake, engine } = setup();
    const bobDb = makeTestDb();
    const rec = insertOwn(bobDb, 'weight_entries', weight(bob), 10);
    applyIncoming(db, [rec]);
    expect(db.select().from(weightEntries).all()).toHaveLength(1);
    const vis: VisibilityEntry[] = [
      { ownerId: newId(), displayName: 'Eve', categories: ['weight'] },
    ];
    fake.state.visibility = vis;
    await engine.syncNow();
    expect(db.select().from(weightEntries).all()).toHaveLength(0);
    expect(getSyncStatus().visibility).toEqual(vis);
    // survives a restart
    resetSyncStatus();
    createSyncEngine({ db, api: fake.api, me: alice, now: () => 1 });
    expect(getSyncStatus().visibility).toEqual(vis);
  });

  it('visible rows of others are kept', async () => {
    const { db, fake, engine } = setup({
      visibility: [{ ownerId: bob, displayName: 'Bob', categories: ['weight'] }],
    });
    applyIncoming(db, [insertOwn(makeTestDb(), 'weight_entries', weight(bob), 10)]);
    await engine.syncNow();
    expect(db.select().from(weightEntries).all()).toHaveLength(1);
    expect(fake.calls.pull).toHaveLength(1);
  });

  it('changed instanceId restarts from 0, re-pushes own rows, leaves others untouched', async () => {
    const { db, fake, engine } = setup({
      visibility: [{ ownerId: bob, displayName: 'Bob', categories: ['weight'] }],
    });
    insertOwn(db, 'weight_entries', weight(alice), 10);
    const bobRec = insertOwn(makeTestDb(), 'weight_entries', weight(bob), 10);
    applyIncoming(db, [bobRec]);
    await engine.syncNow();
    expect(getKv(db, 'instanceId')).toBe('inst-1');
    expect(getKv(db, 'cursor')).toBe('1');
    // server restored from an older backup: empty store, new id
    fake.wipe();
    fake.state.instanceId = 'inst-2';
    fake.calls.pull.length = 0;
    expect(await engine.syncNow()).toEqual({ ok: true });
    expect(fake.calls.pull[0]).toBe('1');
    expect(fake.calls.pull[1]).toBe('0');
    expect(fake.store.size).toBe(1); // own row re-pushed, bob's is not
    expect([...fake.store.values()][0].rec.ownerId).toBe(alice);
    expect(getKv(db, 'instanceId')).toBe('inst-2');
    expect(pendingCount(db, alice)).toBe(0);
    const rows = db.select().from(weightEntries).all();
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.ownerId === bob)?.dirty).toBe(0);
    expect(getKv(db, 'cursor')).toBe('0');
    await engine.syncNow();
    expect(getKv(db, 'cursor')).toBe('2');
  });

  it('first pull only stores the instanceId', async () => {
    const { db, fake, engine } = setup();
    await engine.syncNow();
    expect(getKv(db, 'instanceId')).toBe('inst-1');
    expect(fake.calls.pull).toEqual(['0']);
  });

  it('pushes in batches of PUSH_MAX_RECORDS', async () => {
    const { db, fake, engine } = setup();
    for (let i = 0; i < PUSH_MAX_RECORDS + 3; i++)
      insertOwn(db, 'weight_entries', { ...weight(alice), measuredAt: i + 1 }, 10);
    await engine.syncNow();
    expect(fake.calls.push).toEqual([PUSH_MAX_RECORDS, 3]);
    expect(pendingCount(db, alice)).toBe(0);
  });

  it('413 splits the batch in half; a single 413 record is quarantined', async () => {
    const { db, fake, engine } = setup();
    for (let i = 0; i < 4; i++)
      insertOwn(db, 'weight_entries', { ...weight(alice), measuredAt: i + 1 }, 10);
    fake.state.maxBatch = 2;
    await engine.syncNow();
    expect(fake.calls.push).toEqual([4, 2, 2]);
    expect(pendingCount(db, alice)).toBe(0);

    const t = setup();
    const rec = insertOwn(t.db, 'weight_entries', weight(alice), 10);
    t.fake.state.maxBatch = 0;
    expect(await t.engine.syncNow()).toEqual({ ok: true });
    expect(pendingCount(t.db, alice)).toBe(0);
    const row = t.db.select().from(weightEntries).all()[0];
    expect(row.id).toBe(rec.id);
    expect(row.syncError).toBe('PAYLOAD_TOO_LARGE');
    expect(getSyncStatus().rejected).toBe(1);
  });

  it('onSynced fires after successful runs only and can be unsubscribed', async () => {
    const { fake, engine } = setup();
    const fn = vi.fn();
    const off = engine.onSynced(fn);
    await engine.syncNow();
    expect(fn).toHaveBeenCalledTimes(1);
    fake.state.pullErr = new OfflineError();
    await engine.syncNow();
    expect(fn).toHaveBeenCalledTimes(1);
    fake.state.pullErr = null;
    off();
    await engine.syncNow();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('status is syncing during a run', async () => {
    const { engine } = setup();
    const p = engine.syncNow();
    expect(getSyncStatus().state).toBe('syncing');
    await p;
    expect(getSyncStatus().state).toBe('idle');
  });

  it('dispose: in-flight run does not touch status or listeners; later calls are signed_out', async () => {
    const { db, fake, engine } = setup();
    insertOwn(db, 'weight_entries', weight(alice), 10);
    let release!: () => void;
    fake.state.onPush = () => new Promise<void>((r) => (release = r));
    const fn = vi.fn();
    engine.onSynced(fn);
    const p = engine.syncNow();
    void engine.syncNow(); // queued follow-up
    engine.dispose();
    resetSyncStatus();
    release();
    await p;
    expect(getSyncStatus().state).toBe('idle');
    expect(getSyncStatus().lastSyncedAt).toBeNull();
    expect(fn).not.toHaveBeenCalled();
    const pushes = fake.calls.push.length;
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'signed_out' });
    expect(fake.calls.push.length).toBe(pushes);
  });

  it('pause: waits for the in-flight run, drops the queued follow-up, blocks new runs until resumed', async () => {
    const { db, fake, engine } = setup();
    insertOwn(db, 'weight_entries', weight(alice), 10);
    let release!: () => void;
    fake.state.onPush = () => new Promise<void>((r) => (release = r));
    const run = engine.syncNow();
    void engine.syncNow(); // queued follow-up
    let paused = false;
    const pausing = engine.pause().then((resume) => {
      paused = true;
      return resume;
    });
    await Promise.resolve();
    expect(paused).toBe(false); // still waiting for the in-flight run
    fake.state.onPush = null;
    release();
    await run;
    const resume = await pausing;
    const pushes = fake.calls.push.length;
    expect(pushes).toBe(1); // no follow-up ran
    insertOwn(db, 'weight_entries', { ...weight(alice), measuredAt: 2000 }, 11);
    expect((await engine.syncNow()).ok).toBe(false);
    expect(fake.calls.push.length).toBe(pushes);
    resume();
    expect(await engine.syncNow()).toEqual({ ok: true });
    expect(fake.calls.push.length).toBe(pushes + 1);
  });

  it('pause without a run in flight resolves at once', async () => {
    const { engine } = setup();
    const resume = await engine.pause();
    resume();
    expect(await engine.syncNow()).toEqual({ ok: true });
  });

  it('syncNow never rejects, even when the database throws', async () => {
    const { db, engine } = setup();
    (db as unknown as { $client: { close(): void } }).$client.close();
    await expect(engine.syncNow()).resolves.toEqual({ ok: false, reason: 'error' });
  });

  it('instance id changing twice in one run stops with error', async () => {
    const { db, fake, engine } = setup();
    await engine.syncNow();
    let n = 0;
    fake.api.pull = vi.fn(async () => ({
      records: [],
      visibility: [],
      cursor: '0',
      hasMore: false,
      instanceId: `x${n++}`,
    }));
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'error' });
    expect(getKv(db, 'instanceId')).toBe('x0');
  });

  it('a row edited while its push is in flight stays dirty and goes out next time', async () => {
    const { db, fake, engine } = setup();
    const rec = insertOwn(db, 'weight_entries', weight(alice), 10);
    fake.state.onPush = () => {
      updateOwn(db, 'weight_entries', rec.id, { weightKg: 85 }, 20);
    };
    await engine.syncNow();
    fake.state.onPush = null;
    expect(listDirty(db)).toHaveLength(1);
    await engine.syncNow();
    expect(pendingCount(db, alice)).toBe(0);
    const stored = [...fake.store.values()][0].rec as unknown as { weightKg: number };
    expect(stored.weightKg).toBe(85);
  });

  it('an error on page 2 of 3 keeps page 1 cursor and skips the purge', async () => {
    const { db, fake, engine } = setup({ pageSize: 1 });
    const other = makeTestDb();
    for (let i = 0; i < 3; i++)
      insertOwn(other, 'weight_entries', { ...weight(alice), measuredAt: i + 1 }, 10);
    await createSyncEngine({ db: other, api: fake.api, me: alice, now: () => 1 }).syncNow();
    applyIncoming(db, [insertOwn(makeTestDb(), 'weight_entries', weight(bob), 10)]);
    fake.calls.pull.length = 0;
    fake.state.failPullAt = 2;
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'offline' });
    expect(getKv(db, 'cursor')).toBe('1');
    expect(getKv(db, 'visibility')).toBeNull();
    expect(
      db
        .select()
        .from(weightEntries)
        .all()
        .some((r) => r.ownerId === bob),
    ).toBe(true);
  });
});

describe('sync engine photo step', () => {
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xff, 0xd9]);
  const photo = {
    ownerId: alice,
    takenAt: 1000,
    pose: null,
    sessionId: null,
    width: 10,
    height: 10,
  };

  it('runs the photo step after pull', async () => {
    resetSyncStatus();
    const db = makeTestDb();
    const fake = makeFakeApi();
    const order: string[] = [];
    fake.state.onPush = () => void order.push('push');
    const pull = fake.api.pull.bind(fake.api);
    (fake.api as { pull: ApiClient['pull'] }).pull = async (q) => {
      order.push('pull');
      return pull(q);
    };
    const engine = createSyncEngine({
      db,
      api: fake.api,
      me: alice,
      now: () => 5000,
      photos: {
        run: async () => {
          order.push(`photos:${getKv(db, 'lastSyncedAt')}`);
        },
      },
    });
    insertOwn(db, 'weight_entries', weight(alice), 10);
    expect(await engine.syncNow()).toEqual({ ok: true });
    expect(order).toEqual(['push', 'pull', 'photos:null']);
    expect(getKv(db, 'lastSyncedAt')).toBe('5000');
  });

  it('photo step offline error yields offline outcome', async () => {
    resetSyncStatus();
    const db = makeTestDb();
    const fake = makeFakeApi();
    const engine = createSyncEngine({
      db,
      api: fake.api,
      me: alice,
      now: () => 5000,
      photos: { run: () => Promise.reject(new OfflineError()) },
    });
    expect(await engine.syncNow()).toEqual({ ok: false, reason: 'offline' });
    expect(getKv(db, 'lastSyncedAt')).toBeNull();
    expect(getSyncStatus().state).toBe('offline');
  });

  it('instance change re-queues synced photos and uploads them again', async () => {
    resetSyncStatus();
    const db = makeTestDb();
    const fake = makeFakeApi();
    const files = new Map<string, Uint8Array>();
    (fake.api as unknown as { uploadPhoto: ApiClient['uploadPhoto'] }).uploadPhoto = async (
      id,
      bytes,
    ) => {
      if (!fake.store.has(id)) throw new ApiError('PHOTO_NOT_FOUND', 404);
      files.set(id, bytes);
    };
    (fake.api as unknown as { downloadPhoto: ApiClient['downloadPhoto'] }).downloadPhoto = async (
      id,
    ) => files.get(id) ?? null;
    const fs = makeMemoryPhotoFs();
    const engine = createSyncEngine({
      db,
      api: fake.api,
      me: alice,
      now: () => 5000,
      photos: createPhotoSync({ db, api: fake.api, me: alice, fs }),
    });
    const p = insertOwn(db, 'photos', photo, 10);
    fs.write('own', p.id, JPEG);
    expect(await engine.syncNow()).toEqual({ ok: true });
    expect(files.has(p.id)).toBe(true);
    expect(db.select().from(photos).get()?.fileState).toBe('synced');
    // server restored from a backup that has neither the record nor the file
    fake.wipe();
    files.clear();
    fake.state.instanceId = 'inst-2';
    expect(await engine.syncNow()).toEqual({ ok: true });
    expect(files.get(p.id)).toEqual(JPEG);
    expect(db.select().from(photos).get()?.fileState).toBe('synced');
    expect(pendingCount(db, alice)).toBe(0);
  });
});
