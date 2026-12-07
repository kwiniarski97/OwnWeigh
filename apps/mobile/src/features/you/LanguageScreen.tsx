import { ScrollView } from 'react-native';
import { List, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { setLanguage } from '../../i18n';
import { useAppTheme } from '../../theme/theme';

export function LanguageScreen() {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ padding: 24, paddingTop: 64, gap: 8 }}
    >
      <Text variant="headlineSmall">{t('you.language.title')}</Text>
      <List.Item
        title={t('you.language.polish')}
        right={(p) => (i18n.language === 'pl' ? <List.Icon {...p} icon="check" /> : null)}
        onPress={() => void setLanguage('pl')}
      />
    </ScrollView>
  );
}
