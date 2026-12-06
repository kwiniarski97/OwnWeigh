import { useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { DateField } from '../../ui/PickerField';
import {
  createMedication,
  validateMedicationForm,
  type MedicationErrors,
  type MedicationForm,
} from '../medication/medication-repo';
import { ScheduleEditor } from '../medication/ScheduleEditor';
import { todayLocalDate } from '../profile/profile-repo';

export function MedicationStep() {
  const { account, db } = useSession();
  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;
  return <MedicationFormView db={db} me={account.userId} />;
}

function MedicationFormView({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const [form, setForm] = useState<MedicationForm>({
    name: '',
    doseMg: '',
    startedOn: todayLocalDate(),
    schedule: { type: 'weekly', weekday: 7, time: '18:00' },
  });
  const [errors, setErrors] = useState<MedicationErrors>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  function leave() {
    // Leave onboarding for good: Back must not return to it. Task 29 routes to reminders here instead.
    if (router.canDismiss()) router.dismissAll();
    router.replace('/(tabs)');
  }

  function run(action: () => void) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    let navigated = false;
    try {
      action();
      navigated = true;
    } catch {
      setSaveFailed(true);
    } finally {
      inFlight.current = false;
      // After navigating, stay busy so a second tap can't repeat it.
      if (!navigated) setBusy(false);
    }
  }

  function onSave() {
    if (inFlight.current) return;
    setSaveFailed(false);
    const checked = validateMedicationForm(form);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    run(() => {
      createMedication(db, me, checked.value, Date.now());
      leave();
    });
  }

  function onSkip() {
    run(leave);
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 8 }}
    >
      <Text variant="headlineMedium">{t('onboarding.medication.title')}</Text>
      <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
        {t('onboarding.medication.hint')}
      </Text>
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
      <HelperText type="error" visible={saveFailed}>
        {t('onboarding.medication.errors.saveFailed')}
      </HelperText>
      <Button mode="contained" onPress={onSave} disabled={busy} loading={busy}>
        {t('onboarding.medication.save')}
      </Button>
      <Button mode="text" onPress={onSkip} disabled={busy}>
        {t('onboarding.medication.skip')}
      </Button>
    </ScrollView>
  );
}
