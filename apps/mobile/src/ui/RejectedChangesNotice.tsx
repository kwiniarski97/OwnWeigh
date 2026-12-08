import { View, type StyleProp, type ViewStyle } from 'react-native';
import { IconButton, Icon, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useRejectedNotice } from '../sync/rejected-notice';
import { useAppTheme } from '../theme/theme';

/**
 * Changes the server refused stay only on this phone. The engine never re-sends them (they are not
 * dirty) and has no list or discard, so this only states the fact; editing an entry re-queues it.
 * The owner can hide it (a rejected deletion would otherwise keep it up forever); it comes back
 * when a new change is rejected, and the count stays under Ty → Konto. Renders nothing when hidden.
 */
export function RejectedChangesNotice({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { visible, count, dismiss } = useRejectedNotice();
  if (!visible) return null;
  const color = theme.colors.onErrorContainer;
  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'flex-start',
          gap: 4,
          paddingVertical: 8,
          paddingLeft: 16,
          paddingRight: 4,
          borderRadius: 28,
          backgroundColor: theme.colors.errorContainer,
        },
        style,
      ]}
    >
      <View
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${t('sync.rejected', { count })}. ${t('sync.rejectedBody')}`}
        style={{ flex: 1, flexDirection: 'row', gap: 16, paddingVertical: 8 }}
      >
        <Icon source="cloud-alert-outline" size={24} color={color} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text variant="titleMedium" style={{ color }}>
            {t('sync.rejected', { count })}
          </Text>
          <Text variant="bodyMedium" style={{ color }}>
            {t('sync.rejectedBody')}
          </Text>
        </View>
      </View>
      <IconButton
        icon="close"
        iconColor={color}
        size={20}
        onPress={dismiss}
        accessibilityLabel={t('sync.rejectedHide')}
        accessibilityHint={t('sync.rejectedHideHint')}
        style={{ margin: 0 }}
      />
    </View>
  );
}
