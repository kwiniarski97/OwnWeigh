import { useRef, useState } from 'react';
import { HelperText, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { DateField, TimeField, toLocalDate } from '../../ui/PickerField';
import { LogSheetFrame } from './LogSheetFrame';
import { getOwnWeight, latestWeightKg, saveWeight, validateWeightInput } from './weight-repo';
import { useCloseSheet } from '../../ui/sheet-context';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function toTime(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function kgText(kg: number): string {
  return String(kg).replace('.', ',');
}

/** Local 'YYYY-MM-DD' + 'HH:mm' -> epoch ms. */
function toEpoch(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [h, min] = time.split(':').map(Number) as [number, number];
  return new Date(y, m - 1, d, h, min, 0, 0).getTime();
}

export function WeightSheet({ editId }: { editId?: string }) {
  const { account, db } = useSession();
  if (!account || !db) return null;
  return <WeightForm db={db} me={account.userId} editId={editId} />;
}

type Initial = { weight: string; at: Date; note: string; found: boolean };

function initialValues(db: AppDb, me: string, editId: string | undefined): Initial {
  if (editId !== undefined) {
    const row = getOwnWeight(db, me, editId);
    if (row === null) return { weight: '', at: new Date(), note: '', found: false };
    return {
      weight: kgText(row.weightKg),
      at: new Date(row.measuredAt),
      note: row.note ?? '',
      found: true,
    };
  }
  const last = latestWeightKg(db, me);
  return { weight: last === null ? '' : kgText(last), at: new Date(), note: '', found: true };
}

function WeightForm({ db, me, editId }: { db: AppDb; me: string; editId?: string }) {
  const { t } = useTranslation();
  const close = useCloseSheet();
  const [initial] = useState(() => initialValues(db, me, editId));
  const [weight, setWeight] = useState(initial.weight);
  const [date, setDate] = useState(() => toLocalDate(initial.at));
  const [time, setTime] = useState(() => toTime(initial.at));
  const [note, setNote] = useState(initial.note);
  const [saveFailed, setSaveFailed] = useState(false);
  const inFlight = useRef(false);
  const valid = validateWeightInput(weight);

  function onSave() {
    if (inFlight.current || valid === null || !initial.found) return;
    inFlight.current = true;
    setSaveFailed(false);
    try {
      // Untouched date/time keep the original instant (seconds included) when editing.
      const unchanged = toLocalDate(initial.at) === date && toTime(initial.at) === time;
      const measuredAt =
        editId !== undefined && unchanged ? initial.at.getTime() : toEpoch(date, time);
      saveWeight(
        db,
        me,
        editId,
        { weightKg: valid, measuredAt, note: note.trim() === '' ? null : note.trim() },
        Date.now(),
      );
      close();
    } catch {
      setSaveFailed(true);
      inFlight.current = false;
    }
  }

  return (
    <LogSheetFrame
      title={t(editId === undefined ? 'log.weight.title' : 'log.weight.editTitle')}
      onSave={onSave}
      values={{ weight, date, time, note }}
      saveDisabled={valid === null || !initial.found}
      deleteEntry={
        editId === undefined || !initial.found ? undefined : { kind: 'weight', id: editId }
      }
    >
      <TextInput
        testID="weight-input"
        mode="outlined"
        label={t('log.weight.label')}
        value={weight}
        onChangeText={setWeight}
        keyboardType="decimal-pad"
        right={<TextInput.Affix text={t('log.weight.unit')} />}
        error={weight !== '' && valid === null}
      />
      <HelperText type="error" visible={weight !== '' && valid === null}>
        {t('log.weight.invalid')}
      </HelperText>
      <DateField label={t('log.date')} value={date} onChange={setDate} />
      <TimeField label={t('log.time')} value={time} onChange={setTime} />
      <TextInput
        testID="note-input"
        mode="outlined"
        label={t('log.note')}
        value={note}
        onChangeText={setNote}
        maxLength={2000}
        multiline
      />
      <HelperText type="error" visible={!initial.found || saveFailed}>
        {t(initial.found ? 'log.saveFailed' : 'log.notFound')}
      </HelperText>
    </LogSheetFrame>
  );
}
