import { View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';

// Target of the weightrecord://auth/callback deep link. The pending sign-in promise does the navigation.
function AuthCallbackScreen() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator />
    </View>
  );
}

export default AuthCallbackScreen;
