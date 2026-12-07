import { useRef, useState } from 'react';
import { Button, HelperText, TextInput } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { DateField, TimeField, toLocalDate } from '../../ui/PickerField';
import {
  getOwnSession,
  saveMeasurementSession,
  updateMeasurementSession,
} from '../measurements/sessions-repo';
import { addCustomType, validateCmInput } from '../measurements/types-repo';
import { useActiveMeasurementTypes } from '../measurements/use-measurement-types';
import { toEpoch, toTime } from './datetime';
import { LogSheetFrame } from './LogSheetFrame';

export function MeasurementsSheet({ sessionId }: { sessionId?: string }) {
  const { account, db } = useSession();
  if (!account || !db) return null;
  return <MeasurementsForm db={db} me={account.userId} sessionId={sessionId} />;
}

function cmText(cm: number): string {
  return String(cm).replace('.', ',');
}

function MeasurementsForm({ db, me, sessionId }: { db: AppDb; me: string; sessionId?: string }) {
  const { t } = useTranslation();
  const router = useRouter();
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
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const inFlight = useRef(false);

  const filled = types.filter((x) => (texts[x.id] ?? '').trim() !== '');
  const anyInvalid = filled.some((x) => validateCmInput(texts[x.id] ?? '') === null);
  const missing = sessionId !== undefined && group === null;
  const saveDisabled = filled.length === 0 || anyInvalid || missing;

  function onSave() {
    if (inFlight.current || saveDisabled) return;
    inFlight.current = true;
    setSaveFailed(false);
    try {
      const unchanged = group !== null && toLocalDate(now0) === date && toTime(now0) === time;
      const measuredAt = unchanged ? group.session.measuredAt : toEpoch(date, time);
      if (sessionId !== undefined) {
        // Cleared fields of types that had a value become deletions.
        const had = new Set(group?.entries.map((e) => e.typeId));
        const values = types
          .filter((x) => filled.includes(x) || had.has(x.id))
          .map((x) => ({
            typeId: x.id,
            valueCm: filled.includes(x) ? (validateCmInput(texts[x.id] ?? '') as number) : null,
          }));
        // Photos come to this form with the photo picker (photos plan, Task 14).
        updateMeasurementSession(
          db,
          me,
          sessionId,
          { values, measuredAt, addPhotos: [], removePhotoIds: [] },
          Date.now(),
        );
      } else {
        const values = filled.map((x) => ({
          typeId: x.id,
          valueCm: validateCmInput(texts[x.id] ?? '') as number,
        }));
        saveMeasurementSession(db, me, values, measuredAt, [], Date.now());
      }
      router.back();
    } catch {
      setSaveFailed(true);
      inFlight.current = false;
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
      saveDisabled={saveDisabled}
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
      <DateField label={t('log.date')} value={date} onChange={setDate} />
      <TimeField label={t('log.time')} value={time} onChange={setTime} />
      <HelperText type="error" visible={saveFailed || missing}>
        {t(missing ? 'log.notFound' : 'log.saveFailed')}
      </HelperText>
    </LogSheetFrame>
  );
}
