import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn, onLocalWrite, softDeleteOwn, updateOwn } from '../src/db/repo';
import { startSyncTriggers } from '../src/sync/triggers';
import type { SyncEngine } from '../src/sync/engine';

const alice = newId();
const w = { ownerId: alice, measuredAt: 1, weightKg: 90, note: null };

function fakeEngine() {
  const syncNow = vi.fn(async () => ({ ok: true as const }));
  const engine: SyncEngine = {
    syncNow,
    onSynced: () => () => undefined,
    pause: async () => () => undefined,
    dispose: () => undefined,
  };
  return { engine, syncNow };
}

function sources() {
  let active: (() => void) | null = null;
  let net: ((c: boolean) => void) | null = null;
  const offApp = vi.fn();
  const offNet = vi.fn();
  return {
    subscribeAppState: (cb: () => void) => {
      active = cb;
      return offApp;
    },
    subscribeNetwork: (cb: (c: boolean) => void) => {
      net = cb;
      return offNet;
    },
    fireActive: () => active?.(),
    fireNet: (c: boolean) => net?.(c),
    offApp,
    offNet,
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('onLocalWrite emitter', () => {
  it('fires after insert, update and soft delete only', () => {
    const db = makeTestDb();
    const l = vi.fn();
    const off = onLocalWrite(l);
    const rec = insertOwn(db, 'weight_entries', w, 1);
    updateOwn(db, 'weight_entries', rec.id, { weightKg: 91 }, 2);
    softDeleteOwn(db, 'weight_entries', rec.id, 3);
    expect(l).toHaveBeenCalledTimes(3);
    expect(() => updateOwn(db, 'weight_entries', 'missing', {}, 4)).toThrow();
    expect(l).toHaveBeenCalledTimes(3);
    off();
    insertOwn(db, 'weight_entries', w, 5);
    expect(l).toHaveBeenCalledTimes(3);
  });
});

describe('startSyncTriggers', () => {
  it('syncs on start', () => {
    const { engine, syncNow } = fakeEngine();
    startSyncTriggers(engine);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it('debounce coalesces 5 writes within 2 s into 1 sync', async () => {
    const { engine, syncNow } = fakeEngine();
    const db = makeTestDb();
    const stop = startSyncTriggers(engine);
    syncNow.mockClear();
    for (let i = 0; i < 5; i++) {
      insertOwn(db, 'weight_entries', w, i);
      await vi.advanceTimersByTimeAsync(300);
    }
    expect(syncNow).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(syncNow).toHaveBeenCalledTimes(1);
    stop();
  });

  it('syncs when the app becomes active', () => {
    const { engine, syncNow } = fakeEngine();
    const s = sources();
    startSyncTriggers(engine, s);
    syncNow.mockClear();
    s.fireActive();
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it('syncs on disconnected to connected only', () => {
    const { engine, syncNow } = fakeEngine();
    const s = sources();
    startSyncTriggers(engine, s);
    syncNow.mockClear();
    s.fireNet(true);
    expect(syncNow).not.toHaveBeenCalled();
    s.fireNet(false);
    expect(syncNow).not.toHaveBeenCalled();
    s.fireNet(true);
    expect(syncNow).toHaveBeenCalledTimes(1);
    s.fireNet(true);
    expect(syncNow).toHaveBeenCalledTimes(1);
  });

  it('skips syncing while shouldSync is false', async () => {
    const { engine, syncNow } = fakeEngine();
    const s = sources();
    const db = makeTestDb();
    startSyncTriggers(engine, { ...s, shouldSync: () => false });
    s.fireActive();
    s.fireNet(false);
    s.fireNet(true);
    insertOwn(db, 'weight_entries', w, 1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(syncNow).not.toHaveBeenCalled();
  });

  it('stop unsubscribes and cancels a pending debounce', async () => {
    const { engine, syncNow } = fakeEngine();
    const s = sources();
    const db = makeTestDb();
    const stop = startSyncTriggers(engine, s);
    syncNow.mockClear();
    insertOwn(db, 'weight_entries', w, 1);
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(syncNow).not.toHaveBeenCalled();
    expect(s.offApp).toHaveBeenCalled();
    expect(s.offNet).toHaveBeenCalled();
    insertOwn(db, 'weight_entries', w, 2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(syncNow).not.toHaveBeenCalled();
  });
});
