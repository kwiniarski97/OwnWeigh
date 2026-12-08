import { useState } from 'react';
import { ScrollView } from 'react-native';
import { Button, HelperText, Portal, Text } from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { useLock } from '../../lock/LockProvider';
import { missingOwnPhotoCount } from '../../export/build';
import { shareExport, type ExportKind } from '../../export/share';
import { ensureOwnPhotoFiles } from '../photos/ensure-file';
import { useAppTheme } from '../../theme/theme';

export function ExportScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { account, db, photoFs, api } = useSession();
  const { holdWhile } = useLock();
  const [busy, setBusy] = useState<ExportKind | null>(null);
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState(0);

  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db || !photoFs) return null;
  const me = account.userId;

  const fs = photoFs;
  const ensureOwn = () => (api ? ensureOwnPhotoFiles({ db, api, me, fs }) : Promise.resolve());

  async function run(kind: ExportKind, skipMissingCheck = false) {
    if (!db) return;
    setFailed(false);
    setBusy(kind);
    try {
      if (kind === 'zip' && !skipMissingCheck) {
        await ensureOwn();
        const count = missingOwnPhotoCount(db, me);
        if (count > 0) {
          setMissing(count);
          return;
        }
      }
      // A ZIP already fetched its photos above (a second pass would only retry the failures).
      await shareExport(db, me, kind, { fs, ensureOwn: () => Promise.resolve(), hold: holdWhile });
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
      <Portal>
        <Dialog visible={missing > 0} onDismiss={() => setMissing(0)}>
          <Dialog.Content>
            <Text variant="bodyMedium">{t('you.export.photosMissing', { count: missing })}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setMissing(0)}>{t('common.cancel')}</Button>
            <Button
              onPress={() => {
                setMissing(0);
                void run('zip', true);
              }}
            >
              {t('you.export.withoutMissing')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </ScrollView>
  );
}
