import type { MD3Theme } from 'react-native-paper';

const FIXED = ['#E8A33D', '#2A9D8F', '#9B5DE5', '#E76F51'];

/** A line colour per series position: theme accents first, then fixed distinct hues; cycles past the end. */
export function seriesColor(theme: MD3Theme, index: number): string {
  const palette = [
    theme.colors.primary,
    theme.colors.tertiary,
    theme.colors.secondary,
    theme.colors.error,
    ...FIXED,
  ];
  return palette[((index % palette.length) + palette.length) % palette.length];
}
