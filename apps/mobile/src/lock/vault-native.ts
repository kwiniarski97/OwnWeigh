import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import i18n from 'i18next';
import { secureStorage } from '../auth/secure-storage';
import { createVault, type BiometricStore } from './vault';

const BIO_KEY = 'ow.lock.biokey';

function options() {
  return { requireAuthentication: true, authenticationPrompt: i18n.t('lock.biometricPrompt') };
}

// Transient failures (the user backed out, too many tries, a prompt already open) must not mark the copy dead.
const TRANSIENT = /cancel|lockout|in progress|foreground/i;

const biometricStore: BiometricStore = {
  available: async () => {
    try {
      return SecureStore.canUseBiometricAuthentication();
    } catch {
      return false;
    }
  },
  save: (valueB64) => SecureStore.setItemAsync(BIO_KEY, valueB64, options()),
  async read() {
    try {
      const value = await SecureStore.getItemAsync(BIO_KEY, options());
      return value === null ? { ok: false, reason: 'unavailable' } : { ok: true, value };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { ok: false, reason: TRANSIENT.test(message) ? 'cancelled' : 'unavailable' };
    }
  },
  remove: () => SecureStore.deleteItemAsync(BIO_KEY).catch(() => undefined),
};

export const nativeVault = createVault({
  store: secureStorage,
  bio: biometricStore,
  randomBytes: getRandomBytes,
  now: Date.now,
});
