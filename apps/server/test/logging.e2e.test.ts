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
});
