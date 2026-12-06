import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  digestStringAsync: async (_alg: string, data: string) =>
    createHash('sha256').update(data).digest('hex'),
}));
vi.mock('expo-secure-store', () => ({}));

import { accountKey } from '../src/auth/accounts';
import { OfflineError, SignedOutError } from '../src/api/errors';
import { assertSecureEndpoints } from '../src/auth/discovery';
import { persistSignIn, signInWhenSignedOut } from '../src/auth/sign-in-flow';
import type { AccountRecord } from '../src/auth/accounts';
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
      throw Object.assign(new Error('grant revoked'), { code: 'invalid_grant' });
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

describe('TokenStore refresh error mapping', () => {
  const stale = { accessToken: 'o', refreshToken: 'r', expiresAt: NOW };
  for (const code of ['invalid_grant', 'invalid_client', 'unauthorized_client']) {
    it(`OAuth ${code} -> SignedOutError`, async () => {
      const refresh = vi.fn(() => Promise.reject(Object.assign(new Error('x'), { code })));
      const { store, ready } = setup(stale, refresh);
      await ready;
      await expect(store.getValidAccessToken(NOW)).rejects.toBeInstanceOf(SignedOutError);
    });
  }
  it('HTTP 400/401 from the token endpoint -> SignedOutError', async () => {
    for (const status of [400, 401]) {
      const refresh = vi.fn(() => Promise.reject(Object.assign(new Error('x'), { status })));
      const { store, ready } = setup(stale, refresh);
      await ready;
      await expect(store.getValidAccessToken(NOW)).rejects.toBeInstanceOf(SignedOutError);
    }
  });
  it('5xx, network, parse failures -> OfflineError and tokens are kept', async () => {
    const errors = [
      Object.assign(new Error('x'), { status: 503 }),
      Object.assign(new Error('x'), { code: 'server_error' }),
      new TypeError('Network request failed'),
      new SyntaxError('Unexpected token <'),
    ];
    for (const err of errors) {
      const { store, ready } = setup(stale, () => Promise.reject(err));
      await ready;
      await expect(store.getValidAccessToken(NOW)).rejects.toBeInstanceOf(OfflineError);
      expect(await store.get()).toEqual(stale);
    }
  });
  it('a refresh that never resolves -> OfflineError after the timeout, then the next call retries', async () => {
    vi.useFakeTimers();
    try {
      let calls = 0;
      const refresh = vi.fn(() => {
        calls++;
        if (calls === 1) return new Promise<Tokens>(() => undefined);
        return Promise.resolve({ accessToken: 'n', refreshToken: 'r', expiresAt: NOW + 300_000 });
      });
      const { store, ready } = setup(stale, refresh);
      await ready;
      const p = store.getValidAccessToken(NOW).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(20_001);
      expect(await p).toBeInstanceOf(OfflineError);
      expect(await store.get()).toEqual(stale);
      expect(await store.getValidAccessToken(NOW)).toBe('n');
      expect(refresh).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('refreshAfterRejection refreshes when the rejected token is still current', async () => {
    const refresh = vi.fn(async () => ({
      accessToken: 'n',
      refreshToken: 'r2',
      expiresAt: NOW + 300_000,
    }));
    const { store, ready } = setup(
      { accessToken: 'bad', refreshToken: 'r', expiresAt: NOW + 300_000 },
      refresh,
    );
    await ready;
    expect(await store.refreshAfterRejection('bad')).toBe('n');
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it('inFlight is cleared after a successful refresh (a later expiry refreshes again)', async () => {
    let t = NOW;
    const refresh = vi.fn(async () => ({
      accessToken: `a${refresh.mock.calls.length}`,
      refreshToken: 'r',
      expiresAt: t + 100_000,
    }));
    const store = new TokenStore({ storage: memoryStorage(), key: 'k', refresh, now: () => t });
    await store.set({ accessToken: 'o', refreshToken: 'r', expiresAt: t });
    expect(await store.getValidAccessToken()).toBe('a1');
    t += 200_000;
    expect(await store.getValidAccessToken()).toBe('a2');
  });
});

describe('assertSecureEndpoints', () => {
  const ok = { authorizationEndpoint: 'https://kc/auth', tokenEndpoint: 'https://kc/token' };
  const bad = { authorizationEndpoint: 'http://kc/auth', tokenEndpoint: 'https://kc/token' };
  const bad2 = { authorizationEndpoint: 'https://kc/auth', tokenEndpoint: 'http://kc/token' };
  it('production requires https for both endpoints', () => {
    expect(() => assertSecureEndpoints(ok, { allowHttp: false })).not.toThrow();
    expect(() => assertSecureEndpoints(bad, { allowHttp: false })).toThrow();
    expect(() => assertSecureEndpoints(bad2, { allowHttp: false })).toThrow();
    expect(() =>
      assertSecureEndpoints({ tokenEndpoint: 'https://kc/token' }, { allowHttp: false }),
    ).toThrow();
  });
  it('dev allows http', () => {
    expect(() => assertSecureEndpoints(bad, { allowHttp: true })).not.toThrow();
  });
});

describe('persistSignIn', () => {
  const cfg = {
    issuer: 'https://i',
    clientId: 'c',
    scopes: [],
    serverVersion: '1.0.0',
    minAppVersion: '0.1.0',
    instanceId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  };
  const acct = (userId: string): AccountRecord => ({
    serverUrl: 'https://s',
    userId,
    displayName: 'n',
    config: cfg,
  });
  const tok: Tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: NOW + 300_000 };

  function env() {
    const storages = new Map<string, ReturnType<typeof memoryStorage>>();
    const makeStore = async (a: AccountRecord) => {
      let st = storages.get(a.userId);
      if (!st) storages.set(a.userId, (st = memoryStorage()));
      return new TokenStore({ storage: st, key: 'k', refresh: vi.fn(), now: () => NOW });
    };
    return { makeStore };
  }

  it('stores tokens and saves the account', async () => {
    const e = env();
    const saveAccount = vi.fn(async () => undefined);
    const store = await persistSignIn({
      account: acct('u1'),
      tokens: tok,
      makeStore: e.makeStore,
      saveAccount,
    });
    expect(await store.get()).toEqual(tok);
    expect(saveAccount).toHaveBeenCalledTimes(1);
  });

  it('clears the just-stored tokens when saving the account fails', async () => {
    const e = env();
    await expect(
      persistSignIn({
        account: acct('u1'),
        tokens: tok,
        makeStore: e.makeStore,
        saveAccount: () => Promise.reject(new Error('disk')),
      }),
    ).rejects.toThrow('disk');
    expect(await (await e.makeStore(acct('u1'))).get()).toBeNull();
  });
});

describe('TokenStore clear during refresh', () => {
  it('does not write tokens back after clear() and throws SignedOutError', async () => {
    const storage = memoryStorage();
    let resolveRefresh!: (t: Tokens) => void;
    const store = new TokenStore({
      storage,
      key: 'k',
      refresh: () => new Promise<Tokens>((r) => (resolveRefresh = r)),
      now: () => NOW,
    });
    await store.set({ accessToken: 'old', refreshToken: 'r', expiresAt: NOW + 1000 });
    const pending = store.getValidAccessToken();
    const settled = pending.then(
      () => null,
      (e: unknown) => e,
    );
    await vi.waitFor(() => expect(resolveRefresh).toBeTypeOf('function'));
    await store.clear();
    resolveRefresh({ accessToken: 'new', refreshToken: 'r2', expiresAt: NOW + 300_000 });
    expect(await settled).toBeInstanceOf(SignedOutError);
    expect(await storage.getItem('k')).toBeNull();
  });
});

describe('signInWhenSignedOut', () => {
  it('refuses with an active account and never opens the browser', async () => {
    const authenticate = vi.fn(async () => 'tokens');
    const complete = vi.fn(async () => ({ ok: true as const }));
    const r = await signInWhenSignedOut({ hasActiveAccount: () => true, authenticate, complete });
    expect(r).toEqual({ ok: false, error: 'already_signed_in' });
    expect(authenticate).not.toHaveBeenCalled();
    expect(complete).not.toHaveBeenCalled();
  });

  it('refuses when an account became active while the browser was open', async () => {
    let active = false;
    const complete = vi.fn(async () => ({ ok: true as const }));
    const r = await signInWhenSignedOut({
      hasActiveAccount: () => active,
      authenticate: async () => {
        active = true;
        return 'tokens';
      },
      complete,
    });
    expect(r).toEqual({ ok: false, error: 'already_signed_in' });
    expect(complete).not.toHaveBeenCalled();
  });

  it('completes when signed out', async () => {
    const r = await signInWhenSignedOut({
      hasActiveAccount: () => false,
      authenticate: async () => 'tokens',
      complete: async (t) => ({ ok: true as const, t }),
    });
    expect(r).toEqual({ ok: true, t: 'tokens' });
  });
});
