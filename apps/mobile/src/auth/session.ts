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
import type { ConfigResponse, ErrorCode, MeResponse } from '@ow/shared';
import { getRandomBytes } from 'expo-crypto';
import { ApiError, OfflineError } from '../api/errors';
import { createApiClient, type ApiClient } from '../api/client';
import { appScheme, isDevBuild } from '../config';
import { fetchServerConfig } from '../config/server-url';
import {
  closeAccountDb,
  deleteAccountDb,
  openAccountDb,
  sealAccountDbs,
  unsealAccountDbs,
} from '../db/open';
import { hasOwnProfile } from '../db/repo';
import type { AppDb } from '../db/schema';
import { createSyncEngine, type SyncEngine } from '../sync/engine';
import { createPhotoSync } from '../sync/photo-sync';
import { createNativePhotoFs } from '../features/photos/photo-files-native';
import { nativeAes } from '../features/photos/aes-native';
import { createNativeViewStore } from '../features/photos/view-store';
import type { PhotoFs } from '../features/photos/photo-files';
import { cancelPhotoDownloads } from '../features/photos/ensure-file';
import { isOnline, subscribeAppState, subscribeNetwork } from '../sync/native-sources';
import { resetSyncStatus } from '../sync/status';
import { startSyncTriggers } from '../sync/triggers';
import { purgeDeviceTracesNative } from '../privacy/device-traces';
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
import { persistSignIn, signInWhenSignedOut } from './sign-in-flow';
import type { LockController } from '../lock/controller';
import { useLock, useLockController } from '../lock/LockProvider';
import { attachAccountPhotos } from './account-photos';
import {
  linkAccountData,
  signOutCounts,
  type AccountDataLink,
  type DataPart,
} from './account-data-link';
import { secureStorage } from './secure-storage';
import { memoryStorage, TokenStore, type Tokens } from './token-store';

export { registerSignOutHook } from './sign-out';

export type PendingServer = { url: string; config: ConfigResponse };

export type SignInResult =
  | { ok: true; account: AccountRecord; hasProfile: boolean }
  | {
      ok: false;
      error:
        'cancelled' | 'offline' | 'failed' | 'different_account' | 'already_signed_in' | ErrorCode;
    };

type Session = {
  /** False until the stored account has been read. */
  loaded: boolean;
  /** Server chosen in the onboarding step, not yet signed in. In memory only. */
  pending: PendingServer | null;
  setPending: (value: PendingServer | null) => void;
  account: AccountRecord | null;
  api: ApiClient | null;
  /** The signed-in account's local database; null while signed out and while the app is locked. */
  db: AppDb | null;
  /** This account's photo files; null while signed out. */
  photoFs: PhotoFs | null;
  /** Null while signed out and while the app is locked. */
  engine: SyncEngine | null;
  /** The server needs a newer app; syncing is paused. */
  appTooOld: boolean;
  /** A browser sign-in is running (onboarding or re-sign-in). */
  inProgress: boolean;
  /** Onboarding sign-in. Refuses with 'already_signed_in' while an account is active: sign out first. */
  signIn: () => Promise<SignInResult>;
  /** Signs in again for the current account ("Zaloguj się ponownie"); keeps the local database. */
  reSignIn: () => Promise<SignInResult>;
  signOut: (opts: { force: boolean }) => Promise<'done' | 'has_pending'>;
};

const SessionContext = createContext<Session | null>(null);

function tokenStoreFor(account: AccountRecord, key: string): TokenStore {
  return new TokenStore({
    storage: secureStorage,
    key: tokenStorageKey(key),
    refresh: (rt) => refresh(account.config, rt),
  });
}

/** What needs the database: open only while the lock is off or unlocked (see account-data-link). */
type AccountData = DataPart & { db: AppDb; engine: SyncEngine };

/** Everything that exists while an account is signed in, locked or not. */
type Active = {
  account: AccountRecord;
  key: string;
  api: ApiClient;
  tokens: TokenStore;
  /** The encrypting fs over this account's photo folders. */
  photoFs: PhotoFs;
  /** Unregisters this account's photo migrator from the lock (idempotent). */
  releasePhotos: () => void;
  /** The database, sync engine and triggers, opened and closed with the lock. */
  data: AccountDataLink<AccountData>;
};

