import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Icon, Text } from 'react-native-paper';
import { useMotion } from '../theme/motion';
import { useAppTheme } from '../theme/theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const PRESSED_SCALE = 0.96;

type ItemProps = { item: ButtonGroupItem; index: number; count: number; selectedKey?: string };

/** One button; scales to 0.96 on press with a snappy spring, and stays put when motion is reduced. */
function GroupButton({ item, index, count, selectedKey }: ItemProps) {
  const theme = useAppTheme();
  const { reduced, spring } = useMotion();
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const press = (down: boolean) => {
    if (reduced) return;
    scale.value = withSpring(down ? PRESSED_SCALE : 1, spring('snappy'));
  };
  const first = index === 0;
  const last = index === count - 1;
  const selected = item.key === selectedKey;
  const fg = selected ? theme.colors.onPrimary : theme.colors.onSecondaryContainer;
  return (
    <AnimatedPressable
      onPress={item.onPress}
      onPressIn={() => press(true)}
      onPressOut={() => press(false)}
      accessibilityRole="button"
      accessibilityLabel={item.label}
      accessibilityState={selectedKey === undefined ? undefined : { selected }}
      android_ripple={{ color: theme.colors.onSecondaryContainer + '22' }}
      style={[
        {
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
        },
        style,
      ]}
    >
      <Icon source={item.icon} size={22} color={fg} />
      <Text
        variant="labelMedium"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.8}
        style={{ color: fg }}
      >
        {item.label}
      </Text>
    </AnimatedPressable>
  );
}

export type ButtonGroupItem = { key: string; label: string; icon: string; onPress: () => void };

/** Connected quick-action buttons: fully rounded outer corners, small radii between neighbours. */
type Props = { items: ButtonGroupItem[]; label: string; selectedKey?: string };

export function ButtonGroup({ items, label, selectedKey }: Props) {
  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel={label}
      style={{ flexDirection: 'row', gap: 2 }}
    >
      {items.map((item, i) => (
        <GroupButton
          key={item.key}
          item={item}
          index={i}
          count={items.length}
          selectedKey={selectedKey}
        />
      ))}
    </View>
  );
}
