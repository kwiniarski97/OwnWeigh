import '../src/polyfills';
import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { initI18n } from '../src/i18n';

function RootLayout() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    initI18n()
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, []);

  if (!ready) return null;
  return <Stack screenOptions={{ headerShown: false }} />;
}

export default RootLayout;
