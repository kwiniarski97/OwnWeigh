import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { useAppTheme } from '../theme/theme';

/** Content left edge of every You sub-screen. */
export const SCREEN_INSET = 24;

/**
 * Props that put a `List.Item` flush with its parent's padding. Paper's item adds 16dp on the left of
 * its text and 24dp on the right; inside a container that already pads by `SCREEN_INSET` that would
 * push rows off the screen's 24dp edge.
 */
export const flushListItem = {
  style: { paddingHorizontal: 0 },
  contentStyle: { paddingLeft: 0 },
} as const;

type Props = {
  children: string;
  /** `error` is for danger zones; everything else uses the theme primary. */
  tone?: 'primary' | 'error';
  /** Add the 24dp side inset. Pass `false` inside a container that already pads. */
  inset?: boolean;
  /** Space above the label; the first label on a screen can pass 0. */
  top?: number;
  testID?: string;
};

/** The one section label of the You sub-screens: labelLarge in primary on the 24dp edge. */
export function SectionHeader({
  children,
  tone = 'primary',
  inset = true,
  top = 24,
  testID,
}: Props) {
  const theme = useAppTheme();
  return (
    <View
      style={{ paddingHorizontal: inset ? SCREEN_INSET : 0, paddingTop: top, paddingBottom: 8 }}
    >
      <Text
        testID={testID}
        variant="labelLarge"
        accessibilityRole="header"
        style={{ color: tone === 'error' ? theme.colors.error : theme.colors.primary }}
      >
        {children}
      </Text>
    </View>
  );
}
