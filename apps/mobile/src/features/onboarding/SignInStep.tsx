import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Button, HelperText, Text } from 'react-native-paper';
import { Redirect, useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ErrorCode } from '@wr/shared';
import { useSession } from '../../auth/session';

type LocalError = 'offline' | 'failed' | 'already_signed_in';

export function SignInStep() {
  const { t } = useTranslation();
  const router = useRouter();
  const { account, pending, signIn } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  // While our own sign-in runs (and after it succeeded) the session changes under us: the account
  // appears and `pending` is cleared before onSignIn navigates. Only onSignIn routes then.
  if (!busy) {
    if (account) return <Redirect href="/(tabs)" />;
    if (!pending) return <Redirect href="/onboarding/server" />;
  }

  async function onSignIn() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    let navigated = false;
    try {
      const result = await signIn();
      if (result.ok) {
        // A returning user's profile arrives with the first sync; a new user fills it in.
        // Leave onboarding for good: Back must not return to it.
        if (router.canDismiss()) router.dismissAll();
        router.replace(result.hasProfile ? '/(tabs)' : '/onboarding/profile');
        navigated = true;
        return;
      }
      if (result.error === 'cancelled') return;
      const known = ErrorCode.safeParse(result.error);
      const local = result.error as LocalError;
      setError(known.success ? t(`errors.${known.data}`) : t(`onboarding.signin.errors.${local}`));
    } finally {
      inFlight.current = false;
      // After navigating, stay busy so the redirects above can't override the chosen route.
      if (!navigated) setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
      <Text variant="headlineMedium">{t('onboarding.signin.title')}</Text>
      <Text variant="bodyMedium">{t('onboarding.signin.hint')}</Text>
      <HelperText type="error" visible={error !== null}>
        {error ?? ''}
      </HelperText>
      <Button mode="contained" onPress={() => void onSignIn()} disabled={busy} loading={busy}>
        {t('onboarding.signin.button')}
      </Button>
    </View>
  );
}
