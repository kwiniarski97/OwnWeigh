import { Hct, SchemeTonalSpot, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import { light, seed } from './tokens';

type Hex = string;

export type PaletteColors = {
  primary: Hex;
  onPrimary: Hex;
  primaryContainer: Hex;
  onPrimaryContainer: Hex;
  secondary: Hex;
  onSecondary: Hex;
  secondaryContainer: Hex;
  onSecondaryContainer: Hex;
  tertiary: Hex;
  onTertiary: Hex;
  tertiaryContainer: Hex;
  onTertiaryContainer: Hex;
  error: Hex;
  onError: Hex;
  errorContainer: Hex;
  onErrorContainer: Hex;
  background: Hex;
  onBackground: Hex;
  surface: Hex;
  onSurface: Hex;
  surfaceVariant: Hex;
  onSurfaceVariant: Hex;
  outline: Hex;
  outlineVariant: Hex;
  shadow: Hex;
  scrim: Hex;
  inverseSurface: Hex;
  inverseOnSurface: Hex;
  inversePrimary: Hex;
  elevation: { level0: Hex; level1: Hex; level2: Hex; level3: Hex; level4: Hex; level5: Hex };
  surfaceDisabled: Hex;
  onSurfaceDisabled: Hex;
  backdrop: Hex;
};

function withAlpha(hex: Hex, alpha: number): Hex {
  const a = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex}${a}`;
}

/** One mapping from the generated tonal-spot scheme onto Paper's MD3 color keys, for both themes. */
export function buildColors(isDark: boolean): PaletteColors {
  const s = new SchemeTonalSpot(Hct.fromInt(argbFromHex(seed)), isDark, 0);
  const h = (argb: number): Hex => hexFromArgb(argb);
  const colors: PaletteColors = {
    primary: h(s.primary),
    onPrimary: h(s.onPrimary),
    primaryContainer: h(s.primaryContainer),
    onPrimaryContainer: h(s.onPrimaryContainer),
    secondary: h(s.secondary),
    onSecondary: h(s.onSecondary),
    secondaryContainer: h(s.secondaryContainer),
    onSecondaryContainer: h(s.onSecondaryContainer),
    tertiary: h(s.tertiary),
    onTertiary: h(s.onTertiary),
    tertiaryContainer: h(s.tertiaryContainer),
    onTertiaryContainer: h(s.onTertiaryContainer),
    error: h(s.error),
    onError: h(s.onError),
    errorContainer: h(s.errorContainer),
    onErrorContainer: h(s.onErrorContainer),
    background: h(s.background),
    onBackground: h(s.onBackground),
    surface: h(s.surface),
    onSurface: h(s.onSurface),
    surfaceVariant: h(s.surfaceVariant),
    onSurfaceVariant: h(s.onSurfaceVariant),
    outline: h(s.outline),
    outlineVariant: h(s.outlineVariant),
    shadow: h(s.shadow),
    scrim: h(s.scrim),
    inverseSurface: h(s.inverseSurface),
    inverseOnSurface: h(s.inverseOnSurface),
    inversePrimary: h(s.inversePrimary),
    elevation: {
      level0: 'transparent',
      level1: h(s.surfaceContainerLow),
      level2: h(s.surfaceContainer),
      level3: h(s.surfaceContainerHigh),
      level4: h(s.surfaceContainerHigh),
      level5: h(s.surfaceContainerHighest),
    },
    surfaceDisabled: withAlpha(h(s.onSurface), 0.12),
    onSurfaceDisabled: withAlpha(h(s.onSurface), 0.38),
    backdrop: withAlpha(h(s.scrim), 0.4),
  };
  if (isDark) return colors;
  const overridden = { ...colors, ...light };
  return { ...overridden, background: overridden.surface };
}
