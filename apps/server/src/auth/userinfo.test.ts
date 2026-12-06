import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OidcDiscovery } from './discovery';
import { createUserinfoFetcher } from './userinfo';

const discovery = { userinfoEndpoint: () => Promise.resolve('https://issuer.test/userinfo') } as unknown as OidcDiscovery;
const respond = (body: unknown) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(body))));

beforeEach(() => vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('userinfo fetcher', () => {
  it('maps the response when sub matches', async () => {
    respond({ sub: 'alice', email: 'a@x.io', name: 'Alice', preferred_username: 'al' });
    expect(await createUserinfoFetcher(discovery)('tok', 'alice')).toEqual({ email: 'a@x.io', name: 'Alice', preferredUsername: 'al' });
  });

  it('drops the email when email_verified is false', async () => {
    respond({ sub: 'alice', email: 'a@x.io', email_verified: false, name: 'Alice' });
    const r = await createUserinfoFetcher(discovery)('tok', 'alice');
    expect(r?.email).toBeUndefined();
    expect(r?.name).toBe('Alice');
  });

  it('returns null when sub differs (OIDC Core 5.3.2)', async () => {
    respond({ sub: 'mallory', email: 'm@x.io' });
    expect(await createUserinfoFetcher(discovery)('tok', 'alice')).toBeNull();
  });

  it('returns null when sub is missing', async () => {
    respond({ email: 'm@x.io' });
    expect(await createUserinfoFetcher(discovery)('tok', 'alice')).toBeNull();
  });
});
