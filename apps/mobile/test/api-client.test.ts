import { describe, expect, it, vi } from 'vitest';
import { ApiError, OfflineError, SignedOutError } from '../src/api/errors';
import { createApiClient, type ApiTokens } from '../src/api/client';
import { memoryStorage, TokenStore } from '../src/auth/token-store';

const ME = { id: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', email: null, displayName: 'Alice' };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function tokens(): ApiTokens & {
  getValidAccessToken: ReturnType<typeof vi.fn>;
  refreshAfterRejection: ReturnType<typeof vi.fn>;
} {
  return {
    getValidAccessToken: vi.fn(async () => 'tok1'),
    refreshAfterRejection: vi.fn(async () => 'tok2'),
  };
}

describe('ApiClient', () => {
  it('sends the bearer token and validates the response', async () => {
    const fetchFn = vi.fn(async () => json(ME));
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
    expect(await api.getMe()).toEqual(ME);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://s.example.com/api/me');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer tok1');
  });

  it('401 then 200 -> refreshes once, retries once, succeeds', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json({ code: 'UNAUTHENTICATED' }, 401))
      .mockResolvedValueOnce(json(ME));
    const t = tokens();
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: t, fetchFn });
    expect(await api.getMe()).toEqual(ME);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(t.refreshAfterRejection).toHaveBeenCalledTimes(1);
    expect(t.refreshAfterRejection).toHaveBeenCalledWith('tok1');
    const retry = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
    expect(new Headers(retry[1].headers).get('authorization')).toBe('Bearer tok2');
  });

  it('401 twice -> SignedOutError, no third attempt', async () => {
    const fetchFn = vi.fn(async () => json({ code: 'UNAUTHENTICATED' }, 401));
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
    await expect(api.getMe()).rejects.toBeInstanceOf(SignedOutError);
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('404 USER_NOT_FOUND -> ApiError with the code and status', async () => {
    const fetchFn = vi.fn(async () => json({ code: 'USER_NOT_FOUND' }, 404));
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
    const err = await api.lookupUser('x@example.com').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('USER_NOT_FOUND');
    expect((err as ApiError).status).toBe(404);
    const url = (fetchFn.mock.calls[0] as unknown as [string])[0];
    expect(url).toBe('https://s.example.com/api/users/lookup?email=x%40example.com');
  });

  it('403 FORBIDDEN_GROUP -> ApiError, not a refresh', async () => {
    const fetchFn = vi.fn(async () => json({ code: 'FORBIDDEN_GROUP' }, 403));
    const t = tokens();
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: t, fetchFn });
    await expect(api.getMe()).rejects.toMatchObject({ code: 'FORBIDDEN_GROUP', status: 403 });
    expect(t.refreshAfterRejection).not.toHaveBeenCalled();
  });

  it('non-2xx without a valid error body -> ApiError INTERNAL', async () => {
    const fetchFn = vi.fn(async () => new Response('<html>', { status: 502 }));
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
    await expect(api.getMe()).rejects.toMatchObject({ code: 'INTERNAL', status: 502 });
  });

  it('fetch throwing TypeError -> OfflineError', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
    await expect(api.getMe()).rejects.toBeInstanceOf(OfflineError);
  });

  it('times out after 20 s -> OfflineError', async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn(
        (_u: string, init?: RequestInit) =>
          new Promise<Response>((_res, rej) => {
            init?.signal?.addEventListener('abort', () =>
              rej(new DOMException('aborted', 'AbortError')),
            );
          }),
      );
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
      const p = api.getMe().catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(20_001);
      expect(await p).toBeInstanceOf(OfflineError);
    } finally {
      vi.useRealTimers();
    }
  });

  it('photo transfers get 120 s instead of 20 s', async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn(
        (_u: string, init?: RequestInit) =>
          new Promise<Response>((_res, rej) => {
            init?.signal?.addEventListener('abort', () =>
              rej(new DOMException('aborted', 'AbortError')),
            );
          }),
      );
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
      const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
      let up: unknown = 'pending';
      let down: unknown = 'pending';
      void api.uploadPhoto(id, new Uint8Array([1])).catch((e: unknown) => (up = e));
      void api.downloadPhoto(id).catch((e: unknown) => (down = e));
      await vi.advanceTimersByTimeAsync(20_001);
      expect(up).toBe('pending');
      expect(down).toBe('pending');
      await vi.advanceTimersByTimeAsync(100_000);
      expect(up).toBeInstanceOf(OfflineError);
      expect(down).toBeInstanceOf(OfflineError);
    } finally {
      vi.useRealTimers();
    }
  });

  it('push posts JSON; deleteMe/revokeShare accept 204', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(json({ results: [] }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
    expect(await api.push({ records: [] })).toEqual({ results: [] });
    await api.deleteMe();
    await api.revokeShare('0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b');
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"records":[]}');
    expect((fetchFn.mock.calls[1] as unknown as [string, RequestInit])[1].method).toBe('DELETE');
  });
});

