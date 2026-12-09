import { useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Icon, Text } from 'react-native-paper';
import { useMotion } from '../theme/motion';
import { useAppTheme } from '../theme/theme';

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
  // The wrapper carries the shape, colour and scale and clips the ripple to the rounded corners. The
  // Pressable under it only draws the ripple: changing its background (selection) or animating its
  // transform while the ripple runs left the ripple unclipped or stuck on screen.
  return (
    <Animated.View
      style={[
        {
          flex: 1,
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
      <Pressable
        onPress={item.onPress}
        onPressIn={() => press(true)}
        onPressOut={() => press(false)}
        accessibilityRole="button"
        accessibilityLabel={item.label}
        accessibilityState={selectedKey === undefined ? undefined : { selected }}
        android_ripple={{ color: theme.colors.onSecondaryContainer + '22', foreground: true }}
        style={{
          flex: 1,
          minHeight: 64,
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          paddingHorizontal: 4,
        }}
      >
        <Icon source={item.icon} size={22} color={fg} />
        <Text variant="labelMedium" style={{ color: fg, textAlign: 'center' }}>
          {item.label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

export type ButtonGroupItem = { key: string; label: string; icon: string; onPress: () => void };

/**
 * labelMedium (12sp, weight 500, 0.5 letter spacing) averages about 7.5dp a character at font
 * scale 1; Polish words with wide letters (m, w, ó) stay under it. The button's own horizontal
 * padding is 8dp; 4dp more keeps a word from touching the edge.
 */
const CHAR_WIDTH = 7.5;
const ITEM_CHROME = 12;

/** The narrowest an item can be (at font scale 1) before its longest label word would break. */
export function minItemWidth(labels: string[]): number {
  const longest = Math.max(0, ...labels.flatMap((l) => l.split(/\s+/)).map((w) => w.length));
  return longest * CHAR_WIDTH + ITEM_CHROME;
}
/** Screen padding on the screens that use a group; the width until the first layout. */
const FALLBACK_INSET = 48;

/**
 * Connected quick-action buttons: fully rounded outer corners, small radii between neighbours.
 * With `wrap`, a group whose items get too narrow for their labels (many items, large system font
 * scale, narrow screen) reflows into two balanced rows (2 + 2 for four items, 3 + 2 for five) so
 * words never break mid-word;
 * without it the group always stays one row.
 */
type Props = { items: ButtonGroupItem[]; label: string; selectedKey?: string; wrap?: boolean };

export function ButtonGroup({ items, label, selectedKey, wrap = false }: Props) {
  const { fontScale, width: windowWidth } = useWindowDimensions();
  const [measured, setMeasured] = useState<number | null>(null);
  const available = measured ?? windowWidth - FALLBACK_INSET;
  const tooNarrow =
    available / items.length / fontScale < minItemWidth(items.map((item) => item.label));
  const perRow = wrap && tooNarrow ? Math.ceil(items.length / 2) : items.length;
  const rows: ButtonGroupItem[][] = [];
  for (let i = 0; i < items.length; i += perRow) rows.push(items.slice(i, i + perRow));
  return (
    <View
      accessibilityRole="toolbar"
      accessibilityLabel={label}
      onLayout={(e) => setMeasured(e.nativeEvent.layout.width)}
      style={{ gap: 2 }}
    >
      {rows.map((row) => (
        <View key={row[0].key} style={{ flexDirection: 'row', gap: 2 }}>
          {row.map((item, i) => (
            <GroupButton
              key={item.key}
              item={item}
              index={i}
              count={row.length}
              selectedKey={selectedKey}
            />
          ))}
        </View>
      ))}
    </View>
  );
}
