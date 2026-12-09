import type { TFunction } from 'i18next';
import { formatTimeAgo } from '../i18n/format';
import type { SyncStatus } from '../sync/status';

/** The one line of sync state and its icon; shared by the sync chip and the You list's account row. */
export function syncLabel(
  t: TFunction,
  status: SyncStatus,
  appTooOld: boolean,
  now: number,
): { label: string; icon: string } {
  if (appTooOld) return { label: t('sync.appTooOld'), icon: 'update' };
  switch (status.state) {
    case 'signed_out':
      return { label: t('sync.signedOut'), icon: 'account-alert-outline' };
    case 'offline':
      return { label: t('sync.offline'), icon: 'cloud-off-outline' };
    case 'unreachable':
      return { label: t('sync.unreachable'), icon: 'server-off' };
    case 'syncing':
      return { label: t('sync.syncing'), icon: 'cloud-sync-outline' };
    case 'error':
      return { label: t('sync.error'), icon: 'cloud-alert-outline' };
  }
  if (status.pending > 0)
    return { label: t('sync.pending', { count: status.pending }), icon: 'cloud-upload-outline' };
  if (status.lastSyncedAt !== null)
    return {
      label: t('sync.syncedAgo', { when: formatTimeAgo(status.lastSyncedAt, now) }),
      icon: 'cloud-check-outline',
    };
  return { label: t('sync.never'), icon: 'cloud-outline' };
}
