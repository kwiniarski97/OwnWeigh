import { builtinMeasurementTypeId, newId, type PullResponse, type PushResponse, type ShareDto, type SyncRecord } from '@ow/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import { makeIssuer, type TestIssuer } from './helpers/oidc';

let t: TestApp;
let issuer: TestIssuer;
afterEach(async () => {
  await t.close();
});

type Who = { id: string; token: string };
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

async function boot() {
  issuer = await makeIssuer();
  t = await createTestApp({ jwks: issuer.jwks });
}
async function login(sub: string, name: string): Promise<Who> {
  const token = await issuer.sign({ sub, email: `${sub}@example.test`, name });
  const res = await t.http.get('/api/me').set(auth(token));
  return { id: (res.body as { id: string }).id, token };
}
async function two() {
  await boot();
  return { a: await login('alice', 'Alice'), b: await login('bob', 'Bob') };
}

const base = (ownerId: string, id = newId()) => ({ id, ownerId, createdAt: 1000, updatedAt: 2000, deletedAt: null });
const weight = (ownerId: string, kg = 87.3) => ({ ...base(ownerId), entity: 'weight_entries', measuredAt: 1500, weightKg: kg, note: null });
const profile = (ownerId: string) => ({
  ...base(ownerId, ownerId),
  entity: 'profile',
  heightCm: 180,
  startWeightKg: 100,
  startDate: '2026-01-01',
  goalWeightKg: 80,
});
const shot = (ownerId: string) => ({ ...base(ownerId), entity: 'shots', medicationId: newId(), takenAt: 5, doseMg: 2.5, site: 'arm_left', note: null });
const checkin = (ownerId: string) => ({ ...base(ownerId), entity: 'checkins', at: 5, mood: 3, note: null });
const waistType = (ownerId: string) => ({ ...base(ownerId, builtinMeasurementTypeId(ownerId, 'waist')), entity: 'measurement_types', key: 'waist', customName: null, sortOrder: 1, archived: false });
const rule = (ownerId: string) => ({
  ...base(ownerId),
  entity: 'reminder_rules',
  kind: 'weigh_in',
  schedule: { type: 'weekly', weekday: 7, time: '18:00' },
  enabled: true,
});
const tomb = (r: { id: string; ownerId: string; entity: string }, at = 3000) => ({
  entity: r.entity,
  id: r.id,
  ownerId: r.ownerId,
  createdAt: 1000,
  updatedAt: at,
  deletedAt: at,
});

async function push(who: Who, recs: unknown[]) {
  for (let i = 0; i < recs.length; i += 500) {
    const res = await t.http.post('/api/sync/push').set(auth(who.token)).send({ records: recs.slice(i, i + 500) });
    expect(res.status).toBe(200);
    for (const r of (res.body as PushResponse).results) expect(r.status).toBe('accepted');
  }
}
async function pull(who: Who, since?: string, limit?: number): Promise<PullResponse> {
  const query: Record<string, string> = {};
  if (since !== undefined) query.since = since;
  if (limit !== undefined) query.limit = String(limit);
  const res = await t.http.get('/api/sync/pull').query(query).set(auth(who.token));
  expect(res.status).toBe(200);
  return res.body as PullResponse;
}
/** Pull until hasMore=false; returns all records, the final cursor and the number of pages. */
async function pullAll(who: Who, since = '0', limit?: number, between?: (page: number) => Promise<void>) {
  const all: SyncRecord[] = [];
  let cursor = since;
  let pages = 0;
  let last: PullResponse;
  do {
    last = await pull(who, cursor, limit);
    pages++;
    all.push(...last.records);
    cursor = last.cursor;
    if (between) await between(pages);
  } while (last.hasMore);
  return { records: all, cursor, pages, visibility: last.visibility };
}
async function share(owner: Who, recipient: Who, categories: string[]): Promise<ShareDto> {
  const res = await t.http.post('/api/shares').set(auth(owner.token)).send({ recipientId: recipient.id, categories });
  expect(res.status).toBe(201);
  return res.body as ShareDto;
}
async function patchShare(owner: Who, id: string, categories: string[]) {
  const res = await t.http.patch(`/api/shares/${id}`).set(auth(owner.token)).send({ categories });
  expect(res.status).toBe(200);
}
async function revoke(owner: Who, id: string) {
  expect((await t.http.delete(`/api/shares/${id}`).set(auth(owner.token))).status).toBe(204);
}
const ids = (rs: { id: string }[]) => rs.map((r) => r.id).sort();
const ofOwner = (rs: SyncRecord[], ownerId: string) => rs.filter((r) => r.ownerId === ownerId);

