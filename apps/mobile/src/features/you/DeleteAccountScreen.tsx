import { useState } from 'react';
import { View } from 'react-native';
import { Button, HelperText, Icon, Text, TextInput } from 'react-native-paper';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { useAppTheme } from '../../theme/theme';
import { confirmWordMatches, deleteAccount } from './delete-account';
import { ScreenScrollView } from '../../ui/ScreenScrollView';
import { SectionHeader } from '../../ui/SectionHeader';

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
    <ScreenScrollView
      contentContainerStyle={{ padding: 24, gap: 16 }}
      keyboardShouldPersistTaps="handled"
    >
      <Text variant="bodyLarge">{t('you.delete.irreversible')}</Text>
      <View accessibilityRole="list">
        <SectionHeader inset={false} top={0} tone="error">
          {t('you.delete.removesLabel')}
        </SectionHeader>
        {(['removesEntries', 'removesSharing', 'removesAccount', 'removesPhone'] as const).map(
          (k) => (
            <ConsequenceRow
              key={k}
              icon="delete-outline"
              color={theme.colors.error}
              text={t(`you.delete.${k}`)}
            />
          ),
        )}
        <SectionHeader inset={false}>{t('you.delete.staysLabel')}</SectionHeader>
        <ConsequenceRow
          icon="check"
          color={theme.colors.onSurfaceVariant}
          text={t('you.delete.staysSso')}
        />
      </View>
      <Text variant="bodyMedium">{t('you.delete.afterLogin')}</Text>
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
    </ScreenScrollView>
  );
}

function ConsequenceRow({ icon, color, text }: { icon: string; color: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 6 }}>
      <View style={{ paddingTop: 2 }}>
        <Icon source={icon} size={20} color={color} />
      </View>
      <Text variant="bodyLarge" style={{ flex: 1 }}>
        {text}
      </Text>
    </View>
  );
}
