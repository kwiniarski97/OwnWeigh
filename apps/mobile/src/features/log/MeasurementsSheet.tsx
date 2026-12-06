import { useRef, useState } from 'react';
import { Button, HelperText, TextInput } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { DateField, TimeField, toLocalDate } from '../../ui/PickerField';
import { addCustomType, saveMeasurements, validateCmInput } from '../measurements/types-repo';
import { useActiveMeasurementTypes } from '../measurements/use-measurement-types';
import { LogSheetFrame } from './LogSheetFrame';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Local 'YYYY-MM-DD' + 'HH:mm' -> epoch ms. */
function toEpoch(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [h, min] = time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, h, min, 0, 0).getTime();
}

export function MeasurementsSheet() {
  const { account, db } = useSession();
  if (!account || !db) return null;
  return <MeasurementsForm db={db} me={account.userId} />;
}

function MeasurementsForm({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { types } = useActiveMeasurementTypes(db, me);
  const [now0] = useState(() => new Date());
  const [date, setDate] = useState(() => toLocalDate(now0));
  const [time, setTime] = useState(() => toTime(now0));
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const inFlight = useRef(false);

  const filled = types.filter((x) => (texts[x.id] ?? '').trim() !== '');
  const anyInvalid = filled.some((x) => validateCmInput(texts[x.id] ?? '') === null);
  const saveDisabled = filled.length === 0 || anyInvalid;

  function onSave() {
    if (inFlight.current || saveDisabled) return;
    inFlight.current = true;
    setSaveFailed(false);
    try {
      const values = filled.map((x) => ({
        typeId: x.id,
        valueCm: validateCmInput(texts[x.id] ?? '') as number,
      }));
      saveMeasurements(db, me, values, toEpoch(date, time), Date.now());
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
    <LogSheetFrame title={t('log.measurements.title')} onSave={onSave} saveDisabled={saveDisabled}>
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
      <HelperText type="error" visible={saveFailed}>
        {t('log.saveFailed')}
      </HelperText>
    </LogSheetFrame>
  );
}
