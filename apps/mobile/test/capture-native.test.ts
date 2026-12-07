import { beforeEach, describe, expect, it, vi } from 'vitest';

type FakeResult =
  | { canceled: true; assets: null }
  | { canceled: false; assets: { uri: string; width: number; height: number; exif: null }[] };

type Fake = {
  deleted: string[];
  existing: Set<string>;
  granted: boolean;
  result: FakeResult;
  launches: string[];
};

const m = vi.hoisted((): Fake => ({
  deleted: [],
  existing: new Set(),
  granted: true,
  result: { canceled: true, assets: null },
  launches: [],
}));

vi.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///data/app/cache/' } },
  File: class {
    constructor(public uri: string) {}
    get exists() {
      return m.existing.has(this.uri);
    }
    delete() {
      m.deleted.push(this.uri);
    }
    bytesSync() {
      return new Uint8Array();
    }
  },
}));
vi.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
vi.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: async () => ({ granted: m.granted }),
  launchCameraAsync: async () => {
    m.launches.push('camera');
    return m.result;
  },
  launchImageLibraryAsync: async () => {
    m.launches.push('gallery');
    return m.result;
  },
}));

const { nativeCaptureDeps } = await import('../src/features/photos/capture-native');
const { CameraPermissionError } = await import('../src/features/photos/capture');

beforeEach(() => {
  m.deleted = [];
  m.existing.clear();
  m.granted = true;
  m.result = { canceled: true, assets: null };
  m.launches = [];
});

describe('capture-native', () => {
  it('deleteTemp removes only files in the app cache', () => {
    for (const uri of [
      'file:///data/app/cache/ImagePicker/a.jpg',
      'content://media/external/images/1',
      'file:///storage/emulated/0/DCIM/b.jpg',
      'file:///data/app/cache-other/c.jpg',
    ])
      m.existing.add(uri);
    nativeCaptureDeps.deleteTemp('file:///data/app/cache/ImagePicker/a.jpg');
    nativeCaptureDeps.deleteTemp('content://media/external/images/1');
    nativeCaptureDeps.deleteTemp('file:///storage/emulated/0/DCIM/b.jpg');
    nativeCaptureDeps.deleteTemp('file:///data/app/cache-other/c.jpg');
    nativeCaptureDeps.deleteTemp('file:///data/app/cache/missing.jpg');
    expect(m.deleted).toEqual(['file:///data/app/cache/ImagePicker/a.jpg']);
  });

  it('a refused camera permission throws CameraPermissionError without launching', async () => {
    m.granted = false;
    await expect(nativeCaptureDeps.pick('camera')).rejects.toBeInstanceOf(CameraPermissionError);
    expect(m.launches).toEqual([]);
  });

  it('a cancelled pick returns []', async () => {
    await expect(nativeCaptureDeps.pick('gallery')).resolves.toEqual([]);
  });

  it('returns uri and size of each picked asset', async () => {
    m.result = {
      canceled: false,
      assets: [{ uri: 'file:///data/app/cache/x.jpg', width: 3000, height: 4000, exif: null }],
    };
    await expect(nativeCaptureDeps.pick('camera')).resolves.toEqual([
      { uri: 'file:///data/app/cache/x.jpg', width: 3000, height: 4000 },
    ]);
  });
});
