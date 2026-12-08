import { createCipheriv, createDecipheriv } from 'react-native-quick-crypto';
import type { Aes } from './photo-cipher';

const TAG_BYTES = 16;

type Bytes = Parameters<ReturnType<typeof createCipheriv>['setAAD']>[0];

// quick-crypto wants its own Buffer type; it reads the same bytes from any Uint8Array.
const asBuffer = (b: Uint8Array) => b as unknown as Bytes;
// update/final/getAuthTag return `Buffer.from(<fresh native ArrayBuffer>)`: a Uint8Array view of its own,
// unpooled buffer. A zero-copy view of it is enough, since every result is copied into `out` at once.
const toBytes = (b: Uint8Array) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

/** AES-256-GCM in native code (OpenSSL). Same ciphertext || tag layout as `nobleAes`. */
export const nativeAes: Aes = {
  seal(key, nonce, aad, plain) {
    const cipher = createCipheriv('aes-256-gcm', asBuffer(key), asBuffer(nonce));
    cipher.setAAD(asBuffer(aad));
    const body = toBytes(cipher.update(asBuffer(plain)));
    const rest = toBytes(cipher.final());
    const tag = toBytes(cipher.getAuthTag());
    const out = new Uint8Array(body.length + rest.length + tag.length);
    out.set(body, 0);
    out.set(rest, body.length);
    out.set(tag, body.length + rest.length);
    return out;
  },
  open(key, nonce, aad, sealed) {
    if (sealed.length < TAG_BYTES) throw new Error('sealed data shorter than the tag');
    const decipher = createDecipheriv('aes-256-gcm', asBuffer(key), asBuffer(nonce));
    decipher.setAAD(asBuffer(aad));
    decipher.setAuthTag(asBuffer(sealed.subarray(sealed.length - TAG_BYTES)));
    const body = toBytes(decipher.update(asBuffer(sealed.subarray(0, sealed.length - TAG_BYTES))));
    const rest = toBytes(decipher.final()); // throws when the tag check fails
    const out = new Uint8Array(body.length + rest.length);
    out.set(body, 0);
    out.set(rest, body.length);
    return out;
  },
};
