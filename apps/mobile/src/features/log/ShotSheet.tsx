import { useRef, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Chip, HelperText, Text, TextInput } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { SITES, type Site } from '@ow/shared';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { EmptyState } from '../../ui/EmptyState';
import { DateField, TimeField, toLocalDate } from '../../ui/PickerField';
import { toEpoch, toTime } from './datetime';
import { LogSheetFrame } from './LogSheetFrame';
import {
  getOwnShot,
  listActiveMedications,
  saveShot,
  shotDefaults,
  updateShot,
  validateDoseInput,
} from './shot-defaults';
import { useCloseSheet } from '../../ui/sheet-context';

function doseText(mg: number | null): string {
  return mg === null ? '' : String(mg).replace('.', ',');
}

export function ShotSheet({ medicationId, editId }: { medicationId?: string; editId?: string }) {
  const { account, db } = useSession();
  if (!account || !db) return null;
  if (editId !== undefined) return <ShotEdit db={db} me={account.userId} editId={editId} />;
  return <ShotPicker db={db} me={account.userId} medicationId={medicationId} />;
}

function ShotPicker({ db, me, medicationId }: { db: AppDb; me: string; medicationId?: string }) {
  const { t } = useTranslation();
  const [meds] = useState(() => listActiveMedications(db, me));
  const [picked, setPicked] = useState<string | null>(() => {
    if (medicationId !== undefined && meds.some((m) => m.id === medicationId)) return medicationId;
    return meds.length === 1 ? (meds[0]?.id ?? null) : null;
  });

  if (meds.length === 0)
    return (
      <EmptyState
        icon="needle"
        title={t('log.shot.noMedication.title')}
        body={t('log.shot.noMedication.body')}
      />
    );
  const chips =
    meds.length > 1 ? (
      <>
        <Text variant="labelLarge">{t('log.shot.medication')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {meds.map((m) => (
            <Chip
              key={m.id}
              testID={`medication-${m.id}`}
              selected={m.id === picked}
              onPress={() => setPicked(m.id)}
            >
              {m.name}
            </Chip>
          ))}
        </View>
      </>
    ) : null;
  if (picked === null)
    return (
      <View style={{ padding: 24, gap: 12 }}>
        <Text variant="titleLarge">{t('log.shot.title')}</Text>
        {chips}
      </View>
    );
  return <ShotForm key={picked} db={db} me={me} medicationId={picked} header={chips} />;
}

/** Editing: the medication stays fixed, the other fields start from the saved shot. */
function ShotEdit({ db, me, editId }: { db: AppDb; me: string; editId: string }) {
  const { t } = useTranslation();
  const [row] = useState(() => getOwnShot(db, me, editId));
  if (row === null)
    return (
      <View style={{ padding: 24 }}>
        <Text variant="bodyLarge">{t('log.notFound')}</Text>
      </View>
    );
  const parsedSite = SITES.find((s) => s === row.site) ?? SITES[0];
  return (
    <ShotForm
      db={db}
      me={me}
      medicationId={row.medicationId}
      header={null}
      edit={{
        id: editId,
        doseMg: row.doseMg,
        site: parsedSite,
        takenAt: row.takenAt,
        note: row.note ?? '',
      }}
    />
  );
}

type EditInitial = { id: string; doseMg: number; site: Site; takenAt: number; note: string };
type FormProps = {
  db: AppDb;
  me: string;
  medicationId: string;
  header: ReactNode;
  edit?: EditInitial;
};

function ShotForm({ db, me, medicationId, header, edit }: FormProps) {
  const { t } = useTranslation();
  const close = useCloseSheet();
  const [defaults] = useState(() =>
    edit
      ? { doseMg: edit.doseMg, site: edit.site, takenAt: edit.takenAt }
      : shotDefaults(db, me, medicationId, Date.now()),
  );
  const [dose, setDose] = useState(doseText(defaults.doseMg));
  const [site, setSite] = useState<Site>(defaults.site);
  const [date, setDate] = useState(() => toLocalDate(new Date(defaults.takenAt)));
  const [time, setTime] = useState(() => toTime(new Date(defaults.takenAt)));
  const [note, setNote] = useState(edit?.note ?? '');
  const [saveFailed, setSaveFailed] = useState(false);
  const inFlight = useRef(false);
  const valid = validateDoseInput(dose);

  function onSave() {
    if (inFlight.current || valid === null) return;
    inFlight.current = true;
    setSaveFailed(false);
    try {
      const fields = {
        // Untouched date/time keep the original instant (seconds included) when editing.
        takenAt:
          edit &&
          toLocalDate(new Date(edit.takenAt)) === date &&
          toTime(new Date(edit.takenAt)) === time
            ? edit.takenAt
            : toEpoch(date, time),
        doseMg: valid,
        site,
        note: note.trim() === '' ? null : note.trim(),
      };
      if (edit) updateShot(db, me, edit.id, fields, Date.now());
      else saveShot(db, me, { medicationId, ...fields }, Date.now());
      close();
    } catch {
      setSaveFailed(true);
      inFlight.current = false;
    }
  }

  return (
    <LogSheetFrame
      title={t(edit ? 'log.shot.editTitle' : 'log.shot.title')}
      onSave={onSave}
      values={{ dose, site, date, time, note }}
      saveDisabled={valid === null}
      deleteEntry={edit ? { kind: 'shot', id: edit.id } : undefined}
    >
      {header}
      <TextInput
        testID="dose-input"
        mode="outlined"
        label={t('log.shot.dose')}
        value={dose}
        onChangeText={setDose}
        keyboardType="decimal-pad"
        right={<TextInput.Affix text={t('log.shot.unit')} />}
        error={dose !== '' && valid === null}
      />
      <HelperText type="error" visible={dose !== '' && valid === null}>
        {t('log.shot.invalid')}
      </HelperText>
      <Text variant="labelLarge">{t('log.shot.site')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {SITES.map((s) => (
          <Chip key={s} testID={`site-${s}`} selected={s === site} onPress={() => setSite(s)}>
            {!edit && s === defaults.site
              ? t('log.shot.siteSuggested', { site: t(`site.${s}`) })
              : t(`site.${s}`)}
          </Chip>
        ))}
      </View>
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
      <HelperText type="error" visible={saveFailed}>
        {t('log.saveFailed')}
      </HelperText>
    </LogSheetFrame>
  );
}
