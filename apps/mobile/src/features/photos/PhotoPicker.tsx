import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, Chip, HelperText, IconButton, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { PHOTO_POSES, type PhotoPose } from '@ow/shared';
import type { FileState } from '../../db/schema';
import { useLock } from '../../lock/LockProvider';
import type { NewPhoto } from '../measurements/sessions-repo';
import { useBlurSetting } from './blur-setting';
import { CameraPermissionError, capturePhotos, type PhotoSource } from './capture';
import { nativeCaptureDeps } from './capture-native';
import type { PhotoFileStatus } from './ensure-file';
import type { PhotoFs } from './photo-files';
import { discardStagedPhotos } from './photo-repo';
import { PhotoContent, PhotoThumb, thumbBox } from './PhotoThumb';

/**
 * A photo in a form: a new capture (file in staging, no `saved`) or a saved one (`saved` set; its file may
 * still need a download on this phone).
 */
export type PickerPhoto = NewPhoto & {
  saved?: { ownerId: string; fileState: FileState | null };
};

const THUMB = 96;
const POSES: (PhotoPose | null)[] = [...PHOTO_POSES, null];

/**
 * "Dodaj zdjęcie" with camera and gallery buttons, then each photo with a pose chip row and a remove button.
 * New captures are written to staging; the form that owns `value` commits or discards them.
 */
export function PhotoPicker({
  fs,
  value,
  onChange,
  onBusyChange,
  onTakenAt,
}: {
  fs: PhotoFs;
  value: PickerPhoto[];
  onChange: (next: PickerPhoto[]) => void;
  /** True while a pick or re-encode runs; the form keeps Save disabled until it ends. */
  onBusyChange?: (busy: boolean) => void;
  /** The earliest EXIF capture time (epoch ms) of a gallery pick that has one. */
  onTakenAt?: (takenAt: number) => void;
}) {
  const { t } = useTranslation();
  const { holdWhile } = useLock();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'permissionDenied' | 'failed' | null>(null);
  const mounted = useRef(true);
  // A ref, so a double tap before the next render can't start a second pick.
  const busyRef = useRef(false);
  // The latest list, so a capture that resolves later appends to what is there then.
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function add(source: PhotoSource) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError(null);
    try {
      // The camera and the gallery put the app in the background: a hold keeps that from locking it
      // (and the staging write from failing). The hold also covers the re-encode and the write, since the
      // pick can resolve before the app reports it is active again.
      const added = await holdWhile(
        capturePhotos(nativeCaptureDeps, fs, source, (at) => {
          if (mounted.current) onTakenAt?.(at);
        }),
      );
      if (!mounted.current) {
        // The form closed while the picker was open: nothing will commit these.
        discardStagedPhotos(
          fs,
          added.map((p) => p.id),
        );
        return;
      }
      if (added.length > 0) onChange([...latest.current, ...added]);
    } catch (err) {
      if (mounted.current)
        setError(err instanceof CameraPermissionError ? 'permissionDenied' : 'failed');
    } finally {
      busyRef.current = false;
      if (mounted.current) {
        setBusy(false);
        onBusyChange?.(false);
      }
    }
  }

  const setPose = (id: string, pose: PhotoPose | null) =>
    onChange(value.map((p) => (p.id === id ? { ...p, pose } : p)));

  return (
    <View style={{ gap: 8 }}>
      <Text variant="titleMedium">{t('photos.add.title')}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          mode="outlined"
          icon="camera-outline"
          testID="photo-add-camera"
          onPress={() => void add('camera')}
          disabled={busy}
        >
          {t('photos.add.camera')}
        </Button>
        <Button
          mode="outlined"
          icon="image-outline"
          testID="photo-add-gallery"
          onPress={() => void add('gallery')}
          disabled={busy}
        >
          {t('photos.add.gallery')}
        </Button>
      </View>
      <HelperText type="error" visible={error !== null}>
        {error !== null ? t(`photos.add.${error}`) : ''}
      </HelperText>
      {value.map((photo) => (
        <View key={photo.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
          {photo.saved ? (
            <PhotoThumb photo={{ ...photo, ...photo.saved }} size={THUMB} />
          ) : (
            <StagedThumb photo={photo} fs={fs} />
          )}
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {POSES.map((pose) => {
              const key = pose ?? 'none';
              return (
                <Chip
                  key={key}
                  testID={`photo-pose-${photo.id}-${key}`}
                  selected={photo.pose === pose}
                  compact
                  onPress={() => setPose(photo.id, pose)}
                >
                  {t(`photos.pose.${key}`)}
                </Chip>
              );
            })}
          </View>
          <IconButton
            icon="close"
            testID={`photo-remove-${photo.id}`}
            accessibilityLabel={t('photos.remove')}
            onPress={() => onChange(value.filter((p) => p.id !== photo.id))}
          />
        </View>
      ))}
    </View>
  );
}

/**
 * A capture's thumbnail from its staging file; follows the blur setting like every other photo. The uri
 * is resolved again on every lock status change and views epoch: locking (and going to the background)
 * deletes the decrypted view file of a sealed capture, and while locked it cannot be shown at all.
 */
function StagedThumb({ photo, fs }: { photo: PickerPhoto; fs: PhotoFs }) {
  const { t } = useTranslation();
  const { status: lock, viewsEpoch } = useLock();
  const file = useMemo((): PhotoFileStatus => {
    // dependencies only: the same fs call gives a new answer after a lock change or a purge
    void lock;
    void viewsEpoch;
    try {
      return { state: 'ready', uri: fs.uri('staging', photo.id) };
    } catch {
      return { state: 'unavailable' };
    }
  }, [fs, photo.id, lock, viewsEpoch]);
  const [blur] = useBlurSetting();
  const [revealed, setRevealed] = useState(false);
  const blurred = blur && !revealed;
  const pose = t(`photos.pose.${photo.pose ?? 'none'}`);
  return (
    <Pressable
      accessibilityRole={blurred ? 'button' : 'image'}
      accessibilityLabel={t('photos.label', { pose })}
      accessibilityHint={blurred ? t('photos.reveal') : undefined}
      onPress={() => setRevealed(true)}
      style={{ ...thumbBox(photo.width, photo.height, THUMB), borderRadius: 8, overflow: 'hidden' }}
    >
      <PhotoContent file={file} blurred={blurred} testID={`photo-picked-${photo.id}`} />
    </Pressable>
  );
}
