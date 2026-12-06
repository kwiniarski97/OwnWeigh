import { describe, expect, it } from 'vitest';
import { buildColors } from '../src/theme/palette';
import { contrastRatio, relativeLuminance } from '../src/theme/contrast';
import { light, seed, shape } from '../src/theme/tokens';
import { springFor, springs } from '../src/theme/springs';
import { buildConfig } from '../app.config';

const lightColors = buildColors(false);
const darkColors = buildColors(true);

describe('tokens', () => {
  it('uses the spec values', () => {
    expect(seed).toBe('#1F6B45');
    expect(shape).toEqual({ xs: 8, sm: 12, md: 16, lg: 28, xl: 36, full: 999 });
    expect(light.tertiaryContainer).toBe('#FFDCC6');
  });
});

describe('light palette', () => {
  it('applies the spec overrides', () => {
    expect(lightColors.primary.toLowerCase()).toBe('#1f6b45');
    expect(lightColors.tertiaryContainer.toLowerCase()).toBe('#ffdcc6');
    expect(lightColors.surface.toLowerCase()).toBe('#f1f7f1');
    expect(lightColors.primaryContainer.toLowerCase()).toBe('#bdedc9');
    expect(lightColors.secondaryContainer.toLowerCase()).toBe('#cfe9d7');
  });
  it('keeps text on overridden roles readable (AA)', () => {
    expect(contrastRatio(lightColors.onPrimary, lightColors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.onSurface, lightColors.surface)).toBeGreaterThanOrEqual(7);
    expect(
      contrastRatio(lightColors.onPrimaryContainer, lightColors.primaryContainer),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(lightColors.onSecondaryContainer, lightColors.secondaryContainer),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrastRatio(lightColors.onTertiaryContainer, lightColors.tertiaryContainer),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

describe('background', () => {
  it('equals surface in both themes', () => {
    expect(lightColors.background).toBe(lightColors.surface);
    expect(darkColors.background).toBe(darkColors.surface);
  });
});

describe('dark palette', () => {
  it('has a dark surface', () => {
    expect(relativeLuminance(darkColors.surface)).toBeLessThan(0.1);
  });
  it('onSurface on surface has AAA contrast', () => {
    expect(contrastRatio(darkColors.onSurface, darkColors.surface)).toBeGreaterThanOrEqual(7);
  });
  it('maps every Paper role incl. elevation', () => {
    for (const c of [lightColors, darkColors]) {
      expect(Object.keys(c.elevation)).toEqual([
        'level0',
        'level1',
        'level2',
        'level3',
        'level4',
        'level5',
      ]);
      expect(c.surfaceVariant).toMatch(/^#/);
      expect(c.inverseSurface).toMatch(/^#/);
      expect(c.backdrop).toBeTruthy();
    }
  });
});

describe('springs', () => {
  it('has the spec configs', () => {
    expect(springs.bouncy).toEqual({ damping: 12, stiffness: 180, mass: 1 });
    expect(springs.gentle).toEqual({ damping: 20, stiffness: 120, mass: 1 });
    expect(springs.snappy).toEqual({ damping: 18, stiffness: 260, mass: 0.8 });
  });
  it('returns a 0 ms timing when reduced', () => {
    expect(springFor('bouncy', false)).toEqual(springs.bouncy);
    expect(springFor('bouncy', true)).toEqual({ duration: 0 });
  });
});

describe('font config', () => {
  it('embeds Rubik 400/500/700 through the expo-font plugin (no runtime fetch)', () => {
    const entry = buildConfig('production').plugins?.find(
      (p) => Array.isArray(p) && p[0] === 'expo-font',
    ) as [string, { fonts: string[] }] | undefined;
    expect(entry).toBeDefined();
    expect(entry![1].fonts.map((f) => f.split('/').pop())).toEqual([
      'Rubik_400Regular.ttf',
      'Rubik_500Medium.ttf',
      'Rubik_700Bold.ttf',
    ]);
  });
});
