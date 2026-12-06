// Android 12 (API 31-32) has no USE_EXACT_ALARM, so declare SCHEDULE_EXACT_ALARM
// for those versions only. Expo's `permissions` list cannot carry maxSdkVersion.
const { withAndroidManifest } = require('expo/config-plugins');

module.exports = function withExactAlarmLegacy(config) {
  return withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    const perms = (manifest['uses-permission'] ??= []);
    const name = 'android.permission.SCHEDULE_EXACT_ALARM';
    const existing = perms.find((p) => p.$['android:name'] === name);
    if (existing) existing.$['android:maxSdkVersion'] = '32';
    else perms.push({ $: { 'android:name': name, 'android:maxSdkVersion': '32' } });
    return cfg;
  });
};
