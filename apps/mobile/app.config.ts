import type { ExpoConfig } from 'expo/config';

// App id, chosen 2026-12-07 with the OwnWeigh name. Don't change it once a release APK with real data is installed: Android treats a new id as a new app, and local data and reminders stay with the old one.
const APP_ID = 'pl.ownweigh.app';
const APP_NAME = 'OwnWeigh';

const UNUSED_LIBRARY_PERMISSIONS = [
  // expo-network
  'android.permission.ACCESS_WIFI_STATE',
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

const DEFAULT_VERSION = '0.1.0';

// CI sets OW_VERSION (from the git tag, e.g. 1.2.3) and OW_VERSION_CODE (see .github/workflows/mobile-apk.yml).
// Android installs an update only if its versionCode is not lower, and Obtainium compares the release tag
// with versionName, so both must follow the tag. Local builds keep the defaults.
export function releaseVersion(env: Record<string, string | undefined> = process.env): {
  version: string;
  versionCode?: number;
} {
  const version = env.OW_VERSION || DEFAULT_VERSION;
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`OW_VERSION must look like 1.2.3, got "${version}"`);
  }
  const raw = env.OW_VERSION_CODE;
  if (!raw) return { version };
  const versionCode = Number(raw);
  // 2100000000 is the largest versionCode Google Play accepts; Android itself allows up to 2^31-1.
  if (!/^\d+$/.test(raw) || versionCode < 1 || versionCode > 2_100_000_000) {
    throw new Error(`OW_VERSION_CODE must be a positive integer, got "${raw}"`);
  }
  return { version, versionCode };
}

export function buildConfig(
  variant: Variant,
  env: Record<string, string | undefined> = process.env,
): ExpoConfig {
  const dev = variant === 'development';
  const { version, versionCode } = releaseVersion(env);
  return {
    name: dev ? `${APP_NAME} (dev)` : APP_NAME,
    slug: 'ownweigh',
    version,
    orientation: 'portrait',
    scheme: dev ? 'ownweigh-dev' : 'ownweigh',
    userInterfaceStyle: 'automatic',
    icon: './assets/icons/icon.png',
    android: {
      adaptiveIcon: {
        foregroundImage: './assets/icons/adaptive-foreground.png',
        monochromeImage: './assets/icons/adaptive-monochrome.png',
        // The dev build gets a darker green so both installs are easy to tell apart on the home screen.
        backgroundColor: dev ? '#14402B' : '#1F6B45',
      },
      // Health data must never leave the phone: no Auto Backup to Google Drive (see plugins/withNoBackup.js).
      allowBackup: false,
      package: dev ? `${APP_ID}.dev` : APP_ID,
      ...(versionCode ? { versionCode } : {}),
      permissions: [
        // Progress photos: expo-image-picker's launchCameraAsync refuses to open the system camera unless CAMERA is granted
        // (owner decision 2026-12-07). The app never uses the camera itself.
        'CAMERA',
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
        // Photos come from the system camera app or the Android photo picker; neither needs media access or the microphone.
        'android.permission.RECORD_AUDIO',
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
        // The overlay permission is only useful for the dev menu.
        ...(dev ? [] : ['android.permission.SYSTEM_ALERT_WINDOW']),
        // Production only: permissions merged in from libraries whose features the app does not use.
        // Remove an entry (and add it to the allow-list in scripts/audit-apk.sh) if a feature needs it later, e.g. ACCESS_WIFI_STATE if a feature reads the Wi-Fi state.
        ...(dev ? [] : UNUSED_LIBRARY_PERMISSIONS),
      ],
    },
    plugins: [
      'expo-router',
      'expo-secure-store',
      // SQLCipher (vendored, OpenSSL): account databases are encrypted while the app lock is on (src/db/open.ts).
      ['expo-sqlite', { useSQLCipher: true }],
      'expo-web-browser',
      // Local notifications only: no push token, no Firebase file, no icon or sound assets needed.
      'expo-notifications',
      '@react-native-community/datetimepicker',
      ['expo-image-picker', { microphonePermission: false, photosPermission: false }],
      // minSdk 29 (Android 10), owner decision 2026-12-07: below it expo-image-picker's camera also needs WRITE_EXTERNAL_STORAGE.
      ['expo-build-properties', { android: { usesCleartextTraffic: dev, minSdkVersion: 29 } }],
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
