import type { ExpoConfig } from 'expo/config';

// App id, chosen 2026-12-07 with the OwnWeigh name. Don't change it once a release APK with real data is installed: Android treats a new id as a new app, and local data and reminders stay with the old one.
const APP_ID = 'pl.ownweigh.app';
const APP_NAME = 'OwnWeigh';

const UNUSED_LIBRARY_PERMISSIONS = [
  // expo-network
  'android.permission.ACCESS_WIFI_STATE',
  // expo-secure-store (androidx.biometric); the app does not use biometrics
  'android.permission.USE_BIOMETRIC',
  'android.permission.USE_FINGERPRINT',
  // expo-application (install referrer)
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
  // expo-notifications (ShortcutBadger): launcher icon badges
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

export type Variant = 'development' | 'production';

export function buildConfig(variant: Variant): ExpoConfig {
  const dev = variant === 'development';
  return {
    name: dev ? `${APP_NAME} (dev)` : APP_NAME,
    slug: 'ownweigh',
    version: '0.1.0',
    orientation: 'portrait',
    scheme: dev ? 'ownweigh-dev' : 'ownweigh',
    userInterfaceStyle: 'automatic',
    android: {
      // Health data must never leave the phone: no Auto Backup to Google Drive (see plugins/withNoBackup.js).
      allowBackup: false,
      package: dev ? `${APP_ID}.dev` : APP_ID,
      permissions: [
        'INTERNET',
        'POST_NOTIFICATIONS',
        'RECEIVE_BOOT_COMPLETED',
        'VIBRATE',
        'USE_EXACT_ALARM',
      ],
      blockedPermissions: [
        'com.google.android.gms.permission.AD_ID',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        // The overlay permission is only useful for the dev menu.
        ...(dev ? [] : ['android.permission.SYSTEM_ALERT_WINDOW']),
        // Production only: permissions merged in from libraries whose features the app does not use.
        // Remove an entry (and add it to the allow-list in scripts/audit-apk.sh) if a feature needs it later, e.g. USE_BIOMETRIC for fingerprint unlock.
        ...(dev ? [] : UNUSED_LIBRARY_PERMISSIONS),
      ],
    },
    plugins: [
      'expo-router',
      'expo-secure-store',
      'expo-web-browser',
      // Local notifications only: no push token, no Firebase file, no icon or sound assets needed.
      'expo-notifications',
      '@react-native-community/datetimepicker',
      ['expo-build-properties', { android: { usesCleartextTraffic: dev } }],
      './plugins/withExactAlarmLegacy.js',
      './plugins/withNoBackup.js',
      // expo-notifications drags in Firebase Cloud Messaging; the app only schedules local notifications.
      './plugins/withNoFirebase.js',
      // Release signing keys come from ~/.gradle/gradle.properties or the environment; only the production variant needs them.
      ...(dev ? [] : ['./plugins/withReleaseSigning.js']),
      // Rubik is embedded at build time (copied to android assets/fonts); never fetched at runtime.
      [
        'expo-font',
        {
          fonts: [
            '@expo-google-fonts/rubik/400Regular/Rubik_400Regular.ttf',
            '@expo-google-fonts/rubik/500Medium/Rubik_500Medium.ttf',
            '@expo-google-fonts/rubik/700Bold/Rubik_700Bold.ttf',
          ],
        },
      ],
    ],
    experiments: { typedRoutes: true },
    extra: { variant },
  };
}

export default (): ExpoConfig =>
  buildConfig(process.env.APP_VARIANT === 'production' ? 'production' : 'development');
