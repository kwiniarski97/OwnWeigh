import '../src/polyfills';
import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { PaperProvider } from 'react-native-paper';
import { SessionProvider } from '../src/auth/session';
import { initI18n } from '../src/i18n';
import { useAppTheme } from '../src/theme/theme';

function RootLayout() {
  const [ready, setReady] = useState(false);
  const theme = useAppTheme();

  useEffect(() => {
    initI18n()
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);

  if (!ready) return null;
  return (
    <PaperProvider theme={theme}>
      <SessionProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen
            name="log/weight"
            options={{ presentation: 'formSheet', sheetAllowedDetents: 'fitToContents' }}
          />
          <Stack.Screen
            name="log/measurements"
            options={{ presentation: 'formSheet', sheetAllowedDetents: 'fitToContents' }}
          />
          <Stack.Screen
            name="log/shot"
            options={{ presentation: 'formSheet', sheetAllowedDetents: 'fitToContents' }}
          />
          <Stack.Screen
            name="log/checkin"
            options={{ presentation: 'formSheet', sheetAllowedDetents: 'fitToContents' }}
          />
        </Stack>
      </SessionProvider>
    </PaperProvider>
  );
}

export default RootLayout;
