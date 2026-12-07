import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, HelperText, Text } from 'react-native-paper';
import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { shareExport, type ExportKind } from '../../export/share';
import { useAppTheme } from '../../theme/theme';

export function ExportScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { account, db } = useSession();
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [failed, setFailed] = useState(false);

  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;
  const me = account.userId;

  async function run(kind: ExportKind) {
    if (!db) return;
    setFailed(false);
    setBusy(kind);
    try {
      await shareExport(db, me, kind);
    } catch {
      setFailed(true);
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 16 }}
    >
      <Text variant="headlineSmall">{t('you.export.title')}</Text>
      <Text variant="bodyMedium">{t('you.export.body')}</Text>
      <Button
        mode="contained"
        icon="code-json"
        loading={busy === 'json'}
        disabled={busy !== null}
        onPress={() => void run('json')}
      >
        {busy === 'json' ? t('you.export.busy') : t('you.export.json')}
      </Button>
      <Button
        mode="contained-tonal"
        icon="folder-zip-outline"
        loading={busy === 'zip'}
        disabled={busy !== null}
        onPress={() => void run('zip')}
      >
        {busy === 'zip' ? t('you.export.busy') : t('you.export.zip')}
      </Button>
      <HelperText type="error" visible={failed}>
        {t('you.export.failed')}
      </HelperText>
    </ScrollView>
  );
}
