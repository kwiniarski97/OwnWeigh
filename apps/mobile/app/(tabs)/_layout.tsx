import { Redirect, Stack } from 'expo-router';
import { useSession } from '../../src/auth/session';

// Task 31 replaces this with the real tab bar.
function TabsLayout() {
  const { loaded, account } = useSession();
  if (loaded && !account) return <Redirect href="/onboarding/server" />;
  return <Stack screenOptions={{ headerShown: false }} />;
}

export default TabsLayout;