type ActivateLock = Pick<
  LockController,
  | 'photoMode'
  | 'setPhotoMigrator'
  | 'getPhotoMigrator'
  | 'getState'
  | 'dbMode'
  | 'subscribe'
  | 'setDbMigrator'
  | 'getDbMigrator'
>;

const COLD_START_TIMEOUT_MS = 10_000;

/**
 * No form is open when an account is activated (cold start or sign-in), so anything left in staging
 * is from a crash while a form was open.
 */
function clearStaging(fs: PhotoFs): void {
  try {
    for (const id of fs.list('staging')) fs.remove('staging', id);
  } catch {
    // leftovers only cost space; the next activation tries again
  }
}

function activate(
  account: AccountRecord,
  key: string,
  api: ApiClient,
  tokens: TokenStore,
  shouldSync: () => boolean,
  lock: ActivateLock,
  opts: { checksSettled: boolean; onData: (a: Active, d: AccountData | null) => void },
): Active {
  const inner = createNativePhotoFs(key);
  // listing and removing need no key, so this works while locked too
  clearStaging(inner);
  const { fs, release: releasePhotos } = attachAccountPhotos({
    inner,
    views: createNativeViewStore(key),
    aes: nativeAes,
    // the same source as the lock's data key (vault-native)
    randomBytes: getRandomBytes,
    lock,
  });
  const openData = (dataKey: Uint8Array | null): AccountData => {
    const db = openAccountDb(key, dataKey);
    const photos = createPhotoSync({ db, api, me: account.userId, fs });
    const engine = createSyncEngine({
      db,
      api,
      me: account.userId,
      now: Date.now,
      isOnline,
      photos,
    });
    let stop: (() => void) | null = null;
    let stopped = false;
    return {
      db,
      engine,
      // The triggers sync on start, so every unlock (a new data part) catches up once.
      startTriggers: () => {
        if (stopped || stop !== null) return;
        stop = startSyncTriggers(engine, { subscribeAppState, subscribeNetwork, shouldSync });
      },
      triggersStarted: () => stop !== null,
      stopTriggers: () => {
        stopped = true;
        stop?.();
      },
    };
  };
  // The link calls onData only after a promise turn, when `a` is assigned.
  // eslint-disable-next-line prefer-const
  let a: Active;
  const data = linkAccountData<AccountData>({
    lock,
    open: openData,
    closeDb: () => {
      closeAccountDb(key);
      // a sync cut short by the close never reports its end
      resetSyncStatus();
    },
    seal: sealAccountDbs,
    unseal: unsealAccountDbs,
    onChange: (d) => opts.onData(a, d),
    checksSettled: opts.checksSettled,
  });
  a = { account, key, api, tokens, photoFs: fs, releasePhotos, data };
  return a;
}

/** Unregisters the migrators and closes the data part (engine, triggers, DB); the files and tokens stay. */
function deactivate(a: Active): void {
  a.releasePhotos();
  a.data.release();
  void a.data.close();
  resetSyncStatus();
}

