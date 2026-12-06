import { Pressable, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { useAppTheme } from '../theme/theme';

export type ButtonGroupItem = { key: string; label: string; icon: string; onPress: () => void };

/** Connected quick-action buttons: fully rounded outer corners, small radii between neighbours. */
type Props = { items: ButtonGroupItem[]; label: string; selectedKey?: string };

export function ButtonGroup({ items, label, selectedKey }: Props) {
  const theme = useAppTheme();
  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel={label}
      style={{ flexDirection: 'row', gap: 2 }}
    >
      {items.map((item, i) => {
        const first = i === 0;
        const last = i === items.length - 1;
        const selected = item.key === selectedKey;
        const fg = selected ? theme.colors.onPrimary : theme.colors.onSecondaryContainer;
        return (
          <Pressable
            key={item.key}
            onPress={item.onPress}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={selectedKey === undefined ? undefined : { selected }}
            android_ripple={{ color: theme.colors.onSecondaryContainer + '22' }}
            style={{
              flex: 1,
              minHeight: 64,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
              paddingHorizontal: 4,
              backgroundColor: selected ? theme.colors.primary : theme.colors.secondaryContainer,
              borderTopLeftRadius: first ? 32 : 8,
              borderBottomLeftRadius: first ? 32 : 8,
              borderTopRightRadius: last ? 32 : 8,
              borderBottomRightRadius: last ? 32 : 8,
              overflow: 'hidden',
            }}
          >
            <Icon source={item.icon} size={22} color={fg} />
            <Text variant="labelMedium" numberOfLines={1} style={{ color: fg }}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