describe('ApiClient body read and integration', () => {
  it('a hung body read is aborted after 20 s -> OfflineError', async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn((_u: string, init?: RequestInit) =>
        Promise.resolve({
          status: 200,
          ok: true,
          json: () =>
            new Promise((_r, rej) =>
              init?.signal?.addEventListener('abort', () =>
                rej(new DOMException('aborted', 'AbortError')),
              ),
            ),
          text: () =>
            new Promise((_r, rej) =>
              init?.signal?.addEventListener('abort', () =>
                rej(new DOMException('aborted', 'AbortError')),
              ),
            ),
        } as unknown as Response),
      );
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
      const p = api.getMe().catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(20_001);
      expect(await p).toBeInstanceOf(OfflineError);
    } finally {
      vi.useRealTimers();
    }
  });

  it('3 concurrent 401s with a real TokenStore cause exactly one refresh', async () => {
    const NOW = 5_000_000;
    const refresh = vi.fn(async () => ({
      accessToken: 'good',
      refreshToken: 'r2',
      expiresAt: NOW + 300_000,
    }));
    const store = new TokenStore({ storage: memoryStorage(), key: 'k', refresh, now: () => NOW });
    await store.set({ accessToken: 'revoked', refreshToken: 'r', expiresAt: NOW + 300_000 });
    const fetchFn = vi.fn(async (_u: string, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('authorization');
      return auth === 'Bearer good' ? json(ME) : json({ code: 'UNAUTHENTICATED' }, 401);
    });
    const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: store, fetchFn });
    const results = await Promise.all([api.getMe(), api.getMe(), api.getMe()]);
    expect(results).toEqual([ME, ME, ME]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  describe('photo calls', () => {
    const PHOTO = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a60';
    const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]);

    it('uploadPhoto sends PUT with jpeg content-type and the bytes', async () => {
      const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
      await api.uploadPhoto(PHOTO, JPEG);
      const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe(`https://s.example.com/api/photos/${PHOTO}`);
      expect(init.method).toBe('PUT');
      const headers = new Headers(init.headers);
      expect(headers.get('content-type')).toBe('image/jpeg');
      expect(headers.get('authorization')).toBe('Bearer tok1');
      expect(init.body).toEqual(JPEG);
    });

    it('uploadPhoto maps 415 to ApiError code UNSUPPORTED_MEDIA', async () => {
      const fetchFn = vi.fn(async () => json({ code: 'UNSUPPORTED_MEDIA' }, 415));
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
      const err = await api.uploadPhoto(PHOTO, JPEG).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ApiError);
      expect(err).toMatchObject({ code: 'UNSUPPORTED_MEDIA', status: 415 });
    });

    it('downloadPhoto returns bytes on 200 and null on 404', async () => {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JPEG, { status: 200, headers: { 'content-type': 'image/jpeg' } }),
        )
        .mockResolvedValueOnce(json({ code: 'PHOTO_NOT_FOUND' }, 404));
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
      const bytes = await api.downloadPhoto(PHOTO);
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(Array.from(bytes ?? [])).toEqual(Array.from(JPEG));
      expect(await api.downloadPhoto(PHOTO)).toBeNull();
      const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
      expect(url).toBe(`https://s.example.com/api/photos/${PHOTO}`);
      expect(init.method).toBe('GET');
    });

    it('downloadPhoto raises other errors as ApiError', async () => {
      const fetchFn = vi.fn(async () => json({ code: 'INTERNAL' }, 500));
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
      await expect(api.downloadPhoto(PHOTO)).rejects.toMatchObject({
        code: 'INTERNAL',
        status: 500,
      });
    });

    it('photo calls retry once after a token refresh on 401', async () => {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(json({ code: 'UNAUTHENTICATED' }, 401))
        .mockResolvedValueOnce(new Response(null, { status: 204 }))
        .mockResolvedValueOnce(json({ code: 'UNAUTHENTICATED' }, 401))
        .mockResolvedValueOnce(new Response(JPEG, { status: 200 }));
      const t = tokens();
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: t, fetchFn });
      await api.uploadPhoto(PHOTO, JPEG);
      expect(await api.downloadPhoto(PHOTO)).not.toBeNull();
      expect(fetchFn).toHaveBeenCalledTimes(4);
      expect(t.refreshAfterRejection).toHaveBeenCalledTimes(2);
      for (const i of [1, 3]) {
        const retry = fetchFn.mock.calls[i] as unknown as [string, RequestInit];
        expect(new Headers(retry[1].headers).get('authorization')).toBe('Bearer tok2');
      }
      const uploadRetry = fetchFn.mock.calls[1] as unknown as [string, RequestInit];
      expect(uploadRetry[1].body).toEqual(JPEG);
    });

    it('photo calls map a network failure to OfflineError', async () => {
      const fetchFn = vi.fn(async () => {
        throw new TypeError('Network request failed');
      });
      const api = createApiClient({ baseUrl: 'https://s.example.com', tokens: tokens(), fetchFn });
      await expect(api.uploadPhoto(PHOTO, JPEG)).rejects.toBeInstanceOf(OfflineError);
      await expect(api.downloadPhoto(PHOTO)).rejects.toBeInstanceOf(OfflineError);
    });
  });
});
