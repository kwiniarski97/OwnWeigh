import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Button, IconButton, Portal, Text } from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { eq } from 'drizzle-orm';
import { useLiveQuery } from 'drizzle-orm/expo-sqlite';
import { useSession } from '../../auth/session';
import { photos, type AppDb } from '../../db/schema';
import { formatDate, formatTime } from '../../i18n/format';
import { useVisibility } from '../../sync/status';
import { useAppTheme } from '../../theme/theme';
import { useBlurSetting } from './blur-setting';
import { usePhotoFile } from './use-photo-file';
import { PhotoContent } from './PhotoThumb';
import { deletePhoto } from './photo-repo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type Row = typeof photos.$inferSelect;

/** Full-screen photo with its pose, date and (for shared photos) the person; my own can be deleted. */
export function PhotoViewer({ id, revealed = false }: { id: string; revealed?: boolean }) {
  const { db } = useSession();
  if (!db) return null;
  return <ViewerContent db={db} id={id} initiallyRevealed={revealed} />;
}

function ViewerContent({
  db,
  id,
  initiallyRevealed,
}: {
  db: AppDb;
  id: string;
  initiallyRevealed: boolean;
}) {
  const q = useLiveQuery(db.select().from(photos).where(eq(photos.id, id)), [id]);
  const row = q.data[0];
  if (!row || row.deletedAt !== null) return <Gone />;
  return <Shown db={db} row={row} initiallyRevealed={initiallyRevealed} />;
}

function Gone() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top + 8 }}>
      <IconButton
        icon="arrow-left"
        accessibilityLabel={t('common.back')}
        onPress={() => router.back()}
      />
      <Text style={{ padding: 24 }}>{t('photos.placeholder.unavailable')}</Text>
    </View>
  );
}

function Shown({
  db,
  row,
  initiallyRevealed,
}: {
  db: AppDb;
  row: Row;
  initiallyRevealed: boolean;
}) {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { account, photoFs } = useSession();
  const visibility = useVisibility();
  const [blur] = useBlurSetting();
  const [revealed, setRevealed] = useState(initiallyRevealed);
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const file = usePhotoFile(row);
  const me = account?.userId ?? '';
  const mine = row.ownerId === me;
  const blurred = blur && !revealed;
  const taken = new Date(row.takenAt);
  const person = mine
    ? null
    : (visibility.find((v) => v.ownerId === row.ownerId)?.displayName ?? null);
  const pose = t(`photos.pose.${row.pose ?? 'none'}`);

  function onDelete() {
    try {
      deletePhoto(db, me, row.id, Date.now());
    } catch {
      setFailed(true);
      return;
    }
    try {
      photoFs?.remove('own', row.id);
    } catch {
      // the sync sweep removes the file later
    }
    setConfirm(false);
    router.back();
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top + 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 16 }}>
        <IconButton
          icon="arrow-left"
          accessibilityLabel={t('common.back')}
          onPress={() => router.back()}
        />
        <View style={{ flex: 1 }}>
          <Text variant="titleMedium">{person ?? pose}</Text>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            {person ? `${pose} · ` : ''}
            {formatDate(taken, i18n.language)} {formatTime(taken, i18n.language)}
          </Text>
        </View>
        {mine ? (
          <IconButton
            testID="photo-viewer-delete"
            icon="delete-outline"
            accessibilityLabel={t('photos.viewer.delete')}
            onPress={() => setConfirm(true)}
          />
        ) : null}
      </View>
      <Pressable
        testID="photo-viewer-image"
        accessibilityLabel={t('photos.label', { pose })}
        accessibilityHint={blurred ? t('photos.reveal') : undefined}
        disabled={!blurred}
        onPress={() => setRevealed(true)}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 8 }}
      >
        <PhotoContent file={file} blurred={blurred} testID="photo-viewer" />
      </Pressable>
      <Portal>
        <Dialog visible={confirm} onDismiss={() => setConfirm(false)}>
          <Dialog.Title>{t('photos.viewer.deleteConfirm')}</Dialog.Title>
          {failed ? (
            <Dialog.Content>
              <Text style={{ color: theme.colors.error }}>{t('timeline.deleteFailed')}</Text>
            </Dialog.Content>
          ) : null}
          <Dialog.Actions>
            <Button onPress={() => setConfirm(false)}>{t('common.cancel')}</Button>
            <Button testID="photo-viewer-confirm-delete" onPress={onDelete}>
              {t('common.delete')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}
