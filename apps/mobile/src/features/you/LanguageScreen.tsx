import { List, Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { setLanguage } from '../../i18n';
import { useAppTheme } from '../../theme/theme';
import { ScreenScrollView } from '../../ui/ScreenScrollView';

export function LanguageScreen() {
  const { t, i18n } = useTranslation();
  const theme = useAppTheme();
  return (
    <ScreenScrollView contentContainerStyle={{ padding: 24, gap: 8 }}>
      <Text variant="headlineSmall">{t('you.language.title')}</Text>
      <List.Item
        title={t('you.language.polish')}
        right={(p) => (i18n.language === 'pl' ? <List.Icon {...p} icon="check" /> : null)}
        onPress={() => void setLanguage('pl')}
      />
    </ScreenScrollView>
  );
}
