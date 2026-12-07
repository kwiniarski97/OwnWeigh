import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newId } from '@ow/shared';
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

async function login(sub: string, name: string): Promise<Who> {
  const token = await issuer.sign({ sub, email: `${sub}@example.test`, name });
  const res = await t.http.get('/api/me').set(auth(token));
  return { id: (res.body as { id: string }).id, token };
}
async function push(who: Who, recs: unknown[]) {
  const res = await t.http.post('/api/sync/push').set(auth(who.token)).send({ records: recs });
  expect(res.status).toBe(200);
  return res.body as { results: { status: string }[] };
}
async function share(owner: Who, recipient: Who, categories: string[]): Promise<string> {
  const res = await t.http
    .post('/api/shares')
    .set(auth(owner.token))
    .send({ recipientId: recipient.id, categories });
  expect(res.status).toBe(201);
  return (res.body as { id: string }).id;
}

const jpeg = (fill = 7) =>
  Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(100, fill),
    Buffer.from([0xff, 0xd9]),
  ]);
const JPEG = jpeg();
const photo = (ownerId: string, over = {}) => ({
  entity: 'photos',
  id: newId(),
  ownerId,
  createdAt: 1000,
  updatedAt: 2000,
  deletedAt: null,
  takenAt: 1500,
  pose: 'front',
  sessionId: null,
  width: 3,
  height: 4,
  ...over,
});
const put = (who: Who, id: string, body: Buffer, type = 'image/jpeg') =>
  t.http.put(`/api/photos/${id}`).set(auth(who.token)).set('content-type', type).send(body);
const get = (who: Who, id: string) =>
  t.http
    .get(`/api/photos/${id}`)
    .set(auth(who.token))
    .buffer(true)
    .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });

async function setup(env?: Record<string, string>) {
  issuer = await makeIssuer();
  t = await createTestApp({ jwks: issuer.jwks, env });
  const a = await login('alice', 'Alice');
  const b = await login('bob', 'Bob');
  const p = photo(a.id);
  await push(a, [p]);
  return { a, b, id: p.id };
}

