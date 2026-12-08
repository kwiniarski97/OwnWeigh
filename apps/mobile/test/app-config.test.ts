import { describe, expect, it } from 'vitest';
import { buildConfig, releaseVersion } from '../app.config';

function buildProps(variant: 'development' | 'production') {
  const config = buildConfig(variant);
  const entry = config.plugins?.find(
    (p): p is [string, Record<string, unknown>] =>
      Array.isArray(p) && p[0] === 'expo-build-properties',
  );
  return {
    config,
    buildProps: entry?.[1] as {
      android?: { usesCleartextTraffic?: boolean; minSdkVersion?: number };
    },
  };
}

describe('app config', () => {
  it('production: no cleartext, own scheme, no updates, no location', () => {
    const { config, buildProps: bp } = buildProps('production');
    expect(bp.android?.usesCleartextTraffic).toBe(false);
    expect(config.scheme).toBe('ownweigh');
    expect(config).not.toHaveProperty('updates');
    expect(config.android?.permissions).not.toContain('ACCESS_FINE_LOCATION');
    expect(config.android?.package).toBe('pl.ownweigh.app');
    expect(config.extra?.variant).toBe('production');
  });

  it('development: cleartext, .dev package and scheme', () => {
    const { config, buildProps: bp } = buildProps('development');
    expect(bp.android?.usesCleartextTraffic).toBe(true);
    expect(config.android?.package?.endsWith('.dev')).toBe(true);
    expect(config.scheme).toBe('ownweigh-dev');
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
          'CAMERA',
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

  it('both: Firebase is stripped', () => {
    for (const v of ['development', 'production'] as const) {
      expect(buildConfig(v).plugins).toContain('./plugins/withNoFirebase.js');
    }
  });

  it('production does not block the biometric permissions', () => {
    const blocked = buildConfig('production').android?.blockedPermissions ?? [];
    expect(blocked).not.toContain('android.permission.USE_BIOMETRIC');
    expect(blocked).not.toContain('android.permission.USE_FINGERPRINT');
  });

  it('production blocks permissions merged from libraries that the app does not use', () => {
    const blocked = buildConfig('production').android?.blockedPermissions ?? [];
    const expected = [
      'android.permission.ACCESS_WIFI_STATE',
      'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
      'com.sec.android.provider.badge.permission.READ',
      'com.sec.android.provider.badge.permission.WRITE',
      'com.htc.launcher.permission.READ_SETTINGS',
      'com.htc.launcher.permission.UPDATE_SHORTCUT',
      'com.sonyericsson.home.permission.BROADCAST_BADGE',
      'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE',
      'com.anddoes.launcher.permission.UPDATE_COUNT',
      'com.majeur.launcher.permission.UPDATE_BADGE',
      'com.huawei.android.launcher.permission.CHANGE_BADGE',
      'com.huawei.android.launcher.permission.READ_SETTINGS',
      'com.huawei.android.launcher.permission.WRITE_SETTINGS',
      'android.permission.READ_APP_BADGE',
      'com.oppo.launcher.permission.READ_SETTINGS',
      'com.oppo.launcher.permission.WRITE_SETTINGS',
      'me.everything.badger.permission.BADGE_COUNT_READ',
      'me.everything.badger.permission.BADGE_COUNT_WRITE',
    ];
    expect(blocked).toEqual(expect.arrayContaining(expected));
  });

  // Owner decision 2026-12-07: expo-image-picker's launchCameraAsync requires CAMERA to be granted, so the app asks for it.
  it('blocks microphone and media permissions, not the camera', () => {
    for (const v of ['development', 'production'] as const) {
      const blocked = buildConfig(v).android?.blockedPermissions;
      expect(blocked).not.toContain('android.permission.CAMERA');
      expect(blocked).toEqual(
        expect.arrayContaining([
          'android.permission.RECORD_AUDIO',
          'android.permission.READ_MEDIA_IMAGES',
          'android.permission.READ_MEDIA_VIDEO',
          'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
        ]),
      );
    }
  });

  it('registers expo-image-picker with microphone and photos permissions disabled', () => {
    for (const v of ['development', 'production'] as const) {
      expect(buildConfig(v).plugins).toContainEqual([
        'expo-image-picker',
        { microphonePermission: false, photosPermission: false },
      ]);
    }
  });

  // Owner decision 2026-12-07: below Android 10 expo-image-picker's camera also needs WRITE_EXTERNAL_STORAGE.
  it('both: minimum Android 10 (API 29)', () => {
    for (const v of ['development', 'production'] as const) {
      expect(buildProps(v).buildProps.android?.minSdkVersion).toBe(29);
    }
  });

  it('version: defaults locally, follows OW_VERSION and OW_VERSION_CODE in CI', () => {
    expect(releaseVersion({})).toEqual({ version: '0.1.0' });
    const config = buildConfig('production', { OW_VERSION: '1.2.3', OW_VERSION_CODE: '1002003' });
    expect(config.version).toBe('1.2.3');
    expect(config.android?.versionCode).toBe(1002003);
    expect(buildConfig('production', {}).android).not.toHaveProperty('versionCode');
  });

  it('version: rejects malformed values instead of building a wrong release', () => {
    expect(() => releaseVersion({ OW_VERSION: 'v1.2.3' })).toThrow(/OW_VERSION/);
    expect(() => releaseVersion({ OW_VERSION: '1.2' })).toThrow(/OW_VERSION/);
    expect(() => releaseVersion({ OW_VERSION_CODE: '0' })).toThrow(/OW_VERSION_CODE/);
    expect(() => releaseVersion({ OW_VERSION_CODE: '12abc' })).toThrow(/OW_VERSION_CODE/);
    expect(() => releaseVersion({ OW_VERSION_CODE: '2100000001' })).toThrow(/OW_VERSION_CODE/);
  });

  it('expo-sqlite plugin is configured with useSQLCipher', () => {
    for (const v of ['development', 'production'] as const) {
      const entry = buildConfig(v).plugins?.find(
        (p): p is [string, Record<string, unknown>] => Array.isArray(p) && p[0] === 'expo-sqlite',
      );
      expect(entry?.[1]).toEqual({ useSQLCipher: true });
    }
  });
});
