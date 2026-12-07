import { DefaultTheme, type Theme as NavigationTheme } from 'expo-router';
import type { MD3Theme } from 'react-native-paper';

/** The navigation theme matching a Paper theme, so screen backgrounds and sheets are never the default white. */
export function navigationTheme(theme: MD3Theme): NavigationTheme {
  return {
    ...DefaultTheme,
    dark: theme.dark,
    colors: {
      primary: theme.colors.primary,
      background: theme.colors.background,
      card: theme.colors.surface,
      text: theme.colors.onSurface,
      border: theme.colors.outlineVariant,
      notification: theme.colors.error,
    },
  };
}
