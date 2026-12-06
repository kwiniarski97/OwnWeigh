import type { Tokens } from './token-store';

/**
 * "Zaloguj się ponownie" must return the same user. A different user's tokens are dropped untouched:
 * the stored account, its database and its tokens stay exactly as they were.
 */
export async function completeReSignIn(deps: {
  accountUserId: string;
  meId: string;
  tokens: Tokens;
  storeTokens(tokens: Tokens): Promise<void>;
  syncNow(): Promise<unknown>;
}): Promise<{ ok: true } | { ok: false; error: 'different_account' }> {
  if (deps.meId !== deps.accountUserId) return { ok: false, error: 'different_account' };
  await deps.storeTokens(deps.tokens);
  await deps.syncNow();
  return { ok: true };
}
