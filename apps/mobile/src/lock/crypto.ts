import { gcm } from '@noble/ciphers/aes.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';

export type KdfParams = { N: number; r: number; p: number };
export type RandomBytes = (n: number) => Uint8Array;
/** Derives the 32-byte PIN key. The app passes a native scrypt; the pure-JS one below is the default and the reference. */
export type Scrypt = (pin: string, salt: Uint8Array, kdf: KdfParams) => Promise<Uint8Array>;

// scrypt cost for the PIN key (64 MiB of memory). A 6-digit PIN has only a million values, so the cost is what slows a guesser who can run code in the app; the Keystore-held wrap is the main barrier. Measured with the native scrypt on an RMX3851: 2 ** 15 took 112 ms, 2 ** 16 took 171 ms, and 2 ** 17 does not fit the 128 MiB limit in scrypt-native.ts. The pure-JS scrypt needed 30 s at 2 ** 14 there.
export const DEFAULT_KDF: KdfParams = { N: 2 ** 16, r: 8, p: 1 };

const NONCE_BYTES = 12;
const SALT_BYTES = 16;
const KEY_BYTES = 32;
const TAG_BYTES = 16;

export function toBase64(b: Uint8Array): string {
  let s = '';
  for (const byte of b) s += String.fromCharCode(byte);
  return btoa(s);
}

export function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function generateDataKey(randomBytes: RandomBytes): Uint8Array {
  return randomBytes(KEY_BYTES);
}

export const scryptDefault: Scrypt = (pin, salt, kdf) => {
  return scryptAsync(new TextEncoder().encode(pin), salt, {
    ...kdf,
    dkLen: KEY_BYTES,
    asyncTick: 10,
  });
};

export async function wrapWithPin(
  dataKey: Uint8Array,
  pin: string,
  randomBytes: RandomBytes,
  kdf: KdfParams = DEFAULT_KDF,
  scrypt: Scrypt = scryptDefault,
): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const nonce = randomBytes(NONCE_BYTES);
  const key = await scrypt(pin, salt, kdf);
  const sealed = gcm(key, nonce).encrypt(dataKey);
  const blob = new Uint8Array(nonce.length + sealed.length);
  blob.set(nonce, 0);
  blob.set(sealed, nonce.length);
  return JSON.stringify({ v: 1, kdf, salt: toBase64(salt), blob: toBase64(blob) });
}

/** Null means the PIN is wrong or the wrap is unreadable. A failing `scrypt` rejects instead: that is not a wrong PIN. */
export async function unwrapWithPin(
  wrapped: string,
  pin: string,
  scrypt: Scrypt = scryptDefault,
): Promise<Uint8Array | null> {
  let blob: Uint8Array;
  let salt: Uint8Array;
  let params: KdfParams;
  try {
    const w = JSON.parse(wrapped) as {
      v?: unknown;
      salt?: unknown;
      blob?: unknown;
      kdf?: { N?: unknown; r?: unknown; p?: unknown };
    } | null;
    if (w?.v !== 1 || typeof w.salt !== 'string' || typeof w.blob !== 'string') return null;
    const { N, r, p } = w.kdf ?? {};
    if (![N, r, p].every((n) => Number.isInteger(n) && (n as number) > 0)) return null;
    blob = fromBase64(w.blob);
    if (blob.length < NONCE_BYTES + TAG_BYTES) return null;
    salt = fromBase64(w.salt);
    params = { N: N as number, r: r as number, p: p as number };
  } catch {
    return null;
  }
  const key = await scrypt(pin, salt, params);
  try {
    return gcm(key, blob.subarray(0, NONCE_BYTES)).decrypt(blob.subarray(NONCE_BYTES));
  } catch {
    return null;
  } finally {
    key.fill(0);
  }
}
