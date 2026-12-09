import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import type { ShareDto, Schedule } from '@ow/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { reminderRules, type AppDb } from '../../db/schema';
import { useSession } from '../../auth/session';
import { useSyncStatus } from '../../sync/status';

export type ReminderRuleSummary = { kind: string; schedule: Schedule };

/** Live list of my enabled reminder rules (weigh-in and measurement). */
export function useEnabledReminderRules(db: AppDb, me: string): ReminderRuleSummary[] {
  const result = useLiveQuery(
    db
      .select()
      .from(reminderRules)
      .where(
        and(
          eq(reminderRules.ownerId, me),
          eq(reminderRules.enabled, true),
          isNull(reminderRules.deletedAt),
        ),
      ),
    [me],
  );
  return result.data.map((r) => ({ kind: r.kind, schedule: r.schedule }));
}

/** A focus within this long after a successful read does not ask the server again. */
const SHARE_COUNT_MAX_AGE_MS = 30_000;
let shareCountFetchedAt = 0;

/** The sharing screen calls this after a change, so the next focus of the list reads the new count. */
export function invalidateShareCount() {
  shareCountFetchedAt = 0;
}

/**
 * How many people I share with, read from the server when the list gets focus again (so it follows
 * changes made on the sharing screen). Null until known. Nothing is fetched while there is no
 * engine, the app is too old, or the sync is offline or signed out, nor within 30 s of the last read.
 */
export function useOutgoingShareCount(): number | null {
  const { api, engine, appTooOld } = useSession();
  const status = useSyncStatus();
  const [count, setCount] = useState<number | null>(null);
  const known = count !== null;
  const unavailable =
    !api || !engine || appTooOld || status.state === 'offline' || status.state === 'signed_out';
  useFocusEffect(
    useCallback(() => {
      if (!api || unavailable) return;
      if (known && Date.now() - shareCountFetchedAt < SHARE_COUNT_MAX_AGE_MS) return;
      let live = true;
      api
        .listShares()
        .then((r: { outgoing: ShareDto[] }) => {
          shareCountFetchedAt = Date.now();
          if (live) setCount(r.outgoing.length);
        })
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, [api, unavailable, known]),
  );
  return count;
}
