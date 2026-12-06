import { describe, expect, it } from 'vitest';
import { buildConfig } from '../app.config';

function buildProps(variant: 'development' | 'production') {
  const config = buildConfig(variant);
  const entry = config.plugins?.find(
    (p): p is [string, Record<string, unknown>] =>
      Array.isArray(p) && p[0] === 'expo-build-properties',
  );
  return { config, buildProps: entry?.[1] as { android?: { usesCleartextTraffic?: boolean } } };
}

describe('app config', () => {
  it('production: no cleartext, own scheme, no updates, no location', () => {
    const { config, buildProps: bp } = buildProps('production');
    expect(bp.android?.usesCleartextTraffic).toBe(false);
    expect(config.scheme).toBe('weightrecord');
    expect(config).not.toHaveProperty('updates');
    expect(config.android?.permissions).not.toContain('ACCESS_FINE_LOCATION');
    expect(config.android?.package).toBe('pl.weightrecord.app');
    expect(config.extra?.variant).toBe('production');
  });

  it('development: cleartext, .dev package and scheme', () => {
    const { config, buildProps: bp } = buildProps('development');
    expect(bp.android?.usesCleartextTraffic).toBe(true);
    expect(config.android?.package?.endsWith('.dev')).toBe(true);
    expect(config.scheme).toBe('weightrecord-dev');
    expect(config.name).toMatch(/ \(dev\)$/);
    expect(config.extra?.variant).toBe('development');
  });

  it('production blocks storage and overlay permissions', () => {
    const blocked = buildConfig('production').android?.blockedPermissions;
    expect(blocked).toEqual(
      expect.arrayContaining([
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ]),
    );
  });

  it('both: limited permissions and AD_ID blocked', () => {
    for (const v of ['development', 'production'] as const) {
      const { config } = buildProps(v);
      expect([...(config.android?.permissions ?? [])].sort()).toEqual(
        [
          'INTERNET',
          'POST_NOTIFICATIONS',
          'RECEIVE_BOOT_COMPLETED',
          'USE_EXACT_ALARM',
          'VIBRATE',
        ].sort(),
      );
      expect(config.android?.blockedPermissions).toContain(
        'com.google.android.gms.permission.AD_ID',
      );
      expect(config.userInterfaceStyle).toBe('automatic');
    }
  });

  it('both: Android backup and device transfer are off', () => {
    for (const v of ['development', 'production'] as const) {
      const { config } = buildProps(v);
      expect(config.android?.allowBackup).toBe(false);
      expect(config.plugins).toContain('./plugins/withNoBackup.js');
    }
  });
});
