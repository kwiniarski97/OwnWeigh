// Privacy guard: fails when the lockfile contains telemetry, analytics,
// crash-reporting, ads or other "phone home" packages.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Entries ending in '/' or '-' are prefixes; all others are exact names.
const BANNED = [
  '@sentry/',
  'sentry-',
  '@bugsnag/',
  'firebase',
  '@react-native-firebase/',
  'expo-updates',
  'expo-insights',
  'expo-application/analytics',
  '@react-native-community/netinfo',
  '@segment/',
  'posthog-',
  'mixpanel',
  '@amplitude/',
  '@datadog/',
  'newrelic',
  'react-native-google-mobile-ads',
  'expo-ads-',
  '@firebase/',
  'mixpanel-',
  'newrelic-',
  '@newrelic/',
  'dd-trace',
  'appcenter',
  'appcenter-',
  '@rudderstack/',
  'logrocket',
  '@logrocket/',
  'rollbar',
  '@honeybadger-io/',
  'applicationinsights',
  'expo-firebase-',
  'expo-analytics-',
  'expo-facebook',
  'react-native-fbsdk-next',
];

const isBanned = (name) =>
  BANNED.some((entry) =>
    entry.endsWith('/') || entry.endsWith('-') ? name.startsWith(entry) : name === entry,
  );

/** Extract the package name from a lockfile key (v9 and legacy forms). */
function packageName(rawKey) {
  let key = rawKey.trim();
  if (/^(['"]).*\1$/.test(key)) key = key.slice(1, -1);
  key = key.replace(/^\//, '');
  const peer = key.indexOf('(');
  if (peer !== -1) key = key.slice(0, peer);
  const at = key.indexOf('@', 1);
  if (at !== -1) return key.slice(0, at);
  // Legacy `/name/version` or `/@scope/name/version`.
  const parts = key.split('/');
  return key.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/** @param {string} lockfileText @returns {string[]} banned package names found */
export function findBannedPackages(lockfileText) {
  const found = new Set();
  let section = '';
  for (const line of lockfileText.split(/\r?\n/)) {
    const top = /^([A-Za-z]\w*):/.exec(line);
    if (top) {
      section = top[1];
      continue;
    }
    if (section !== 'packages' && section !== 'snapshots') continue;
    const entry = /^ {2}(\S.*?):\s*(?:\{\s*\})?\s*$/.exec(line);
    if (!entry) continue;
    const name = packageName(entry[1]);
    if (isBanned(name)) found.add(name);
  }
  return [...found];
}

// Compare real paths so a symlinked checkout cannot silently skip the check.
const isMain =
  process.argv[1] !== undefined &&
  realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));

if (isMain) {
  const lockPath = process.argv[2] ?? new URL('../pnpm-lock.yaml', import.meta.url);
  const banned = findBannedPackages(readFileSync(lockPath, 'utf8'));
  if (banned.length > 0) {
    console.error('Privacy check failed. Banned packages in pnpm-lock.yaml:');
    for (const name of banned.sort()) console.error(`  - ${name}`);
    process.exit(1);
  }
  console.log('Privacy check OK');
}
