import { useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import {
  saveProfile,
  todayLocalDate,
  validateProfileForm,
  type ProfileErrors,
  type ProfileForm,
} from '../profile/profile-repo';
import { useProfile } from '../profile/use-profile';

const FIELDS = ['heightCm', 'startWeightKg', 'startDate', 'goalWeightKg'] as const;

export function ProfileStep() {
  const { account, db } = useSession();
  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;
  return <ProfileForm db={db} me={account.userId} />;
}

function ProfileForm({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { profile, loaded } = useProfile(db, me);
  const [form, setForm] = useState<ProfileForm>({
    heightCm: '',
    startWeightKg: '',
    startDate: todayLocalDate(),
    goalWeightKg: '',
  });
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  // Our own save makes the profile appear before we navigate; only onSave routes then.
  if (!busy) {
    if (!loaded) return null;
    if (profile) return <Redirect href="/(tabs)" />;
  }

  function onSave() {
    if (inFlight.current) return;
    const checked = validateProfileForm(form);
    setSaveFailed(false);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    inFlight.current = true;
    setBusy(true);
    let navigated = false;
    try {
      saveProfile(db, me, checked.value, Date.now());
      // Leave onboarding for good: Back must not return to it.
      if (router.canDismiss()) router.dismissAll();
      router.replace('/(tabs)');
      navigated = true;
    } catch {
      setSaveFailed(true);
    } finally {
      inFlight.current = false;
      // After navigating, stay busy so the redirects above can't override the chosen route.
      if (!navigated) setBusy(false);
    }
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 4 }}
    >
      <Text variant="headlineMedium">{t('onboarding.profile.title')}</Text>
      <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
        {t('onboarding.profile.hint')}
      </Text>
      {FIELDS.map((key) => (
        <FieldInput
          key={key}
          label={t(`onboarding.profile.${key}`)}
          value={form[key]}
          numeric={key !== 'startDate'}
          error={errors[key] ? t(errors[key]) : null}
          onChange={(v) => setForm((f) => ({ ...f, [key]: v }))}
        />
      ))}
      <HelperText type="error" visible={saveFailed}>
        {t('onboarding.profile.errors.saveFailed')}
      </HelperText>
      <Button mode="contained" onPress={onSave} disabled={busy} loading={busy}>
        {t('onboarding.profile.save')}
      </Button>
    </ScrollView>
  );
}

function FieldInput(props: {
  label: string;
  value: string;
  numeric: boolean;
  error: string | null;
  onChange: (v: string) => void;
}) {
  return (
    <>
      <TextInput
        mode="outlined"
        label={props.label}
        value={props.value}
        onChangeText={props.onChange}
        keyboardType={props.numeric ? 'decimal-pad' : 'numbers-and-punctuation'}
        error={props.error !== null}
      />
      <HelperText type="error" visible={props.error !== null}>
        {props.error ?? ''}
      </HelperText>
    </>
  );
}
