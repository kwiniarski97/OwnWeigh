import '../src/polyfills';
import { useEffect, useRef, useState } from 'react';
import { Stack, ThemeProvider, useRouter, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import * as Notifications from 'expo-notifications';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { PaperProvider } from 'react-native-paper';
import { SessionProvider, useSession } from '../src/auth/session';
import { initI18n } from '../src/i18n';
import { LockGate } from '../src/lock/LockGate';
import { LockProvider, useLock } from '../src/lock/LockProvider';
import { ReminderScheduler } from '../src/reminders/ReminderScheduler';
import { ownsMedicationIn, shouldHandleTap } from '../src/reminders/tap';
import { navigationTheme } from '../src/theme/navigation';
import { useAppTheme } from '../src/theme/theme';

/** Opens the screen a tapped reminder points to, once per tap, including a tap that cold-started the app. */
function NotificationTapHandler() {
  const router = useRouter();
  const { loaded, account, db } = useSession();
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response || !loaded || !account || !db) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const id = response.notification.request.identifier;
    const data = response.notification.request.content.data ?? {};
    if (handled.current === id) return;
    // A tap left over from another account (same process) must not open anything.
    if (!shouldHandleTap(data, true, ownsMedicationIn(db, account.userId))) return;
    const url = data.url as string;
    // Let the launch redirect finish first, so it does not replace the sheet.
    const timer = setTimeout(() => {
      handled.current = id;
      router.push(url as Href);
    }, 0);
    return () => clearTimeout(timer);
  }, [response, loaded, account, db, router]);

  return null;
}

/** Sync was paused while locked; catch up as soon as the app is unlocked. */
function SyncOnUnlock() {
  const { engine } = useSession();
  const { status } = useLock();
  const previous = useRef(status);

  useEffect(() => {
    if (previous.current !== 'unlocked' && status === 'unlocked') void engine?.syncNow();
    previous.current = status;
  }, [status, engine]);

  return null;
}

function RootLayout() {
  const [ready, setReady] = useState(false);
  const theme = useAppTheme();

  // The window behind the screens (visible during transitions, sheets and keyboard resizes) follows the theme too.
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(theme.colors.background).catch(() => undefined);
  }, [theme.colors.background]);

  useEffect(() => {
    initI18n()
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);

  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <PaperProvider theme={theme}>
        <ThemeProvider value={navigationTheme(theme)}>
          <StatusBar style={theme.dark ? 'light' : 'dark'} />
          <LockProvider>
            <SessionProvider>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: theme.colors.background },
                }}
              >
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
                <Stack.Screen
                  name="log/photo"
                  options={{ presentation: 'formSheet', sheetAllowedDetents: 'fitToContents' }}
                />
              </Stack>
              <ReminderScheduler />
              <NotificationTapHandler />
              <LockGate />
              <SyncOnUnlock />
            </SessionProvider>
          </LockProvider>
        </ThemeProvider>
      </PaperProvider>
    </GestureHandlerRootView>
  );
}

export default RootLayout;
