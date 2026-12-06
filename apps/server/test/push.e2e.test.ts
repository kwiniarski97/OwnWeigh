import { builtinMeasurementTypeId, newId, type PushResponse } from '@wr/shared';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { DB } from '../src/db/db.module';
import type { AppDb } from '../src/db/database';
import { records } from '../src/db/schema';
import { createTestApp, type TestApp } from './helpers/app';
import { makeIssuer, type TestIssuer } from './helpers/oidc';

let t: TestApp;
let issuer: TestIssuer;
afterEach(async () => {
  await t.close();
});

async function boot() {
  issuer = await makeIssuer();
  t = await createTestApp({ jwks: issuer.jwks });
}
const db = () => t.app.get<AppDb>(DB);
async function login(sub: string): Promise<{ id: string; token: string }> {
  const token = await issuer.sign({ sub });
  const res = await t.http.get('/api/me').set('Authorization', `Bearer ${token}`);
  return { id: (res.body as { id: string }).id, token };
}
const weight = (ownerId: string, over: Record<string, unknown> = {}) => ({
  entity: 'weight_entries',
  id: newId(),
  ownerId,
  createdAt: 1000,
  updatedAt: 2000,
  deletedAt: null,
  measuredAt: 1500,
  weightKg: 87.3,
  note: null,
  ...over,
});
const tomb = (r: { id: string; ownerId: string; entity: string }, updatedAt = 3000) => ({
  entity: r.entity,
  id: r.id,
  ownerId: r.ownerId,
  createdAt: 1000,
  updatedAt,
  deletedAt: updatedAt,
});
async function push(token: string, recs: unknown[]) {
  return t.http.post('/api/sync/push').set('Authorization', `Bearer ${token}`).send({ records: recs });
}
const results = (res: { body: unknown }) => (res.body as PushResponse).results;

