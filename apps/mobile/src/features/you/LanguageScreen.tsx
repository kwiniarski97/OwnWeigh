import { List } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { setLanguage } from '../../i18n';
import { ScreenScrollView } from '../../ui/ScreenScrollView';
import { SCREEN_INSET, flushListItem } from '../../ui/SectionHeader';

export function LanguageScreen() {
  const { t, i18n } = useTranslation();
  return (
    <ScreenScrollView contentContainerStyle={{ padding: SCREEN_INSET, gap: 8 }}>
      <List.Item
        {...flushListItem}
        title={t('you.language.polish')}
        right={(p) => (i18n.language === 'pl' ? <List.Icon {...p} icon="check" /> : null)}
        onPress={() => void setLanguage('pl')}
      />
    </ScreenScrollView>
  );
}
