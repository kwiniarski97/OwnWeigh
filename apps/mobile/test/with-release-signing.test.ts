import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { applyReleaseSigning } = require('../plugins/withReleaseSigning.js') as {
  applyReleaseSigning: (gradle: string) => string;
};

// The block React Native's template generates (signing parts only).
const TEMPLATE = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            // Caution! In production, you need to generate your own keystore file.
            signingConfig signingConfigs.debug
            minifyEnabled true
        }
    }
}
`;

function releaseBlock(gradle: string): string {
  const types = gradle.slice(gradle.indexOf('buildTypes {'));
  return types.slice(types.indexOf('release {'));
}

describe('applyReleaseSigning', () => {
  const out = applyReleaseSigning(TEMPLATE);

  it('adds a release signingConfig next to the debug one', () => {
    expect(out).toMatch(/signingConfigs \{[\s\S]*debug \{[\s\S]*\n {8}release \{/);
    expect(out).toContain("storePassword 'android'");
  });

  it('reads all four values from Gradle properties first, then the environment', () => {
    for (const name of [
      'OW_KEYSTORE_PATH',
      'OW_KEYSTORE_PASSWORD',
      'OW_KEY_ALIAS',
      'OW_KEY_PASSWORD',
    ]) {
      expect(out).toContain(name);
    }
    expect(out).toContain('findProperty(name)');
    expect(out.indexOf('findProperty(name)')).toBeLessThan(out.indexOf('System.getenv(name)'));
  });

  it('points the release build type at it and leaves debug on the debug key', () => {
    expect(releaseBlock(out)).toContain('signingConfig signingConfigs.release');
    expect(releaseBlock(out)).not.toContain('signingConfigs.debug');
    expect(out).toMatch(/debug \{\s+signingConfig signingConfigs\.debug/);
  });

  it('fails only for release tasks, naming the missing properties', () => {
    expect(out).toContain('taskGraph.whenReady');
    expect(out).toContain('GradleException');
    expect(out).toMatch(/missing\.join/);
  });

  it('is idempotent', () => {
    expect(applyReleaseSigning(out)).toBe(out);
  });

  it('works on the generated template of the current prebuild', () => {
    const real = readFileSync(new URL('./fixtures/rn-build.gradle', import.meta.url), 'utf8');
    const once = applyReleaseSigning(real);
    expect(once).toContain('signingConfig signingConfigs.release');
    expect(applyReleaseSigning(once)).toBe(once);
  });

  it('throws on a drifted template instead of silently keeping the debug key', () => {
    expect(() => applyReleaseSigning(TEMPLATE.replace('signingConfigs {', 'signing {'))).toThrow(
      /signingConfigs/,
    );
    expect(() => applyReleaseSigning(TEMPLATE.replace('buildTypes {', 'types {'))).toThrow(
      /buildTypes/,
    );
    expect(() =>
      applyReleaseSigning(TEMPLATE.replace('        release {', '        prod {')),
    ).toThrow(/release/);
    expect(() => applyReleaseSigning(TEMPLATE.replace('android {', 'droid {'))).toThrow(/android/);
  });
});
