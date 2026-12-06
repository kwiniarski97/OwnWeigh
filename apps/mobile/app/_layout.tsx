import '../src/polyfills';
import { useEffect, useRef, useState } from 'react';
import { Stack, useRouter, type Href } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { PaperProvider } from 'react-native-paper';
import { SessionProvider, useSession } from '../src/auth/session';
import { initI18n } from '../src/i18n';
import { ReminderScheduler } from '../src/reminders/ReminderScheduler';
import { useAppTheme } from '../src/theme/theme';

/** Opens the screen a tapped reminder points to, once per tap, including a tap that cold-started the app. */
function NotificationTapHandler() {
  const router = useRouter();
  const { loaded, account } = useSession();
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response || !loaded || !account) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier;
    const url = response.notification.request.content.data?.url;
    if (handled.current === id || typeof url !== 'string' || !url.startsWith('/')) return;
    // Let the launch redirect finish first, so it does not replace the sheet.
    const timer = setTimeout(() => {
      handled.current = id;
      router.push(url as Href);
    }, 0);
    return () => clearTimeout(timer);
  }, [response, loaded, account, router]);

  return null;
}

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
    <GestureHandlerRootView style={{ flex: 1 }}>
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
          <ReminderScheduler />
          <NotificationTapHandler />
        </SessionProvider>
      </PaperProvider>
    </GestureHandlerRootView>
  );
}

export default RootLayout;
