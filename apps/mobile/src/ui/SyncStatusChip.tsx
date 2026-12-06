import { useEffect, useState } from 'react';
import { Chip } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useSession } from '../auth/session';
import { formatTimeAgo } from '../i18n/format';
import { useSyncStatus } from '../sync/status';

/** One line of sync state; when the session expired, tapping it signs in again for the same account. */
export function SyncStatusChip() {
  const { t } = useTranslation();
  const { appTooOld, reSignIn } = useSession();
  const status = useSyncStatus();
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  // "5 min temu" ages while the screen stays open.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  let label: string;
  let icon = 'cloud-check-outline';
  let onPress: (() => void) | undefined;
  if (appTooOld) {
    label = t('sync.appTooOld');
    icon = 'update';
  } else if (status.state === 'signed_out') {
    label = t('sync.signedOut');
    icon = 'account-alert-outline';
    onPress = () => {
      if (busy) return;
      setBusy(true);
      void reSignIn().finally(() => setBusy(false));
    };
  } else if (status.state === 'offline') {
    label = t('sync.offline');
    icon = 'cloud-off-outline';
  } else if (status.state === 'unreachable') {
    label = t('sync.unreachable');
    icon = 'server-off';
  } else if (status.state === 'syncing') {
    label = t('sync.syncing');
    icon = 'cloud-sync-outline';
  } else if (status.state === 'error') {
    label = t('sync.error');
    icon = 'cloud-alert-outline';
  } else if (status.pending > 0) {
    label = t('sync.pending', { count: status.pending });
    icon = 'cloud-upload-outline';
  } else if (status.lastSyncedAt !== null) {
    label = t('sync.syncedAgo', { when: formatTimeAgo(status.lastSyncedAt, now) });
  } else {
    label = t('sync.never');
    icon = 'cloud-outline';
  }

  return (
    <Chip icon={icon} onPress={onPress} disabled={busy} accessibilityLabel={label}>
      {label}
    </Chip>
  );
}
