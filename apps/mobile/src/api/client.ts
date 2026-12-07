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
} from '@ow/shared';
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
  /** PUT /api/photos/:id with the JPEG bytes. */
  uploadPhoto(id: string, bytes: Uint8Array): Promise<void>;
  /** GET /api/photos/:id; null when the server answers 404 PHOTO_NOT_FOUND. */
  downloadPhoto(id: string): Promise<Uint8Array | null>;
};

const TIMEOUT_MS = 20_000;
/** A photo is up to a few MB: on a slow uplink it needs far longer than a JSON call. */
const PHOTO_TIMEOUT_MS = 120_000;

export function createApiClient(opts: {
  baseUrl: string;
  tokens: ApiTokens;
  fetchFn?: FetchFn;
}): ApiClient {
  const fetchFn: FetchFn = opts.fetchFn ?? ((url, init) => fetch(url, init));

  /** `bytes` is set only for a successful binary request; errors always come back as text. */
  type Reply = { status: number; ok: boolean; text: string; bytes?: Uint8Array };
  type Outgoing = { json: unknown } | { jpeg: Uint8Array };
  type Send = { method: string; body?: Outgoing; binary?: boolean; timeoutMs?: number };

  // The timer covers the headers and the body read.
  async function send(path: string, token: string, req: Send): Promise<Reply> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? TIMEOUT_MS);
    try {
      const headers = new Headers({
        authorization: `Bearer ${token}`,
        accept: req.binary ? 'image/jpeg, application/json' : 'application/json',
      });
      const init: RequestInit = { method: req.method, headers, signal: controller.signal };
      if (req.body && 'jpeg' in req.body) {
        headers.set('content-type', 'image/jpeg');
        init.body = req.body.jpeg as BodyInit;
      } else if (req.body) {
        headers.set('content-type', 'application/json');
        init.body = JSON.stringify(req.body.json);
      }
      const res = await fetchFn(`${opts.baseUrl}/api${path}`, init);
      if (req.binary && res.ok) {
        return {
          status: res.status,
          ok: true,
          text: '',
          bytes: new Uint8Array(await res.arrayBuffer()),
        };
      }
      return { status: res.status, ok: res.ok, text: await res.text() };
    } catch {
      throw new OfflineError();
    } finally {
      clearTimeout(timer);
    }
  }

  function errorCode(res: Reply): ApiError['code'] {
    try {
      const parsed = errorBodySchema.safeParse(JSON.parse(res.text));
      if (parsed.success) return parsed.data.code;
    } catch {
      // not JSON
    }
    return 'INTERNAL';
  }

  function raise(res: Reply): never {
    throw new ApiError(errorCode(res), res.status);
  }

  /** Sends with the token refresh / 401 retry; answers non-2xx as returned, unraised. */
  async function authed(path: string, req: Send): Promise<Reply> {
    const token = await opts.tokens.getValidAccessToken();
    let res = await send(path, token, req);
    if (res.status === 401) {
      const fresh = await opts.tokens.refreshAfterRejection(token);
      res = await send(path, fresh, req);
      if (res.status === 401) throw new SignedOutError();
    }
    return res;
  }

  async function request(path: string, method: string, body?: unknown): Promise<Reply> {
    const res = await authed(path, {
      method,
      body: body === undefined ? undefined : { json: body },
    });
    if (!res.ok) raise(res);
    return res;
  }

  function photoPath(id: string): string {
    return `/photos/${encodeURIComponent(id)}`;
  }

  async function downloadPhoto(id: string): Promise<Uint8Array | null> {
    const res = await authed(photoPath(id), {
      method: 'GET',
      binary: true,
      timeoutMs: PHOTO_TIMEOUT_MS,
    });
    if (res.ok && res.bytes) return res.bytes;
    if (res.status === 404 && errorCode(res) === 'PHOTO_NOT_FOUND') return null;
    raise(res);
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
    uploadPhoto: async (id, bytes) => {
      const res = await authed(photoPath(id), {
        method: 'PUT',
        body: { jpeg: bytes },
        timeoutMs: PHOTO_TIMEOUT_MS,
      });
      if (!res.ok) raise(res);
    },
    downloadPhoto,
  };
}
