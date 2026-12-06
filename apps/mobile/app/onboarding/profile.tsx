import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';
import { useSession } from '../../src/auth/session';

// Task 22 replaces this placeholder with the real profile step.
function ProfileScreen() {
  const { t } = useTranslation();
  const { account } = useSession();
  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
      <Text variant="headlineMedium">{t('onboarding.profile.title')}</Text>
      <Text variant="bodyLarge">
        {t('onboarding.profile.signedInAs', { name: account?.displayName ?? '' })}
      </Text>
    </View>
  );
}

export default ProfileScreen;
