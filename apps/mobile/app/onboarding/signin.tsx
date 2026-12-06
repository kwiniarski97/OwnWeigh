import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { useTranslation } from 'react-i18next';

// Task 18 replaces this placeholder with the real sign-in.
function SignInScreen() {
  const { t } = useTranslation();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Text variant="bodyLarge">{t('onboarding.signin.placeholder')}</Text>
    </View>
  );
}

export default SignInScreen;
