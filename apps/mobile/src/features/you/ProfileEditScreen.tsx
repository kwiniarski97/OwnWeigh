import { Fragment, useEffect, useRef, useState } from 'react';
import { Button, HelperText, Portal, Text, TextInput } from 'react-native-paper';
import { Redirect, usePreventRemove, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { useAppTheme } from '../../theme/theme';
import type { AppDb } from '../../db/schema';
import { Dialog } from '../../ui/Dialog';
import { DateInputField } from '../../ui/PickerField';
import { showToast } from '../../ui/toast';
import {
  saveProfile,
  validateProfileForm,
  type ProfileErrors,
  type ProfileForm,
} from '../profile/profile-repo';
import { useProfile } from '../profile/use-profile';
import { ScreenScrollView } from '../../ui/ScreenScrollView';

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
  const [initial, setInitial] = useState<ProfileForm | null>(null);
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null);
  const dirty =
    form !== null &&
    initial !== null &&
    (Object.keys(initial) as (keyof ProfileForm)[]).some((k) => form[k] !== initial[k]);
  const disablePrevention = usePreventRemove(dirty, ({ repeat }) => {
    setDiscardAction(() => repeat);
  });

  // Fill once from the stored profile; later live updates must not overwrite typing.
  useEffect(() => {
    if (filled.current || !profile) return;
    filled.current = true;
    const loadedForm = {
      heightCm: typed(profile.heightCm),
      startWeightKg: typed(profile.startWeightKg),
      startDate: profile.startDate,
      goalWeightKg: typed(profile.goalWeightKg),
    };
    setInitial(loadedForm);
    setForm(loadedForm);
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
      // The guard must be off before leaving; the toast lives at the root and outlasts this screen.
      disablePrevention();
      showToast(t('you.profile.saved'));
      router.back();
    } catch {
      setSaveFailed(true);
    }
  }

  return (
    <>
      <ScreenScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 24, gap: 4 }}
      >
        <Text variant="bodyMedium" style={{ marginBottom: 12 }}>
          {t('you.profile.hint')}
        </Text>
        {FIELDS.map((key) => (
          <Fragment key={key}>
            <TextInput
              mode="outlined"
              testID={`profile-${key}`}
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
        <DateInputField
          testID="profile-startDate"
          error={errors.startDate !== undefined}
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
      </ScreenScrollView>
      <Portal>
        <Dialog visible={discardAction !== null} onDismiss={() => setDiscardAction(null)}>
          <Dialog.Title>{t('you.profile.discard.title')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('you.profile.discard.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button testID="discard-cancel" onPress={() => setDiscardAction(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              testID="discard-confirm"
              textColor={theme.colors.error}
              onPress={() => {
                const leave = discardAction;
                disablePrevention();
                setDiscardAction(null);
                leave?.();
              }}
            >
              {t('you.profile.discard.confirm')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}
