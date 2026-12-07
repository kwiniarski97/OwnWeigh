import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { ActivityIndicator, Icon, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import type { PhotoPose } from '@ow/shared';
import type { FileState } from '../../db/schema';
import { useAppTheme } from '../../theme/theme';
import { useBlurSetting } from './blur-setting';
import type { PhotoFileStatus } from './ensure-file';
import { usePhotoFile } from './use-photo-file';

export const BLUR_RADIUS = 20;

export type ThumbPhoto = {
  id: string;
  ownerId: string;
  width: number;
  height: number;
  pose: PhotoPose | null;
  fileState?: FileState | null;
};

/** The record's aspect ratio scaled so its longest side is `size`. */
export function thumbBox(width: number, height: number, size: number) {
  const scale = size / Math.max(width, height, 1);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * A photo thumbnail. With blur on, the first tap reveals it (until this screen unmounts); once revealed,
 * a tap calls onPress and a long press blurs it again.
 */
export function PhotoThumb({
  photo,
  size,
  onPress,
}: {
  photo: ThumbPhoto;
  size: number;
  onPress?: () => void;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const [blur] = useBlurSetting();
  const [revealed, setRevealed] = useState(false);
  const file = usePhotoFile(photo);
  const blurred = blur && !revealed;
  const box = thumbBox(photo.width, photo.height, size);
  const pose = t(`photos.pose.${photo.pose ?? 'none'}`);
  return (
    <Pressable
      testID={`photo-thumb-${photo.id}`}
      accessibilityRole={blurred ? 'button' : onPress ? 'imagebutton' : 'image'}
      accessibilityLabel={t('photos.label', { pose })}
      accessibilityHint={blurred ? t('photos.reveal') : undefined}
      onPress={() => {
        if (blurred) setRevealed(true);
        else onPress?.();
      }}
      // Long press hides a revealed photo again (only while blur is on). The handler must stay attached
      // after it fires: Pressability only suppresses onPress on release if onLongPress is still set,
      // otherwise the release counts as a tap and reveals the photo again.
      onLongPress={blur ? () => setRevealed(false) : undefined}
      style={{
        ...box,
        borderRadius: 8,
        overflow: 'hidden',
        backgroundColor: theme.colors.surfaceVariant,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <PhotoContent file={file} blurred={blurred} testID={`photo-thumb-${photo.id}`} />
    </Pressable>
  );
}

/** The image (or its placeholder) filling its parent, with the eye icon while blurred. */
export function PhotoContent({
  file,
  blurred,
  testID,
}: {
  file: PhotoFileStatus;
  blurred: boolean;
  /** Base id: the image gets `<id>-image`, the eye icon `<id>-blurred`. */
  testID: string;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  if (file.state === 'loading') return <ActivityIndicator size="small" />;
  if (file.state !== 'ready') {
    return (
      <Text
        variant="labelSmall"
        style={{ padding: 4, textAlign: 'center', color: theme.colors.onSurfaceVariant }}
      >
        {t(`photos.placeholder.${file.state}`)}
      </Text>
    );
  }
  return (
    <>
      <Image
        testID={`${testID}-image`}
        source={{ uri: file.uri }}
        blurRadius={blurred ? BLUR_RADIUS : undefined}
        resizeMode="contain"
        style={{ width: '100%', height: '100%' }}
      />
      {blurred ? (
        <View
          testID={`${testID}-blurred`}
          style={{ position: 'absolute', alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon source="eye-off-outline" size={24} color={theme.colors.onSurface} />
        </View>
      ) : null}
    </>
  );
}
