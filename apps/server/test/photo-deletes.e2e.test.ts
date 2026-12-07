import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@ow/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PhotoStore } from '../src/photos/photo-store';
import { createTestApp, type TestApp } from './helpers/app';
import { makeIssuer, type TestIssuer } from './helpers/oidc';

let t: TestApp | undefined;
let issuer: TestIssuer;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

type Who = { id: string; token: string };
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const app = () => t as TestApp;

async function login(sub: string): Promise<Who> {
  const token = await issuer.sign({ sub, email: `${sub}@example.test`, name: sub });
  const res = await app().http.get('/api/me').set(auth(token));
  return { id: (res.body as { id: string }).id, token };
}
async function push(who: Who, recs: unknown[]) {
  const res = await app().http.post('/api/sync/push').set(auth(who.token)).send({ records: recs });
  expect(res.status).toBe(200);
  return (res.body as { results: { status: string; code?: string }[] }).results;
}

const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(100, 7),
  Buffer.from([0xff, 0xd9]),
]);
const photo = (ownerId: string, over = {}) => ({
  entity: 'photos',
  id: newId(),
  ownerId,
  createdAt: 1000,
  updatedAt: 2000,
  deletedAt: null as number | null,
  takenAt: 1500,
  pose: 'front',
  sessionId: null,
  width: 3,
  height: 4,
  ...over,
});
const tombstone = (p: { id: string; ownerId: string }, over = {}) => ({
  entity: 'photos',
  id: p.id,
  ownerId: p.ownerId,
  createdAt: 1000,
  updatedAt: 3000,
  deletedAt: 3000,
  ...over,
});
const put = (who: Who, id: string, body = JPEG) =>
  app()
    .http.put(`/api/photos/${id}`)
    .set(auth(who.token))
    .set('content-type', 'image/jpeg')
    .send(body);
const file = (ownerId: string, id: string) => join(app().dataDir, 'photos', ownerId, `${id}.jpg`);

async function start(dataDir?: string) {
  t = await createTestApp({ jwks: issuer.jwks, dataDir });
}

describe('photo deletes', () => {
  it('photo tombstone accepted by push deletes the file', async () => {
    issuer = await makeIssuer();
    await start();
    const a = await login('alice');
    const p = photo(a.id);
    await push(a, [p]);
    expect((await put(a, p.id)).status).toBe(204);
    expect(existsSync(file(a.id, p.id))).toBe(true);
    expect((await push(a, [tombstone(p)]))[0]?.status).toBe('accepted');
    expect(existsSync(file(a.id, p.id))).toBe(false);
    expect((await app().http.get(`/api/photos/${p.id}`).set(auth(a.token))).status).toBe(404);
  });

  it('upload after tombstone is 404 and stores nothing', async () => {
    issuer = await makeIssuer();
    await start();
    const a = await login('alice');
    const p = photo(a.id);
    await push(a, [p]);
    await push(a, [tombstone(p)]);
    const res = await put(a, p.id);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'PHOTO_NOT_FOUND' });
    expect(existsSync(file(a.id, p.id))).toBe(false);
  });

  it('a rejected or ignored tombstone keeps the file', async () => {
    issuer = await makeIssuer();
    await start();
    const a = await login('alice');
    const b = await login('bob');
    const p = photo(a.id);
    await push(a, [p]);
    await put(a, p.id);
    // Bob pushes a tombstone claiming Alice's record: NOT_OWNER.
    expect((await push(b, [tombstone(p)]))[0]).toMatchObject({
      status: 'rejected',
      code: 'NOT_OWNER',
    });
    // Bob pushes a tombstone with his own ownerId for Alice's id: NOT_OWNER too.
    expect((await push(b, [tombstone({ id: p.id, ownerId: b.id })]))[0]).toMatchObject({
      status: 'rejected',
      code: 'NOT_OWNER',
    });
    // A tombstone whose entity doesn't match the stored record: VALIDATION_FAILED.
    expect((await push(a, [{ ...tombstone(p), entity: 'weight_entries' }]))[0]).toMatchObject({
      status: 'rejected',
    });
    expect(existsSync(file(a.id, p.id))).toBe(true);
  });

  it('a repeated tombstone (ignored) does not fail', async () => {
    issuer = await makeIssuer();
    await start();
    const a = await login('alice');
    const p = photo(a.id);
    await push(a, [p]);
    await push(a, [tombstone(p)]);
    expect((await push(a, [tombstone(p, { updatedAt: 2500, deletedAt: 2500 })]))[0]?.status).toBe(
      'ignored',
    );
  });

  it('DELETE /api/me removes the photos folder', async () => {
    issuer = await makeIssuer();
    await start();
    const a = await login('alice');
    const p = photo(a.id);
    await push(a, [p]);
    await put(a, p.id);
    expect(existsSync(join(app().dataDir, 'photos', a.id))).toBe(true);
    expect((await app().http.delete('/api/me').set(auth(a.token))).status).toBe(204);
    expect(existsSync(join(app().dataDir, 'photos', a.id))).toBe(false);
  });

  it('DELETE /api/me still answers 204 when the photo folder cannot be removed', async () => {
    issuer = await makeIssuer();
    await start();
    const a = await login('alice');
    vi.spyOn(app().app.get(PhotoStore), 'removeOwner').mockRejectedValue(
      Object.assign(new Error('x'), { code: 'EACCES' }),
    );
    expect((await app().http.delete('/api/me').set(auth(a.token))).status).toBe(204);
    vi.restoreAllMocks();
  });

  it('startup sweep removes orphans and temp files', async () => {
    issuer = await makeIssuer();
    const dataDir = await mkdtemp(join(tmpdir(), 'ow-sweep-'));
    try {
      await start(dataDir);
      const a = await login('alice');
      const p = photo(a.id);
      const gone = photo(a.id);
      await push(a, [p, gone]);
      await put(a, p.id);
      await put(a, gone.id);
      await app().close();
      t = undefined;

      const dir = join(dataDir, 'photos', a.id);
      writeFileSync(join(dir, `${newId()}.jpg`), JPEG); // no record at all
      writeFileSync(join(dir, 'y.jpg.tmp-1'), JPEG); // leftover temp file
      writeFileSync(join(dir, 'notes.txt'), 'x'); // stray non-photo file
      const stranger = join(dataDir, 'photos', randomUUID());
      mkdirSync(stranger);
      writeFileSync(join(stranger, 'x.jpg'), JPEG); // unknown owner

      await start(dataDir);
      await push(await login('alice'), [tombstone(gone)]);
      writeFileSync(join(dir, `${gone.id}.jpg`), JPEG); // resurrected after its tombstone (race)
      await app().close();
      t = undefined;

      await start(dataDir);
      expect(readdirSync(join(dataDir, 'photos'))).toEqual([a.id]);
      expect(readdirSync(dir)).toEqual([`${p.id}.jpg`]);
    } finally {
      await t?.close();
      t = undefined;
      await rm(dataDir, { recursive: true, force: true });
    }
  });
});
