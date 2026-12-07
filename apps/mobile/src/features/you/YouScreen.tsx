import { ScrollView, View } from 'react-native';
import { Divider, List, Text } from 'react-native-paper';
import { useRouter, type Href } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../theme/theme';
import { SyncStatusChip } from '../../ui/SyncStatusChip';

type Row = { key: string; icon: string; href: string | null; hint?: string };

/** The "Ty" tab: a list of places. Sharing and export are shown but not available yet. */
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
    { key: 'sharing', icon: 'account-multiple-outline', href: null },
    { key: 'export', icon: 'export-variant', href: null },
    { key: 'account', icon: 'server', href: '/you/account' },
    { key: 'language', icon: 'translate', href: '/you/language' },
  ];
  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ paddingTop: 64, paddingBottom: 24 }}
    >
      <View style={{ paddingHorizontal: 24, gap: 12, marginBottom: 12, alignItems: 'flex-start' }}>
        <SyncStatusChip />
        <Text variant="headlineSmall">{t('you.title')}</Text>
      </View>
      {rows.map((row, i) => {
        const label = row.key === 'reminders' ? t('you.reminders.link') : t(`you.list.${row.key}`);
        const disabled = row.href === null;
        return (
          <View key={row.key}>
            {i > 0 ? <Divider /> : null}
            <List.Item
              title={label}
              description={
                disabled ? t('you.list.soon') : row.hint ? t(`you.list.${row.hint}`) : undefined
              }
              left={(p) => <List.Icon {...p} icon={row.icon} />}
              right={disabled ? undefined : (p) => <List.Icon {...p} icon="chevron-right" />}
              disabled={disabled}
              onPress={row.href ? () => router.push(row.href as Href) : undefined}
            />
          </View>
        );
      })}
    </ScrollView>
  );
}
