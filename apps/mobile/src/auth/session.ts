import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { ConfigResponse, ErrorCode, MeResponse } from '@wr/shared';
import { ApiError, OfflineError } from '../api/errors';
import { createApiClient, type ApiClient } from '../api/client';
import { isDevBuild } from '../config';
import { fetchServerConfig } from '../config/server-url';
import { deleteAccountDb, openAccountDb } from '../db/open';
import { hasOwnProfile, pendingCount } from '../db/repo';
import type { AppDb } from '../db/schema';
import { createSyncEngine, type SyncEngine } from '../sync/engine';
import { isOnline, subscribeAppState, subscribeNetwork } from '../sync/native-sources';
import { resetSyncStatus } from '../sync/status';
import { startSyncTriggers } from '../sync/triggers';
import { runColdStartChecks, settleWithin } from './cold-start';
import { completeReSignIn } from './re-sign-in';
import { performSignOut } from './sign-out';
import {
  accountKey,
  clearCurrentAccount,
  getCurrentAccount,
  setCurrentAccount,
  tokenStorageKey,
  type AccountRecord,
} from './accounts';
import { refresh, signIn as oidcSignIn, SignInCancelledError } from './oidc';
import { persistSignIn } from './sign-in-flow';
import { secureStorage } from './secure-storage';
import { memoryStorage, TokenStore, type Tokens } from './token-store';

export { registerSignOutHook } from './sign-out';

export type PendingServer = { url: string; config: ConfigResponse };

export type SignInResult =
  | { ok: true; account: AccountRecord; hasProfile: boolean }
  | { ok: false; error: 'cancelled' | 'offline' | 'failed' | 'different_account' | ErrorCode };

type Session = {
  /** False until the stored account has been read. */
  loaded: boolean;
  /** Server chosen in the onboarding step, not yet signed in. In memory only. */
  pending: PendingServer | null;
  setPending: (value: PendingServer | null) => void;
  account: AccountRecord | null;
  api: ApiClient | null;
  /** The signed-in account's local database; null while signed out. */
  db: AppDb | null;
  engine: SyncEngine | null;
  /** The server needs a newer app; syncing is paused. */
  appTooOld: boolean;
  signIn: () => Promise<SignInResult>;
  /** Signs in again for the current account ("Zaloguj się ponownie"); keeps the local database. */
  reSignIn: () => Promise<SignInResult>;
  signOut: (opts: { force: boolean }) => Promise<'done' | 'has_pending'>;
};

const SessionContext = createContext<Session | null>(null);

function scheme(): string {
  return isDevBuild() ? 'weightrecord-dev' : 'weightrecord';
}

async function bind(account: AccountRecord): Promise<{ api: ApiClient; tokens: TokenStore }> {
  const key = await accountKey(account.serverUrl, account.userId);
  const tokens = new TokenStore({
    storage: secureStorage,
    key: tokenStorageKey(key),
    refresh: (rt) => refresh(account.config, rt),
  });
  return { api: createApiClient({ baseUrl: account.serverUrl, tokens }), tokens };
}

/** Everything that exists while an account is signed in. */
type Active = {
  account: AccountRecord;
  key: string;
  api: ApiClient;
  tokens: TokenStore;
  db: AppDb;
  engine: SyncEngine;
  /** Starts the sync triggers (once); a no-op after stopTriggers. */
  startTriggers: () => void;
  stopTriggers: () => void;
};

const COLD_START_TIMEOUT_MS = 10_000;

function activate(
  account: AccountRecord,
  key: string,
  api: ApiClient,
  tokens: TokenStore,
  shouldSync: () => boolean,
): Active {
  const db = openAccountDb(key);
  const engine = createSyncEngine({ db, api, me: account.userId, now: Date.now, isOnline });
  let stop: (() => void) | null = null;
  let stopped = false;
  return {
    account,
    key,
    api,
    tokens,
    db,
    engine,
    startTriggers: () => {
      if (stopped || stop !== null) return;
      stop = startSyncTriggers(engine, { subscribeAppState, subscribeNetwork, shouldSync });
    },
    stopTriggers: () => {
      stopped = true;
      stop?.();
    },
  };
}

/** Stops the triggers and the engine and blanks the status; the DB and tokens stay. */
function deactivate(a: Active): void {
  a.stopTriggers();
  a.engine.dispose();
  resetSyncStatus();
}

