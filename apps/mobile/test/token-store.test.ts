import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_alg: string, data: string) =>
    createHash('sha256').update(data).digest('hex'),
}));
vi.mock('expo-secure-store', () => ({}));

import { accountKey } from '../src/auth/accounts';
import { SignedOutError } from '../src/api/errors';
import { memoryStorage, TokenStore, type Tokens } from '../src/auth/token-store';

const NOW = 1_000_000;

function setup(initial: Tokens | null, refresh: (rt: string) => Promise<Tokens>) {
  const storage = memoryStorage();
  const store = new TokenStore({ storage, key: 'k', refresh, now: () => NOW });
  return { storage, store, ready: initial ? store.set(initial) : Promise.resolve() };
}

describe('TokenStore', () => {
  it('returns a fresh token without refreshing', async () => {
    const refresh = vi.fn();
    const { store, ready } = setup(
      { accessToken: 'a', refreshToken: 'r', expiresAt: NOW + 120_000 },
      refresh,
    );
    await ready;
    expect(await store.getValidAccessToken(NOW)).toBe('a');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshes exactly once for 3 concurrent callers on an expiring token', async () => {
    const refresh = vi.fn(async () => ({
      accessToken: 'new',
      refreshToken: 'r2',
      expiresAt: NOW + 300_000,
    }));
    const { store, ready } = setup(
      { accessToken: 'old', refreshToken: 'r', expiresAt: NOW + 30_000 },
      refresh,
    );
    await ready;
    const results = await Promise.all([
      store.getValidAccessToken(NOW),
      store.getValidAccessToken(NOW),
      store.getValidAccessToken(NOW),
    ]);
    expect(results).toEqual(['new', 'new', 'new']);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith('r');
    expect((await store.get())?.refreshToken).toBe('r2');
  });

  it('keeps the old refresh token when the server does not rotate it', async () => {
    const refresh = vi.fn(async () => ({
      accessToken: 'new',
      refreshToken: null,
      expiresAt: NOW + 300_000,
    }));
    const { store, ready } = setup(
      { accessToken: 'o', refreshToken: 'r', expiresAt: NOW },
      refresh,
    );
    await ready;
    await store.getValidAccessToken(NOW);
    expect((await store.get())?.refreshToken).toBe('r');
  });

  it('refresh failure -> SignedOutError', async () => {
    const refresh = vi.fn(async () => {
      throw new Error('invalid_grant');
    });
    const { store, ready } = setup(
      { accessToken: 'o', refreshToken: 'r', expiresAt: NOW },
      refresh,
    );
    await ready;
    await expect(store.getValidAccessToken(NOW)).rejects.toBeInstanceOf(SignedOutError);
    // a later call retries (the failed attempt is not cached)
    await expect(store.getValidAccessToken(NOW)).rejects.toBeInstanceOf(SignedOutError);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('no stored tokens, or expired without a refresh token -> SignedOutError', async () => {
    const refresh = vi.fn();
    const a = setup(null, refresh);
    await expect(a.store.getValidAccessToken(NOW)).rejects.toBeInstanceOf(SignedOutError);
    const b = setup({ accessToken: 'o', refreshToken: null, expiresAt: NOW }, refresh);
    await b.ready;
    await expect(b.store.getValidAccessToken(NOW)).rejects.toBeInstanceOf(SignedOutError);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('refreshAfterRejection skips refreshing when another caller already rotated the token', async () => {
    const refresh = vi.fn();
    const { store, ready } = setup(
      { accessToken: 'fresh', refreshToken: 'r', expiresAt: NOW + 300_000 },
      refresh,
    );
    await ready;
    expect(await store.refreshAfterRejection('stale')).toBe('fresh');
    expect(refresh).not.toHaveBeenCalled();
  });

  it('clear removes the tokens', async () => {
    const { store, ready } = setup(
      { accessToken: 'a', refreshToken: 'r', expiresAt: NOW + 300_000 },
      vi.fn(),
    );
    await ready;
    await store.clear();
    expect(await store.get()).toBeNull();
  });
});

describe('accountKey', () => {
  it('is 16 hex chars, stable, and differs per server url and user', async () => {
    const a = await accountKey('https://a.example.com', 'u1');
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(await accountKey('https://a.example.com', 'u1')).toBe(a);
    expect(await accountKey('https://b.example.com', 'u1')).not.toBe(a);
    expect(await accountKey('https://a.example.com', 'u2')).not.toBe(a);
  });
});
