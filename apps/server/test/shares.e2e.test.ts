import { type ShareDto } from '@wr/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { DB } from '../src/db/db.module';
import type { AppDb } from '../src/db/database';
import { SharesService } from '../src/shares/shares.service';
import { shareCategories, shares } from '../src/db/schema';
import { eq } from 'drizzle-orm';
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
async function login(sub: string, email: string, name: string) {
  const token = await issuer.sign({ sub, email, name });
  const res = await t.http.get('/api/me').set('Authorization', `Bearer ${token}`);
  return { id: (res.body as { id: string }).id, token };
}
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const create = (token: string, recipientId: string, categories: string[]) =>
  t.http.post('/api/shares').set(auth(token)).send({ recipientId, categories });
const lookup = (token: string, email: string) => t.http.get('/api/users/lookup').query({ email }).set(auth(token));
const svc = () => t.app.get(SharesService);
const grantedRevs = (shareId: string) =>
  Object.fromEntries(
    t.app
      .get<AppDb>(DB)
      .select()
      .from(shareCategories)
      .where(eq(shareCategories.shareId, shareId))
      .all()
      .map((r) => [r.category, r.grantedRev]),
  );

async function two() {
  await boot();
  const a = await login('alice', 'alice@example.test', 'Alice');
  const b = await login('bob', 'bob@example.test', 'Bob');
  return { a, b };
}

describe('GET /api/users/lookup', () => {
  it('finds a user case-insensitively and returns only id + displayName', async () => {
    const { a, b } = await two();
    const res = await lookup(a.token, 'BOB@example.test');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: b.id, displayName: 'Bob' });
  });
  it('404 USER_NOT_FOUND for an unknown email', async () => {
    const { a } = await two();
    const res = await lookup(a.token, 'nobody@example.test');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'USER_NOT_FOUND' });
  });
  it('400 CANNOT_SHARE_WITH_SELF for own email', async () => {
    const { a } = await two();
    const res = await lookup(a.token, 'Alice@example.test');
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'CANNOT_SHARE_WITH_SELF' });
  });
  it('400 VALIDATION_FAILED for a missing/blank email', async () => {
    const { a } = await two();
    expect((await t.http.get('/api/users/lookup').set(auth(a.token))).status).toBe(400);
    expect((await lookup(a.token, '   ')).body).toEqual({ code: 'VALIDATION_FAILED' });
  });
  it('401 without a token', async () => {
    await boot();
    expect((await t.http.get('/api/users/lookup').query({ email: 'x@y.z' })).status).toBe(401);
  });
  it('429 on the 11th lookup in a minute, per user', async () => {
    const { a, b } = await two();
    for (let i = 0; i < 10; i++) expect((await lookup(a.token, 'bob@example.test')).status).toBe(200);
    const res = await lookup(a.token, 'bob@example.test');
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ code: 'RATE_LIMITED' });
    // another user is unaffected
    expect((await lookup(b.token, 'alice@example.test')).status).toBe(200);
  });
});

