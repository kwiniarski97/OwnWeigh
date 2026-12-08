import { useSyncExternalStore } from 'react';
import type { VisibilityEntry } from '@ow/shared';

export type SyncState = 'idle' | 'syncing' | 'offline' | 'unreachable' | 'signed_out' | 'error';

export type SyncStatus = {
  state: SyncState;
  lastSyncedAt: number | null;
  pending: number;
  rejected: number;
  visibility: VisibilityEntry[];
};

const INITIAL: SyncStatus = {
  state: 'idle',
  lastSyncedAt: null,
  pending: 0,
  rejected: 0,
  visibility: [],
};

let current: SyncStatus = INITIAL;
const listeners = new Set<() => void>();

/** False until the engine has published real counts for the signed-in account (and after sign-out). */
export function syncStatusLoaded(status: SyncStatus): boolean {
  return status !== INITIAL;
}

export function getSyncStatus(): SyncStatus {
  return current;
}

export function setSyncStatus(patch: Partial<SyncStatus>): void {
  current = { ...current, ...patch };
  for (const l of [...listeners]) l();
}

/** Back to the blank state; used on sign-out so one account's status never shows for the next. */
export function resetSyncStatus(): void {
  current = INITIAL;
  for (const l of [...listeners]) l();
}

export function subscribeSyncStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribeSyncStatus, getSyncStatus, getSyncStatus);
}

export function useVisibility(): VisibilityEntry[] {
  return useSyncStatus().visibility;
}
