import type { ApiClient } from '../../api/client';
import { OfflineError } from '../../api/errors';

export type DeleteAccountResult = 'done' | 'offline' | 'error';

type Deps = {
  api: Pick<ApiClient, 'deleteMe'>;
  signOut: (opts: { force: boolean }) => Promise<unknown>;
  /** Stops this account's syncing and waits for the run in flight; returns the function that restarts it. */
  pauseSync: () => Promise<() => void>;
};

/** Deletes the account on the server, then wipes this phone. The phone is only wiped after the server succeeded. */
export async function deleteAccount({
  api,
  signOut,
  pauseSync,
}: Deps): Promise<DeleteAccountResult> {
  // A sync arriving after the server delete would re-create the user (JIT) and re-upload dirty rows.
  let resume: () => void;
  try {
    resume = await pauseSync();
  } catch {
    return 'error';
  }
  try {
    await api.deleteMe();
  } catch (e) {
    resume();
    return e instanceof OfflineError ? 'offline' : 'error';
  }
  try {
    await signOut({ force: true });
  } catch {
    return 'error';
  }
  return 'done';
}

/** Case-insensitive (Polish locale) match after trimming. */
export function confirmWordMatches(input: string, word: string): boolean {
  const norm = (s: string) => s.trim().toLocaleUpperCase('pl');
  return norm(input) !== '' && norm(input) === norm(word);
}
