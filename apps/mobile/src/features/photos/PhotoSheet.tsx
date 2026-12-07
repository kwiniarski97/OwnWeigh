import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { HelperText } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { DateField, TimeField, toLocalDate } from '../../ui/PickerField';
import { toEpoch, toTime } from '../log/datetime';
import { LogSheetFrame } from '../log/LogSheetFrame';
import type { PhotoFs } from './photo-files';
import {
  commitWithWrite,
  discardStagedPhotos,
  getOwnPhotoGroup,
  savePhotos,
  updatePhotoGroup,
} from './photo-repo';
import { PhotoPicker, type PickerPhoto } from './PhotoPicker';

/** Standalone photos: new (no editId) or editing the group of my photo `editId`. */
export function PhotoSheet({ editId }: { editId?: string }) {
  const { account, db, photoFs } = useSession();
  if (!account || !db || !photoFs) return null;
  return <PhotoForm db={db} fs={photoFs} me={account.userId} editId={editId} />;
}

const toNew = ({ id, pose, width, height }: PickerPhoto) => ({ id, pose, width, height });

function PhotoForm({
  db,
  fs,
  me,
  editId,
}: {
  db: AppDb;
  fs: PhotoFs;
  me: string;
  editId?: string;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const [group] = useState(() => (editId === undefined ? null : getOwnPhotoGroup(db, me, editId)));
  const [at0] = useState(() => new Date(group?.takenAt ?? Date.now()));
  const [date, setDate] = useState(() => toLocalDate(at0));
  const [time, setTime] = useState(() => toTime(at0));
  const [items, setItems] = useState<PickerPhoto[]>(() =>
    (group?.photos ?? []).map((p) => ({
      id: p.id,
      pose: p.pose as PickerPhoto['pose'],
      width: p.width,
      height: p.height,
      saved: { ownerId: p.ownerId, fileState: p.fileState },
    })),
  );
  const [saveFailed, setSaveFailed] = useState(false);
  const inFlight = useRef(false);
  // Every capture of this form that is still in staging; whatever is left at unmount is discarded.
  const staged = useRef(new Set<string>());
  useEffect(() => {
    const pending = staged.current;
    return () => discardStagedPhotos(fs, [...pending]);
  }, [fs]);

  const missing = editId !== undefined && group === null;
  const saveDisabled = items.length === 0 || missing;

  function onChange(next: PickerPhoto[]) {
    for (const p of next) if (!p.saved) staged.current.add(p.id);
    setItems(next);
  }

  function onSave() {
    if (inFlight.current || saveDisabled) return;
    inFlight.current = true;
    setSaveFailed(false);
    try {
      const unchanged = group !== null && toLocalDate(at0) === date && toTime(at0) === time;
      const takenAt = unchanged ? group.takenAt : toEpoch(date, time);
      const added = items.filter((p) => !p.saved);
      const addedIds = added.map((p) => p.id);
      const removed = commitWithWrite(fs, addedIds, () => {
        if (editId === undefined) {
          savePhotos(db, me, added.map(toNew), takenAt, Date.now());
          return [];
        }
        const kept = new Set(items.map((p) => p.id));
        return updatePhotoGroup(
          db,
          me,
          editId,
          {
            takenAt,
            poses: Object.fromEntries(items.filter((p) => p.saved).map((p) => [p.id, p.pose])),
            removePhotoIds: (group?.photos ?? []).filter((p) => !kept.has(p.id)).map((p) => p.id),
            addPhotos: added.map(toNew),
          },
          Date.now(),
        ).removedPhotoIds;
      });
      for (const id of addedIds) staged.current.delete(id);
      for (const id of removed) fs.remove('own', id);
      AccessibilityInfo.announceForAccessibility(t('photos.sheet.saved'));
      router.back();
    } catch {
      setSaveFailed(true);
      inFlight.current = false;
    }
  }

  return (
    <LogSheetFrame
      title={t(editId === undefined ? 'photos.sheet.title' : 'photos.sheet.editTitle')}
      onSave={onSave}
      saveDisabled={saveDisabled}
    >
      <PhotoPicker fs={fs} value={items} onChange={onChange} />
      <DateField label={t('log.date')} value={date} onChange={setDate} />
      <TimeField label={t('log.time')} value={time} onChange={setTime} />
      <HelperText type="error" visible={saveFailed || missing}>
        {t(missing ? 'log.notFound' : 'log.saveFailed')}
      </HelperText>
    </LogSheetFrame>
  );
}
