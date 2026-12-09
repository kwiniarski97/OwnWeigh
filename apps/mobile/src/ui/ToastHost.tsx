import { useSegments } from 'expo-router';
import { Snackbar } from 'react-native-paper';
import { dismissToast, useToast } from './toast';

/** Height of the Material 3 navigation bar; the Snackbar already adds the system inset itself. */
const TAB_BAR_HEIGHT = 80;

/**
 * Rendered once at the root, below the lock screen. On the tab screens it sits above the tab bar:
 * the host lives outside the tab navigator, so it follows the route instead (a toast raised on a
 * sub-screen is still on screen after going back to a tab).
 */
export function ToastHost() {
  const toast = useToast();
  const inTabs = useSegments()[0] === '(tabs)';
  return (
    <Snackbar
      key={toast?.id}
      visible={toast !== null}
      duration={4000}
      onDismiss={dismissToast}
      wrapperStyle={{ bottom: inTabs ? TAB_BAR_HEIGHT : 0 }}
    >
      {toast?.message ?? ''}
    </Snackbar>
  );
}
