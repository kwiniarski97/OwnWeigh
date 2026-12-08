import { gcm } from '@noble/ciphers/aes.js';
import type { RandomBytes } from '../../lock/crypto';

/** AES-256-GCM. `seal` returns ciphertext || tag; `open` throws on a bad tag. */
export type Aes = {
  seal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array): Uint8Array;
  open(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array): Uint8Array;
};

export const nobleAes: Aes = {
  seal: (key, nonce, aad, plain) => gcm(key, nonce, aad).encrypt(plain),
  open: (key, nonce, aad, sealed) => gcm(key, nonce, aad).decrypt(sealed),
};

export class PhotoCryptoError extends Error {
  override name = 'PhotoCryptoError';
}

// File layout: "OWP1" || nonce (12) || ciphertext+tag, with the photo id (UTF-8) as AAD.
// A JPEG starts FF D8 FF, so the magic never collides with plaintext.
const MAGIC = Uint8Array.from([0x4f, 0x57, 0x50, 0x31]);
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = MAGIC.length + NONCE_BYTES;

export function isSealed(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((b, i) => bytes[i] === b);
}

export function sealPhoto(
  aes: Aes,
  key: Uint8Array,
  id: string,
  plain: Uint8Array,
  randomBytes: RandomBytes,
): Uint8Array {
  const nonce = randomBytes(NONCE_BYTES);
  const sealed = aes.seal(key, nonce, new TextEncoder().encode(id), plain);
  const out = new Uint8Array(HEADER_BYTES + sealed.length);
  out.set(MAGIC, 0);
  out.set(nonce, MAGIC.length);
  out.set(sealed, HEADER_BYTES);
  return out;
}

export function openPhoto(aes: Aes, key: Uint8Array, id: string, data: Uint8Array): Uint8Array {
  if (!isSealed(data) || data.length < HEADER_BYTES + TAG_BYTES) {
    throw new PhotoCryptoError('not a sealed photo');
  }
  try {
    return aes.open(
      key,
      data.subarray(MAGIC.length, HEADER_BYTES),
      new TextEncoder().encode(id),
      data.subarray(HEADER_BYTES),
    );
  } catch {
    throw new PhotoCryptoError('photo cannot be opened');
  }
}
