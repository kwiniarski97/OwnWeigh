import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { useAppTheme } from '../../theme/theme';
import { DateField } from '../../ui/PickerField';
import { EmptyState } from '../../ui/EmptyState';
import {
  createMedication,
  validateMedicationForm,
  type MedicationErrors,
  type MedicationForm,
} from '../medication/medication-repo';
import { ScheduleEditor } from '../medication/ScheduleEditor';
import { useMedications } from '../medication/use-medication';
import { todayLocalDate } from '../profile/profile-repo';
import { MedicationSection } from './MedicationSection';

export function MedicationsScreen() {
  const { account, db } = useSession();
  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;
  return <List db={db} me={account.userId} />;
}

function List({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { medications, loaded } = useMedications(db, me);
  const [adding, setAdding] = useState(false);
  if (!loaded) return null;

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 16 }}
    >
      <Text variant="headlineSmall">{t('you.medications.title')}</Text>
      {medications.length === 0 && !adding ? (
        <EmptyState
          icon="needle"
          title={t('you.medications.empty')}
          body={t('you.medications.emptyBody')}
          actionLabel={t('you.medications.add')}
          onAction={() => setAdding(true)}
        />
      ) : null}
      {medications.map((m) => (
        <MedicationSection key={m.id} db={db} me={me} medication={m} />
      ))}
      {adding ? (
        <AddMedication db={db} me={me} onDone={() => setAdding(false)} />
      ) : medications.length > 0 ? (
        <Button mode="outlined" icon="plus" onPress={() => setAdding(true)}>
          {t('you.medications.add')}
        </Button>
      ) : null}
    </ScrollView>
  );
}

function AddMedication({ db, me, onDone }: { db: AppDb; me: string; onDone: () => void }) {
  const { t } = useTranslation();
  const [form, setForm] = useState<MedicationForm>({
    name: '',
    doseMg: '',
    startedOn: todayLocalDate(),
    schedule: { type: 'weekly', weekday: 7, time: '18:00' },
  });
  const [errors, setErrors] = useState<MedicationErrors>({});
  const [failed, setFailed] = useState(false);

  function onSave() {
    setFailed(false);
    const checked = validateMedicationForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    try {
      createMedication(db, me, checked.value, Date.now());
      onDone();
    } catch {
      setFailed(true);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Text variant="titleMedium">{t('you.medications.addTitle')}</Text>
      <TextInput
        mode="outlined"
        label={t('onboarding.medication.name')}
        value={form.name}
        onChangeText={(name) => setForm((f) => ({ ...f, name }))}
        error={errors.name !== undefined}
      />
      <HelperText type="error" visible={errors.name !== undefined}>
        {errors.name ? t(errors.name) : ''}
      </HelperText>
      <TextInput
        mode="outlined"
        label={t('onboarding.medication.doseMg')}
        value={form.doseMg}
        keyboardType="decimal-pad"
        onChangeText={(doseMg) => setForm((f) => ({ ...f, doseMg }))}
        error={errors.doseMg !== undefined}
      />
      <HelperText type="error" visible={errors.doseMg !== undefined}>
        {errors.doseMg ? t(errors.doseMg) : ''}
      </HelperText>
      <DateField
        label={t('onboarding.medication.startedOn')}
        value={form.startedOn}
        onChange={(startedOn) => setForm((f) => ({ ...f, startedOn }))}
      />
      <ScheduleEditor
        value={form.schedule}
        onChange={(schedule) => setForm((f) => ({ ...f, schedule }))}
      />
      <HelperText type="error" visible={errors.schedule !== undefined}>
        {errors.schedule ? t(errors.schedule) : ''}
      </HelperText>
      <HelperText type="error" visible={failed}>
        {t('onboarding.medication.errors.saveFailed')}
      </HelperText>
      <Button mode="contained" onPress={onSave}>
        {t('common.save')}
      </Button>
      <Button mode="text" onPress={onDone}>
        {t('you.medications.cancel')}
      </Button>
    </View>
  );
}
