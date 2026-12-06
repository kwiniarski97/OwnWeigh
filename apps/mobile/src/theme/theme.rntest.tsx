import { darkTheme, lightTheme } from './theme';
import { fontFamilies } from './fonts';

describe('paper themes', () => {
  it('light follows the spec colors', () => {
    expect(lightTheme.colors.primary.toLowerCase()).toBe('#1f6b45');
    expect(lightTheme.colors.tertiaryContainer.toLowerCase()).toBe('#ffdcc6');
    expect(lightTheme.dark).toBe(false);
    expect(darkTheme.dark).toBe(true);
  });
  it('uses bundled Rubik everywhere', () => {
    expect(fontFamilies).toEqual({
      400: 'Rubik_400Regular',
      500: 'Rubik_500Medium',
      700: 'Rubik_700Bold',
    });
    expect(lightTheme.fonts.bodyLarge.fontFamily).toBe('Rubik_400Regular');
    expect(lightTheme.fonts.titleMedium.fontFamily).toBe('Rubik_500Medium');
    expect(darkTheme.fonts.headlineLarge.fontFamily).toBe('Rubik_400Regular');
  });
});
