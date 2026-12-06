import { useColorScheme } from 'react-native';
import { MD3DarkTheme, MD3LightTheme, configureFonts, type MD3Theme } from 'react-native-paper';
import { familyForWeight } from './fonts';
import { buildColors } from './palette';
import { shape } from './tokens';

type Variants = keyof typeof MD3LightTheme.fonts;

// With embedded static fonts, the weight is chosen by family, so the style weight stays regular.
const config = Object.fromEntries(
  (Object.keys(MD3LightTheme.fonts) as Variants[]).map((variant) => [
    variant,
    {
      fontFamily: familyForWeight(MD3LightTheme.fonts[variant].fontWeight),
      fontWeight: '400' as const,
    },
  ]),
) as Record<Variants, { fontFamily: string; fontWeight: '400' }>;

const fonts = configureFonts({ config });

function build(base: MD3Theme, isDark: boolean): MD3Theme {
  return {
    ...base,
    dark: isDark,
    roundness: shape.md,
    fonts,
    colors: { ...base.colors, ...buildColors(isDark) },
  };
}

export const lightTheme: MD3Theme = build(MD3LightTheme, false);
export const darkTheme: MD3Theme = build(MD3DarkTheme, true);

/** The Paper theme following the system color scheme. */
export function useAppTheme(): MD3Theme {
  return useColorScheme() === 'dark' ? darkTheme : lightTheme;
}
