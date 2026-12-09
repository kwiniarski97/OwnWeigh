import { useRef, useState } from 'react';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import type { PhotoPose } from '@ow/shared';
import { DateField, TimeField, toLocalDate } from '../../ui/PickerField';
import {
  getOwnSession,
  saveMeasurementSession,
  updateMeasurementSession,
} from '../measurements/sessions-repo';
import { addCustomType, validateCmInput } from '../measurements/types-repo';
import { useActiveMeasurementTypes } from '../measurements/use-measurement-types';
import type { PhotoFs } from '../photos/photo-files';
import { commitWithWrite, removeOwnFiles } from '../photos/photo-repo';
import { PhotoPicker, type PickerPhoto } from '../photos/PhotoPicker';
import { useStagedCaptures } from '../photos/use-staged-captures';
import { toEpoch, toTime } from './datetime';
import { LogSheetFrame } from './LogSheetFrame';
import { useCloseSheet } from '../../ui/sheet-context';

export function MeasurementsSheet({ sessionId }: { sessionId?: string }) {
  const { account, db, photoFs } = useSession();
  if (!account || !db || !photoFs) return null;
  return <MeasurementsForm db={db} fs={photoFs} me={account.userId} sessionId={sessionId} />;
}

function cmText(cm: number): string {
  return String(cm).replace('.', ',');
}

const toNew = ({ id, pose, width, height }: PickerPhoto) => ({ id, pose, width, height });