describe('shares', () => {
  it('create -> 201 with categories; second create -> 409 SHARE_EXISTS', async () => {
    const { a, b } = await two();
    const res = await create(a.token, b.id, ['notes', 'weight']);
    expect(res.status).toBe(201);
    const dto = res.body as ShareDto;
    expect(dto).toMatchObject({ recipientId: b.id, recipientDisplayName: 'Bob', categories: ['weight', 'notes'] });
    expect(typeof dto.createdAt).toBe('number');
    const revs = grantedRevs(dto.id);
    expect(new Set(Object.values(revs)).size).toBe(2);
    const again = await create(a.token, b.id, ['weight']);
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ code: 'SHARE_EXISTS' });
  });
  it('self -> 400 CANNOT_SHARE_WITH_SELF; unknown recipient -> 404 USER_NOT_FOUND', async () => {
    const { a } = await two();
    const self = await create(a.token, a.id, ['weight']);
    expect([self.status, self.body]).toEqual([400, { code: 'CANNOT_SHARE_WITH_SELF' }]);
    const unk = await create(a.token, '11111111-1111-4111-8111-111111111111', ['weight']);
    expect([unk.status, unk.body]).toEqual([404, { code: 'USER_NOT_FOUND' }]);
  });
  it('duplicate / empty categories -> 400 VALIDATION_FAILED', async () => {
    const { a, b } = await two();
    expect((await create(a.token, b.id, ['weight', 'weight'])).body).toEqual({ code: 'VALIDATION_FAILED' });
    expect((await create(a.token, b.id, [])).status).toBe(400);
  });
  it('PATCH keeps weight granted_rev and gives notes a larger one; removed rows deleted', async () => {
    const { a, b } = await two();
    const dto = (await create(a.token, b.id, ['weight', 'measurements'])).body as ShareDto;
    const before = grantedRevs(dto.id);
    const res = await t.http.patch(`/api/shares/${dto.id}`).set(auth(a.token)).send({ categories: ['weight', 'notes'] });
    expect(res.status).toBe(200);
    expect((res.body as ShareDto).categories).toEqual(['weight', 'notes']);
    const after = grantedRevs(dto.id);
    expect(after.weight).toBe(before.weight);
    expect(after.notes).toBeGreaterThan(Math.max(...Object.values(before)));
    expect(after.measurements).toBeUndefined();
  });
  it('Bob cannot PATCH or DELETE Alice share -> 404 SHARE_NOT_FOUND; bad id -> 404', async () => {
    const { a, b } = await two();
    const dto = (await create(a.token, b.id, ['weight'])).body as ShareDto;
    const p = await t.http.patch(`/api/shares/${dto.id}`).set(auth(b.token)).send({ categories: ['notes'] });
    expect([p.status, p.body]).toEqual([404, { code: 'SHARE_NOT_FOUND' }]);
    expect((await t.http.delete(`/api/shares/${dto.id}`).set(auth(b.token))).status).toBe(404);
    expect((await t.http.delete('/api/shares/not-a-uuid').set(auth(a.token))).body).toEqual({ code: 'SHARE_NOT_FOUND' });
  });
  it('GET lists active outgoing shares only', async () => {
    const { a, b } = await two();
    const dto = (await create(a.token, b.id, ['weight'])).body as ShareDto;
    let res = await t.http.get('/api/shares').set(auth(a.token));
    expect(res.body).toEqual({ outgoing: [dto] });
    await t.http.delete(`/api/shares/${dto.id}`).set(auth(a.token));
    res = await t.http.get('/api/shares').set(auth(a.token));
    expect(res.body).toEqual({ outgoing: [] });
  });
  it('DELETE -> 204, revokes, empties visibility; second DELETE -> 404; re-create -> 201', async () => {
    const { a, b } = await two();
    const dto = (await create(a.token, b.id, ['weight', 'notes'])).body as ShareDto;
    expect(svc().visibilityFor(b.id).entries).toEqual([{ ownerId: a.id, displayName: 'Alice', categories: ['weight', 'notes'] }]);
    expect(svc().visibilityFor(b.id).grants.get(a.id)?.get('weight')).toBe(grantedRevs(dto.id).weight);
    expect((await t.http.delete(`/api/shares/${dto.id}`).set(auth(a.token))).status).toBe(204);
    expect(svc().visibilityFor(b.id)).toEqual({ entries: [], grants: new Map() });
    const row = t.app.get<AppDb>(DB).select().from(shares).where(eq(shares.id, dto.id)).get()!;
    expect(row.revokedAt).not.toBeNull();
    expect(grantedRevs(dto.id)).toEqual({});
    expect((await t.http.delete(`/api/shares/${dto.id}`).set(auth(a.token))).status).toBe(404);
    expect((await create(a.token, b.id, ['weight'])).status).toBe(201);
  });
});
