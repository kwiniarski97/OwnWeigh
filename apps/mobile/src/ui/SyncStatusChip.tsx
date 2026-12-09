import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Chip, HelperText, Icon, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/theme';
import { useSession } from '../auth/session';
import { useSyncStatus } from '../sync/status';
import { syncLabel } from './sync-label';

/** One line of sync state; when the session expired, tapping it signs in again for the same account. */
export function SyncStatusChip() {
  const { t } = useTranslation();
  const theme = useAppTheme();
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

  const { label, icon } = syncLabel(t, status, appTooOld, now);
  let onPress: (() => void) | undefined;
  if (!appTooOld && status.state === 'signed_out') {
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
  }

  return (
    <View testID="sync-status">
      {onPress ? (
        <Chip icon={icon} onPress={onPress} disabled={busy} accessibilityLabel={label}>
          {label}
        </Chip>
      ) : (
        <View
          accessible
          accessibilityLabel={label}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 }}
        >
          <Icon
            source={icon}
            size={16}
            color={status.state === 'error' ? theme.colors.error : theme.colors.onSurfaceVariant}
          />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, flexShrink: 1 }}>
            {label}
          </Text>
        </View>
      )}
      {problem !== null ? <HelperText type="error">{problem}</HelperText> : null}
    </View>
  );
}
