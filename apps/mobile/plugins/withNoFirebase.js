// The app only uses local notifications, so Firebase Cloud Messaging has no job here. expo-notifications
// still depends on firebase-messaging; strip it from the APK: no Firebase classes, no FCM service,
// receiver or provider, and no FCM permissions merged from its manifests.
const {
  withAppBuildGradle,
  withAndroidManifest,
  withDangerousMod,
} = require('expo/config-plugins');
const fs = require('node:fs');
const path = require('node:path');

const MARKER = '// ow-no-firebase';

const GRADLE_BLOCK = `
${MARKER}
configurations.configureEach {
    exclude group: 'com.google.firebase'
    exclude group: 'com.google.android.gms', module: 'play-services-cloud-messaging'
}
`;

const PROGUARD_BLOCK = `
# ow-no-firebase: firebase-messaging is excluded; expo-notifications still references its classes.
-dontwarn com.google.firebase.**
-dontwarn com.google.android.gms.cloudmessaging.**
-dontwarn com.google.android.gms.tasks.**
`;

const REMOVE = {
  service: [
    'expo.modules.notifications.service.ExpoFirebaseMessagingService',
    'com.google.firebase.messaging.FirebaseMessagingService',
    'com.google.firebase.components.ComponentDiscoveryService',
  ],
  receiver: ['com.google.firebase.iid.FirebaseInstanceIdReceiver'],
  // MlKitInitProvider comes from expo-dev-launcher's QR scanner (debug builds only) and needs the Firebase components removed above.
  provider: [
    'com.google.firebase.provider.FirebaseInitProvider',
    'com.google.mlkit.common.internal.MlKitInitProvider',
  ],
};

function applyNoFirebaseGradle(gradle) {
  return gradle.includes(MARKER) ? gradle : gradle + GRADLE_BLOCK;
}

function applyNoFirebaseProguard(rules) {
  return rules.includes('# ow-no-firebase') ? rules : rules + PROGUARD_BLOCK;
}

// Takes and returns the parsed manifest ({ manifest: { $, application: [...] } }).
function applyNoFirebaseManifest(modResults) {
  const manifest = modResults.manifest;
  manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
  const app = manifest.application?.[0];
  if (!app) return modResults;
  for (const [tag, names] of Object.entries(REMOVE)) {
    const list = (app[tag] ??= []);
    for (const name of names) {
      const existing = list.find((c) => c.$['android:name'] === name);
      if (existing) existing.$['tools:node'] = 'remove';
      else list.push({ $: { 'android:name': name, 'tools:node': 'remove' } });
    }
  }
  return modResults;
}

function withNoFirebase(config) {
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = applyNoFirebaseGradle(cfg.modResults.contents);
    return cfg;
  });
  config = withAndroidManifest(config, (cfg) => {
    cfg.modResults = applyNoFirebaseManifest(cfg.modResults);
    return cfg;
  });
  return withDangerousMod(config, [
    'android',
    async (cfg) => {
      const file = path.join(cfg.modRequest.platformProjectRoot, 'app/proguard-rules.pro');
      const current = await fs.promises.readFile(file, 'utf8').catch(() => '');
      await fs.promises.writeFile(file, applyNoFirebaseProguard(current));
      return cfg;
    },
  ]);
}

module.exports = withNoFirebase;
module.exports.applyNoFirebaseGradle = applyNoFirebaseGradle;
module.exports.applyNoFirebaseManifest = applyNoFirebaseManifest;
module.exports.applyNoFirebaseProguard = applyNoFirebaseProguard;
