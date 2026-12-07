import { isNull, sql } from 'drizzle-orm';
import type { Category, ErrorCode, ShareDto } from '@ow/shared';
import type { ApiClient } from '../../api/client';
import { ApiError, OfflineError } from '../../api/errors';
import { TABLES, type AppDb } from '../../db/schema';

/** What a new share offers preselected: only weight (photos and the rest are opt-in). */
export const DEFAULT_SHARE_CATEGORIES: Category[] = ['weight'];

export type ShareResult =
  { ok: true; share: ShareDto } | { ok: false; code: ErrorCode | 'offline' };

/** Turns a failed call into a result; anything unexpected is rethrown. */
export function toFailure(e: unknown): { ok: false; code: ErrorCode | 'offline' } {
  if (e instanceof ApiError) return { ok: false, code: e.code };
  if (e instanceof OfflineError) return { ok: false, code: 'offline' };
  throw e;
}

/** Looks the person up by email, then shares the chosen categories with them. */
export async function addShareFlow(
  api: Pick<ApiClient, 'lookupUser' | 'createShare'>,
  email: string,
  categories: Category[],
): Promise<ShareResult> {
  try {
    const user = await api.lookupUser(email.trim().toLowerCase());
    const share = await api.createShare({ recipientId: user.id, categories });
    return { ok: true, share };
  } catch (e) {
    return toFailure(e);
  }
}

/** Dev only: how many live rows the phone holds per owner. Counts only, no content. */
export function countLiveRowsByOwner(db: AppDb): { ownerId: string; rows: number }[] {
  const totals = new Map<string, number>();
  for (const table of Object.values(TABLES)) {
    const rows = db
      .select({ ownerId: table.ownerId, n: sql<number>`count(*)` })
      .from(table)
      .where(isNull(table.deletedAt))
      .groupBy(table.ownerId)
      .all();
    for (const r of rows) totals.set(r.ownerId, (totals.get(r.ownerId) ?? 0) + Number(r.n));
  }
  return [...totals.entries()]
    .map(([ownerId, rows]) => ({ ownerId, rows }))
    .sort((a, b) => a.ownerId.localeCompare(b.ownerId));
}
