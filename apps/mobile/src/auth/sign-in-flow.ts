import type { AccountRecord } from './accounts';
import type { TokenStore, Tokens } from './token-store';

/**
 * Persists a completed sign-in. Tokens are written first; if saving the account fails they are
 * removed again. There is never a previous account to clean up: signing in is only possible while
 * signed out (see `signInWhenSignedOut`), and sign-out clears its own tokens.
 */
export async function persistSignIn(opts: {
  account: AccountRecord;
  tokens: Tokens;
  makeStore: (account: AccountRecord) => Promise<TokenStore>;
  saveAccount: (account: AccountRecord) => Promise<void>;
}): Promise<TokenStore> {
  const store = await opts.makeStore(opts.account);
  await store.set(opts.tokens);
  try {
    await opts.saveAccount(opts.account);
  } catch (e) {
    await store.clear().catch(() => undefined);
    throw e;
  }
  return store;
}

/**
 * A sign-in must never replace an active account (changing account or server means signing out
 * first). Checked before the browser opens and again before anything is stored, since the account
 * could have appeared while the browser was open.
 */
export async function signInWhenSignedOut<A, R>(deps: {
  hasActiveAccount(): boolean;
  authenticate(): Promise<A>;
  complete(authenticated: A): Promise<R>;
}): Promise<R | { ok: false; error: 'already_signed_in' }> {
  if (deps.hasActiveAccount()) return { ok: false, error: 'already_signed_in' };
  const authenticated = await deps.authenticate();
  if (deps.hasActiveAccount()) return { ok: false, error: 'already_signed_in' };
  return deps.complete(authenticated);
}
