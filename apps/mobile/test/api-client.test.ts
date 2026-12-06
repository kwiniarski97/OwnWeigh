import { describe, expect, it, vi } from 'vitest';
import { ApiError, OfflineError, SignedOutError } from '../src/api/errors';
import { createApiClient, type ApiTokens } from '../src/api/client';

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
