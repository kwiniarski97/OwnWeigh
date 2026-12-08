import { scrypt } from 'react-native-quick-crypto';
import type { Scrypt } from './crypto';

const MAX_MEMORY = 128 * 1024 * 1024;

/** scrypt in native code (OpenSSL). The pure-JS version needed 30 s at N = 2 ** 14 on the owner's phone. */
export const nativeScrypt: Scrypt = (pin, salt, { N, r, p }) =>
  new Promise((resolve, reject) => {
    scrypt(pin, salt, 32, { N, r, p, maxmem: MAX_MEMORY }, (err, key) => {
      if (err || !key) reject(err ?? new Error('scrypt failed'));
      else resolve(new Uint8Array(key));
    });
  });
