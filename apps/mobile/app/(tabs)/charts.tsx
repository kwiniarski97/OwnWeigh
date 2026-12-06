import { ScrollView } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/theme/theme';
import { EmptyState } from '../../src/ui/EmptyState';

// Placeholder until the charts task.
function ChartsScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
    >
      <EmptyState icon="chart-line" title={t('charts.empty.title')} body={t('charts.empty.body')} />
    </ScrollView>
  );
}

export default ChartsScreen;
