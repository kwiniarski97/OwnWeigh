import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, ScrollView, View } from 'react-native';
import { Banner, Text } from 'react-native-paper';
import { Redirect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../auth/session';
import {
  canScheduleExact,
  getNotificationPermission,
  openExactAlarmSettings,
  requestNotificationPermission,
} from '../../reminders/permissions';
import { useAppTheme } from '../../theme/theme';
import { RulesEditor } from './RulesEditor';

export function RemindersScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const { account, db } = useSession();
  const [permission, setPermission] = useState<'granted' | 'denied' | null>(null);
  const [exact, setExact] = useState(true);

  const refresh = useCallback(async () => {
    setPermission(await getNotificationPermission());
    setExact(await canScheduleExact());
  }, []);

  useEffect(() => {
    void refresh();
    // Returning from the system settings screens re-checks both.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;

  async function onAllow() {
    const result = await requestNotificationPermission();
    setPermission(result);
    // After a refusal Android shows no dialog again; the system settings are the way.
    if (result === 'denied') void Linking.openSettings();
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 16 }}
    >
      <Text variant="headlineSmall">{t('you.reminders.title')}</Text>
      {permission === 'denied' ? (
        <Banner
          visible
          icon="bell-off-outline"
          actions={[
            { label: t('you.reminders.allow'), onPress: () => void onAllow() },
            { label: t('you.reminders.openSettings'), onPress: () => void Linking.openSettings() },
          ]}
        >
          {t('you.reminders.permissionDenied')}
        </Banner>
      ) : null}
      {!exact ? (
        <Banner
          visible
          icon="alarm"
          actions={[
            { label: t('you.reminders.openAlarms'), onPress: () => void openExactAlarmSettings() },
          ]}
        >
          {t('you.reminders.exactAlarm')}
        </Banner>
      ) : null}
      <Text variant="bodyMedium">{t('you.reminders.shotsInfo')}</Text>
      <View>
        <RulesEditor db={db} me={account.userId} />
      </View>
    </ScrollView>
  );
}
