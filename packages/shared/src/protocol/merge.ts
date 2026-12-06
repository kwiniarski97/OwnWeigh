import { CATEGORY_OF } from '../constants';
import type { EntityName } from '../constants';
import { isTombstone } from '../schemas/sync-record';
import type { SyncRecord } from '../schemas/sync-record';
import type { VisibilityEntry } from './api';

/** Server side. Deletes win; otherwise last-write-wins, ties go to the incoming write. */
export function shouldServerAccept(
  stored: { updatedAt: number; deleted: boolean } | null,
  incoming: SyncRecord,
): boolean {
  if (stored === null) return true;
  if (stored.deleted) return false;
  if (isTombstone(incoming)) return true;
  return incoming.updatedAt >= stored.updatedAt;
}

/** Phone side, applying a pulled record onto the local row. */
export function resolveIncoming(
  local: { updatedAt: number; dirty: boolean; deleted: boolean } | null,
  incoming: SyncRecord,
): 'apply' | 'delete' | 'skip' {
  if (isTombstone(incoming)) return 'delete';
  if (local === null) return 'apply';
  if (local.deleted) return 'skip';
  if (local.dirty && local.updatedAt >= incoming.updatedAt) return 'skip';
  return 'apply';
}

export function isVisibleTo(
  record: { ownerId: string; entity: EntityName },
  me: string,
  visibility: VisibilityEntry[],
): boolean {
  if (record.ownerId === me) return true;
  const category = CATEGORY_OF[record.entity];
  if (category === null) return false;
  return visibility.some((v) => v.ownerId === record.ownerId && v.categories.includes(category));
}
