// Signs the release APK with the owner's own keystore. The four values come from Gradle properties
// (~/.gradle/gradle.properties) first, then the environment, so no secret ever lives in the repo.
// Debug builds and the dev variant keep the generated debug key and need none of them. Missing
// values only fail the build when a release task is requested, and the message names the keys only.
const { withAppBuildGradle } = require('expo/config-plugins');

const MARKER = '// ow-release-signing';
const KEYS = ['OW_KEYSTORE_PATH', 'OW_KEYSTORE_PASSWORD', 'OW_KEY_ALIAS', 'OW_KEY_PASSWORD'];

const SIGNING_CONFIG = `        release {
            ${MARKER}
            storeFile owSigning('OW_KEYSTORE_PATH') ? file(owSigning('OW_KEYSTORE_PATH')) : null
            storePassword owSigning('OW_KEYSTORE_PASSWORD')
            keyAlias owSigning('OW_KEY_ALIAS')
            keyPassword owSigning('OW_KEY_PASSWORD')
        }
`;

const HELPERS = `${MARKER}-helpers
def owSigning = { String name -> findProperty(name) ?: System.getenv(name) }
gradle.taskGraph.whenReady { graph ->
    def wanted = graph.allTasks.any { it.project == project && it.name.contains('Release') }
    def missing = ${JSON.stringify(KEYS)}.findAll { !owSigning(it) }
    if (wanted && !missing.isEmpty()) {
        throw new GradleException("Release signing is not configured. Missing: \${missing.join(', ')}. Set them in ~/.gradle/gradle.properties or as environment variables (see README).")
    }
}
`;

function applyReleaseSigning(gradle) {
  if (gradle.includes(MARKER)) return gradle;
  // Add the release config after the generated debug one.
  let out = gradle.replace(
    /(signingConfigs\s*\{\s*debug\s*\{[^}]*\}\n)/,
    (m) => m + SIGNING_CONFIG,
  );
  // Point only the release build type at it.
  const typesAt = out.indexOf('buildTypes {');
  const head = out.slice(0, typesAt);
  const tail = out.slice(typesAt).replace(
    /(release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
    '$1signingConfig signingConfigs.release',
  );
  out = head + tail;
  // The helper must be defined before the android block uses it.
  return out.replace(/^android\s*\{/m, (m) => `${HELPERS}\n${m}`);
}

function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = applyReleaseSigning(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withReleaseSigning;
module.exports.applyReleaseSigning = applyReleaseSigning;
