import { useEffect, useState } from 'react';
import { secureStorage } from '../auth/secure-storage';
import type { KeyValueStorage } from '../auth/token-store';
import { syncStatusLoaded, useSyncStatus } from './status';

/**
 * How many rejected changes the owner had when they hid the banner. Per phone, like the rejected
 * rows themselves; the count stays visible under Ty → Konto after the banner is hidden.
 */
export const REJECTED_DISMISSED_KEY = 'ow.rejectedDismissed';

/** The banner shows while there are more rejected changes than when it was last hidden. */
export function rejectedNoticeVisible(rejected: number, dismissedAt: number): boolean {
  return rejected > dismissedAt;
}

/**
 * The stored mark after the count changes: it follows the count down (edited entries re-queue and
 * leave the rejected set), so the next new rejection shows the banner again.
 */
export function nextDismissedAt(rejected: number, dismissedAt: number): number {
  return Math.min(Math.max(rejected, 0), dismissedAt);
}

export async function loadDismissedAt(storage: KeyValueStorage): Promise<number> {
  try {
    const n = Number(await storage.getItem(REJECTED_DISMISSED_KEY));
    return Number.isInteger(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function saveDismissedAt(storage: KeyValueStorage, n: number): Promise<void> {
  return n > 0
    ? storage.setItem(REJECTED_DISMISSED_KEY, String(n))
    : storage.deleteItem(REJECTED_DISMISSED_KEY);
}

let current = 0;
let loaded = false;
let loading: Promise<void> | null = null;
const listeners = new Set<(n: number) => void>();

function publish(n: number): void {
  current = n;
  for (const l of [...listeners]) l(n);
}

function store(n: number): void {
  if (n === current) return;
  publish(n);
  // A failed write keeps the in-memory mark for this run; the next start reads the stored one.
  saveDismissedAt(secureStorage, n).catch(() => undefined);
}

/**
 * Whether to show the rejected-changes banner, the current count, and how to hide it. Shared by
 * every screen that shows the banner, so hiding it on one hides it on all. Hidden until the mark
 * loads, so a dismissed banner never flashes on start; the mark only follows the count down once
 * the engine has published a real one (the blank status before it reads 0).
 */
export function useRejectedNotice(): { visible: boolean; count: number; dismiss: () => void } {
  const status = useSyncStatus();
  const rejected = status.rejected;
  const known = syncStatusLoaded(status);
  const [mark, setMark] = useState(current);
  const [ready, setReady] = useState(loaded);
  useEffect(() => {
    const onChange = (n: number) => {
      setMark(n);
      setReady(true);
    };
    listeners.add(onChange);
    if (loaded) onChange(current);
    loading ??= loadDismissedAt(secureStorage).then((n) => {
      loaded = true;
      publish(n);
    });
    return () => {
      listeners.delete(onChange);
    };
  }, []);
  useEffect(() => {
    if (ready && known) store(nextDismissedAt(rejected, mark));
  }, [ready, known, rejected, mark]);
  return {
    visible: ready && known && rejectedNoticeVisible(rejected, mark),
    count: rejected,
    dismiss: () => store(rejected),
  };
}
