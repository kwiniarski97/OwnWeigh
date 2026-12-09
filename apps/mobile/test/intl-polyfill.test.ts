import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import i18next from 'i18next';
import pl from '../src/i18n/pl.json';

vi.mock('react-native-get-random-values', () => ({}));

// Hermes ships Intl without PluralRules or Locale. Node has both, so take
// them away to run the app's polyfills the way the phone does.
const native = { PluralRules: Intl.PluralRules, Locale: Intl.Locale };

beforeAll(async () => {
  // @ts-expect-error simulate Hermes
  delete Intl.PluralRules;
  // @ts-expect-error simulate Hermes
  delete Intl.Locale;
  await import('../src/polyfills');
});

afterAll(() => {
  Object.assign(Intl, native);
});

describe('Intl polyfills (Hermes)', () => {
  it('installs a PluralRules that knows Polish', () => {
    expect(Intl.PluralRules).not.toBe(native.PluralRules);
    const rules = new Intl.PluralRules('pl');
    expect([1, 2, 4, 5, 12, 22, 25].map((n) => rules.select(n))).toEqual([
      'one', 'few', 'few', 'many', 'many', 'few', 'many',
    ]);
  });

  it('lets i18next pick the Polish plural forms', async () => {
    const i18n = i18next.createInstance();
    await i18n.init({ resources: { pl: { translation: pl } }, lng: 'pl' });
    expect(i18n.t('you.list.typesActive', { count: 7 })).toBe('7 aktywnych');
    expect(i18n.t('today.latest.photo', { count: 5 })).toBe('5 zdjęć');
    expect(i18n.t('today.latest.photo', { count: 3 })).toBe('3 zdjęcia');
    expect(i18n.t('today.latest.measurement', { count: 12 })).toBe('12 pomiarów');
    expect(i18n.t('you.list.sharingCount', { count: 22 })).toBe('22 osoby');
  });
});