// The config/identity checks run once per cold start, not per sign-in.
let coldStartChecked = false;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<PendingServer | null>(null);
  const [active, setActive] = useState<Active | null>(null);
  const [data, setData] = useState<AccountData | null>(null);
  const [appTooOld, setAppTooOld] = useState(false);
  const [inProgress, setInProgress] = useState(false);
  const activeRef = useRef<Active | null>(null);
  const tooOldRef = useRef(false);
  // The sync triggers outlive renders, so they read the latest lock state through a ref.
  const lock = useLock();
  const lockRef = useRef(lock);
  lockRef.current = lock;
  const lockController = useLockController();

  const commit = useCallback((next: Active | null) => {
    activeRef.current = next;
    setActive(next);
    setData(next?.data.current() ?? null);
  }, []);
  const onData = useCallback((a: Active, d: AccountData | null) => {
    if (activeRef.current === a) setData(d);
  }, []);
  const shouldSync = useCallback(() => !tooOldRef.current && !lockRef.current.isLocked(), []);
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
      const d = a.data.current();
      return performSignOut(
        {
          // Locked (data closed): the counts cannot be read, so only a forced sign-out goes ahead.
          ...signOutCounts(d?.db ?? null, a.account.userId),
          stopTriggers: () => {
            // from here on no lock change reopens the database
            a.data.release();
            d?.stopTriggers();
          },
          disposeEngine: () => d?.engine.dispose(),
          releasePhotos: () => a.releasePhotos(),
          // In-flight photo downloads must not write after the photo folders are purged.
          purgeTraces: () => {
            cancelPhotoDownloads();
            return purgeDeviceTracesNative();
          },
          resetStatus: resetSyncStatus,
          deleteDb: async () => {
            await a.data.close();
            deleteAccountDb(a.key);
          },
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
          const key = await accountKey(account.serverUrl, account.userId);
          const tokens = tokenStoreFor(account, key);
          const api = createApiClient({ baseUrl: account.serverUrl, tokens });
          if (cancelled) return;
          const settled = coldStartChecked;
          coldStartChecked = true;
          const a = activate(account, key, api, tokens, shouldSync, lockController, {
            checksSettled: settled,
            onData,
          });
          commit(a);
          if (!settled) {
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
              if (activeRef.current === a) a.data.markChecksSettled();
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
      const tokens = await oidcSignIn(config, appScheme());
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

  /** Makes `account` the active one (only called while signed out), then syncs once. */
  const activateNew = useCallback(
    async (account: AccountRecord, tokens: Tokens): Promise<SignInResult> => {
      markTooOld(false);
      const key = await accountKey(account.serverUrl, account.userId);
      const store = await persistSignIn({
        account,
        tokens,
        makeStore: () => Promise.resolve(tokenStoreFor(account, key)),
        saveAccount: setCurrentAccount,
      });
      const api = createApiClient({ baseUrl: account.serverUrl, tokens: store });
      const a = activate(account, key, api, store, shouldSync, lockController, {
        checksSettled: true,
        onData,
      });
      commit(a);
      setPending(null);
      // Sign-in happens unlocked (or with the lock off), so the data opens.
      const d = await a.data.ready();
      if (d) await d.engine.syncNow();
      return { ok: true, account, hasProfile: d ? hasOwnProfile(d.db, account.userId) : false };
    },
    [commit, markTooOld, shouldSync, onData, lockController],
  );

  const mapFailure = (e: unknown): SignInResult => {
    if (e instanceof SignInCancelledError) return { ok: false, error: 'cancelled' };
    if (e instanceof OfflineError) return { ok: false, error: 'offline' };
    if (e instanceof ApiError) return { ok: false, error: e.code };
    return { ok: false, error: 'failed' };
  };

  const signIn = useCallback(async (): Promise<SignInResult> => {
    if (!pending) return { ok: false, error: 'failed' };
    setInProgress(true);
    try {
      return await signInWhenSignedOut({
        hasActiveAccount: () => activeRef.current !== null,
        authenticate: () => authenticate(pending.config, pending.url),
        complete: ({ me, tokens }) =>
          activateNew(
            {
              serverUrl: pending.url,
              userId: me.id,
              displayName: me.displayName,
              config: pending.config,
            },
            tokens,
          ),
      });
    } catch (e) {
      return mapFailure(e);
    } finally {
      setInProgress(false);
    }
  }, [pending, authenticate, activateNew]);

  const reSignIn = useCallback(async (): Promise<SignInResult> => {
    const a = activeRef.current;
    if (!a) return { ok: false, error: 'failed' };
    setInProgress(true);
    try {
      const { me, tokens } = await authenticate(a.account.config, a.account.serverUrl);
      const done = await completeReSignIn({
        accountUserId: a.account.userId,
        meId: me.id,
        tokens,
        storeTokens: (t) => a.tokens.set(t),
        syncNow: async () => {
          await a.data.current()?.engine.syncNow();
        },
      });
      if (!done.ok) return done;
      const d = a.data.current();
      return { ok: true, account: a.account, hasProfile: d ? hasOwnProfile(d.db, me.id) : true };
    } catch (e) {
      return mapFailure(e);
    } finally {
      setInProgress(false);
    }
  }, [authenticate]);

  const value = useMemo<Session>(
    () => ({
      loaded,
      pending,
      setPending,
      account: active?.account ?? null,
      api: active?.api ?? null,
      db: data?.db ?? null,
      photoFs: active?.photoFs ?? null,
      engine: data?.engine ?? null,
      appTooOld,
      inProgress,
      signIn,
      reSignIn,
      signOut,
    }),
    [loaded, pending, active, data, appTooOld, inProgress, signIn, reSignIn, signOut],
  );
  return createElement(SessionContext.Provider, { value }, children);
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
