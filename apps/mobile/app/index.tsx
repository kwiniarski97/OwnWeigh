import { Redirect } from 'expo-router';

// No session yet (Task 18), so always start at onboarding.
function Index() {
  return <Redirect href="/onboarding/server" />;
}

export default Index;
