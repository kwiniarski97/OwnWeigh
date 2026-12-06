import type { AccountRecord } from './accounts';
import type { TokenStore, Tokens } from './token-store';

/**
 * Persists a completed sign-in. Tokens are written first; if saving the account fails they are
 * removed again. When a different account was signed in before, its tokens are cleared.
 */
export async function persistSignIn(opts: {
  account: AccountRecord;
  tokens: Tokens;
  previous: AccountRecord | null;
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
  const prev = opts.previous;
  if (prev && (prev.serverUrl !== opts.account.serverUrl || prev.userId !== opts.account.userId)) {
    await (await opts.makeStore(prev)).clear().catch(() => undefined);
  }
  return store;
}
