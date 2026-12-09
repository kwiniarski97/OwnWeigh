import { useMemo, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { Button, List, Portal, Text } from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import * as Application from 'expo-application';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { isDevBuild } from '../../config';
import { countLiveRowsByOwner } from '../sharing/share-flow';
import { pendingCount, rejectedCount } from '../../db/repo';
import { useAppTheme } from '../../theme/theme';
import { SyncStatusChip } from '../../ui/SyncStatusChip';
import { ScreenScrollView } from '../../ui/ScreenScrollView';
import { SectionHeader, flushListItem } from '../../ui/SectionHeader';

export function AccountScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const theme = useAppTheme();
  const { account, db, engine, appTooOld, signOut } = useSession();
  const [refreshing, setRefreshing] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [unsynced, setUnsynced] = useState({ pending: 0, rejected: 0 });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Dev only: read once on mount, not on every render.
  const devCounts = useMemo(() => (isDevBuild() && db ? countLiveRowsByOwner(db) : null), [db]);

  if (!account) return <Redirect href="/onboarding/server" />;
  const me = account.userId;

  async function onRefresh() {
    if (!engine || appTooOld) return;
    setRefreshing(true);
    try {
      await engine.syncNow();
    } finally {
      setRefreshing(false);
    }
  }

  // Signing out and changing the server are the same flow: the server step comes next either way.
  async function trySignOut(force: boolean) {
    setBusy(true);
    setFailed(false);
    try {
      const result = await signOut({ force });
      if (result === 'has_pending') {
        if (db) setUnsynced({ pending: pendingCount(db, me), rejected: rejectedCount(db) });
        setDialog(true);
      } else {
        setDialog(false);
        router.replace('/onboarding/server');
      }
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
      <ScreenScrollView
        contentContainerStyle={{ padding: 24, gap: 12 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />
        }
      >
        <List.Item
          {...flushListItem}
          title={t('you.account.server')}
          description={account.serverUrl}
        />
        <List.Item
          {...flushListItem}
          title={t('you.account.name')}
          description={account.displayName}
        />
        <View style={{ alignItems: 'flex-start' }}>
          <SectionHeader inset={false} top={0}>
            {t('you.account.sync')}
          </SectionHeader>
          <SyncStatusChip />
        </View>
        {failed ? (
          <Text variant="bodyMedium" style={{ color: theme.colors.error }}>
            {t('auth.signOutFailed')}
          </Text>
        ) : null}
        <Button mode="outlined" onPress={() => void trySignOut(false)} disabled={busy}>
          {t('auth.signOut')}
        </Button>
        <Button mode="text" onPress={() => void trySignOut(false)} disabled={busy}>
          {t('you.account.changeServer')}
        </Button>
        {devCounts ? (
          <View testID="dev-owner-counts" style={{ gap: 2 }}>
            <SectionHeader inset={false} top={0}>
              {t('you.account.devCounts')}
            </SectionHeader>
            {devCounts.map((r) => (
              <Text key={r.ownerId} variant="bodySmall">
                {t('you.account.devCountsRow', { owner: r.ownerId, count: r.rows })}
              </Text>
            ))}
          </View>
        ) : null}
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('you.account.version', { version: Application.nativeApplicationVersion ?? '?' })}
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {t('you.account.appId', { id: Application.applicationId ?? '?' })}
        </Text>
        <View>
          <SectionHeader inset={false} tone="error">
            {t('you.account.dangerZone')}
          </SectionHeader>
          <Button
            mode="text"
            onPress={() => router.push('/you/delete-account')}
            disabled={busy}
            textColor={theme.colors.error}
          >
            {t('you.account.delete')}
          </Button>
        </View>
      </ScreenScrollView>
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
