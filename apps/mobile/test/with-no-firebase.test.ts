import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { applyNoFirebaseGradle, applyNoFirebaseManifest, applyNoFirebaseProguard } =
  require('../plugins/withNoFirebase.js') as {
    applyNoFirebaseGradle: (gradle: string) => string;
    applyNoFirebaseManifest: (manifest: Manifest) => Manifest;
    applyNoFirebaseProguard: (rules: string) => string;
  };

type Component = { $: Record<string, string> };
type Manifest = {
  manifest: {
    $: Record<string, string>;
    application: Record<string, Component[] | Record<string, string>>[];
  };
};

describe('applyNoFirebaseGradle', () => {
  const base = "apply plugin: 'com.android.application'\n\nandroid {\n}\n";
  const out = applyNoFirebaseGradle(base);

  it('keeps the original text and excludes firebase and cloud messaging from every configuration', () => {
    expect(out.startsWith(base)).toBe(true);
    expect(out).toContain('configurations.configureEach');
    expect(out).toContain("exclude group: 'com.google.firebase'");
    expect(out).toContain(
      "exclude group: 'com.google.android.gms', module: 'play-services-cloud-messaging'",
    );
  });

  it('is idempotent', () => {
    expect(applyNoFirebaseGradle(out)).toBe(out);
  });
});

describe('applyNoFirebaseManifest', () => {
  const make = (): Manifest => ({
    manifest: {
      $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' },
      application: [
        {
          $: {},
          service: [{ $: { 'android:name': '.MyService' } }],
        },
      ],
    },
  });

  it('adds the tools namespace and removes the FCM components', () => {
    const out = applyNoFirebaseManifest(make());
    expect(out.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
    const app = out.manifest.application[0] as Record<string, Component[]>;
    const removed = (list: Component[]) =>
      list
        .filter((c: Component) => c.$['tools:node'] === 'remove')
        .map((c: Component) => c.$['android:name']);
    expect(removed(app.service)).toEqual(
      expect.arrayContaining([
        'expo.modules.notifications.service.ExpoFirebaseMessagingService',
        'com.google.firebase.messaging.FirebaseMessagingService',
      ]),
    );
    expect(removed(app.receiver)).toContain('com.google.firebase.iid.FirebaseInstanceIdReceiver');
    expect(removed(app.provider)).toContain('com.google.firebase.provider.FirebaseInitProvider');
    // unrelated components are untouched
    expect(app.service.some((c: Component) => c.$['android:name'] === '.MyService')).toBe(true);
  });

  it('is idempotent', () => {
    const once = applyNoFirebaseManifest(make());
    const twice = applyNoFirebaseManifest(JSON.parse(JSON.stringify(once)) as Manifest);
    expect(twice).toEqual(once);
  });
});

describe('applyNoFirebaseProguard', () => {
  it('adds narrow dontwarn rules once', () => {
    const out = applyNoFirebaseProguard('-keep class a.B\n');
    expect(out).toContain('-dontwarn com.google.firebase.**');
    expect(out).toContain('-dontwarn com.google.android.gms.cloudmessaging.**');
    expect(out).toContain('-dontwarn com.google.android.gms.tasks.**');
    expect(out.startsWith('-keep class a.B\n')).toBe(true);
    expect(applyNoFirebaseProguard(out)).toBe(out);
  });
});
