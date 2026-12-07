import { Fragment, useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import type { AppDb } from '../../db/schema';
import { useAppTheme } from '../../theme/theme';
import { DateField } from '../../ui/PickerField';
import {
  saveProfile,
  validateProfileForm,
  type ProfileErrors,
  type ProfileForm,
} from '../profile/profile-repo';
import { useProfile } from '../profile/use-profile';

/** Number as typed in Polish: decimal comma, no padding. */
const typed = (n: number) => String(n).replace('.', ',');

const FIELDS = ['heightCm', 'startWeightKg', 'goalWeightKg'] as const;

export function ProfileEditScreen() {
  const { account, db } = useSession();
  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;
  return <Editor db={db} me={account.userId} />;
}

function Editor({ db, me }: { db: AppDb; me: string }) {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const { profile, loaded } = useProfile(db, me);
  const [form, setForm] = useState<ProfileForm | null>(null);
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [saveFailed, setSaveFailed] = useState(false);
  const filled = useRef(false);

  // Fill once from the stored profile; later live updates must not overwrite typing.
  useEffect(() => {
    if (filled.current || !profile) return;
    filled.current = true;
    setForm({
      heightCm: typed(profile.heightCm),
      startWeightKg: typed(profile.startWeightKg),
      startDate: profile.startDate,
      goalWeightKg: typed(profile.goalWeightKg),
    });
  }, [profile]);

  if (!loaded || !form) return null;

  function onSave() {
    if (!form) return;
    const checked = validateProfileForm(form);
    setSaveFailed(false);
    if (!checked.ok) {
      setErrors(checked.errors);
      return;
    }
    setErrors({});
    try {
      saveProfile(db, me, checked.value, Date.now());
      router.back();
    } catch {
      setSaveFailed(true);
    }
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 4 }}
    >
      <Text variant="headlineSmall">{t('you.profile.title')}</Text>
      <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
        {t('you.profile.hint')}
      </Text>
      {FIELDS.map((key) => (
        <Fragment key={key}>
          <TextInput
            mode="outlined"
            label={t(`onboarding.profile.${key}`)}
            value={form[key]}
            onChangeText={(v) => setForm((f) => (f ? { ...f, [key]: v } : f))}
            keyboardType="decimal-pad"
            error={errors[key] !== undefined}
          />
          <HelperText type="error" visible={errors[key] !== undefined}>
            {errors[key] ? t(errors[key]) : ''}
          </HelperText>
        </Fragment>
      ))}
      <DateField
        label={t('onboarding.profile.startDate')}
        value={form.startDate}
        onChange={(startDate) => setForm((f) => (f ? { ...f, startDate } : f))}
      />
      <HelperText type="error" visible={errors.startDate !== undefined}>
        {errors.startDate ? t(errors.startDate) : ''}
      </HelperText>
      <HelperText type="error" visible={saveFailed}>
        {t('onboarding.profile.errors.saveFailed')}
      </HelperText>
      <Button mode="contained" onPress={onSave}>
        {t('you.profile.save')}
      </Button>
    </ScrollView>
  );
}
