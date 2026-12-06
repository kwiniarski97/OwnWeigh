import * as SecureStore from 'expo-secure-store';
import type { KeyValueStorage } from './token-store';

/** Android Keystore-backed storage. Keys must match [A-Za-z0-9._-]. */
export const secureStorage: KeyValueStorage = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItem: (key) => SecureStore.deleteItemAsync(key),
};
