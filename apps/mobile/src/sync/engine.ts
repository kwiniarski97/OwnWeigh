import { PUSH_MAX_RECORDS } from '@ow/shared';
import type { PullResponse, SyncRecord, VisibilityEntry } from '@ow/shared';
import { ApiError, OfflineError, SignedOutError } from '../api/errors';
import type { ApiClient } from '../api/client';
import {
  applyIncoming,
  getKv,
  listDirty,
  markAllOwnDirty,
  markPushed,
  pendingCount,
  purgeInvisible,
  rejectedCount,
  setKv,
} from '../db/repo';
import type { AppDb } from '../db/schema';
import { setSyncStatus } from './status';
import type { SyncState } from './status';

/** Every failure reason is also a SyncState, so the status can show it as is. */
type FailureReason = Extract<SyncState, 'offline' | 'signed_out' | 'unreachable' | 'error'>;

export type SyncOutcome = { ok: true } | { ok: false; reason: FailureReason };

export type SyncEngine = {
  syncNow(): Promise<SyncOutcome>;
  onSynced(listener: () => void): () => void;
  /**
   * Holds syncing: drops a queued follow-up, waits for the run in flight, and refuses new runs (signed_out)
   * until the returned resume function is called. Used before deleting the account on the server.
   */
  pause(): Promise<() => void>;
  /** Stops the engine: no more runs, no status writes, no listener calls (sign-out). */
  dispose(): void;
};

export type SyncEngineDeps = {
  db: AppDb;
  api: ApiClient;
  me: string;
  now: () => number;
  /** Production: expo-network's getNetworkStateAsync (wired in the app shell). */
  isOnline?: () => Promise<boolean>;
  /** The photo step (upload, download, sweep), run after pull; its errors end the run like push/pull errors. */
  photos?: { run(): Promise<void> };
};

const MAX_PAGES = 1000;

class Disposed extends Error {}

function loadVisibility(db: AppDb): VisibilityEntry[] {
  const raw = getKv(db, 'visibility');
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as VisibilityEntry[]) : [];
  } catch {
    return [];
  }
}

const isTooLarge = (e: unknown): boolean =>
  e instanceof ApiError && (e.status === 413 || e.code === 'PAYLOAD_TOO_LARGE');

