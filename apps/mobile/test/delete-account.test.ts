import { describe, expect, it, vi } from 'vitest';
import { ApiError, OfflineError } from '../src/api/errors';
import { confirmWordMatches, deleteAccount } from '../src/features/you/delete-account';

function setup(deleteMe: () => Promise<void>, signOutImpl?: () => Promise<'done' | 'has_pending'>) {
  const signOut = vi.fn(signOutImpl ?? (async () => 'done' as const));
  const resume = vi.fn();
  const pauseSync = vi.fn(async () => resume);
  return { signOut, resume, pauseSync, deps: { api: { deleteMe }, signOut, pauseSync } };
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

describe('deleteAccount and sync', () => {
  it('pauses sync (and waits for it) before deleteMe starts; no resume on success', async () => {
    const order: string[] = [];
    const { deps, resume } = setup(async () => {
      order.push('deleteMe');
    });
    deps.pauseSync.mockImplementation(async () => {
      order.push('pause-start');
      await Promise.resolve();
      order.push('pause-done');
      return resume;
    });
    expect(await deleteAccount(deps)).toBe('done');
    expect(order).toEqual(['pause-start', 'pause-done', 'deleteMe']);
    expect(resume).not.toHaveBeenCalled();
  });
  it('no sync request starts after deleteMe begins (fake engine)', async () => {
    let paused = false;
    const requests: string[] = [];
    const engine = {
      syncNow: async () => {
        if (!paused) requests.push('sync');
      },
      pause: async () => {
        paused = true;
        return () => {
          paused = false;
        };
      },
    };
    const { signOut } = setup(async () => {});
    const result = await deleteAccount({
      api: {
        deleteMe: async () => {
          requests.push('deleteMe');
          await engine.syncNow(); // a trigger firing mid-delete is swallowed
        },
      },
      signOut,
      pauseSync: () => engine.pause(),
    });
    expect(result).toBe('done');
    expect(requests).toEqual(['deleteMe']);
  });
  it.each([
    ['offline', new OfflineError()],
    ['error', new ApiError('internal' as never, 500)],
  ] as const)('%s: resumes sync', async (expected, err) => {
    const { deps, resume, signOut } = setup(async () => {
      throw err;
    });
    expect(await deleteAccount(deps)).toBe(expected);
    expect(resume).toHaveBeenCalledTimes(1);
    expect(signOut).not.toHaveBeenCalled();
  });
  it('a failing pause is an error and does not call deleteMe', async () => {
    const deleteMe = vi.fn(async () => {});
    const { deps } = setup(deleteMe);
    deps.pauseSync.mockRejectedValue(new Error('x'));
    expect(await deleteAccount(deps)).toBe('error');
    expect(deleteMe).not.toHaveBeenCalled();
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
