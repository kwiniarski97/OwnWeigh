import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { AppException } from '../common/errors';
import { parseEnv } from '../config/env';
import { makeIssuer, TEST_CLIENT_ID, TEST_ISSUER } from '../../test/helpers/oidc';
import { TokenVerifier } from './token-verifier';

const baseEnv = { OIDC_ISSUER: TEST_ISSUER, OIDC_CLIENT_ID: TEST_CLIENT_ID, PUBLIC_URL: 'http://localhost:3000' };

async function setup(extra: Record<string, string> = {}) {
  const issuer = await makeIssuer();
  const verifier = new TokenVerifier(parseEnv({ ...baseEnv, ...extra }), issuer.jwks);
  return { issuer, verifier };
}

async function rejects(p: Promise<unknown>, code: string, status: number): Promise<void> {
  const e = await p.then(() => null, (err: unknown) => err);
  expect(e).toBeInstanceOf(AppException);
  expect((e as AppException).code).toBe(code);
  expect((e as AppException).getStatus()).toBe(status);
}

describe('TokenVerifier', () => {
  it('returns claims for a valid token', async () => {
    const { issuer, verifier } = await setup();
    const token = await issuer.sign({ sub: 'alice', email: 'a@x.io', name: 'Alice', preferred_username: 'al' });
    expect(await verifier.verify(token)).toEqual({ iss: TEST_ISSUER, sub: 'alice', email: 'a@x.io', name: 'Alice', preferredUsername: 'al' });
  });

  it('ignores the email claim when email_verified is false, keeps it when true or absent', async () => {
    const { issuer, verifier } = await setup();
    const unverified = await verifier.verify(await issuer.sign({ sub: 'a', email: 'a@x.io', email_verified: false }));
    expect(unverified).not.toHaveProperty('email');
    const verified = await verifier.verify(await issuer.sign({ sub: 'a', email: 'a@x.io', email_verified: true }));
    expect(verified.email).toBe('a@x.io');
    expect((await verifier.verify(await issuer.sign({ sub: 'a', email: 'a@x.io' }))).email).toBe('a@x.io');
  });

  it('rejects a wrong issuer', async () => {
    const { issuer, verifier } = await setup();
    await rejects(verifier.verify(await issuer.sign({ sub: 'a', iss: 'https://evil.test' })), 'UNAUTHENTICATED', 401);
  });

  it('rejects an expired token (beyond 30 s tolerance)', async () => {
    const { issuer, verifier } = await setup();
    await rejects(verifier.verify(await issuer.sign({ sub: 'a' }, { expiresIn: '-60s' })), 'UNAUTHENTICATED', 401);
  });

  it('tolerates 10 s of clock skew', async () => {
    const { issuer, verifier } = await setup();
    expect((await verifier.verify(await issuer.sign({ sub: 'a' }, { expiresIn: '-10s' }))).sub).toBe('a');
  });

  it('rejects wrong azp without a matching aud', async () => {
    const { issuer, verifier } = await setup();
    await rejects(verifier.verify(await issuer.sign({ sub: 'a', azp: 'other', aud: 'account' })), 'UNAUTHENTICATED', 401);
  });

  it('accepts aud containing the client id when azp differs', async () => {
    const { issuer, verifier } = await setup();
    expect((await verifier.verify(await issuer.sign({ sub: 'a', azp: 'other', aud: [TEST_CLIENT_ID] }))).sub).toBe('a');
  });

  it('accepts a string aud equal to the client id when azp differs', async () => {
    const { issuer, verifier } = await setup();
    expect((await verifier.verify(await issuer.sign({ sub: 'a', azp: 'other', aud: TEST_CLIENT_ID }))).sub).toBe('a');
  });

  it('with OIDC_AUDIENCE set, a string aud is matched exactly', async () => {
    const { issuer, verifier } = await setup({ OIDC_AUDIENCE: 'ow-api' });
    expect((await verifier.verify(await issuer.sign({ sub: 'a', aud: 'ow-api' }))).sub).toBe('a');
    await rejects(verifier.verify(await issuer.sign({ sub: 'a', aud: 'other' })), 'UNAUTHENTICATED', 401);
  });

  it('with OIDC_AUDIENCE set, aud must include it', async () => {
    const { issuer, verifier } = await setup({ OIDC_AUDIENCE: 'ow-api' });
    await rejects(verifier.verify(await issuer.sign({ sub: 'a' })), 'UNAUTHENTICATED', 401);
    expect((await verifier.verify(await issuer.sign({ sub: 'a', aud: ['x', 'ow-api'] }))).sub).toBe('a');
  });

  it('rejects an HS256 token signed with a shared secret', async () => {
    const { verifier } = await setup();
    const token = await new SignJWT({ azp: TEST_CLIENT_ID })
      .setProtectedHeader({ alg: 'HS256', kid: 'k1' })
      .setSubject('a')
      .setIssuer(TEST_ISSUER)
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode('shared-secret-shared-secret-shared-secret'));
    await rejects(verifier.verify(token), 'UNAUTHENTICATED', 401);
  });

  it('rejects a token signed by a different key', async () => {
    const { verifier } = await setup();
    const other = await makeIssuer();
    await rejects(verifier.verify(await other.sign({ sub: 'a' })), 'UNAUTHENTICATED', 401);
  });

  it('rejects garbage', async () => {
    const { verifier } = await setup();
    await rejects(verifier.verify('not-a-jwt'), 'UNAUTHENTICATED', 401);
  });

  it('rejects a lookup failure (e.g. discovery down) as UNAUTHENTICATED', async () => {
    const { issuer } = await setup();
    const verifier = new TokenVerifier(parseEnv(baseEnv), () => Promise.reject(new Error('discovery down')));
    await rejects(verifier.verify(await issuer.sign({ sub: 'a' })), 'UNAUTHENTICATED', 401);
  });

  it('group required and claim missing -> FORBIDDEN_GROUP', async () => {
    const { issuer, verifier } = await setup({ OIDC_REQUIRED_GROUP: 'ow' });
    await rejects(verifier.verify(await issuer.sign({ sub: 'a' })), 'FORBIDDEN_GROUP', 403);
    await rejects(verifier.verify(await issuer.sign({ sub: 'a', groups: ['other'] })), 'FORBIDDEN_GROUP', 403);
    await rejects(verifier.verify(await issuer.sign({ sub: 'a', groups: 'ow' })), 'FORBIDDEN_GROUP', 403);
    expect((await verifier.verify(await issuer.sign({ sub: 'a', groups: ['ow'] }))).groups).toEqual(['ow']);
  });

  it('honours OIDC_GROUPS_CLAIM', async () => {
    const { issuer, verifier } = await setup({ OIDC_REQUIRED_GROUP: 'ow', OIDC_GROUPS_CLAIM: 'roles' });
    expect((await verifier.verify(await issuer.sign({ sub: 'a', roles: ['ow'] }))).sub).toBe('a');
    await rejects(verifier.verify(await issuer.sign({ sub: 'a', groups: ['ow'] })), 'FORBIDDEN_GROUP', 403);
  });
});
