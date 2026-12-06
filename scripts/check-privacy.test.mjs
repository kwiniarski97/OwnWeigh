import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

  test('flags the extended banned list (prefixes and exact names)', () => {
    expect(findBannedPackages(read('lock-dirty-extra.yaml')).sort()).toEqual([
      '@firebase/app',
      '@logrocket/react-native',
      '@newrelic/browser-agent',
      'appcenter-analytics',
      'dd-trace',
      'mixpanel-react-native',
      'react-native-fbsdk-next',
      'rollbar',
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

describe('CLI', () => {
  const script = fileURLToPath(new URL('./check-privacy.mjs', import.meta.url));
  const scriptsDir = fileURLToPath(new URL('.', import.meta.url));
  const dirty = fileURLToPath(new URL('./fixtures/lock-dirty.yaml', import.meta.url));
  const clean = fileURLToPath(new URL('./fixtures/lock-clean.yaml', import.meta.url));
  const run = (path, lock) => spawnSync(process.execPath, [path, lock], { encoding: 'utf8' });

  test('exits 1 and lists banned names for a dirty lockfile', () => {
    const r = run(script, dirty);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('firebase');
    expect(r.stderr).toContain('@sentry/react-native');
  });

  test('exits 0 for a clean lockfile', () => {
    expect(run(script, clean).status).toBe(0);
  });

  test('still fails when reached through a symlink', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'privacy-'));
    try {
      symlinkSync(scriptsDir, join(tmp, 'scripts'), 'dir');
      const r = run(join(tmp, 'scripts', 'check-privacy.mjs'), dirty);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain('firebase');
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
