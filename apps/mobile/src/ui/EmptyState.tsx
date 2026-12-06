import { View } from 'react-native';
import { Button, Icon, Text } from 'react-native-paper';
import { useAppTheme } from '../theme/theme';

type Props = {
  icon: string;
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
};

/** Invites the first action; errors and empty lists share this layout. */
export function EmptyState({ icon, title, body, actionLabel, onAction }: Props) {
  const theme = useAppTheme();
  return (
    <View style={{ alignItems: 'center', gap: 12, padding: 32 }}>
      <Icon source={icon} size={40} color={theme.colors.primary} />
      <Text variant="titleLarge" style={{ textAlign: 'center' }}>
        {title}
      </Text>
      {body ? (
        <Text
          variant="bodyMedium"
          style={{ textAlign: 'center', color: theme.colors.onSurfaceVariant }}
        >
          {body}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button mode="contained" onPress={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </View>
  );
}