function MeasurementsForm({
  db,
  fs,
  me,
  sessionId,
}: {
  db: AppDb;
  fs: PhotoFs;
  me: string;
  sessionId?: string;
}) {
  const { t } = useTranslation();
  const close = useCloseSheet();
  const { types } = useActiveMeasurementTypes(db, me);
  // Editing loads my session (its time and live entries) once.
  const [group] = useState(() =>
    sessionId === undefined ? null : getOwnSession(db, me, sessionId),
  );
  const [now0] = useState(() => new Date(group?.session.measuredAt ?? Date.now()));
  const [date, setDate] = useState(() => toLocalDate(now0));
  const [time, setTime] = useState(() => toTime(now0));
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries((group?.entries ?? []).map((e) => [e.typeId, cmText(e.valueCm)])),
  );
  // Saved photos come from the session; removing one deletes it only on save.
  const [photoItems, setPhotoItems] = useState<PickerPhoto[]>(() =>
    (group?.photos ?? []).map((p) => ({
      id: p.id,
      pose: p.pose as PhotoPose | null,
      width: p.width,
      height: p.height,
      saved: { ownerId: p.ownerId, fileState: p.fileState },
    })),
  );
  const staged = useStagedCaptures(fs);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const inFlight = useRef(false);

  const filled = types.filter((x) => (texts[x.id] ?? '').trim() !== '');
  const anyInvalid = filled.some((x) => validateCmInput(texts[x.id] ?? '') === null);
  const missing = sessionId !== undefined && group === null;
  const saveDisabled = filled.length === 0 || anyInvalid || missing || capturing;

  function onSave() {
    if (inFlight.current || saveDisabled) return;
    inFlight.current = true;
    setSaveFailed(false);
    try {
      const unchanged = group !== null && toLocalDate(now0) === date && toTime(now0) === time;
      const measuredAt = unchanged ? group.session.measuredAt : toEpoch(date, time);
      const added = photoItems.filter((p) => !p.saved);
      const addedIds = added.map((p) => p.id);
      const removed = commitWithWrite(fs, addedIds, () => write(measuredAt, added));
      staged.committed(addedIds);
      removeOwnFiles(fs, removed);
      close();
    } catch {
      setSaveFailed(true);
      inFlight.current = false;
    }
  }

  /** The DB write of a save; returns the ids of photos it removed. */
  function write(measuredAt: number, added: PickerPhoto[]): string[] {
    if (sessionId !== undefined) {
      // Cleared fields of types that had a value become deletions.
      const had = new Set(group?.entries.map((e) => e.typeId));
      const values = types
        .filter((x) => filled.includes(x) || had.has(x.id))
        .map((x) => ({
          typeId: x.id,
          valueCm: filled.includes(x) ? (validateCmInput(texts[x.id] ?? '') as number) : null,
        }));
      const kept = new Set(photoItems.map((p) => p.id));
      return updateMeasurementSession(
        db,
        me,
        sessionId,
        {
          values,
          measuredAt,
          addPhotos: added.map(toNew),
          removePhotoIds: (group?.photos ?? []).filter((p) => !kept.has(p.id)).map((p) => p.id),
          poses: Object.fromEntries(photoItems.filter((p) => p.saved).map((p) => [p.id, p.pose])),
        },
        Date.now(),
      ).removedPhotoIds;
    } else {
      const values = filled.map((x) => ({
        typeId: x.id,
        valueCm: validateCmInput(texts[x.id] ?? '') as number,
      }));
      saveMeasurementSession(db, me, values, measuredAt, added.map(toNew), Date.now());
      return [];
    }
  }

  function onAddType() {
    try {
      addCustomType(db, me, newName, Date.now());
      setNewName('');
      setAdding(false);
      setSaveFailed(false);
    } catch {
      setSaveFailed(true);
    }
  }

  return (
    <LogSheetFrame
      title={t(sessionId === undefined ? 'log.measurements.title' : 'log.measurements.editTitle')}
      onSave={onSave}
      values={{
        date,
        time,
        // A field typed into and cleared again is no change.
        texts: Object.entries(texts).filter(([, v]) => v.trim() !== ''),
        photos: photoItems.map((p) => [p.id, p.pose]),
      }}
      saveDisabled={saveDisabled}
      deleteEntry={sessionId === undefined ? undefined : { kind: 'measurement', id: sessionId }}
    >
      {types.map((type) => {
        const text = texts[type.id] ?? '';
        const bad = text.trim() !== '' && validateCmInput(text) === null;
        return (
          <TextInput
            key={type.id}
            testID={`measurement-input-${type.id}`}
            mode="outlined"
            label={type.key !== null ? t(`measurement.${type.key}`) : (type.customName ?? '')}
            value={text}
            onChangeText={(v) => setTexts((prev) => ({ ...prev, [type.id]: v }))}
            keyboardType="decimal-pad"
            right={<TextInput.Affix text={t('log.measurements.unit')} />}
            error={bad}
          />
        );
      })}
      <HelperText type="error" visible={anyInvalid}>
        {t('log.measurements.invalid')}
      </HelperText>
      {adding ? (
        <>
          <TextInput
            testID="custom-type-input"
            mode="outlined"
            label={t('log.measurements.customName')}
            value={newName}
            onChangeText={setNewName}
            maxLength={60}
          />
          <Button
            mode="outlined"
            testID="custom-type-add"
            onPress={onAddType}
            disabled={newName.trim() === ''}
          >
            {t('log.measurements.addConfirm')}
          </Button>
        </>
      ) : (
        <Button mode="text" icon="plus" testID="custom-type-open" onPress={() => setAdding(true)}>
          {t('log.measurements.addCustom')}
        </Button>
      )}
      <Text variant="titleMedium">{t('measurements.photos.title')}</Text>
      <PhotoPicker
        fs={fs}
        value={photoItems}
        onBusyChange={setCapturing}
        onChange={(next) => {
          staged.track(next);
          setPhotoItems(next);
        }}
      />
      <DateField label={t('log.date')} value={date} onChange={setDate} />
      <TimeField label={t('log.time')} value={time} onChange={setTime} />
      <HelperText type="error" visible={saveFailed || missing}>
        {t(missing ? 'log.notFound' : 'log.saveFailed')}
      </HelperText>
    </LogSheetFrame>
  );
}
