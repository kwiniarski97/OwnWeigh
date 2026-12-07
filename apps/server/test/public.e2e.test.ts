import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { configResponseSchema } from '@ow/shared';
import { makeIssuer } from './helpers/oidc';
import { createTestApp, type TestApp } from './helpers/app';

let t: TestApp;
afterEach(async () => {
  await t.close();
});

describe('public endpoints', () => {
  it('GET /api/health', async () => {
    t = await createTestApp();
    const res = await t.http.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('the Swagger document lists PUBLIC_URL as its server', async () => {
    t = await createTestApp();
    const res = await t.http.get('/api/docs-json');
    expect(res.status).toBe(200);
    expect((res.body as { servers: { url: string }[] }).servers).toEqual([
      { url: 'http://localhost:3000' },
    ]);
  });

  it('GET /api/config returns issuer and offline_access, no groups by default', async () => {
    t = await createTestApp();
    const res = await t.http.get('/api/config');
    expect(res.status).toBe(200);
    const body = configResponseSchema.parse(res.body);
    expect(body.issuer).toBe('https://issuer.test/realms/ow');
    expect(body.clientId).toBe('ownweigh-app');
    expect(body.serverVersion).toBe('0.1.0');
    expect(body.minAppVersion).toBe('0.1.0');
    expect(body.scopes).toContain('offline_access');
    expect(body.scopes).not.toContain('groups');
  });

  it('adds the groups scope when OIDC_REQUIRED_GROUP is set', async () => {
    t = await createTestApp({ env: { OIDC_REQUIRED_GROUP: 'ow' } });
    const res = await t.http.get('/api/config');
    expect((res.body as { scopes: string[] }).scopes).toContain('groups');
  });

  it('throttles to 60 requests per minute per IP (61st gets 429)', async () => {
    t = await createTestApp();
    for (let i = 0; i < 60; i++) {
      const ok = await t.http.get('/api/config');
      expect(ok.status).toBe(200);
    }
    const res = await t.http.get('/api/config');
    expect(res.status).toBe(429);
    expect(res.body).toEqual({ code: 'RATE_LIMITED' });
  });

  it('rejects a body over BODY_LIMIT with 413 PAYLOAD_TOO_LARGE', async () => {
    t = await createTestApp({ env: { BODY_LIMIT: '1kb' } });
    const res = await t.http.post('/api/anything').send({ blob: 'x'.repeat(5000) });
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('unknown routes return 404 with a code body', async () => {
    t = await createTestApp();
    const res = await t.http.get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'VALIDATION_FAILED' });
  });

  describe('instance id', () => {
    const idOf = async (app: TestApp) =>
      (await app.http.get('/api/config')).body as { instanceId: string };

    it('is a uuid, stable across requests', async () => {
      t = await createTestApp();
      const a = (await idOf(t)).instanceId;
      expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect((await idOf(t)).instanceId).toBe(a);
    });

    it('survives a restart on the same DB file; a fresh DB gets a different id', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'ow-inst-'));
      try {
        const first = await createTestApp({ dataDir: dir });
        const a = (await idOf(first)).instanceId;
        await first.close();
        t = await createTestApp({ dataDir: dir });
        expect((await idOf(t)).instanceId).toBe(a);
        await t.close();
        t = await createTestApp();
        expect((await idOf(t)).instanceId).not.toBe(a);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });

    it('pull returns the same id as config', async () => {
      const issuer = await makeIssuer();
      t = await createTestApp({ jwks: issuer.jwks });
      const token = await issuer.sign({ sub: 'alice', email: 'alice@example.test', name: 'Alice' });
      const res = await t.http.get('/api/sync/pull').set({ Authorization: `Bearer ${token}` });
      expect(res.status).toBe(200);
      expect((res.body as { instanceId: string }).instanceId).toBe((await idOf(t)).instanceId);
    });
  });
});