describe('POST /api/sync/push', () => {
  it('401 without a token', async () => {
    await boot();
    expect((await t.http.post('/api/sync/push').send({ records: [] })).status).toBe(401);
  });

  it('accepts a new record with rev 1, ignores older, accepts newer with rev 2', async () => {
    await boot();
    const a = await login('alice');
    const w = weight(a.id);
    let res = await push(a.token, [w]);
    expect(res.status).toBe(200);
    expect(results(res)).toEqual([{ id: w.id, status: 'accepted', rev: 1 }]);
    res = await push(a.token, [{ ...w, updatedAt: 1999, weightKg: 80 }]);
    expect(results(res)).toEqual([{ id: w.id, status: 'ignored' }]);
    res = await push(a.token, [{ ...w, updatedAt: 2500, weightKg: 86 }]);
    expect(results(res)).toEqual([{ id: w.id, status: 'accepted', rev: 2 }]);
    const row = db().select().from(records).where(eq(records.id, w.id)).get()!;
    expect(row).toMatchObject({ rev: 2, updatedAt: 2500, createdAt: 1000, category: 'weight', ownerId: a.id, entity: 'weight_entries' });
    expect(JSON.parse(row.data!)).toEqual({ measuredAt: 1500, weightKg: 86, note: null });
  });

  it('stores a tombstone with data NULL, and ignores a live write over it', async () => {
    await boot();
    const a = await login('alice');
    const w = weight(a.id);
    await push(a.token, [w]);
    const res = await push(a.token, [tomb(w)]);
    expect(results(res)).toEqual([{ id: w.id, status: 'accepted', rev: 2 }]);
    const row = db().select().from(records).where(eq(records.id, w.id)).get()!;
    expect(row.data).toBeNull();
    expect(row.deletedAt).toBe(3000);
    expect(row.category).toBe('weight');
    const again = await push(a.token, [{ ...w, updatedAt: 9999 }]);
    expect(results(again)).toEqual([{ id: w.id, status: 'ignored' }]);
  });

  it('accepts a tombstone older than the stored live row (deletes win)', async () => {
    await boot();
    const a = await login('alice');
    const w = weight(a.id, { updatedAt: 5000 });
    await push(a.token, [w]);
    const res = await push(a.token, [tomb(w, 1500)]);
    expect(results(res)).toEqual([{ id: w.id, status: 'accepted', rev: 2 }]);
    expect(db().select().from(records).where(eq(records.id, w.id)).get()).toMatchObject({ deletedAt: 1500, data: null });
  });

  it('rejects a tombstone with a foreign ownerId (NOT_OWNER)', async () => {
    await boot();
    const a = await login('alice');
    const b = await login('bob');
    const w = weight(a.id);
    await push(a.token, [w]);
    const res = await push(b.token, [tomb(w)]);
    expect(results(res)).toEqual([{ id: w.id, status: 'rejected', code: 'NOT_OWNER' }]);
    expect(db().select().from(records).where(eq(records.id, w.id)).get()).toMatchObject({ deletedAt: null });
  });

  it('rejects a foreign ownerId with NOT_OWNER and stores nothing', async () => {
    await boot();
    const a = await login('alice');
    const b = await login('bob');
    const w = weight(a.id);
    const res = await push(b.token, [w]);
    expect(results(res)).toEqual([{ id: w.id, status: 'rejected', code: 'NOT_OWNER' }]);
    expect(db().select().from(records).all()).toHaveLength(0);
  });

  it("rejects Bob pushing Alice's existing id under his own ownerId", async () => {
    await boot();
    const a = await login('alice');
    const b = await login('bob');
    const w = weight(a.id);
    await push(a.token, [w]);
    const res = await push(b.token, [{ ...w, ownerId: b.id, updatedAt: 9000 }]);
    expect(results(res)).toEqual([{ id: w.id, status: 'rejected', code: 'NOT_OWNER' }]);
    expect(db().select().from(records).where(eq(records.id, w.id)).get()).toMatchObject({ ownerId: a.id, updatedAt: 2000 });
  });

  it('rejects a profile whose id is not the user id, and profile tombstones', async () => {
    await boot();
    const a = await login('alice');
    const p = {
      entity: 'profile',
      id: newId(),
      ownerId: a.id,
      createdAt: 1,
      updatedAt: 2,
      deletedAt: null,
      heightCm: 180,
      startWeightKg: 100,
      startDate: '2026-01-01',
      goalWeightKg: 80,
    };
    expect(results(await push(a.token, [p]))[0]).toMatchObject({
      status: 'rejected',
      code: 'VALIDATION_FAILED',
    });
    const tp = {
      entity: 'profile',
      id: a.id,
      ownerId: a.id,
      createdAt: 1,
      updatedAt: 2,
      deletedAt: 2,
    };
    expect(results(await push(a.token, [tp]))[0]).toMatchObject({
      status: 'rejected',
      code: 'VALIDATION_FAILED',
    });
    const ok = { ...p, id: a.id };
    expect(results(await push(a.token, [ok]))[0]).toMatchObject({ status: 'accepted' });
    expect(results(await push(a.token, [{ ...tp, updatedAt: 9, deletedAt: 9 }]))[0]).toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(db().select().from(records).where(eq(records.id, a.id)).get()).toMatchObject({
      deletedAt: null,
    });
  });

  it("Bob cannot squat Alice's profile id or built-in type ids", async () => {
    await boot();
    const a = await login('alice');
    const b = await login('bob');
    const squat = weight(b.id, { id: a.id });
    expect(results(await push(b.token, [squat]))[0]).toMatchObject({
      status: 'rejected',
      code: 'VALIDATION_FAILED',
    });
    const builtin = {
      entity: 'measurement_types',
      id: builtinMeasurementTypeId(a.id, 'waist'),
      ownerId: b.id,
      createdAt: 1,
      updatedAt: 2,
      deletedAt: null,
      key: 'waist',
      customName: null,
      sortOrder: 0,
      archived: false,
    };
    expect(results(await push(b.token, [builtin]))[0]).toMatchObject({
      status: 'rejected',
      code: 'VALIDATION_FAILED',
    });
    expect(db().select().from(records).all()).toHaveLength(0);
    const p = {
      entity: 'profile',
      id: a.id,
      ownerId: a.id,
      createdAt: 1,
      updatedAt: 2,
      deletedAt: null,
      heightCm: 180,
      startWeightKg: 100,
      startDate: '2026-01-01',
      goalWeightKg: 80,
    };
    const own = { ...builtin, ownerId: a.id };
    expect(results(await push(a.token, [p, own])).map((r) => r.status)).toEqual([
      'accepted',
      'accepted',
    ]);
  });

  it('a tombstone for an id stored under another owner is NOT_OWNER and leaves the row unchanged', async () => {
    await boot();
    const a = await login('alice');
    const b = await login('bob');
    const w = weight(a.id);
    await push(a.token, [w]);
    const res = await push(b.token, [tomb({ ...w, ownerId: b.id })]);
    expect(results(res)).toEqual([{ id: w.id, status: 'rejected', code: 'NOT_OWNER' }]);
    expect(db().select().from(records).where(eq(records.id, w.id)).get()).toMatchObject({
      ownerId: a.id,
      deletedAt: null,
      rev: 1,
    });
  });

  it('rejects an entity mismatch with VALIDATION_FAILED and keeps the stored row', async () => {
    await boot();
    const a = await login('alice');
    const w = weight(a.id);
    await push(a.token, [w]);
    const res = await push(a.token, [{ entity: 'shots', id: w.id, ownerId: a.id, createdAt: 1000, updatedAt: 5000, deletedAt: 5000 }]);
    expect(results(res)).toEqual([{ id: w.id, status: 'rejected', code: 'VALIDATION_FAILED' }]);
    expect(db().select().from(records).where(eq(records.id, w.id)).get()).toMatchObject({ entity: 'weight_entries', deletedAt: null });
  });

  it('501 records fail the whole request with 400', async () => {
    await boot();
    const a = await login('alice');
    const res = await push(a.token, Array.from({ length: 501 }, () => weight(a.id)));
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'VALIDATION_FAILED' });
    expect(db().select().from(records).all()).toHaveLength(0);
  });

  it('400 for a malformed body', async () => {
    await boot();
    const a = await login('alice');
    const res = await t.http.post('/api/sync/push').set('Authorization', `Bearer ${a.token}`).send({ nope: 1 });
    expect(res.status).toBe(400);
  });

  it('one invalid record among valid ones is rejected, the rest accepted, in request order', async () => {
    await boot();
    const a = await login('alice');
    const w1 = weight(a.id);
    const bad = weight(a.id, { weightKg: 5 });
    const w2 = weight(a.id);
    const res = await push(a.token, [w1, bad, w2]);
    expect(res.status).toBe(200);
    expect(results(res)).toEqual([
      { id: w1.id, status: 'accepted', rev: 1 },
      { id: bad.id, status: 'rejected', code: 'VALIDATION_FAILED' },
      { id: w2.id, status: 'accepted', rev: 2 },
    ]);
    expect(db().select().from(records).all()).toHaveLength(2);
  });

  it('processes a repeated id in order (second sees the first)', async () => {
    await boot();
    const a = await login('alice');
    const w = weight(a.id);
    const res = await push(a.token, [w, { ...w, updatedAt: 1000 }, tomb(w), { ...w, updatedAt: 9000 }]);
    expect(results(res)).toEqual([
      { id: w.id, status: 'accepted', rev: 1 },
      { id: w.id, status: 'ignored' },
      { id: w.id, status: 'accepted', rev: 2 },
      { id: w.id, status: 'ignored' },
    ]);
  });

  it('strips unknown fields from stored data', async () => {
    await boot();
    const a = await login('alice');
    const w = weight(a.id, { evil: 'x' });
    await push(a.token, [w]);
    expect(JSON.parse(db().select().from(records).get()!.data!)).not.toHaveProperty('evil');
  });

  it('an empty batch returns empty results', async () => {
    await boot();
    const a = await login('alice');
    const res = await push(a.token, []);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ results: [] });
  });
});
