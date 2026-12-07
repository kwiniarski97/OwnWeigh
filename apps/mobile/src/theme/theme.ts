import { useColorScheme } from 'react-native';
import { getMaterial3Theme, isDynamicThemeSupported } from '@pchmn/expo-material3-theme';
import { MD3DarkTheme, MD3LightTheme, configureFonts, type MD3Theme } from 'react-native-paper';
import { familyForWeight } from './fonts';
import { buildColors } from './palette';
import { seed, shape } from './tokens';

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

type Colors = MD3Theme['colors'];

function build(base: MD3Theme, isDark: boolean, colors: Partial<Colors>): MD3Theme {
  return {
    ...base,
    dark: isDark,
    roundness: shape.md,
    fonts,
    colors: { ...base.colors, ...colors },
  };
}

/** Brand-colored themes: used before Android 12 and wherever the system palette is unavailable. */
export const lightTheme: MD3Theme = build(MD3LightTheme, false, buildColors(false));
export const darkTheme: MD3Theme = build(MD3DarkTheme, true, buildColors(true));

/**
 * Android 12+ ("Material You"): colors come from the system palette, so the app matches the
 * wallpaper-derived scheme and the system light/dark mode. Elsewhere the brand themes apply.
 */
function systemThemes(): { light: MD3Theme; dark: MD3Theme } | null {
  if (!isDynamicThemeSupported) return null;
  try {
    const m3 = getMaterial3Theme(seed);
    return {
      light: build(MD3LightTheme, false, m3.light),
      dark: build(MD3DarkTheme, true, m3.dark),
    };
  } catch {
    return null;
  }
}

const system = systemThemes();
const lightApp = system?.light ?? lightTheme;
const darkApp = system?.dark ?? darkTheme;

/** The Paper theme following the system color scheme and, on Android 12+, the system palette. */
export function useAppTheme(): MD3Theme {
  return useColorScheme() === 'dark' ? darkApp : lightApp;
}
