import { Logger } from '@nestjs/common';
import { newId } from '@ow/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTestApp, type TestApp } from './helpers/app';
import { makeIssuer } from './helpers/oidc';

let t: TestApp;
afterEach(async () => {
  vi.restoreAllMocks();
  await t.close();
});

describe('logging', () => {
  it('never logs health data or tokens during a push', async () => {
    const issuer = await makeIssuer();
    t = await createTestApp({ jwks: issuer.jwks, env: { LOG_LEVEL: 'debug' } });
    const token = await issuer.sign({ sub: 'alice' });
    const me = await t.http.get('/api/me').set('Authorization', `Bearer ${token}`);
    const owner = (me.body as { id: string }).id;

    const captured: string[] = [];
    const grab = (chunk: unknown) => {
      captured.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString());
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(grab);
    vi.spyOn(process.stderr, 'write').mockImplementation(grab);

    // Positive control: the capture and the debug level really see Nest log output.
    new Logger('Probe').debug('probe-line');

    const base = { createdAt: 1, updatedAt: 2, deletedAt: null };
    const good = { entity: 'weight_entries', id: newId(), ownerId: owner, ...base, measuredAt: 5, weightKg: 87.3, note: 'SECRET-NOTE' };
    const foreign = { ...good, id: newId(), ownerId: newId() };
    const invalid = { ...good, id: newId(), weightKg: 1 };
    const res = await t.http.post('/api/sync/push').set('Authorization', `Bearer ${token}`).send({ records: [good, foreign, invalid] });
    // A request-level failure too (501 records) and a malformed body.
    await t.http.post('/api/sync/push').set('Authorization', `Bearer ${token}`).send({ records: Array.from({ length: 501 }, () => good) });
    await t.http.post('/api/sync/push').set('Authorization', `Bearer ${token}`).send({ records: 'SECRET-NOTE' });

    vi.restoreAllMocks();
    expect(res.status).toBe(200);
    const out = captured.join('');
    expect(out).toContain('probe-line');
    for (const secret of ['87.3', 'SECRET-NOTE', token]) expect(out).not.toContain(secret);
  });

  it('photo upload logs no image bytes', async () => {
    const issuer = await makeIssuer();
    t = await createTestApp({ jwks: issuer.jwks, env: { LOG_LEVEL: 'debug' } });
    const token = await issuer.sign({ sub: 'alice' });
    const authz = { Authorization: `Bearer ${token}` };
    const me = await t.http.get('/api/me').set(authz);
    const owner = (me.body as { id: string }).id;
    const id = newId();
    const rec = { entity: 'photos', id, ownerId: owner, createdAt: 1, updatedAt: 2, deletedAt: null, takenAt: 5, pose: null, sessionId: null, width: 3, height: 4 };
    await t.http.post('/api/sync/push').set(authz).send({ records: [rec] });

    const captured: string[] = [];
    const grab = (chunk: unknown) => {
      captured.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString());
      return true;
    };
    vi.spyOn(process.stdout, 'write').mockImplementation(grab);
    vi.spyOn(process.stderr, 'write').mockImplementation(grab);
    new Logger('Probe').debug('probe-line');

    const marked = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('SECRETPIXELS'), Buffer.from([0xff, 0xd9])]);
    const put = (photoId: string, body: Buffer, type = 'image/jpeg') =>
      t.http.put(`/api/photos/${photoId}`).set(authz).set('content-type', type).send(body);
    const ok = await put(id, marked);
    await put(id, Buffer.from('SECRETPIXELS'), 'image/png'); // 415
    await put(newId(), marked); // 404
    const dl = await t.http.get(`/api/photos/${id}`).set(authz);

    vi.restoreAllMocks();
    expect(ok.status).toBe(204);
    expect(dl.status).toBe(200);
    const out = captured.join('');
    expect(out).toContain('probe-line');
    expect(out).not.toContain('SECRETPIXELS');
  });
});