describe('GET /api/sync/pull', () => {
  it('401 without a token', async () => {
    await boot();
    expect((await t.http.get('/api/sync/pull')).status).toBe(401);
  });

  it('returns own records from since=0, newer ones from the old cursor, nothing from the latest cursor', async () => {
    const { a } = await two();
    const first = [profile(a.id), weight(a.id), shot(a.id), rule(a.id)];
    await push(a, first);
    const p1 = await pull(a);
    expect(ids(p1.records)).toEqual(ids(first));
    expect(p1.hasMore).toBe(false);
    expect(p1.visibility).toEqual([]);
    expect(p1.records.find((r) => r.entity === 'weight_entries')).toEqual(first[1]);

    const more = [weight(a.id, 80), checkin(a.id)];
    await push(a, more);
    const p2 = await pull(a, p1.cursor);
    expect(ids(p2.records)).toEqual(ids(more));

    const p3 = await pull(a, p2.cursor);
    expect(p3.records).toEqual([]);
    expect(p3.cursor).toBe(p2.cursor);
    expect(p3.hasMore).toBe(false);
  });

  it('an empty pull from 0 keeps the cursor at 0', async () => {
    const { a } = await two();
    const p = await pull(a);
    expect(p).toEqual({ records: [], visibility: [], cursor: '0', hasMore: false, instanceId: p.instanceId });
    expect(p.instanceId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('Bob sees nothing of Alice without a share', async () => {
    const { a, b } = await two();
    await push(a, [profile(a.id), weight(a.id), shot(a.id)]);
    const p = await pull(b);
    expect(p.records).toEqual([]);
    expect(p.visibility).toEqual([]);
  });

  it('sharing weight gives Bob the profile and weight entries but not shots, with visibility', async () => {
    const { a, b } = await two();
    const prof = profile(a.id);
    const w = weight(a.id);
    await push(a, [prof, w, shot(a.id), checkin(a.id)]);
    await share(a, b, ['weight']);
    const p = await pull(b);
    expect(ids(p.records)).toEqual(ids([prof, w]));
    expect(p.visibility).toEqual([{ ownerId: a.id, displayName: 'Alice', categories: ['weight'] }]);
  });

  it('re-grant backfills records older than cursor', async () => {
    const { a, b } = await two();
    const ws = [weight(a.id, 90), weight(a.id, 89), weight(a.id, 88)];
    await push(a, ws);
    const s1 = await share(a, b, ['weight']);
    const first = await pullAll(b);
    expect(ids(first.records)).toEqual(ids(ws));

    await revoke(a, s1.id);
    const afterRevoke = await pull(b, first.cursor);
    expect(afterRevoke.records).toEqual([]);
    expect(afterRevoke.visibility).toEqual([]);

    await share(a, b, ['weight']);
    const again = await pullAll(b, afterRevoke.cursor);
    expect(ids(again.records)).toEqual(ids(ws));
    expect(again.visibility).toEqual([{ ownerId: a.id, displayName: 'Alice', categories: ['weight'] }]);
  });

  it('narrowing categories hides them from visibility', async () => {
    const { a, b } = await two();
    await push(a, [weight(a.id), checkin(a.id)]);
    const s = await share(a, b, ['weight', 'notes']);
    const first = await pullAll(b);
    expect(first.visibility).toEqual([{ ownerId: a.id, displayName: 'Alice', categories: ['weight', 'notes'] }]);
    await patchShare(a, s.id, ['notes']);
    const p = await pull(b, first.cursor);
    expect(p.visibility).toEqual([{ ownerId: a.id, displayName: 'Alice', categories: ['notes'] }]);
    // Writes in the removed category no longer reach Bob.
    await push(a, [weight(a.id, 70)]);
    expect((await pull(b, p.cursor)).records).toEqual([]);
  });

  it('pages through backfill with equal vrev without loss or duplicates', async () => {
    const { a, b } = await two();
    const ws = Array.from({ length: 1200 }, (_, i) => weight(a.id, 60 + i / 100));
    await push(a, ws);
    await share(a, b, ['weight']);
    const all = await pullAll(b, '0', 500);
    expect(all.pages).toBe(3);
    expect(all.records).toHaveLength(1200);
    expect(new Set(all.records.map((r) => r.id)).size).toBe(1200);
    expect(ids(all.records)).toEqual(ids(ws));
  });

  it('interleaves own records with revs above the grant into a large backfill without loss or duplicates', async () => {
    const { a, b } = await two();
    const ws = Array.from({ length: 1200 }, () => weight(a.id));
    await push(a, ws);
    await share(a, b, ['weight']);
    // Bob's own records and new Alice records, all with rev > g, before and during the backfill.
    const bobBefore = Array.from({ length: 300 }, () => weight(b.id));
    await push(b, bobBefore);
    const aliceAfter = [weight(a.id, 50)];
    await push(a, aliceAfter);
    const bobDuring: unknown[] = [];
    const all = await pullAll(b, '0', 500, async (page) => {
      if (page === 1) {
        const mine = Array.from({ length: 50 }, () => weight(b.id));
        const hers = [weight(a.id, 51)];
        bobDuring.push(...mine, ...hers);
        await push(b, mine);
        await push(a, hers);
      }
    });
    const expected = [...ws, ...bobBefore, ...aliceAfter, ...(bobDuring as { id: string }[])];
    expect(all.records).toHaveLength(expected.length);
    expect(new Set(all.records.map((r) => r.id)).size).toBe(expected.length);
    expect(ids(all.records)).toEqual(ids(expected));
    expect(ofOwner(all.records, b.id)).toHaveLength(350);
    expect(all.pages).toBe(4);
    // Nothing left afterwards.
    expect((await pull(b, all.cursor)).records).toEqual([]);
  });

  it('an update to a backfilled record made mid-backfill is delivered at its new rev, and nothing is lost', async () => {
    const { a, b } = await two();
    const ws = Array.from({ length: 1200 }, () => weight(a.id));
    await push(a, ws);
    await share(a, b, ['weight']);
    const p1 = await pull(b, '0', 500);
    expect(p1.hasMore).toBe(true);
    const seen = new Set(p1.records.map((r) => r.id));
    const delivered = ws.find((w) => seen.has(w.id))!;
    const pending = ws.find((w) => !seen.has(w.id))!;
    await push(a, [
      { ...delivered, updatedAt: 5000, weightKg: 71 },
      { ...pending, updatedAt: 5000, weightKg: 72 },
    ]);
    const rest = await pullAll(b, p1.cursor, 500);
    const latest = new Map<string, SyncRecord>();
    for (const r of [...p1.records, ...rest.records]) latest.set(r.id, r);
    expect(ids([...latest.values()])).toEqual(ids(ws));
    expect(latest.get(delivered.id)).toMatchObject({ weightKg: 71, updatedAt: 5000 });
    expect(latest.get(pending.id)).toMatchObject({ weightKg: 72, updatedAt: 5000 });
    // The already-delivered record is sent again after the update.
    expect(rest.records.filter((r) => r.id === delivered.id)).toHaveLength(1);
    expect((await pull(b, rest.cursor)).records).toEqual([]);
  });

  it('a tombstone created after the grant reaches Bob', async () => {
    const { a, b } = await two();
    const w = weight(a.id);
    await push(a, [w]);
    await share(a, b, ['weight']);
    const first = await pullAll(b);
    expect(ids(first.records)).toEqual([w.id]);
    await push(a, [tomb(w)]);
    const p = await pull(b, first.cursor);
    expect(p.records).toEqual([tomb(w)]);
  });

  it('a tombstone created while the share was revoked reaches a recipient who still holds the row after re-grant', async () => {
    const { a, b } = await two();
    const x = weight(a.id);
    const y = weight(a.id, 70);
    await push(a, [x, y]);
    const s1 = await share(a, b, ['weight']);
    const first = await pullAll(b);
    expect(ids(first.records)).toEqual(ids([x, y]));
    await revoke(a, s1.id);
    await push(a, [tomb(x)]);
    await share(a, b, ['weight']);
    const again = await pullAll(b, first.cursor);
    expect(again.records).toContainEqual(tomb(x));
    expect(ids(again.records)).toEqual(ids([x, y]));
  });

  it('reminder_rules never reach Bob, even with all four categories shared', async () => {
    const { a, b } = await two();
    const r = rule(a.id);
    const shared = [profile(a.id), weight(a.id), waistType(a.id), shot(a.id), checkin(a.id)];
    await push(a, [r, ...shared]);
    await share(a, b, ['weight', 'measurements', 'medication', 'notes']);
    const all = await pullAll(b);
    expect(ids(all.records)).toEqual(ids(shared));
    await push(a, [{ ...r, updatedAt: 9000 }, tomb(rule(a.id))]);
    expect((await pull(b, all.cursor)).records).toEqual([]);
  });

  it('400 VALIDATION_FAILED for a bad cursor or limit', async () => {
    const { a } = await two();
    for (const since of ['garbage', '5', '5:', ':x', '-1:x', '1:a:b']) {
      const res = await t.http.get('/api/sync/pull').query({ since }).set(auth(a.token));
      expect(res.status, since).toBe(400);
      expect(res.body).toEqual({ code: 'VALIDATION_FAILED' });
    }
    for (const limit of ['0', '1001', 'x', '1.5']) {
      const res = await t.http.get('/api/sync/pull').query({ limit }).set(auth(a.token));
      expect(res.status, limit).toBe(400);
      expect(res.body).toEqual({ code: 'VALIDATION_FAILED' });
    }
  });
});
