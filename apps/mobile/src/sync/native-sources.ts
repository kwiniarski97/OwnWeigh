import { AppState } from 'react-native';
import { addNetworkStateListener, getNetworkStateAsync } from 'expo-network';
import type { NetworkState } from 'expo-network';

// Only this file touches AppState and expo-network, so triggers.ts stays runnable under vitest.
const online = (s: NetworkState): boolean =>
  s.isConnected === true && s.isInternetReachable !== false;

/** expo-network never pings third parties; connectivity comes from the OS. */
export async function isOnline(): Promise<boolean> {
  try {
    return online(await getNetworkStateAsync());
  } catch {
    return false;
  }
}

export function subscribeAppState(onActive: () => void): () => void {
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active') onActive();
  });
  return () => sub.remove();
}

/** Foreground/background transitions for the app lock. `inactive` (system dialogs, the camera hand-off on iOS) is ignored. */
export function subscribeAppStateChange(
  onChange: (s: 'active' | 'background') => void,
): () => void {
  const sub = AppState.addEventListener('change', (s) => {
    if (s === 'active' || s === 'background') onChange(s);
  });
  return () => sub.remove();
}

export function subscribeNetwork(onChange: (connected: boolean) => void): () => void {
  // The first real state is the baseline: prime it so a later reconnect is seen as a transition.
  void getNetworkStateAsync()
    .then((s) => onChange(online(s)))
    .catch(() => undefined);
  const sub = addNetworkStateListener((s) => onChange(online(s)));
  return () => sub.remove();
}
