/**
 * Rubik is embedded at build time by the expo-font config plugin (see app.config.ts).
 * On Android the family name is the TTF file name without extension; keep these in sync.
 */
export const fontFamilies = {
  400: 'Rubik_400Regular',
  500: 'Rubik_500Medium',
  700: 'Rubik_700Bold',
} as const;

export type FontWeightKey = keyof typeof fontFamilies;

/** Font family for a CSS-style weight; unknown weights fall back to the nearest bundled one. */
export function familyForWeight(weight: string | number | undefined): string {
  const w = Number(
    weight === 'bold' ? 700 : weight === 'normal' || weight === undefined ? 400 : weight,
  );
  if (w >= 600) return fontFamilies[700];
  if (w >= 500) return fontFamilies[500];
  return fontFamilies[400];
}