describe('photos endpoints', () => {
  it('owner uploads then downloads the same bytes', async () => {
    const { a, id } = await setup();
    expect((await put(a, id, JPEG)).status).toBe(204);
    const res = await get(a, id);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^image\/jpeg/);
    expect(res.headers['cache-control']).toBe('private, no-store');
    expect(Buffer.compare(res.body as Buffer, JPEG)).toBe(0);
    const file = join(t.dataDir, 'photos', a.id, `${id}.jpg`);
    expect(existsSync(file)).toBe(true);
    expect(Buffer.compare(readFileSync(file), JPEG)).toBe(0);
  });

  it('upload is idempotent', async () => {
    const { a, id } = await setup();
    expect((await put(a, id, jpeg(1))).status).toBe(204);
    expect((await put(a, id, jpeg(2))).status).toBe(204);
    expect(Buffer.compare((await get(a, id)).body as Buffer, jpeg(2))).toBe(0);
  });

  it('upload without a record is 404 PHOTO_NOT_FOUND', async () => {
    const { a } = await setup();
    const res = await put(a, newId(), JPEG);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'PHOTO_NOT_FOUND' });
  });

  it('upload by another user is 404 PHOTO_NOT_FOUND', async () => {
    const { b, id } = await setup();
    const res = await put(b, id, JPEG);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'PHOTO_NOT_FOUND' });
  });

  it('upload of a malformed id is 404 PHOTO_NOT_FOUND', async () => {
    const { a } = await setup();
    const res = await put(a, 'not-a-uuid', JPEG);
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ code: 'PHOTO_NOT_FOUND' });
  });

  it('upload of non-JPEG bytes is 415 UNSUPPORTED_MEDIA', async () => {
    const { a, id } = await setup();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const noTail = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(100, 7)]);
    for (const body of [png, noTail]) {
      const res = await put(a, id, body);
      expect(res.status).toBe(415);
      expect(res.body).toEqual({ code: 'UNSUPPORTED_MEDIA' });
    }
    expect(existsSync(join(t.dataDir, 'photos', a.id, `${id}.jpg`))).toBe(false);
  });

  it('upload with content-type image/png is 415', async () => {
    const { a, id } = await setup();
    const res = await put(a, id, JPEG, 'image/png');
    expect(res.status).toBe(415);
    expect(res.body).toEqual({ code: 'UNSUPPORTED_MEDIA' });
  });

  it('upload with an unsupported content-encoding is 415 UNSUPPORTED_MEDIA', async () => {
    const { a, id } = await setup();
    const res = await put(a, id, JPEG).set('content-encoding', 'x-weird');
    expect(res.status).toBe(415);
    expect(res.body).toEqual({ code: 'UNSUPPORTED_MEDIA' });
  });

  it('upload over PHOTO_MAX_BYTES is 413 PAYLOAD_TOO_LARGE', async () => {
    const { a, id } = await setup({ PHOTO_MAX_BYTES: '1000' });
    const big = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
      Buffer.alloc(2000, 7),
      Buffer.from([0xff, 0xd9]),
    ]);
    const res = await put(a, id, big);
    expect(res.status).toBe(413);
    expect(res.body).toEqual({ code: 'PAYLOAD_TOO_LARGE' });
    expect((await put(a, id, JPEG)).status).toBe(204);
  });

  it('JSON endpoints keep their own body limit', async () => {
    const { a } = await setup({ PHOTO_MAX_BYTES: '1000' });
    // Far over PHOTO_MAX_BYTES but within BODY_LIMIT: a push still works.
    const recs = Array.from({ length: 30 }, () => photo(a.id));
    const body = await push(a, recs);
    expect(body.results.every((r) => r.status === 'accepted')).toBe(true);
    const tooBig = await t.http
      .post('/api/sync/push')
      .set(auth(a.token))
      .send({ records: [], pad: 'x'.repeat(3 * 1024 * 1024) });
    expect(tooBig.status).toBe(413);
  });

  it('recipient with photos category downloads; without it gets 404', async () => {
    const { a, b, id } = await setup();
    await put(a, id, JPEG);
    const shareId = await share(a, b, ['weight']);
    const denied = await get(b, id);
    expect(denied.status).toBe(404);
    expect(JSON.parse((denied.body as Buffer).toString())).toEqual({ code: 'PHOTO_NOT_FOUND' });
    const upd = await t.http
      .patch(`/api/shares/${shareId}`)
      .set(auth(a.token))
      .send({ categories: ['weight', 'photos'] });
    expect(upd.status).toBe(200);
    const ok = await get(b, id);
    expect(ok.status).toBe(200);
    expect(Buffer.compare(ok.body as Buffer, JPEG)).toBe(0);
  });

  it('a recipient cannot upload even with the photos category', async () => {
    const { a, b, id } = await setup();
    await share(a, b, ['photos']);
    expect((await put(b, id, JPEG)).status).toBe(404);
  });

  it('after revoke the recipient gets 404', async () => {
    const { a, b, id } = await setup();
    await put(a, id, JPEG);
    const shareId = await share(a, b, ['photos']);
    expect((await get(b, id)).status).toBe(200);
    expect((await t.http.delete(`/api/shares/${shareId}`).set(auth(a.token))).status).toBe(204);
    expect((await get(b, id)).status).toBe(404);
  });

  it('download of a photo not yet uploaded is 404', async () => {
    const { a, id } = await setup();
    const res = await get(a, id);
    expect(res.status).toBe(404);
    expect(JSON.parse((res.body as Buffer).toString())).toEqual({ code: 'PHOTO_NOT_FOUND' });
  });

  it('download of an unknown or malformed id is 404', async () => {
    const { a } = await setup();
    expect((await get(a, newId())).status).toBe(404);
    expect((await get(a, 'nope')).status).toBe(404);
  });

  it('401 without a token for both verbs', async () => {
    const { id } = await setup();
    expect(
      (await t.http.put(`/api/photos/${id}`).set('content-type', 'image/jpeg').send(JPEG)).status,
    ).toBe(401);
    expect((await t.http.get(`/api/photos/${id}`)).status).toBe(401);
  });
});
