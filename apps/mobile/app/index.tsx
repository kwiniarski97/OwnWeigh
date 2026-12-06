import { Redirect } from 'expo-router';
import { useSession } from '../src/auth/session';
import { hasOwnProfile } from '../src/db/repo';

function Index() {
  const { loaded, account, db } = useSession();
  if (!loaded) return null;
  if (!account) return <Redirect href="/onboarding/server" />;
  if (!db) return null;
  // Killed on the profile step: the next launch returns there.
  if (!hasOwnProfile(db, account.userId)) return <Redirect href="/onboarding/profile" />;
  return <Redirect href="/(tabs)" />;
}

export default Index;
