import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import type { ConfigResponse, ErrorCode } from '@wr/shared';
import { ApiError, OfflineError } from '../api/errors';
import { createApiClient, type ApiClient } from '../api/client';
import { isDevBuild } from '../config';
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
import { memoryStorage, TokenStore } from './token-store';

export type PendingServer = { url: string; config: ConfigResponse };

export type SignInResult =
  | { ok: true; account: AccountRecord }
  | { ok: false; error: 'cancelled' | 'offline' | 'failed' | ErrorCode };

type Session = {
  /** False until the stored account has been read. */
  loaded: boolean;
  /** Server chosen in the onboarding step, not yet signed in. In memory only. */
  pending: PendingServer | null;
  setPending: (value: PendingServer | null) => void;
  account: AccountRecord | null;
  api: ApiClient | null;
  signIn: () => Promise<SignInResult>;
  signOut: () => Promise<void>;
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

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [pending, setPending] = useState<PendingServer | null>(null);
  const [state, setState] = useState<{
    account: AccountRecord;
    api: ApiClient;
    tokens: TokenStore;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const account = await getCurrentAccount();
        if (account && !cancelled) {
          const { api, tokens } = await bind(account);
          if (!cancelled) setState({ account, api, tokens });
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
  }, []);

  const signIn = useCallback(async (): Promise<SignInResult> => {
    if (!pending) return { ok: false, error: 'failed' };
    try {
      const tokens = await oidcSignIn(pending.config, scheme());
      // The account key needs the user id, which only /api/me knows: use a transient store first.
      const transient = new TokenStore({
        storage: memoryStorage(),
        key: 't',
        refresh: (rt) => refresh(pending.config, rt),
      });
      await transient.set(tokens);
      const me = await createApiClient({ baseUrl: pending.url, tokens: transient }).getMe();
      const account: AccountRecord = {
        serverUrl: pending.url,
        userId: me.id,
        displayName: me.displayName,
        config: pending.config,
      };
      const store = await persistSignIn({
        account,
        tokens: (await transient.get()) ?? tokens,
        previous: state?.account ?? null,
        makeStore: async (a) => (await bind(a)).tokens,
        saveAccount: setCurrentAccount,
      });
      setState({
        account,
        api: createApiClient({ baseUrl: account.serverUrl, tokens: store }),
        tokens: store,
      });
      setPending(null);
      return { ok: true, account };
    } catch (e) {
      if (e instanceof SignInCancelledError) return { ok: false, error: 'cancelled' };
      if (e instanceof OfflineError) return { ok: false, error: 'offline' };
      if (e instanceof ApiError) return { ok: false, error: e.code };
      return { ok: false, error: 'failed' };
    }
  }, [pending, state]);

  const signOut = useCallback(async () => {
    // Task 21: refuse (or warn) when there are unsynced local changes before clearing.
    if (state) await state.tokens.clear();
    await clearCurrentAccount();
    setState(null);
  }, [state]);

  const value = useMemo<Session>(
    () => ({
      loaded,
      pending,
      setPending,
      account: state?.account ?? null,
      api: state?.api ?? null,
      signIn,
      signOut,
    }),
    [loaded, pending, state, signIn, signOut],
  );
  return createElement(SessionContext.Provider, { value }, children);
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
