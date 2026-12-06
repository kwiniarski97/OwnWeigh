import {
  errorBodySchema,
  lookupResponseSchema,
  meResponseSchema,
  type CreateShare,
  type LookupResponse,
  type MeResponse,
  type PullResponse,
  type PushRequest,
  type PushResponse,
  type ShareDto,
  type UpdateShare,
} from '@wr/shared';
import { ApiError, OfflineError, SignedOutError } from './errors';

export type ApiTokens = {
  getValidAccessToken(now?: number): Promise<string>;
  refreshAfterRejection(rejected: string): Promise<string>;
};

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export type ApiClient = {
  getMe(): Promise<MeResponse>;
  push(req: PushRequest): Promise<PushResponse>;
  pull(query: { since: string; limit?: number }): Promise<PullResponse>;
  lookupUser(email: string): Promise<LookupResponse>;
  listShares(): Promise<{ outgoing: ShareDto[] }>;
  createShare(body: CreateShare): Promise<ShareDto>;
  updateShare(id: string, body: UpdateShare): Promise<ShareDto>;
  revokeShare(id: string): Promise<void>;
  deleteMe(): Promise<void>;
};

const TIMEOUT_MS = 20_000;

export function createApiClient(opts: {
  baseUrl: string;
  tokens: ApiTokens;
  fetchFn?: FetchFn;
}): ApiClient {
  const fetchFn: FetchFn = opts.fetchFn ?? ((url, init) => fetch(url, init));

  type Reply = { status: number; ok: boolean; text: string };

  // The timer covers the headers and the body read.
  async function send(path: string, token: string, method: string, body?: unknown): Promise<Reply> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const headers = new Headers({ authorization: `Bearer ${token}`, accept: 'application/json' });
      const init: RequestInit = { method, headers, signal: controller.signal };
      if (body !== undefined) {
        headers.set('content-type', 'application/json');
        init.body = JSON.stringify(body);
      }
      const res = await fetchFn(`${opts.baseUrl}/api${path}`, init);
      return { status: res.status, ok: res.ok, text: await res.text() };
    } catch {
      throw new OfflineError();
    } finally {
      clearTimeout(timer);
    }
  }

  function raise(res: Reply): never {
    let code: ApiError['code'] = 'INTERNAL';
    try {
      const parsed = errorBodySchema.safeParse(JSON.parse(res.text));
      if (parsed.success) code = parsed.data.code;
    } catch {
      // keep INTERNAL
    }
    throw new ApiError(code, res.status);
  }

  async function request(path: string, method: string, body?: unknown): Promise<Reply> {
    const token = await opts.tokens.getValidAccessToken();
    let res = await send(path, token, method, body);
    if (res.status === 401) {
      const fresh = await opts.tokens.refreshAfterRejection(token);
      res = await send(path, fresh, method, body);
      if (res.status === 401) throw new SignedOutError();
    }
    if (!res.ok) raise(res);
    return res;
  }

  function readJson(res: Reply): unknown {
    try {
      return JSON.parse(res.text) as unknown;
    } catch {
      throw new ApiError('INTERNAL', res.status);
    }
  }

  async function json<T>(path: string, method: string, body?: unknown): Promise<T> {
    return readJson(await request(path, method, body)) as T;
  }

  async function validated<T>(
    schema: { safeParse(v: unknown): { success: true; data: T } | { success: false } },
    path: string,
  ): Promise<T> {
    const res = await request(path, 'GET');
    const parsed = schema.safeParse(readJson(res));
    if (!parsed.success) throw new ApiError('INTERNAL', res.status);
    return parsed.data;
  }

  return {
    getMe: () => validated(meResponseSchema, '/me'),
    push: (req) => json('/sync/push', 'POST', req),
    pull: ({ since, limit }) => {
      const q = new URLSearchParams({ since });
      if (limit !== undefined) q.set('limit', String(limit));
      return json(`/sync/pull?${q.toString()}`, 'GET');
    },
    lookupUser: (email) =>
      validated(lookupResponseSchema, `/users/lookup?email=${encodeURIComponent(email)}`),
    listShares: () => json('/shares', 'GET'),
    createShare: (body) => json('/shares', 'POST', body),
    updateShare: (id, body) => json(`/shares/${encodeURIComponent(id)}`, 'PATCH', body),
    revokeShare: async (id) => void (await request(`/shares/${encodeURIComponent(id)}`, 'DELETE')),
    deleteMe: async () => void (await request('/me', 'DELETE')),
  };
}
