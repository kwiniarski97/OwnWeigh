import { describe, expect, it, vi } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn, markPushed, pendingCount, rejectedCount } from '../src/db/repo';
import { performSignOut, registerSignOutHook, type SignOutDeps } from '../src/auth/sign-out';
import { runColdStartChecks, settleWithin } from '../src/auth/cold-start';
import { completeReSignIn } from '../src/auth/re-sign-in';
import { OfflineError, SignedOutError } from '../src/api/errors';
import { signOutCounts } from '../src/auth/account-data-link';

const alice = newId();

function makeDeps(db = makeTestDb()) {
  const calls: string[] = [];
  const deps: SignOutDeps = {
    pendingCount: () => pendingCount(db, alice),
    rejectedCount: () => rejectedCount(db),
    stopTriggers: () => void calls.push('stop'),
    disposeEngine: () => void calls.push('dispose'),
    releasePhotos: () => void calls.push('photos'),
    purgeTraces: async () => void calls.push('purge'),
    resetStatus: () => void calls.push('reset'),
    deleteDb: () => void calls.push('deleteDb'),
    clearTokens: async () => void calls.push('tokens'),
    clearAccount: async () => void calls.push('account'),
  };
  return { db, calls, deps };
}

describe('signOut', () => {
  it('signOut refuses silently losing dirty rows', async () => {
    const { db, calls, deps } = makeDeps();
    insertOwn(db, 'weight_entries', { ownerId: alice, measuredAt: 1, weightKg: 90, note: null }, 1);
    expect(await performSignOut(deps, { force: false })).toBe('has_pending');
    expect(calls).toEqual([]);
  });

  it('signOut refuses while a photo file still waits to upload', async () => {
    const { db, calls, deps } = makeDeps();
    const rec = insertOwn(
      db,
      'photos',
      { ownerId: alice, takenAt: 1, pose: null, sessionId: null, width: 10, height: 10 },
      1,
    );
    markPushed(db, [{ id: rec.id, status: 'accepted', rev: 1 }], [rec]);
    expect(await performSignOut(deps, { force: false })).toBe('has_pending');
    expect(calls).toEqual([]);
  });

  it('with force the delete fn and token clear run in order', async () => {
    const { db, calls, deps } = makeDeps();
    insertOwn(db, 'weight_entries', { ownerId: alice, measuredAt: 1, weightKg: 90, note: null }, 1);
    const hook = vi.fn(() => void calls.push('hook'));
    const off = registerSignOutHook(hook);
    expect(await performSignOut(deps, { force: true })).toBe('done');
    off();
    expect(calls).toEqual([
      'stop',
      'dispose',
      'photos',
      'purge',
      'reset',
      'deleteDb',
      'tokens',
      'account',
      'hook',
    ]);
  });

  it('non-forced sign-out with closed data returns has_pending', async () => {
    const { calls, deps } = makeDeps();
    expect(await performSignOut({ ...deps, ...signOutCounts(null, alice) }, { force: false })).toBe(
      'has_pending',
    );
    expect(calls).toEqual([]);
  });

  it('forced sign-out with closed data deletes the db', async () => {
    const { calls, deps } = makeDeps();
    expect(await performSignOut({ ...deps, ...signOutCounts(null, alice) }, { force: true })).toBe(
      'done',
    );
    expect(calls).toContain('deleteDb');
  });

  it('sign-out counts read the open database', async () => {
    const { db, deps } = makeDeps();
    expect(await performSignOut({ ...deps, ...signOutCounts(db, alice) }, { force: false })).toBe(
      'done',
    );
  });

  it('signs out without force when nothing is pending', async () => {
    const { deps, calls } = makeDeps();
    expect(await performSignOut(deps, { force: false })).toBe('done');
    expect(calls).toContain('deleteDb');
  });

  it('a clean row (pushed) does not block', async () => {
    const { db, deps } = makeDeps();
    const rec = insertOwn(
      db,
      'weight_entries',
      { ownerId: alice, measuredAt: 1, weightKg: 90, note: null },
      1,
    );
    markPushed(db, [{ id: rec.id, status: 'accepted' } as never], [rec]);
    expect(await performSignOut(deps, { force: false })).toBe('done');
  });

  it('a rejected-only row (never reached the server) blocks without force', async () => {
    const { db, calls, deps } = makeDeps();
    const rec = insertOwn(
      db,
      'weight_entries',
      { ownerId: alice, measuredAt: 1, weightKg: 90, note: null },
      1,
    );
    markPushed(db, [{ id: rec.id, status: 'rejected', code: 'VALIDATION_FAILED' } as never], [rec]);
    expect(pendingCount(db, alice)).toBe(0);
    expect(await performSignOut(deps, { force: false })).toBe('has_pending');
    expect(calls).toEqual([]);
    expect(await performSignOut(deps, { force: true })).toBe('done');
  });

  it('keeps going when a step fails, then reports the failure', async () => {
    const { deps, calls } = makeDeps();
    deps.clearTokens = async () => {
      throw new Error('boom');
    };
    await expect(performSignOut(deps, { force: true })).rejects.toThrow('boom');
    expect(calls).toContain('account');
  });

  it('a throw partway through teardown still releases the session', async () => {
    const { deps, calls } = makeDeps();
    const release = vi.fn(() => void calls.push('release'));
    deps.release = release;
    deps.clearTokens = async () => {
      throw new Error('boom');
    };
    await expect(performSignOut(deps, { force: false })).rejects.toThrow('boom');
    expect(release).toHaveBeenCalledTimes(1);
    expect(calls).toContain('deleteDb');
  });

  it('has_pending leaves the session untouched (no release)', async () => {
    const { db, deps } = makeDeps();
    const release = vi.fn();
    deps.release = release;
    insertOwn(db, 'weight_entries', { ownerId: alice, measuredAt: 1, weightKg: 90, note: null }, 1);
    expect(await performSignOut(deps, { force: false })).toBe('has_pending');
    expect(release).not.toHaveBeenCalled();
  });

  it('a failing purge runs before deleteDb, does not stop the rest, and is reported', async () => {
    const { deps, calls } = makeDeps();
    deps.purgeTraces = async () => {
      calls.push('purge');
      throw new Error('purge failed');
    };
    await expect(performSignOut(deps, { force: true })).rejects.toThrow('purge failed');
    expect(calls.indexOf('purge')).toBeLessThan(calls.indexOf('deleteDb'));
    expect(calls).toContain('account');
  });

  it('a failing hook does not break sign-out', async () => {
    const { deps } = makeDeps();
    const off = registerSignOutHook(() => {
      throw new Error('x');
    });
    expect(await performSignOut(deps, { force: true })).toBe('done');
    off();
  });
});

