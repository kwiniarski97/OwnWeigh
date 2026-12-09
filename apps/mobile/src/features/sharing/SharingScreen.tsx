import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Divider, List, Portal, Text } from 'react-native-paper';
import { Dialog } from '../../ui/Dialog';
import { Redirect } from 'expo-router';
import type { ShareDto } from '@ow/shared';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import { useSyncStatus } from '../../sync/status';
import { useAppTheme } from '../../theme/theme';
import { AddShareDialog } from './AddShareDialog';
import { invalidateShareCount } from '../you/use-you-summary';
import { EditShareDialog } from './EditShareDialog';
import { toFailure } from './share-flow';
import { ScreenScrollView } from '../../ui/ScreenScrollView';
import { SCREEN_INSET, SectionHeader } from '../../ui/SectionHeader';

export function SharingScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { account, api, engine, appTooOld } = useSession();
  const status = useSyncStatus();
  const [outgoing, setOutgoing] = useState<ShareDto[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<ShareDto | null>(null);
  const [revoking, setRevoking] = useState<ShareDto | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const offline = !api || !engine || appTooOld || status.state === 'offline';

  const load = useCallback(async () => {
    if (!api) return;
    setLoadFailed(false);
    try {
      const r = await api.listShares();
      setOutgoing(r.outgoing);
    } catch {
      setLoadFailed(true);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!account) return <Redirect href="/onboarding/server" />;

  /** After any successful change: refresh the list and push the new visibility through a sync. */
  async function changed() {
    setAdding(false);
    setEditing(null);
    setRevoking(null);
    invalidateShareCount();
    try {
      await load();
      if (engine && !appTooOld) await engine.syncNow();
    } catch {
      setLoadFailed(true);
    }
  }

  async function revoke() {
    if (!api || !revoking) return;
    setBusy(true);
    setRevokeError(null);
    try {
      await api.revokeShare(revoking.id);
      await changed();
    } catch (e) {
      try {
        const f = toFailure(e);
        setRevokeError(f.code === 'offline' ? t('sharing.needsConnection') : t(`errors.${f.code}`));
      } catch {
        setRevokeError(t('errors.INTERNAL'));
      }
    } finally {
      setBusy(false);
    }
  }

  const muted = { color: theme.colors.onSurfaceVariant };
  const catLine = (cats: readonly string[]) =>
    cats.map((c) => t(`sharing.categories.${c}`)).join(', ');

  return (
    <>
      <ScreenScrollView contentContainerStyle={{ paddingBottom: 32 }}>
        <View style={{ paddingHorizontal: SCREEN_INSET, gap: 8, marginBottom: 12 }}>
          <Text variant="bodyMedium" style={muted}>
            {t('sharing.intro')}
          </Text>
          {offline ? (
            <Text variant="bodyMedium" style={{ color: theme.colors.error }}>
              {t('sharing.needsConnection')}
            </Text>
          ) : null}
        </View>

        <SectionHeader top={0}>{t('sharing.outgoing')}</SectionHeader>
        {loadFailed ? (
          <View style={{ paddingHorizontal: SCREEN_INSET, alignItems: 'flex-start' }}>
            <Text variant="bodyMedium" style={muted}>
              {t('sharing.loadFailed')}
            </Text>
            <Button onPress={() => void load()}>{t('sharing.retry')}</Button>
          </View>
        ) : outgoing && outgoing.length === 0 ? (
          <Text variant="bodyMedium" style={[muted, { paddingHorizontal: SCREEN_INSET }]}>
            {t('sharing.outgoingEmpty')}
          </Text>
        ) : (
          (outgoing ?? []).map((s, i) => (
            <View key={s.id}>
              {i > 0 ? <Divider /> : null}
              {/* Name and categories take the full width; the actions sit on their own line below,
                  since two Polish button labels beside them left the text a narrow column. */}
              <View style={{ paddingHorizontal: SCREEN_INSET, paddingTop: 12, paddingBottom: 4 }}>
                <Text variant="bodyLarge">{s.recipientDisplayName}</Text>
                <Text variant="bodyMedium" style={muted}>
                  {catLine(s.categories)}
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    justifyContent: 'flex-end',
                    marginTop: 4,
                    marginRight: -8,
                  }}
                >
                  <Button compact disabled={offline} onPress={() => setEditing(s)}>
                    {t('sharing.edit')}
                  </Button>
                  <Button
                    compact
                    disabled={offline}
                    textColor={theme.colors.error}
                    onPress={() => {
                      setRevokeError(null);
                      setRevoking(s);
                    }}
                  >
                    {t('sharing.revoke')}
                  </Button>
                </View>
              </View>
            </View>
          ))
        )}
        <View style={{ paddingHorizontal: SCREEN_INSET, paddingTop: 16 }}>
          <Button mode="contained" icon="plus" disabled={offline} onPress={() => setAdding(true)}>
            {t('sharing.add')}
          </Button>
        </View>

        <SectionHeader>{t('sharing.incoming')}</SectionHeader>
        {status.visibility.length === 0 ? (
          <Text variant="bodyMedium" style={[muted, { paddingHorizontal: SCREEN_INSET }]}>
            {t('sharing.incomingEmpty')}
          </Text>
        ) : (
          status.visibility.map((v, i) => (
            <View key={v.ownerId}>
              {i > 0 ? <Divider /> : null}
              <List.Item
                style={{ paddingLeft: SCREEN_INSET }}
                contentStyle={{ paddingLeft: 0 }}
                title={v.displayName}
                description={catLine(v.categories)}
                descriptionNumberOfLines={3}
              />
            </View>
          ))
        )}
      </ScreenScrollView>
      <Portal>
        <AddShareDialog
          visible={adding}
          api={api}
          disabled={offline}
          onDismiss={() => setAdding(false)}
          onAdded={() => void changed()}
        />
        <EditShareDialog
          share={editing}
          api={api}
          disabled={offline}
          onDismiss={() => setEditing(null)}
          onSaved={() => void changed()}
        />
        <Dialog visible={revoking !== null} onDismiss={() => setRevoking(null)}>
          <Dialog.Title>{t('sharing.revokeTitle')}</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {t('sharing.revokeBody', { name: revoking?.recipientDisplayName ?? '' })}
            </Text>
            {revokeError ? (
              <Text variant="bodyMedium" style={{ color: theme.colors.error, marginTop: 8 }}>
                {revokeError}
              </Text>
            ) : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setRevoking(null)}>{t('common.cancel')}</Button>
            <Button
              onPress={() => void revoke()}
              disabled={busy || offline}
              textColor={theme.colors.error}
            >
              {t('sharing.revoke')}
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}
