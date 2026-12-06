import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../config/env';
import { OidcDiscovery } from './discovery';

const env = parseEnv({ OIDC_ISSUER: 'https://issuer.test/realms/wr', OIDC_CLIENT_ID: 'c', PUBLIC_URL: 'http://localhost:3000' });
afterEach(() => vi.unstubAllGlobals());

describe('OidcDiscovery', () => {
  it('warns once per discovery failure and retries on the next lookup', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    const d = new OidcDiscovery(env);
    await expect(d.getKey({ alg: 'RS256' }, { payload: '', signature: '' })).rejects.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    await expect(d.getKey({ alg: 'RS256' }, { payload: '', signature: '' })).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('does not warn when discovery works but the key is unknown', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve(
          new Response(
            JSON.stringify(url.endsWith('/jwks') ? { keys: [] } : { issuer: env.OIDC_ISSUER, jwks_uri: 'https://issuer.test/jwks' }),
            { headers: { 'content-type': 'application/json' } },
          ),
        ),
      ),
    );
    const d = new OidcDiscovery(env);
    await expect(d.getKey({ alg: 'RS256', kid: 'nope' }, { payload: '', signature: '' })).rejects.toThrow();
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
