import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import i18n from 'i18next';
import { secureStorage } from '../auth/secure-storage';
import { classifyBioError } from './bio-error';
import { nativeScrypt } from './scrypt-native';
import { createVault, type BiometricStore } from './vault';

const BIO_KEY = 'ow.lock.biokey';

function options() {
  return { requireAuthentication: true, authenticationPrompt: i18n.t('lock.biometricPrompt') };
}

const biometricStore: BiometricStore = {
  available: () => {
    try {
      return Promise.resolve(SecureStore.canUseBiometricAuthentication());
    } catch {
      return Promise.resolve(false);
    }
  },
  save: (valueB64) => SecureStore.setItemAsync(BIO_KEY, valueB64, options()),
  async read() {
    try {
      const value = await SecureStore.getItemAsync(BIO_KEY, options());
      return value === null ? { ok: false, reason: 'unavailable' } : { ok: true, value };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { ok: false, reason: classifyBioError(message) };
    }
  },
  remove: () => SecureStore.deleteItemAsync(BIO_KEY).catch(() => undefined),
};

export const nativeVault = createVault({
  store: secureStorage,
  bio: biometricStore,
  randomBytes: getRandomBytes,
  scrypt: nativeScrypt,
  now: Date.now,
});
