import { useCallback, useEffect, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { Button, Dialog, Portal, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { ENTITIES } from '@wr/shared';
import type { EntityName } from '@wr/shared';
import { useSession } from '../../src/auth/session';
import { liveRowCounts, onLocalWrite, pendingCount, rejectedCount } from '../../src/db/repo';
import { useAppTheme } from '../../src/theme/theme';
import { SyncStatusChip } from '../../src/ui/SyncStatusChip';

// Placeholder home: the chip, a per-table row count and sign-out. Task 31 builds the real Today tab.
function HomeScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { db, engine, appTooOld, signOut } = useSession();
  const [counts, setCounts] = useState<Record<EntityName, number> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [unsynced, setUnsynced] = useState({ pending: 0, rejected: 0 });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => {
    if (db) setCounts(liveRowCounts(db));
  }, [db]);

  useEffect(() => {
    reload();
    const offWrite = onLocalWrite(reload);
    const offSynced = engine?.onSynced(reload);
    return () => {
      offWrite();
      offSynced?.();
    };
  }, [reload, engine]);

  async function onRefresh() {
    if (!engine || appTooOld) return;
    setRefreshing(true);
    try {
      await engine.syncNow();
    } finally {
      setRefreshing(false);
    }
  }

  async function trySignOut(force: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      const result = await signOut({ force });
      if (result === 'has_pending') {
        if (db) setUnsynced({ pending: pendingCount(db), rejected: rejectedCount(db) });
        setDialog(true);
      } else setDialog(false);
    } catch {
      setDialog(false);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  async function syncThenSignOut() {
    if (engine && !appTooOld) await engine.syncNow();
    // Still pending (offline, rejected): the dialog stays and offers the other choice.
    await trySignOut(false);
  }

  return (
    <>
      <ScrollView
        style={{ backgroundColor: theme.colors.background }}
        contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 12 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
        }
      >
        <View style={{ alignItems: 'flex-start' }}>
          <SyncStatusChip />
        </View>
        <Text variant="titleMedium">{t('sync.home.title')}</Text>
        {ENTITIES.map((e) => (
          <View key={e} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text variant="bodyLarge">{t(`sync.entity.${e}`)}</Text>
            <Text variant="bodyLarge">{counts ? counts[e] : ''}</Text>
          </View>
        ))}
        {failed ? (
          <Text variant="bodyMedium" style={{ color: theme.colors.error }}>
            {t('auth.signOutFailed')}
          </Text>
        ) : null}
        <Button mode="outlined" onPress={() => void trySignOut(false)} disabled={busy}>
          {t('auth.signOut')}
        </Button>
      </ScrollView>
      <Portal>
        <Dialog visible={dialog} onDismiss={() => setDialog(false)}>
          <Dialog.Title>{t('auth.pendingDialog.title')}</Dialog.Title>
          <Dialog.Content>
            {unsynced.pending > 0 ? (
              <Text variant="bodyMedium">{t('sync.pending', { count: unsynced.pending })}</Text>
            ) : null}
            {unsynced.rejected > 0 ? (
              <Text variant="bodyMedium">{t('sync.rejected', { count: unsynced.rejected })}</Text>
            ) : null}
            <Text variant="bodyMedium">{t('auth.pendingDialog.body')}</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDialog(false)}>{t('common.cancel')}</Button>
            <Button
              onPress={() => void trySignOut(true)}
              disabled={busy}
              textColor={theme.colors.error}
            >
              {t('auth.pendingDialog.signOutAnyway')}
            </Button>
            <Button onPress={() => void syncThenSignOut()} disabled={busy}>
              {t('auth.pendingDialog.syncNow')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}

export default HomeScreen;
