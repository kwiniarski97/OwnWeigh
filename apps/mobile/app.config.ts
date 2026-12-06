import type { ExpoConfig } from 'expo/config';

// ⚠️ PLACEHOLDER app id. It becomes hard to change once a release APK with real data is installed (Android treats a new id as a new app; local data and reminders stay with the old one). Confirm the final id with the owner before the first release install.
const APP_ID = 'pl.weightrecord.app';
const APP_NAME = 'Weight Record';

export type Variant = 'development' | 'production';

export function buildConfig(variant: Variant): ExpoConfig {
  const dev = variant === 'development';
  return {
    name: dev ? `${APP_NAME} (dev)` : APP_NAME,
    slug: 'weight-record',
    version: '0.1.0',
    orientation: 'portrait',
    scheme: dev ? 'weightrecord-dev' : 'weightrecord',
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
