import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import {
  CameraPermissionError,
  JPEG_QUALITY,
  type CaptureDeps,
  type PickedImage,
  type PhotoSource,
} from './capture';
import { parseExifDate } from './exif-date';

async function pick(source: PhotoSource): Promise<PickedImage[]> {
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    // launchCameraAsync rejects without CAMERA; asking first lets the UI tell a refusal from a failure.
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) throw new CameraPermissionError();
    result = await ImagePicker.launchCameraAsync({ exif: false, allowsEditing: false, quality: 1 });
  } else {
    // The Android photo picker: no media permission needed.
    result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      // Only the capture time is read from it; the re-encode in `encode` drops all EXIF from the saved file.
      exif: true,
    });
  }
  if (result.canceled) return [];
  return result.assets.map((a) => ({
    uri: a.uri,
    width: a.width,
    height: a.height,
    takenAt: parseExifDate(a.exif?.DateTimeOriginal),
  }));
}

async function encode(
  uri: string,
  size: { width: number; height: number },
): Promise<{ uri: string; width: number; height: number }> {
  // Downsample while decoding (a 50+ MP photo would not fit in memory at full size). Both sides get the
  // longest-side bound, so the ratio comes from the decoded, already-rotated pixels and never stretches
  // even if the picker's width/height disagree with them. The manipulator never upscales.
  const bound = Math.max(size.width, size.height);
  const context = ImageManipulator.manipulate(uri, { maxWidth: bound, maxHeight: bound });
  try {
    const image = await context.renderAsync();
    try {
      // Re-encoding drops all EXIF, GPS included.
      const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: JPEG_QUALITY });
      return { uri: saved.uri, width: saved.width, height: saved.height };
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}

function readBytes(uri: string): Uint8Array {
  return new File(uri).bytesSync();
}

/** Deletes only the app's own cache files: never a content:// URI or anything outside the cache. */
function deleteTemp(uri: string): void {
  const cache = Paths.cache.uri.endsWith('/') ? Paths.cache.uri : `${Paths.cache.uri}/`;
  if (!uri.startsWith(cache)) return;
  const f = new File(uri);
  if (f.exists) f.delete();
}

export const nativeCaptureDeps: CaptureDeps = { pick, encode, readBytes, deleteTemp };
