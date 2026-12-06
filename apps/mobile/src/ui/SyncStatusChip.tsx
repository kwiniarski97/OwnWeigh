import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Chip, HelperText } from 'react-native-paper';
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
  const [problem, setProblem] = useState<string | null>(null);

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
      setProblem(null);
      void reSignIn()
        .then((r) => {
          if (r.ok || r.error === 'cancelled') return;
          setProblem(
            r.error === 'different_account' ? t('auth.differentAccount') : t('auth.reSignInFailed'),
          );
        })
        .finally(() => setBusy(false));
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
    <View>
      <Chip icon={icon} onPress={onPress} disabled={busy} accessibilityLabel={label}>
        {label}
      </Chip>
      {status.rejected > 0 ? (
        <HelperText type="info">{t('sync.rejected', { count: status.rejected })}</HelperText>
      ) : null}
      <HelperText type="error" visible={problem !== null}>
        {problem ?? ''}
      </HelperText>
    </View>
  );
}
