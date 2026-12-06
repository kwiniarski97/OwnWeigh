import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { findBannedPackages } from './check-privacy.mjs';

const read = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

describe('findBannedPackages', () => {
  test('flags banned packages anywhere in the lockfile', () => {
    expect(findBannedPackages(read('lock-dirty.yaml')).sort()).toEqual([
      '@react-native-community/netinfo',
      '@sentry/react-native',
      'expo-updates',
      'firebase',
    ]);
  });

  test('clean lockfile passes, including near-miss names', () => {
    expect(findBannedPackages(read('lock-clean.yaml'))).toEqual([]);
  });

  test('handles quoted, peer-suffixed and legacy key forms', () => {
    const lock = [
      'packages:',
      "  '@bugsnag/core@7.0.0(react@19.0.0)':",
      '    resolution: {}',
      '  /posthog-react-native/4.0.0:',
      '    resolution: {}',
      '  /@datadog/mobile-react-native/2.0.0:',
      '    resolution: {}',
      '  mixpanel@1.0.0:',
      '    resolution: {}',
    ].join('\n');
    expect(findBannedPackages(lock).sort()).toEqual([
      '@bugsnag/core',
      '@datadog/mobile-react-native',
      'mixpanel',
      'posthog-react-native',
    ]);
  });

  test('ignores banned names outside packages and snapshots', () => {
    const lock = [
      'importers:',
      '  apps/mobile:',
      '    dependencies:',
      '      firebase:',
      '        version: 1.0.0',
      '',
    ].join('\n');
    expect(findBannedPackages(lock)).toEqual([]);
  });

  test('matches exact names, not substrings', () => {
    const lock =
      'packages:\n  firebase-tools@1.0.0:\n    resolution: {}\n  expo-updates-interface@1.0.0:\n    resolution: {}\n';
    expect(findBannedPackages(lock)).toEqual([]);
  });
});
