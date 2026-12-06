import { beforeAll, describe, expect, it } from 'vitest';
import { ErrorCode, MEASUREMENT_KEYS, SIDE_EFFECT_TAGS, SITES } from '@wr/shared';
import i18n, { initI18n } from '../src/i18n';
import pl from '../src/i18n/pl.json';

beforeAll(async () => {
  await initI18n('pl');
});

describe('i18n', () => {
  it('pluralises days in Polish', () => {
    expect(i18n.t('common.days', { count: 1 })).toBe('1 dzień');
    expect(i18n.t('common.days', { count: 3 })).toBe('3 dni');
    expect(i18n.t('common.days', { count: 5 })).toBe('5 dni');
    expect(i18n.t('common.days', { count: 22 })).toBe('22 dni');
    expect(i18n.t('common.days', { count: 2 })).toBe('2 dni');
    expect(i18n.t('common.days', { count: 12 })).toBe('12 dni');
    expect(i18n.t('common.days', { count: 25 })).toBe('25 dni');
  });
  it('pluralises pending changes in Polish', () => {
    expect(i18n.t('sync.pending', { count: 1 })).toBe('1 zmiana czeka');
    expect(i18n.t('sync.pending', { count: 3 })).toBe('3 zmiany czekają');
    expect(i18n.t('sync.pending', { count: 5 })).toBe('5 zmian czeka');
    expect(i18n.t('sync.pending', { count: 22 })).toBe('22 zmiany czekają');
    expect(i18n.t('sync.pending', { count: 12 })).toBe('12 zmian czeka');
  });
  it('pluralises rejected changes in Polish', () => {
    expect(i18n.t('sync.rejected', { count: 1 })).toBe('1 zmiana odrzucona przez serwer');
    expect(i18n.t('sync.rejected', { count: 3 })).toBe('3 zmiany odrzucone przez serwer');
    expect(i18n.t('sync.rejected', { count: 5 })).toBe('5 zmian odrzuconych przez serwer');
    expect(i18n.t('sync.rejected', { count: 22 })).toBe('22 zmiany odrzucone przez serwer');
  });
  it('resolves the app name', () => {
    expect(i18n.t('common.appName')).toBe('Weight Record');
  });
  it('falls back to pl for unsupported languages', async () => {
    await initI18n('en-US');
    expect(i18n.t('common.appName')).toBe('Weight Record');
    expect(i18n.language).toBe('pl');
  });

  const sections: Record<string, readonly string[]> = {
    errors: ErrorCode.options,
    measurement: MEASUREMENT_KEYS,
    sideEffect: SIDE_EFFECT_TAGS,
    site: SITES,
  };
  for (const [ns, keys] of Object.entries(sections)) {
    it(`has a non-empty ${ns} key for every shared value`, () => {
      const section = (pl as unknown as Record<string, Record<string, string>>)[ns];
      expect(section).toBeDefined();
      for (const k of keys) expect(section?.[k], `${ns}.${k}`).toBeTruthy();
    });
  }
  it('has all top-level namespaces', () => {
    for (const ns of [
      'common',
      'onboarding',
      'today',
      'log',
      'timeline',
      'charts',
      'you',
      'sharing',
      'sync',
      'errors',
      'measurement',
      'sideEffect',
      'site',
      'notification',
    ])
      expect(pl).toHaveProperty(ns);
  });
});
