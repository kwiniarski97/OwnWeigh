import { describe, expect, it, vi } from 'vitest';
import { ApiError, OfflineError } from '../src/api/errors';
import { confirmWordMatches, deleteAccount } from '../src/features/you/delete-account';

function setup(deleteMe: () => Promise<void>, signOutImpl?: () => Promise<'done' | 'has_pending'>) {
  const signOut = vi.fn(signOutImpl ?? (async () => 'done' as const));
  return { signOut, deps: { api: { deleteMe }, signOut } };
}

describe('deleteAccount', () => {
  it('signs out with force after the server deletes', async () => {
    const { deps, signOut } = setup(async () => {});
    expect(await deleteAccount(deps)).toBe('done');
    expect(signOut).toHaveBeenCalledWith({ force: true });
  });
  it('offline: does not sign out', async () => {
    const { deps, signOut } = setup(async () => {
      throw new OfflineError();
    });
    expect(await deleteAccount(deps)).toBe('offline');
    expect(signOut).not.toHaveBeenCalled();
  });
  it('other api error: error, no sign out', async () => {
    const { deps, signOut } = setup(async () => {
      throw new ApiError('internal' as never, 500);
    });
    expect(await deleteAccount(deps)).toBe('error');
    expect(signOut).not.toHaveBeenCalled();
  });
  it('signOut throwing is an error, not done', async () => {
    const { deps } = setup(
      async () => {},
      async () => {
        throw new Error('boom');
      },
    );
    expect(await deleteAccount(deps)).toBe('error');
  });
});

describe('confirmWordMatches', () => {
  it('ignores case and surrounding spaces', () => {
    expect(confirmWordMatches('usuń', 'USUŃ')).toBe(true);
    expect(confirmWordMatches('  USUŃ ', 'USUŃ')).toBe(true);
  });
  it('rejects other text', () => {
    expect(confirmWordMatches('USUN', 'USUŃ')).toBe(false);
    expect(confirmWordMatches('', 'USUŃ')).toBe(false);
  });
});