export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const { db, api, me, now, isOnline, photos } = deps;
  const syncedListeners = new Set<() => void>();
  let stopped = false;
  const setStatus = (patch: Parameters<typeof setSyncStatus>[0]): void => {
    if (!stopped) setSyncStatus(patch);
  };
  const live = (): void => {
    if (stopped) throw new Disposed();
  };

  const lastSynced = (): number | null => {
    const raw = getKv(db, 'lastSyncedAt');
    return raw === null ? null : Number(raw);
  };

  const refresh = (state?: SyncState): void =>
    setStatus({
      ...(state === undefined ? {} : { state }),
      pending: pendingCount(db, me),
      rejected: rejectedCount(db),
      lastSyncedAt: lastSynced(),
    });

  setSyncStatus({
    state: 'idle',
    visibility: loadVisibility(db),
    pending: pendingCount(db, me),
    rejected: rejectedCount(db),
    lastSyncedAt: lastSynced(),
  });

  async function pushBatch(batch: SyncRecord[]): Promise<void> {
    let response;
    try {
      response = await api.push({ records: batch });
    } catch (e) {
      if (!isTooLarge(e)) throw e;
      if (batch.length === 1) {
        // This record can never be sent; keep it locally with the error instead of retrying forever.
        markPushed(db, [{ id: batch[0].id, status: 'rejected', code: 'PAYLOAD_TOO_LARGE' }], batch);
        return;
      }
      const mid = Math.ceil(batch.length / 2);
      await pushBatch(batch.slice(0, mid));
      await pushBatch(batch.slice(mid));
      return;
    }
    markPushed(db, response.results, batch);
  }

  async function pushAll(): Promise<void> {
    const dirty = listDirty(db);
    for (let i = 0; i < dirty.length; i += PUSH_MAX_RECORDS) {
      live();
      await pushBatch(dirty.slice(i, i + PUSH_MAX_RECORDS));
    }
  }

  /** Returns true when the server turned out to be a different instance (own rows were re-queued). */
  async function pullAll(): Promise<boolean> {
    let since = getKv(db, 'cursor') ?? '0';
    let requeued = false;
    let last: PullResponse | null = null;
    let finished = false;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await api.pull({ since });
      live();
      const stored = getKv(db, 'instanceId');
      if (stored === null) {
        setKv(db, 'instanceId', res.instanceId);
      } else if (stored !== res.instanceId) {
        // At most one restart per run; a second change means the server is unstable.
        if (requeued) throw new Error('instance id changed twice');
        // Restored from a backup: our cursor is meaningless there. Start over and send everything of ours.
        db.transaction((tx) => {
          setKv(tx, 'cursor', '0');
          setKv(tx, 'instanceId', res.instanceId);
          markAllOwnDirty(tx, me);
        });
        since = '0';
        requeued = true;
        continue;
      }
      applyIncoming(db, res.records);
      if (res.records.length > 0) {
        setKv(db, 'cursor', res.cursor);
        since = res.cursor;
      }
      last = res;
      if (!res.hasMore) {
        finished = true;
        break;
      }
    }
    if (last !== null && finished) {
      purgeInvisible(db, me, last.visibility);
      setKv(db, 'visibility', JSON.stringify(last.visibility));
      setStatus({ visibility: last.visibility });
    }
    return requeued;
  }

  async function mapError(e: unknown): Promise<SyncOutcome & { ok: false }> {
    if (e instanceof SignedOutError) return { ok: false, reason: 'signed_out' };
    if (e instanceof OfflineError) {
      let online = false;
      if (isOnline) {
        try {
          online = await isOnline();
        } catch {
          online = false;
        }
      }
      return { ok: false, reason: online ? 'unreachable' : 'offline' };
    }
    if (e instanceof ApiError && (e.status === 502 || e.status === 503 || e.status === 504))
      return { ok: false, reason: 'unreachable' };
    return { ok: false, reason: 'error' };
  }

  async function run(): Promise<SyncOutcome> {
    try {
      setStatus({ state: 'syncing' });
      try {
        await pushAll();
        if (await pullAll()) await pushAll();
        live();
        if (photos) {
          await photos.run();
          live();
        }
        setKv(db, 'lastSyncedAt', String(now()));
      } catch (e) {
        if (e instanceof Disposed || stopped) return { ok: false, reason: 'signed_out' };
        const outcome = await mapError(e);
        if (stopped) return outcome;
        refresh(outcome.reason);
        return outcome;
      }
      refresh('idle');
      for (const l of [...syncedListeners]) {
        if (stopped) break;
        try {
          l();
        } catch {
          // a faulty listener must not break syncing
        }
      }
      return { ok: true };
    } catch {
      try {
        setStatus({ state: 'error' });
      } catch {
        // nothing more we can do
      }
      return { ok: false, reason: 'error' };
    }
  }

  let inflight: Promise<SyncOutcome> | null = null;
  let followUp = false;
  let pauses = 0;

  function start(): Promise<SyncOutcome> {
    const p = run().finally(() => {
      inflight = null;
      if (followUp && !stopped) {
        followUp = false;
        void start();
      }
    });
    inflight = p;
    return p;
  }

  return {
    syncNow() {
      if (stopped || pauses > 0) return Promise.resolve({ ok: false, reason: 'signed_out' });
      if (inflight !== null) {
        followUp = true;
        return inflight;
      }
      return start();
    },
    async pause() {
      pauses++;
      followUp = false;
      const running = inflight;
      if (running !== null) await running.catch(() => undefined);
      let resumed = false;
      return () => {
        if (resumed) return;
        resumed = true;
        pauses--;
      };
    },
    dispose() {
      stopped = true;
      followUp = false;
      syncedListeners.clear();
    },
    onSynced(listener) {
      syncedListeners.add(listener);
      return () => {
        syncedListeners.delete(listener);
      };
    },
  };
}
