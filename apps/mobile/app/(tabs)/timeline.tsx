import { ScrollView } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/theme/theme';
import { EmptyState } from '../../src/ui/EmptyState';

// Placeholder until the timeline task.
function TimelineScreen() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.background }}
      contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}
    >
      <EmptyState
        icon="timeline-text-outline"
        title={t('timeline.empty.title')}
        body={t('timeline.empty.body')}
      />
    </ScrollView>
  );
}

export default TimelineScreen;
