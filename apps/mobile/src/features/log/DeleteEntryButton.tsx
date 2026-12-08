import { Alert } from 'react-native';
import { Button } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { useAppTheme } from '../../theme/theme';
import { countSessionPhotos } from '../measurements/sessions-repo';
import { removeOwnFiles } from '../photos/photo-repo';
import { deleteOwnItem } from '../timeline/delete-item';
import type { TimelineItem } from '../timeline/items';

export type DeletableEntry = {
  kind: Exclude<TimelineItem['kind'], 'dose_change'>;
  /** Same id the timeline passes to the edit route (a session id for measurements). */
  id: string;
};

/**
 * "Delete" action of an edit sheet. Asks first (a native alert: the sheet is a native modal, so a Paper
 * dialog would render behind it), then soft-deletes through the same path as the timeline and closes.
 */
export function DeleteEntryButton({ entry }: { entry: DeletableEntry }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const { db, account, photoFs } = useSession();
  if (!db || !account) return null;
  const me = account.userId;

  function remove() {
    try {
      const item = { kind: entry.kind, id: entry.id, ownerId: me } as TimelineItem;
      const { removedPhotoIds } = deleteOwnItem(db!, me, item, Date.now());
      if (photoFs) removeOwnFiles(photoFs, removedPhotoIds);
      router.back();
    } catch {
      Alert.alert(t('timeline.deleteFailed'));
    }
  }

  function confirm() {
    const photoCount = entry.kind === 'measurement' ? countSessionPhotos(db!, me, entry.id) : 0;
    const body =
      t('timeline.confirm.bodyFinal') +
      (photoCount > 0 ? `\n\n${t('timeline.delete.withPhotos', { count: photoCount })}` : '');
    Alert.alert(t('timeline.confirm.title'), body, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: remove },
    ]);
  }

  return (
    <Button
      testID="log-delete"
      icon="trash-can-outline"
      textColor={theme.colors.error}
      onPress={confirm}
    >
      {t('common.delete')}
    </Button>
  );
}
