import { Modal, View } from 'react-native';
import { ProgressBar, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/theme';
import { useLock } from './LockProvider';

/**
 * Covers the app while photos are encrypted or decrypted (lock turned on or off, or a resume after a crash).
 * Mounted after LockGate, so it also sits above the lock screen when the app locks mid-way; the gate shows
 * once it ends. There is nothing to press: the conversion cannot be paused, and back does nothing.
 */
export function MigrationProgress() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { progress } = useLock();
  if (!progress) return null;
  const { kind, done, total } = progress;
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={() => undefined}>
      <View
        testID="migration-progress"
        accessibilityLiveRegion="polite"
        style={{
          flex: 1,
          backgroundColor: theme.colors.background,
          justifyContent: 'center',
          padding: 32,
          gap: 16,
        }}
      >
        <Text variant="headlineSmall">
          {t(
            kind === 'encrypt' ? 'photos.migration.encryptTitle' : 'photos.migration.decryptTitle',
          )}
        </Text>
        <ProgressBar testID="migration-bar" progress={total > 0 ? done / total : 0} />
        <Text variant="bodyMedium">{t('photos.migration.count', { done, total })}</Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('photos.migration.hint')}
        </Text>
      </View>
    </Modal>
  );
}
