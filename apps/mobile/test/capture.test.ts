import { describe, expect, it } from 'vitest';
import {
  capturePhotos,
  fitWithin,
  type CaptureDeps,
  type PickedImage,
} from '../src/features/photos/capture';
import { makeMemoryPhotoFs } from './helpers/photo-fs';

function fakeDeps(picked: PickedImage[], opts: { failOn?: string } = {}) {
  const temps = new Set<string>(picked.map((p) => p.uri));
  const encoded: { uri: string; size: { width: number; height: number } }[] = [];
  const deps: CaptureDeps = {
    pick: async () => picked,
    encode: async (uri, size) => {
      if (uri === opts.failOn) throw new Error('encode failed');
      const out = `${uri}.enc.jpg`;
      temps.add(out);
      encoded.push({ uri, size });
      return { uri: out, ...size };
    },
    readBytes: (uri) => new TextEncoder().encode(`bytes:${uri}`),
    deleteTemp: (uri) => void temps.delete(uri),
  };
  return { deps, temps, encoded };
}

describe('capture', () => {
  it('fitWithin keeps ratio, never upscales, never returns 0', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1500, height: 2000 });
    expect(fitWithin(9000, 1000)).toEqual({ width: 2000, height: 222 });
    expect(fitWithin(1, 1)).toEqual({ width: 1, height: 1 });
    expect(fitWithin(100000, 1)).toEqual({ width: 2000, height: 1 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it('capturePhotos reports the earliest EXIF capture time once, ignoring images without one', async () => {
    const { deps } = fakeDeps([
      { uri: 'tmp/a.jpg', width: 10, height: 10, takenAt: 2000 },
      { uri: 'tmp/b.jpg', width: 10, height: 10 },
      { uri: 'tmp/c.jpg', width: 10, height: 10, takenAt: 1000 },
    ]);
    const seen: number[] = [];
    await capturePhotos(deps, makeMemoryPhotoFs(), 'gallery', (t) => seen.push(t));
    expect(seen).toEqual([1000]);
  });

  it('capturePhotos does not report a time when no image has one', async () => {
    const { deps } = fakeDeps([{ uri: 'tmp/a.jpg', width: 10, height: 10 }]);
    const seen: number[] = [];
    await capturePhotos(deps, makeMemoryPhotoFs(), 'camera', (t) => seen.push(t));
    expect(seen).toEqual([]);
  });

  it('capturePhotos writes each encoded image to staging and deletes temp files', async () => {
    const { deps, temps, encoded } = fakeDeps([
      { uri: 'tmp/a.jpg', width: 4000, height: 3000 },
      { uri: 'tmp/b.jpg', width: 600, height: 800 },
    ]);
    const fs = makeMemoryPhotoFs();
    const photos = await capturePhotos(deps, fs, 'gallery');

    expect(photos).toHaveLength(2);
    expect(photos[0]).toMatchObject({ pose: null, width: 2000, height: 1500 });
    expect(photos[1]).toMatchObject({ pose: null, width: 600, height: 800 });
    expect(photos[0].id).not.toBe(photos[1].id);
    expect(encoded.map((e) => e.size)).toEqual([
      { width: 2000, height: 1500 },
      { width: 600, height: 800 },
    ]);
    expect(new TextDecoder().decode(fs.files.staging.get(photos[0].id))).toBe(
      'bytes:tmp/a.jpg.enc.jpg',
    );
    expect(fs.files.staging.size).toBe(2);
    expect(fs.files.own.size).toBe(0);
    expect(temps.size).toBe(0);
  });

  it('capturePhotos returns [] when the picker is cancelled', async () => {
    const { deps } = fakeDeps([]);
    const fs = makeMemoryPhotoFs();
    await expect(capturePhotos(deps, fs, 'camera')).resolves.toEqual([]);
    expect(fs.files.staging.size).toBe(0);
  });

  it('capturePhotos deletes temp files when encoding fails, and rethrows', async () => {
    const { deps, temps } = fakeDeps(
      [
        { uri: 'tmp/a.jpg', width: 100, height: 100 },
        { uri: 'tmp/b.jpg', width: 100, height: 100 },
        { uri: 'tmp/c.jpg', width: 100, height: 100 },
      ],
      { failOn: 'tmp/b.jpg' },
    );
    const fs = makeMemoryPhotoFs();
    await expect(capturePhotos(deps, fs, 'gallery')).rejects.toThrow('encode failed');
    expect(temps.size).toBe(0);
    // Nothing half-captured is left in staging.
    expect(fs.files.staging.size).toBe(0);
  });
});
