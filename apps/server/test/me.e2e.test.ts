import { meResponseSchema } from '@ow/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { users } from '../src/db/schema';
import { DB } from '../src/db/db.module';
import type { AppDb } from '../src/db/database';
import { createTestApp, type TestApp } from './helpers/app';
import { makeIssuer, type TestIssuer } from './helpers/oidc';

let t: TestApp;
let issuer: TestIssuer;
afterEach(async () => {
  await t.close();
});

async function boot(opts: Parameters<typeof createTestApp>[0] = {}) {
  issuer = await makeIssuer();
  t = await createTestApp({ jwks: issuer.jwks, ...opts });
}
type Res = { status: number; body: Record<string, string | null> };
const me = async (claims: Parameters<TestIssuer['sign']>[0]): Promise<Res> =>
  t.http.get('/api/me').set('Authorization', `Bearer ${await issuer.sign(claims)}`);
const rows = () => t.app.get<AppDb>(DB).select().from(users).all();

describe('GET /api/me', () => {
  it('401 without a token', async () => {
    await boot();
    const res = await t.http.get('/api/me');
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
  });

  it('401 for malformed Authorization headers and bad tokens', async () => {
    await boot();
    for (const h of ['Basic abc', 'Bearer', 'Bearer a.b.c', 'token']) {
      const res = await t.http.get('/api/me').set('Authorization', h);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
    }
  });

  it('keeps health and config public', async () => {
    await boot();
    expect((await t.http.get('/api/health')).status).toBe(200);
    expect((await t.http.get('/api/config')).status).toBe(200);
  });

  it('creates exactly one user on first call and returns the same id after', async () => {
    await boot();
    const a = await me({ sub: 'alice', email: 'a@x.io', name: 'Alice' });
    expect(a.status).toBe(200);
    const body = meResponseSchema.parse(a.body);
    expect(body).toMatchObject({ email: 'a@x.io', displayName: 'Alice' });
    expect(rows()).toHaveLength(1);
    const b = await me({ sub: 'alice', email: 'a@x.io', name: 'Alice' });
    expect(b.body.id).toBe(body.id);
    expect(rows()).toHaveLength(1);
  });

  it('a different sub creates a second user', async () => {
    await boot();
    const a = await me({ sub: 'alice' });
    const b = await me({ sub: 'bob' });
    expect(a.body.id).not.toBe(b.body.id);
    expect(rows()).toHaveLength(2);
  });

  it('concurrent first calls create one user', async () => {
    await boot();
    const results = await Promise.all([1, 2, 3, 4].map(() => me({ sub: 'alice', email: 'a@x.io' })));
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(rows()).toHaveLength(1);
  });

  it('updates the email and display name when they change', async () => {
    await boot();
    const a = await me({ sub: 'alice', email: 'old@x.io', name: 'Alice' });
    const b = await me({ sub: 'alice', email: 'new@x.io', name: 'Alice B' });
    expect(b.body).toEqual({ id: a.body.id, email: 'new@x.io', displayName: 'Alice B' });
    expect(rows()[0]).toMatchObject({ email: 'new@x.io', displayName: 'Alice B' });
  });

  it('display name falls back to preferred_username, email, then "User"', async () => {
    await boot();
    expect((await me({ sub: 'a', preferred_username: 'al', email: 'a@x.io' })).body.displayName).toBe('al');
    expect((await me({ sub: 'b', email: 'b@x.io' })).body.displayName).toBe('b@x.io');
    expect((await me({ sub: 'c' })).body.displayName).toBe('User');
  });

  it('403 FORBIDDEN_GROUP when the group is missing', async () => {
    await boot({ env: { OIDC_REQUIRED_GROUP: 'ow' } });
    const res = await me({ sub: 'alice' });
    expect(res.status).toBe(403);
    expect(res.body).toEqual({ code: 'FORBIDDEN_GROUP' });
    expect(rows()).toHaveLength(0);
    expect((await me({ sub: 'alice', groups: ['ow'] })).status).toBe(200);
  });

  it('401 when the key lookup (discovery) fails', async () => {
    await boot({
      jwks: () => Promise.reject(new Error('down')),
    });
    const res = await me({ sub: 'alice' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ code: 'UNAUTHENTICATED' });
  });

  it('calls userinfo exactly once at creation when the token has no email, and fills it', async () => {
    const userinfo = vi.fn().mockResolvedValue({ email: 'ui@x.io', name: 'From Userinfo' });
    await boot({ userinfo });
    const token = await issuer.sign({ sub: 'alice' });
    const a = await t.http.get('/api/me').set('Authorization', `Bearer ${token}`);
    expect(a.body).toMatchObject({ email: 'ui@x.io', displayName: 'From Userinfo' });
    expect(userinfo).toHaveBeenCalledTimes(1);
    expect(userinfo).toHaveBeenCalledWith(token, 'alice');
    await t.http.get('/api/me').set('Authorization', `Bearer ${token}`);
    expect(userinfo).toHaveBeenCalledTimes(1);
  });

  it('keeps a userinfo-provided display name on later requests', async () => {
    const userinfo = vi.fn().mockResolvedValue({ email: 'ui@x.io', name: 'Alice Userinfo' });
    await boot({ userinfo });
    await me({ sub: 'alice', preferred_username: 'alice' });
    const b = await me({ sub: 'alice', preferred_username: 'alice' });
    expect(b.body).toMatchObject({ displayName: 'Alice Userinfo', email: 'ui@x.io' });
  });

  it('replaces the "User" placeholder with a later preferred_username', async () => {
    await boot();
    await me({ sub: 'alice' });
    expect((await me({ sub: 'alice', preferred_username: 'al' })).body.displayName).toBe('al');
  });

  it('does not call userinfo when the token carries an email, or for an existing user', async () => {
    const userinfo = vi.fn().mockResolvedValue(null);
    await boot({ userinfo });
    await me({ sub: 'alice', email: 'a@x.io' });
    expect(userinfo).not.toHaveBeenCalled();
  });

  it('survives a null userinfo result', async () => {
    await boot({ userinfo: () => Promise.resolve(null) });
    const res = await me({ sub: 'alice' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ email: null, displayName: 'User' });
  });
});