describe('cold start checks', () => {
  const account = { serverUrl: 'https://s.example', userId: 'u1' };
  function setup(over: Partial<Parameters<typeof runColdStartChecks>[0]> = {}) {
    const events: string[] = [];
    const deps = {
      account,
      fetchConfig: async () => ({ ok: true as const }),
      getMe: async () => ({ id: 'u1' }),
      onAppTooOld: () => void events.push('tooOld'),
      onIdentityChanged: async () => void events.push('wipe'),
      ...over,
    };
    return { events, deps };
  }

  it('flags an app that is too old', async () => {
    const { events, deps } = setup({
      fetchConfig: async () => ({ ok: false, error: 'app_too_old' }),
    });
    await runColdStartChecks(deps);
    expect(events).toEqual(['tooOld']);
  });

  it('wipes when the server identity changed', async () => {
    const { events, deps } = setup({ getMe: async () => ({ id: 'someone-else' }) });
    await runColdStartChecks(deps);
    expect(events).toEqual(['wipe']);
  });

  it('does nothing when offline, unreachable or signed out', async () => {
    for (const err of [new OfflineError(), new SignedOutError()]) {
      const { events, deps } = setup({
        getMe: async () => {
          throw err;
        },
        fetchConfig: async () => ({ ok: false, error: 'unreachable' }),
      });
      await runColdStartChecks(deps);
      expect(events).toEqual([]);
    }
  });

  it('never rejects, even when the wipe fails', async () => {
    const { deps } = setup({
      getMe: async () => ({ id: 'x' }),
      onIdentityChanged: async () => {
        throw new Error('nope');
      },
    });
    await expect(runColdStartChecks(deps)).resolves.toBeUndefined();
  });
});

describe('settleWithin', () => {
  it('resolves when the promise settles, or after the timeout', async () => {
    vi.useFakeTimers();
    try {
      let done = false;
      void settleWithin(new Promise<void>(() => undefined), 10_000).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(9_999);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(done).toBe(true);
      await expect(settleWithin(Promise.reject(new Error('x')), 10_000)).resolves.toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('completeReSignIn', () => {
  const tokens = { accessToken: 'a', refreshToken: 'r', expiresAt: 1 };
  it('same user: stores the new tokens, then syncs', async () => {
    const calls: string[] = [];
    const res = await completeReSignIn({
      accountUserId: 'u1',
      meId: 'u1',
      tokens,
      storeTokens: async () => void calls.push('store'),
      syncNow: async () => void calls.push('sync'),
    });
    expect(res).toEqual({ ok: true });
    expect(calls).toEqual(['store', 'sync']);
  });

  it('different user: nothing is stored, synced or switched', async () => {
    const storeTokens = vi.fn();
    const syncNow = vi.fn();
    const res = await completeReSignIn({
      accountUserId: 'u1',
      meId: 'u2',
      tokens,
      storeTokens,
      syncNow,
    });
    expect(res).toEqual({ ok: false, error: 'different_account' });
    expect(storeTokens).not.toHaveBeenCalled();
    expect(syncNow).not.toHaveBeenCalled();
  });
});
