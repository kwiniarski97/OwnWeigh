import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { useAppTheme } from '../../theme/theme';
import { confirmWordMatches, deleteAccount } from './delete-account';

export function DeleteAccountScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useAppTheme();
  const { account, api, engine, signOut } = useSession();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<'offline' | 'error' | null>(null);

  if (!account) return <Redirect href="/onboarding/server" />;

  const canConfirm = !busy && !!api && confirmWordMatches(typed, t('you.delete.confirmWord'));

  async function confirm() {
    if (!api || !engine) return;
    setBusy(true);
    setProblem(null);
    const result = await deleteAccount({ api, signOut, pauseSync: () => engine.pause() });
    setBusy(false);
    if (result === 'done') router.replace('/onboarding/server');
    else setProblem(result);
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 16 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text variant="headlineSmall">{t('you.delete.title')}</Text>
      <Text variant="bodyMedium">{t('you.delete.explain')}</Text>
      <Button mode="outlined" onPress={() => router.push('/you/export')} disabled={busy}>
        {t('you.delete.exportFirst')}
      </Button>
      <TextInput
        mode="outlined"
        label={t('you.delete.typeLabel', { word: t('you.delete.confirmWord') })}
        value={typed}
        onChangeText={setTyped}
        autoCapitalize="characters"
        autoCorrect={false}
        editable={!busy}
      />
      {problem ? (
        <HelperText type="error" visible>
          {t(problem === 'offline' ? 'you.delete.offline' : 'you.delete.failed')}
        </HelperText>
      ) : null}
      <Button
        mode="contained"
        buttonColor={theme.colors.error}
        textColor={theme.colors.onError}
        onPress={() => void confirm()}
        disabled={!canConfirm}
        loading={busy}
      >
        {t('you.delete.confirm')}
      </Button>
      <Button mode="text" onPress={() => router.back()} disabled={busy}>
        {t('common.cancel')}
      </Button>
    </ScrollView>
  );
}
