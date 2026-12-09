import { cloneElement, useContext, type ReactElement } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type RefreshControlProps,
  type ScrollViewProps,
} from 'react-native';
import { BottomTabBarHeightContext } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/theme';
import { useHasScreenHeader } from './screen-header-context';

/** Space between the status bar and a screen's first line. */
export const SCREEN_TOP_GAP = 16;

/** Top padding for a header-less screen: the real status bar height plus the standard gap. */
export function useScreenTop(): number {
  return useSafeAreaInsets().top + SCREEN_TOP_GAP;
}

/**
 * A background-coloured strip over the status bar, so content scrolling up under it does not
 * collide with the clock and icons. Place it last inside a `flex: 1` parent.
 */
export function StatusBarScrim() {
  const theme = useAppTheme();
  const { top } = useSafeAreaInsets();
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: top,
        backgroundColor: theme.colors.background,
      }}
    />
  );
}

/**
 * The scroll container for a header-less screen: its content starts below the real status bar
 * (edge-to-edge Android puts the app behind it, and its height varies by device), and a scrim keeps
 * scrolled content out from under the clock. `contentContainerStyle`'s `paddingTop` is replaced.
 * Outside the tabs (where the tab bar takes the bottom inset) the navigation bar's height is added to
 * the bottom padding, so the last button scrolls clear of it.
 * Below a `ScreenHeader` it only adds the gap: the app bar clears the status bar, so there is no scrim.
 * A `refreshControl`'s spinner is moved below the status bar too.
 */
export function ScreenScrollView({
  contentContainerStyle,
  style,
  refreshControl,
  ...rest
}: ScrollViewProps) {
  const theme = useAppTheme();
  const insets = useSafeAreaInsets();
  // Below a top app bar the status bar is already cleared; only the gap remains.
  const hasHeader = useHasScreenHeader();
  const top = (hasHeader ? 0 : insets.top) + SCREEN_TOP_GAP;
  const inTabs = useContext(BottomTabBarHeightContext) !== undefined;
  const flat = StyleSheet.flatten(contentContainerStyle) ?? {};
  const bottom = Number(flat.paddingBottom ?? flat.paddingVertical ?? flat.padding ?? 0);
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView
        style={[{ backgroundColor: theme.colors.background }, style]}
        contentContainerStyle={[
          contentContainerStyle,
          { paddingTop: top },
          inTabs ? null : { paddingBottom: bottom + insets.bottom },
        ]}
        refreshControl={
          refreshControl
            ? cloneElement(refreshControl as ReactElement<RefreshControlProps>, {
                progressViewOffset: hasHeader ? 0 : insets.top,
              })
            : undefined
        }
        {...rest}
      />
      {hasHeader ? null : <StatusBarScrim />}
    </View>
  );
}
