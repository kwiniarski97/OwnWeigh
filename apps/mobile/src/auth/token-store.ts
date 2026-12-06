import { OfflineError, SignedOutError } from '../api/errors';
import { withTimeout } from './timeout';

export type Tokens = { accessToken: string; refreshToken: string | null; expiresAt: number };

export type KeyValueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
};

export function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => Promise.resolve(map.get(k) ?? null),
    setItem: (k, v) => Promise.resolve(void map.set(k, v)),
    deleteItem: (k) => Promise.resolve(void map.delete(k)),
  };
}

const EXPIRY_MARGIN_MS = 60_000;
const DEAD_GRANT_CODES = new Set(['invalid_grant', 'invalid_client', 'unauthorized_client']);

/** OAuth error that means the refresh token will never work again (or an HTTP 400/401 from the token endpoint). */
function isDeadGrant(e: unknown): boolean {
  if (typeof e !== 'object' || e === null) return false;
  const { code, status } = e as { code?: unknown; status?: unknown };
  if (typeof code === 'string' && DEAD_GRANT_CODES.has(code)) return true;
  return status === 400 || status === 401;
}

export type TokenStoreOptions = {
  storage: KeyValueStorage;
  /** Storage key (derived from the account key). */
  key: string;
  refresh: (refreshToken: string) => Promise<Tokens>;
  now?: () => number;
};

export class TokenStore {
  private readonly storage: KeyValueStorage;
  private readonly key: string;
  private readonly doRefresh: (refreshToken: string) => Promise<Tokens>;
  private readonly clock: () => number;
  private inFlight: Promise<Tokens> | null = null;
  /** Bumped by clear(): a refresh that started before it must not write its result back. */
  private generation = 0;

  constructor(opts: TokenStoreOptions) {
    this.storage = opts.storage;
    this.key = opts.key;
    this.doRefresh = opts.refresh;
    this.clock = opts.now ?? Date.now;
  }

  async get(): Promise<Tokens | null> {
    const raw = await this.storage.getItem(this.key);
    if (raw === null) return null;
    try {
      const v = JSON.parse(raw) as Partial<Tokens>;
      if (typeof v.accessToken !== 'string' || typeof v.expiresAt !== 'number') return null;
      return {
        accessToken: v.accessToken,
        refreshToken: typeof v.refreshToken === 'string' ? v.refreshToken : null,
        expiresAt: v.expiresAt,
      };
    } catch {
      return null;
    }
  }

  async set(tokens: Tokens): Promise<void> {
    await this.storage.setItem(this.key, JSON.stringify(tokens));
  }

  async clear(): Promise<void> {
    this.generation++;
    await this.storage.deleteItem(this.key);
  }

  /** Returns an access token valid for at least 60 s, refreshing first when needed. */
  async getValidAccessToken(now: number = this.clock()): Promise<string> {
    const tokens = await this.get();
    if (!tokens) throw new SignedOutError();
    if (tokens.expiresAt - now > EXPIRY_MARGIN_MS) return tokens.accessToken;
    return (await this.refreshShared(tokens)).accessToken;
  }

  /**
   * The server rejected `rejected` (401). Refreshes unless another caller already
   * replaced it with a different token.
   */
  async refreshAfterRejection(rejected: string): Promise<string> {
    const tokens = await this.get();
    if (!tokens) throw new SignedOutError();
    if (tokens.accessToken !== rejected) return tokens.accessToken;
    return (await this.refreshShared(tokens)).accessToken;
  }

  private refreshShared(current: Tokens): Promise<Tokens> {
    if (!this.inFlight) {
      this.inFlight = this.refreshOnce(current).finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  private async refreshOnce(current: Tokens): Promise<Tokens> {
    if (current.refreshToken === null) throw new SignedOutError();
    const generation = this.generation;
    let next: Tokens;
    try {
      next = await withTimeout(this.doRefresh(current.refreshToken));
    } catch (e) {
      // Only a dead grant signs the user out. Timeouts, 5xx, network and parse failures keep the tokens.
      if (e instanceof SignedOutError || isDeadGrant(e)) throw new SignedOutError();
      throw new OfflineError();
    }
    if (generation !== this.generation) throw new SignedOutError();
    const merged: Tokens = { ...next, refreshToken: next.refreshToken ?? current.refreshToken };
    await this.set(merged);
    // clear() may have run while the write was pending; undo it so nothing outlives sign-out.
    if (generation !== this.generation) {
      await this.storage.deleteItem(this.key);
      throw new SignedOutError();
    }
    return merged;
  }
}
