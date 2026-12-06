import { useEffect } from 'react';
import { View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { useRouter } from 'expo-router';
import { useSession } from '../../src/auth/session';

/** Without a running sign-in the callback is a leftover (Android killed the app during the browser tab). */
const ORPHAN_TIMEOUT_MS = 3_000;

// Target of the weightrecord://auth/callback deep link. The pending sign-in promise does the navigation.
function AuthCallbackScreen() {
  const router = useRouter();
  const { inProgress } = useSession();

  useEffect(() => {
    if (inProgress) return;
    const id = setTimeout(() => router.replace('/'), ORPHAN_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [inProgress, router]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator />
    </View>
  );
}

export default AuthCallbackScreen;
