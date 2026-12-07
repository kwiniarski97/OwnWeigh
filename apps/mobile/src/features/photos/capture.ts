import { newId } from '@ow/shared';
import type { NewPhoto } from '../measurements/sessions-repo';
import type { PhotoFs } from './photo-files';

export const MAX_SIDE = 2000;
export const JPEG_QUALITY = 0.85;

/** Scales (w, h) so the longest side is at most `max`. Keeps the ratio, never upscales, never returns 0. */
export function fitWithin(w: number, h: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(w, h));
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

/** `takenAt`: epoch ms from the photo's EXIF capture time, when it has one. */
export type PickedImage = { uri: string; width: number; height: number; takenAt?: number };

export type PhotoSource = 'camera' | 'gallery';

export type CaptureDeps = {
  /** [] when cancelled. */
  pick(source: PhotoSource): Promise<PickedImage[]>;
  encode(
    uri: string,
    size: { width: number; height: number },
  ): Promise<{ uri: string; width: number; height: number }>;
  readBytes(uri: string): Uint8Array;
  deleteTemp(uri: string): void;
};

/** The user refused the camera permission (thrown by the native pick). */
export class CameraPermissionError extends Error {
  constructor() {
    super('camera permission denied');
    this.name = 'CameraPermissionError';
  }
}

/**
 * Picks, re-encodes, writes each image to staging under a new UUIDv7 id; returns NewPhoto (pose null).
 * Every temp file (picked and encoded) is deleted, even on failure. If one image fails, the ones
 * already staged by this call are removed too, and the error is rethrown.
 */
export async function capturePhotos(
  deps: CaptureDeps,
  fs: PhotoFs,
  source: PhotoSource,
  /** Called once with the earliest EXIF capture time among the picked images, if any has one. */
  onTakenAt?: (takenAt: number) => void,
): Promise<NewPhoto[]> {
  const picked = await deps.pick(source);
  const times = picked.flatMap((p) => (p.takenAt === undefined ? [] : [p.takenAt]));
  if (times.length > 0) onTakenAt?.(Math.min(...times));
  const out: NewPhoto[] = [];
  try {
    for (const image of picked) {
      let encodedUri: string | undefined;
      try {
        const encoded = await deps.encode(image.uri, fitWithin(image.width, image.height));
        encodedUri = encoded.uri;
        const id = newId();
        fs.write('staging', id, deps.readBytes(encoded.uri));
        out.push({ id, pose: null, width: encoded.width, height: encoded.height });
      } finally {
        if (encodedUri !== undefined) deleteQuietly(deps, encodedUri);
      }
    }
  } catch (err) {
    for (const p of out) {
      try {
        fs.remove('staging', p.id);
      } catch {
        // staging is cleared on the next activation anyway
      }
    }
    throw err;
  } finally {
    for (const image of picked) deleteQuietly(deps, image.uri);
  }
  return out;
}

function deleteQuietly(deps: CaptureDeps, uri: string): void {
  try {
    deps.deleteTemp(uri);
  } catch {
    // a temp file that can't be deleted must not hide the result or the real error
  }
}
