import { describe, expect, it, vi } from 'vitest';
import { newId } from '@wr/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn, markPushed, pendingCount } from '../src/db/repo';
import { performSignOut, registerSignOutHook, type SignOutDeps } from '../src/auth/sign-out';
import { runColdStartChecks } from '../src/auth/cold-start';

const alice = newId();

function makeDeps(db = makeTestDb()) {
  const calls: string[] = [];
  const deps: SignOutDeps = {
    pendingCount: () => pendingCount(db),
    stopTriggers: () => void calls.push('stop'),
    disposeEngine: () => void calls.push('dispose'),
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

  it('with force the delete fn and token clear run in order', async () => {
    const { db, calls, deps } = makeDeps();
    insertOwn(db, 'weight_entries', { ownerId: alice, measuredAt: 1, weightKg: 90, note: null }, 1);
    const hook = vi.fn(() => void calls.push('hook'));
    const off = registerSignOutHook(hook);
    expect(await performSignOut(deps, { force: true })).toBe('done');
    off();
    expect(calls).toEqual(['stop', 'dispose', 'reset', 'deleteDb', 'tokens', 'account', 'hook']);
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

  it('keeps going when a step fails, then reports the failure', async () => {
    const { deps, calls } = makeDeps();
    deps.clearTokens = async () => {
      throw new Error('boom');
    };
    await expect(performSignOut(deps, { force: true })).rejects.toThrow('boom');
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
    for (const err of [new Error('offline'), new Error('signed out')]) {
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
