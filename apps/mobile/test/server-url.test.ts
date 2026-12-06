import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));

import { fetchServerConfig, validateServerUrl } from '../src/config/server-url';

const goodConfig = {
  issuer: 'https://sso.example.com/realms/x',
  clientId: 'weight-record',
  scopes: ['openid'],
  serverVersion: '1.0.0',
  minAppVersion: '0.1.0',
  instanceId: '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('validateServerUrl', () => {
  const strict = { allowHttp: false };
  it('adds https and trims', () => {
    expect(validateServerUrl('  wr.example.com ', strict)).toEqual({
      ok: true,
      url: 'https://wr.example.com',
    });
  });
  it('strips trailing slash and /api', () => {
    expect(validateServerUrl('https://wr.example.com/api/', strict)).toEqual({
      ok: true,
      url: 'https://wr.example.com',
    });
    expect(validateServerUrl('https://wr.example.com/api', strict)).toEqual({
      ok: true,
      url: 'https://wr.example.com',
    });
    expect(validateServerUrl('https://wr.example.com/', strict)).toEqual({
      ok: true,
      url: 'https://wr.example.com',
    });
  });
  it('keeps port and lowercases scheme and host', () => {
    expect(validateServerUrl('HTTPS://WR.Example.com:8443', strict)).toEqual({
      ok: true,
      url: 'https://wr.example.com:8443',
    });
  });
  it('requires https unless allowHttp', () => {
    expect(validateServerUrl('http://x', strict)).toEqual({ ok: false, error: 'https_required' });
    expect(validateServerUrl('http://x', { allowHttp: true })).toEqual({
      ok: true,
      url: 'http://x',
    });
  });
  it('rejects out-of-range ports', () => {
    expect(validateServerUrl('https://x:0', strict)).toEqual({ ok: false, error: 'invalid' });
    expect(validateServerUrl('https://x:99999', strict)).toEqual({ ok: false, error: 'invalid' });
    expect(validateServerUrl('https://x:65535', strict).ok).toBe(true);
  });
  it('rejects other schemes and garbage', () => {
    expect(validateServerUrl('ftp://x', strict)).toEqual({ ok: false, error: 'invalid' });
    expect(validateServerUrl('not a url', strict)).toEqual({ ok: false, error: 'invalid' });
    expect(validateServerUrl('', strict)).toEqual({ ok: false, error: 'invalid' });
    expect(validateServerUrl('https://', strict)).toEqual({ ok: false, error: 'invalid' });
  });
});

describe('fetchServerConfig', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('timeout while reading the body is unreachable', async () => {
    vi.useFakeTimers();
    const fetchFn = (_u: string, init?: RequestInit) =>
      Promise.resolve({
        ok: true,
        json: () =>
          new Promise((_res, rej) => {
            init?.signal?.addEventListener('abort', () => rej(new Error('aborted')));
          }),
      } as unknown as Response);
    const p = fetchServerConfig('https://x', fetchFn, '1.0.0');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await p).toEqual({ ok: false, error: 'unreachable' });
  });

  it('returns config on success and requests /api/config', async () => {
    const fetchFn = vi.fn<(url: string) => Promise<Response>>(() =>
      Promise.resolve(jsonResponse(goodConfig)),
    );
    const r = await fetchServerConfig('https://wr.example.com', fetchFn, '1.0.0');
    expect(r).toEqual({ ok: true, config: goodConfig });
    expect(fetchFn.mock.calls[0]?.[0]).toBe('https://wr.example.com/api/config');
  });
  it('network throw is unreachable', async () => {
    const fetchFn = () => Promise.reject(new TypeError('Network request failed'));
    expect(await fetchServerConfig('https://x', fetchFn, '1.0.0')).toEqual({
      ok: false,
      error: 'unreachable',
    });
  });
  it('times out after 10 s as unreachable', async () => {
    vi.useFakeTimers();
    const fetchFn = (_u: string, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener('abort', () => rej(new Error('aborted')));
      });
    const p = fetchServerConfig('https://x', fetchFn, '1.0.0');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await p).toEqual({ ok: false, error: 'unreachable' });
  });
  it('non-config body, non-2xx and non-JSON are not_weight_record', async () => {
    const bad = [
      () => Promise.resolve(jsonResponse({ hello: 'world' })),
      () => Promise.resolve(jsonResponse({ code: 'VALIDATION_FAILED' }, 404)),
      () => Promise.resolve(new Response('<html>', { status: 200 })),
    ];
    for (const fetchFn of bad) {
      expect(await fetchServerConfig('https://x', fetchFn, '1.0.0')).toEqual({
        ok: false,
        error: 'not_weight_record',
      });
    }
  });
  it('app older than minAppVersion is app_too_old', async () => {
    const fetchFn = () => Promise.resolve(jsonResponse({ ...goodConfig, minAppVersion: '99.0.0' }));
    expect(await fetchServerConfig('https://x', fetchFn, '1.0.0')).toEqual({
      ok: false,
      error: 'app_too_old',
    });
  });
  it('defaults app version to expo-constants', async () => {
    const fetchFn = () => Promise.resolve(jsonResponse({ ...goodConfig, minAppVersion: '1.0.1' }));
    expect(await fetchServerConfig('https://x', fetchFn)).toEqual({
      ok: false,
      error: 'app_too_old',
    });
  });
});

describe('fetchServerConfig issuer scheme', () => {
  const httpIssuer = { ...goodConfig, issuer: 'http://kc.local:8080/realms/x' };
  it('rejects an http issuer in production', async () => {
    const r = await fetchServerConfig(
      'https://wr.example.com',
      async () => jsonResponse(httpIssuer),
      '1.0.0',
    );
    expect(r).toEqual({ ok: false, error: 'issuer_not_https' });
  });
  it('accepts an http issuer when http is allowed (dev)', async () => {
    const r = await fetchServerConfig(
      'http://wr.local',
      async () => jsonResponse(httpIssuer),
      '1.0.0',
      { allowHttp: true },
    );
    expect(r.ok).toBe(true);
  });
  it('accepts an https issuer in production', async () => {
    const r = await fetchServerConfig(
      'https://wr.example.com',
      async () => jsonResponse(goodConfig),
      '1.0.0',
    );
    expect(r.ok).toBe(true);
  });
});
