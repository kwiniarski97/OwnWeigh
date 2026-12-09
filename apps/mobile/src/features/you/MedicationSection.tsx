import { useState } from 'react';
import { View } from 'react-native';
import { Button, Card, HelperText, Text, TextInput } from 'react-native-paper';
import { currentDose, medicationFields, type Schedule } from '@ow/shared';
import { useTranslation } from 'react-i18next';
import type { AppDb, medications } from '../../db/schema';
import { formatMg } from '../../i18n/format';
import { shape } from '../../theme/tokens';
import { useAppTheme } from '../../theme/theme';
import { DateField } from '../../ui/PickerField';
import {
  changeDose,
  setMedicationActive,
  startOfDay,
  updateMedication,
  validateDoseInput,
} from '../medication/medication-repo';
import { ScheduleEditor } from '../medication/ScheduleEditor';
import { useDoseChanges } from '../medication/use-medication';
import { todayLocalDate } from '../profile/profile-repo';
import { DoseHistory } from './DoseHistory';

type Medication = typeof medications.$inferSelect;

/** One medication: current dose, name and schedule editing, active toggle, dose change and history. */
export function MedicationSection({
  db,
  me,
  medication,
}: {
  db: AppDb;
  me: string;
  medication: Medication;
}) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { doseChanges } = useDoseChanges(db, medication.id);
  const [mode, setMode] = useState<'none' | 'edit' | 'dose'>('none');
  const [failed, setFailed] = useState(false);
  const dose = currentDose(doseChanges, Date.now());

  function run(action: () => void) {
    try {
      action();
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  }

  return (
    <Card
      mode="outlined"
      style={{
        backgroundColor: theme.colors.surface,
        borderRadius: shape.md,
        overflow: 'hidden',
      }}
    >
      <Card.Content style={{ gap: 8 }}>
        <Text variant="titleMedium">{medication.name}</Text>
        <Text variant="bodyMedium">
          {dose === null
            ? t('you.medications.noDose')
            : t('you.medications.currentDose', { dose: formatMg(dose) })}
          {medication.active ? '' : ` · ${t('you.medications.inactive')}`}
        </Text>
        {mode === 'edit' ? (
          <EditForm
            medication={medication}
            onCancel={() => setMode('none')}
            onSave={(patch) => {
              if (run(() => updateMedication(db, me, medication.id, patch, Date.now())))
                setMode('none');
            }}
          />
        ) : null}
        {mode === 'dose' ? (
          <DoseForm
            onCancel={() => setMode('none')}
            onSave={(doseMg, effectiveFrom) => {
              if (run(() => changeDose(db, me, medication.id, doseMg, effectiveFrom, Date.now())))
                setMode('none');
            }}
          />
        ) : null}
        {failed ? (
          <HelperText type="error" visible>
            {t('you.medications.saveFailed')}
          </HelperText>
        ) : null}
        {mode === 'none' ? (
          <View style={{ gap: 8 }}>
            <Button mode="contained-tonal" icon="needle" onPress={() => setMode('dose')}>
              {t('you.medications.changeDose')}
            </Button>
            <Button mode="outlined" icon="pencil-outline" onPress={() => setMode('edit')}>
              {t('you.medications.edit')}
            </Button>
            <Button
              mode="text"
              icon={medication.active ? 'pause-circle-outline' : 'play-circle-outline'}
              onPress={() =>
                run(() =>
                  setMedicationActive(db, me, medication.id, !medication.active, Date.now()),
                )
              }
            >
              {medication.active
                ? t('you.medications.markInactive')
                : t('you.medications.markActive')}
            </Button>
          </View>
        ) : null}
        <DoseHistory db={db} me={me} medicationId={medication.id} />
      </Card.Content>
    </Card>
  );
}

function EditForm({
  medication,
  onSave,
  onCancel,
}: {
  medication: Medication;
  onSave: (patch: { name: string; schedule: Schedule }) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(medication.name);
  const [schedule, setSchedule] = useState<Schedule>(medication.schedule);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const n = name.trim();
    if (!medicationFields.name.safeParse(n).success)
      return setError('onboarding.medication.errors.name');
    if (!medicationFields.schedule.safeParse(schedule).success)
      return setError('onboarding.medication.errors.schedule');
    setError(null);
    onSave({ name: n, schedule });
  }

  return (
    <View style={{ gap: 8 }}>
      <TextInput
        mode="outlined"
        label={t('onboarding.medication.name')}
        value={name}
        onChangeText={setName}
      />
      <ScheduleEditor value={schedule} onChange={setSchedule} />
      <HelperText type="error" visible={error !== null}>
        {error ? t(error) : ''}
      </HelperText>
      <Button mode="contained" onPress={submit}>
        {t('you.medications.editSave')}
      </Button>
      <Button mode="text" onPress={onCancel}>
        {t('you.medications.cancel')}
      </Button>
    </View>
  );
}

function DoseForm({
  onSave,
  onCancel,
}: {
  onSave: (doseMg: number, effectiveFrom: number) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [date, setDate] = useState(todayLocalDate());
  const [invalid, setInvalid] = useState(false);

  function submit() {
    const dose = validateDoseInput(text);
    setInvalid(dose === null);
    if (dose !== null) onSave(dose, startOfDay(date));
  }

  return (
    <View style={{ gap: 8 }}>
      <TextInput
        mode="outlined"
        label={t('you.medications.newDose')}
        value={text}
        keyboardType="decimal-pad"
        onChangeText={setText}
        error={invalid}
      />
      <HelperText type="error" visible={invalid}>
        {t('onboarding.medication.errors.dose')}
      </HelperText>
      <DateField label={t('you.medications.effectiveFrom')} value={date} onChange={setDate} />
      <Button mode="contained" onPress={submit}>
        {t('you.medications.doseSave')}
      </Button>
      <Button mode="text" onPress={onCancel}>
        {t('you.medications.cancel')}
      </Button>
    </View>
  );
}
