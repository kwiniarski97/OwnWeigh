import { View } from 'react-native';
import { Divider, List, Text } from 'react-native-paper';
import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../theme/theme';
import { RejectedChangesNotice } from '../../ui/RejectedChangesNotice';
import { SyncStatusChip } from '../../ui/SyncStatusChip';
import { ScreenScrollView } from '../../ui/ScreenScrollView';

type Row = { key: string; icon: string; href: string; hint?: string };

/** The "Ty" tab: a list of places. */
export function YouScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  const router = useRouter();
  const rows: Row[] = [
    { key: 'profile', icon: 'account-outline', href: '/you/profile', hint: 'profileHint' },
    { key: 'medications', icon: 'needle', href: '/you/medications', hint: 'medicationsHint' },
    {
      key: 'measurementTypes',
      icon: 'tape-measure',
      href: '/you/measurement-types',
      hint: 'measurementTypesHint',
    },
    { key: 'reminders', icon: 'bell-outline', href: '/you/reminders' },
    { key: 'sharing', icon: 'account-multiple-outline', href: '/you/sharing' },
    { key: 'photos', icon: 'image-outline', href: '/you/photos' },
    { key: 'export', icon: 'export-variant', href: '/you/export' },
    { key: 'security', icon: 'lock-outline', href: '/you/security', hint: 'securityHint' },
    { key: 'account', icon: 'server', href: '/you/account' },
    { key: 'language', icon: 'translate', href: '/you/language' },
  ];
  return (
    <ScreenScrollView contentContainerStyle={{ paddingBottom: 24 }}>
      <View style={{ paddingHorizontal: 24, gap: 12, marginBottom: 12, alignItems: 'flex-start' }}>
        <SyncStatusChip />
        <RejectedChangesNotice style={{ alignSelf: 'stretch' }} />
        <Text variant="headlineSmall">{t('you.title')}</Text>
      </View>
      {rows.map((row, i) => {
        const label = row.key === 'reminders' ? t('you.reminders.link') : t(`you.list.${row.key}`);
        return (
          <View key={row.key}>
            {i > 0 ? <Divider /> : null}
            <List.Item
              title={label}
              description={row.hint ? t(`you.list.${row.hint}`) : undefined}
              left={(p) => <List.Icon {...p} icon={row.icon} />}
              right={(p) => <List.Icon {...p} icon="chevron-right" />}
              onPress={() => router.push(row.href as Href)}
            />
          </View>
        );
      })}
    </ScreenScrollView>
  );
}
