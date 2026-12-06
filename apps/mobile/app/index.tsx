import { Redirect } from 'expo-router';
import { useSession } from '../src/auth/session';

function Index() {
  const { loaded, account } = useSession();
  if (!loaded) return null;
  return <Redirect href={account ? '/(tabs)' : '/onboarding/server'} />;
}

export default Index;