// The config/identity checks run once per cold start, not per sign-in.
let coldStartChecked = false;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<PendingServer | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [appTooOld, setAppTooOld] = useState(false);
  const activeRef = useRef<Active | null>(null);
  const tooOldRef = useRef(false);

  const commit = useCallback((next: Active | null) => {
    activeRef.current = next;
    setActive(next);
  }, []);
  const shouldSync = useCallback(() => !tooOldRef.current, []);
  const markTooOld = useCallback((value: boolean) => {
    tooOldRef.current = value;
    setAppTooOld(value);
  }, []);

  const signOut = useCallback(
    async (opts: { force: boolean }): Promise<'done' | 'has_pending'> => {
      const a = activeRef.current;
      if (!a) {
        await clearCurrentAccount();
        return 'done';
      }
      return performSignOut(
        {
          pendingCount: () => pendingCount(a.db),
          stopTriggers: () => a.stopTriggers(),
          disposeEngine: () => a.engine.dispose(),
          resetStatus: resetSyncStatus,
          deleteDb: () => deleteAccountDb(a.key),
          clearTokens: () => a.tokens.clear(),
          clearAccount: clearCurrentAccount,
          // Once teardown started the engine is disposed and the DB closed: the account is gone either way.
          release: () => {
            markTooOld(false);
            commit(null);
          },
        },
        opts,
      );
    },
    [commit, markTooOld],
  );

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const account = await getCurrentAccount();
        if (account && !cancelled) {
          const { api, tokens } = await bind(account);
          const key = await accountKey(account.serverUrl, account.userId);
          if (cancelled) return;
          const a = activate(account, key, api, tokens, shouldSync);
          commit(a);
          if (coldStartChecked) {
            a.startTriggers();
          } else {
            coldStartChecked = true;
            // The checks settle (or time out) before the first sync, so an old app never syncs.
            void settleWithin(
              runColdStartChecks({
                account,
                fetchConfig: (url) =>
                  fetchServerConfig(url, (u, i) => fetch(u, i), undefined, {
                    allowHttp: isDevBuild(),
                  }),
                getMe: () => api.getMe(),
                onAppTooOld: () => {
                  if (activeRef.current === a) markTooOld(true);
                },
                onIdentityChanged: async () => {
                  if (activeRef.current === a) await signOut({ force: true });
                },
              }),
              COLD_START_TIMEOUT_MS,
            ).then(() => {
              if (activeRef.current === a) a.startTriggers();
            });
          }
        }
      } catch {
        // an unreadable store means signed out
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // runs once per mount
  }, []);

  // Stops the engine if the provider itself goes away.
  useEffect(
    () => () => {
      const a = activeRef.current;
      if (a) deactivate(a);
    },
    [],
  );

  /** Browser sign-in against `config`, then /api/me with a throwaway token store. */
  const authenticate = useCallback(
    async (config: ConfigResponse, url: string): Promise<{ me: MeResponse; tokens: Tokens }> => {
      const tokens = await oidcSignIn(config, scheme());
      // The account key needs the user id, which only /api/me knows: use a transient store first.
      const transient = new TokenStore({
        storage: memoryStorage(),
        key: 't',
        refresh: (rt) => refresh(config, rt),
      });
      await transient.set(tokens);
      const me = await createApiClient({ baseUrl: url, tokens: transient }).getMe();
      return { me, tokens: (await transient.get()) ?? tokens };
    },
    [],
  );

  /** Makes `account` the active one (the previous one is stopped, its database kept), then syncs once. */
  const switchTo = useCallback(
    async (account: AccountRecord, tokens: Tokens): Promise<SignInResult> => {
      const previous = activeRef.current;
      if (previous) deactivate(previous);
      commit(null);
      markTooOld(false);
      const store = await persistSignIn({
        account,
        tokens,
        previous: previous?.account ?? null,
        makeStore: async (a) => (await bind(a)).tokens,
        saveAccount: setCurrentAccount,
      });
      const key = await accountKey(account.serverUrl, account.userId);
      const api = createApiClient({ baseUrl: account.serverUrl, tokens: store });
      const a = activate(account, key, api, store, shouldSync);
      commit(a);
      a.startTriggers();
      setPending(null);
      await a.engine.syncNow();
      return { ok: true, account, hasProfile: hasOwnProfile(a.db, account.userId) };
    },
    [commit, markTooOld, shouldSync],
  );

  const mapFailure = (e: unknown): SignInResult => {
    if (e instanceof SignInCancelledError) return { ok: false, error: 'cancelled' };
    if (e instanceof OfflineError) return { ok: false, error: 'offline' };
    if (e instanceof ApiError) return { ok: false, error: e.code };
    return { ok: false, error: 'failed' };
  };

  const signIn = useCallback(async (): Promise<SignInResult> => {
    if (!pending) return { ok: false, error: 'failed' };
    try {
      const { me, tokens } = await authenticate(pending.config, pending.url);
      return await switchTo(
        {
          serverUrl: pending.url,
          userId: me.id,
          displayName: me.displayName,
          config: pending.config,
        },
        tokens,
      );
    } catch (e) {
      return mapFailure(e);
    }
  }, [pending, authenticate, switchTo]);

  const reSignIn = useCallback(async (): Promise<SignInResult> => {
    const a = activeRef.current;
    if (!a) return { ok: false, error: 'failed' };
    try {
      const { me, tokens } = await authenticate(a.account.config, a.account.serverUrl);
      const done = await completeReSignIn({
        accountUserId: a.account.userId,
        meId: me.id,
        tokens,
        storeTokens: (t) => a.tokens.set(t),
        syncNow: () => a.engine.syncNow(),
      });
      if (!done.ok) return done;
      return { ok: true, account: a.account, hasProfile: hasOwnProfile(a.db, me.id) };
    } catch (e) {
      return mapFailure(e);
    }
  }, [authenticate]);

  const value = useMemo<Session>(
    () => ({
      loaded,
      pending,
      setPending,
      account: active?.account ?? null,
      api: active?.api ?? null,
      db: active?.db ?? null,
      engine: active?.engine ?? null,
      appTooOld,
      signIn,
      reSignIn,
      signOut,
    }),
    [loaded, pending, active, appTooOld, signIn, reSignIn, signOut],
  );
  return createElement(SessionContext.Provider, { value }, children);
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
