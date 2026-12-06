import { newId, type PullResponse } from '@wr/shared';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppDb } from '../src/db/database';
import { DB } from '../src/db/db.module';
import { records, shares, users } from '../src/db/schema';
import { createTestApp, type TestApp } from './helpers/app';
import { makeIssuer, type TestIssuer } from './helpers/oidc';

let t: TestApp;
let issuer: TestIssuer;
afterEach(async () => {
  await t.close();
});

type Who = { id: string; token: string };
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const db = () => t.app.get<AppDb>(DB);

async function login(sub: string, name: string): Promise<Who> {
  const token = await issuer.sign({ sub, email: `${sub}@example.test`, name });
  const res = await t.http.get('/api/me').set(auth(token));
  return { id: (res.body as { id: string }).id, token };
}
const weight = (ownerId: string, kg: number) => ({
  entity: 'weight_entries',
  id: newId(),
  ownerId,
  createdAt: 1000,
  updatedAt: 2000,
  deletedAt: null,
  measuredAt: 1500,
  weightKg: kg,
  note: null,
});
async function push(who: Who, recs: unknown[]) {
  const res = await t.http.post('/api/sync/push').set(auth(who.token)).send({ records: recs });
  expect(res.status).toBe(200);
}
async function share(owner: Who, recipient: Who) {
  const res = await t.http.post('/api/shares').set(auth(owner.token)).send({ recipientId: recipient.id, categories: ['weight'] });
  expect(res.status).toBe(201);
}
const pull = async (who: Who) => (await t.http.get('/api/sync/pull').query({ since: '0' }).set(auth(who.token))).body as PullResponse;
const listShares = async (who: Who) => (await t.http.get('/api/shares').set(auth(who.token))).body as unknown;

async function setup() {
  issuer = await makeIssuer();
  t = await createTestApp({ jwks: issuer.jwks });
  const a = await login('alice', 'Alice');
  const b = await login('bob', 'Bob');
  await push(a, [weight(a.id, 80), weight(a.id, 79)]);
  await push(b, [weight(b.id, 90)]);
  await share(a, b);
  await share(b, a);
  return { a, b };
}

describe('DELETE /api/me', () => {
  it('401 without a token', async () => {
    issuer = await makeIssuer();
    t = await createTestApp({ jwks: issuer.jwks });
    expect((await t.http.delete('/api/me')).status).toBe(401);
  });

  it('204 with no body; removes records, shares both ways and the user row', async () => {
    const { a, b } = await setup();
    const res = await t.http.delete('/api/me').set(auth(a.token));
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(db().select().from(records).where(eq(records.ownerId, a.id)).all()).toHaveLength(0);
    expect(db().select().from(users).where(eq(users.id, a.id)).all()).toHaveLength(0);
    expect(db().select().from(shares).all()).toHaveLength(0);
    expect(JSON.stringify(await listShares(b))).not.toContain(a.id);
  });

  it("recipient's pull drops the owner from visibility; their own data is untouched", async () => {
    const { a, b } = await setup();
    expect((await pull(b)).visibility.some((v) => v.ownerId === a.id)).toBe(true);
    await t.http.delete('/api/me').set(auth(a.token));
    const p = await pull(b);
    expect(p.visibility.some((v) => v.ownerId === a.id)).toBe(false);
    expect(p.records.filter((r) => r.ownerId === a.id)).toHaveLength(0);
    expect(p.records.filter((r) => r.ownerId === b.id)).toHaveLength(1);
    expect(db().select().from(records).where(eq(records.ownerId, b.id)).all()).toHaveLength(1);
    expect(db().select().from(users).where(eq(users.id, b.id)).all()).toHaveLength(1);
  });

  it('re-sign-in with the same token creates a fresh, empty user with a new id', async () => {
    const { a } = await setup();
    await t.http.delete('/api/me').set(auth(a.token));
    const res = await t.http.get('/api/me').set(auth(a.token));
    expect(res.status).toBe(200);
    const fresh = (res.body as { id: string }).id;
    expect(fresh).not.toBe(a.id);
    const p = await pull({ id: fresh, token: a.token });
    expect(p.records).toHaveLength(0);
    expect(p.visibility).toEqual([]);
    expect(JSON.stringify(await listShares({ id: fresh, token: a.token }))).not.toContain(a.id);
    expect(db().select().from(shares).where(eq(shares.ownerId, fresh)).all()).toHaveLength(0);
    expect(db().select().from(shares).where(eq(shares.recipientId, fresh)).all()).toHaveLength(0);
  });
});
