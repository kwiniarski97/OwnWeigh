import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useAppTheme } from '../../src/theme/theme';
import { ScreenHeader } from '../../src/ui/ScreenHeader';
import { ScreenHeaderContext } from '../../src/ui/screen-header-context';

/** Titles of the sub-screens opened from the You list, by route name. */
const TITLES: Record<string, string> = {
  profile: 'you.profile.title',
  medications: 'you.medications.title',
  'measurement-types': 'you.types.title',
  reminders: 'you.reminders.title',
  sharing: 'sharing.title',
  export: 'you.export.title',
  security: 'you.security.title',
  account: 'you.account.title',
  language: 'you.language.title',
  'delete-account': 'you.delete.title',
};

/** One stack for every You sub-screen, so they all get the same top app bar with a back arrow. */
export default function YouLayout() {
  const { t } = useTranslation();
  const theme = useAppTheme();
  return (
    <ScreenHeaderContext.Provider value>
      <Stack
        screenOptions={{
          contentStyle: { backgroundColor: theme.colors.background },
          header: ({ route }) => <ScreenHeader title={t(TITLES[route.name] ?? '')} />,
        }}
      />
    </ScreenHeaderContext.Provider>
  );
}
