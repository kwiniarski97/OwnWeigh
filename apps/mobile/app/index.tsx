import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

function Index() {
  const { t } = useTranslation();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <Text>{t('common.appName')}</Text>
    </View>
  );
}

export default Index;
