import type { ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';
import { Appbar, Text } from 'react-native-paper';
import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../theme/theme';

/** M3 small top app bar height, in dp. */
const APPBAR_HEIGHT = 64;

/**
 * M3 small top app bar for a pushed sub-screen: back arrow, title, surface colour. It clears the
 * status bar by itself (Paper reads the safe-area inset). Back goes through the router, which the
 * hardware Back button and gesture use too; a screen opened without history falls back to `fallback`.
 * The bar grows with the system font scale so a two-line title is not clipped.
 */
export function ScreenHeader({
  title,
  fallback = '/(tabs)/you',
  right,
}: {
  title: string;
  fallback?: Href;
  right?: ReactNode;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const { fontScale } = useWindowDimensions();
  const height = Math.round(APPBAR_HEIGHT * Math.min(Math.max(fontScale, 1), 1.5));
  return (
    <Appbar.Header
      mode="small"
      testID="screen-header"
      style={{ height, backgroundColor: theme.colors.surface }}
    >
      <Appbar.BackAction
        testID="screen-header-back"
        accessibilityLabel={t('common.back')}
        onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
      />
      <Appbar.Content
        title={
          <Text
            variant="titleLarge"
            numberOfLines={2}
            accessibilityRole="header"
            style={{ color: theme.colors.onSurface }}
          >
            {title}
          </Text>
        }
      />
      {right}
    </Appbar.Header>
  );
}
