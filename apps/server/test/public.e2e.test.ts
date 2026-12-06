import { afterEach, describe, expect, it } from 'vitest';
import { configResponseSchema } from '@wr/shared';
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
    expect((res.body as { servers: { url: string }[] }).servers).toEqual([{ url: 'http://localhost:3000' }]);
  });

  it('GET /api/config returns issuer and offline_access, no groups by default', async () => {
    t = await createTestApp();
    const res = await t.http.get('/api/config');
    expect(res.status).toBe(200);
    const body = configResponseSchema.parse(res.body);
    expect(body.issuer).toBe('https://issuer.test/realms/wr');
    expect(body.clientId).toBe('weight-record-app');
    expect(body.serverVersion).toBe('0.1.0');
    expect(body.minAppVersion).toBe('0.1.0');
    expect(body.scopes).toContain('offline_access');
    expect(body.scopes).not.toContain('groups');
  });

  it('adds the groups scope when OIDC_REQUIRED_GROUP is set', async () => {
    t = await createTestApp({ env: { OIDC_REQUIRED_GROUP: 'wr' } });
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
});
