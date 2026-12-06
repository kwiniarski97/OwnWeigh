import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { isDevBuild } from '../../config';
import { fetchServerConfig, validateServerUrl } from '../../config/server-url';
import { useSession } from '../../auth/session';

type ErrorKey =
  | 'invalid'
  | 'https_required'
  | 'unreachable'
  | 'not_weight_record'
  | 'app_too_old'
  | 'issuer_not_https';

export function ServerStep() {
  const { t } = useTranslation();
  const router = useRouter();
  const { account, setPending } = useSession();
  const [value, setValue] = useState('');
  const [error, setError] = useState<ErrorKey | null>(null);
  const [pendingRequest, setPendingRequest] = useState(false);
  const inFlight = useRef(false);

  async function onNext() {
    if (inFlight.current) return;
    setError(null);
    const checked = validateServerUrl(value, { allowHttp: isDevBuild() });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    inFlight.current = true;
    setPendingRequest(true);
    try {
      const result = await fetchServerConfig(checked.url, (u, i) => fetch(u, i), undefined, {
        allowHttp: isDevBuild(),
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPending({ url: checked.url, config: result.config });
      router.push('/onboarding/sign-in');
    } finally {
      inFlight.current = false;
      setPendingRequest(false);
    }
  }

  // Changing server or account means signing out first, so a signed-in user never sees onboarding.
  if (account) return <Redirect href="/(tabs)" />;

  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
      <Text variant="headlineMedium">{t('onboarding.server.title')}</Text>
      <Text variant="bodyMedium">{t('onboarding.server.hint')}</Text>
      <TextInput
        mode="outlined"
        label={t('onboarding.server.label')}
        placeholder={t('onboarding.server.placeholder')}
        value={value}
        onChangeText={setValue}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        error={error !== null}
        onSubmitEditing={() => void onNext()}
      />
      <HelperText type="error" visible={error !== null}>
        {error ? t(`onboarding.serverErrors.${error}`) : ''}
      </HelperText>
      <Button
        mode="contained"
        onPress={() => void onNext()}
        disabled={pendingRequest}
        loading={pendingRequest}
      >
        {t('common.next')}
      </Button>
    </View>
  );
}
