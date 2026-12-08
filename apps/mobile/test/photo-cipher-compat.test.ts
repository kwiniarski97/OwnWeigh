import { createCipheriv, createDecipheriv, randomBytes as nodeRandom } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type Aes, nobleAes, openPhoto, sealPhoto } from '../src/features/photos/photo-cipher';

// Stands in for the native OpenSSL implementation in aes-native.ts: same primitive, same layout.
const nodeAes: Aes = {
  seal(key, nonce, aad, plain) {
    const c = createCipheriv('aes-256-gcm', key, nonce);
    c.setAAD(aad);
    const body = Buffer.concat([c.update(plain), c.final()]);
    return new Uint8Array(Buffer.concat([body, c.getAuthTag()]));
  },
  open(key, nonce, aad, sealed) {
    const d = createDecipheriv('aes-256-gcm', key, nonce);
    d.setAAD(aad);
    d.setAuthTag(sealed.subarray(sealed.length - 16));
    return new Uint8Array(
      Buffer.concat([d.update(sealed.subarray(0, sealed.length - 16)), d.final()]),
    );
  },
};

const rnd = (len: number) => new Uint8Array(nodeRandom(len));
const key = rnd(32);
const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('native and reference AES-GCM share one file format', () => {
  for (const size of [0, 1, 3 * 1024 * 1024]) {
    const plain = rnd(size);
    it(`noble opens what node sealed (${size} bytes)`, () => {
      const sealed = sealPhoto(nodeAes, key, id, plain, rnd);
      expect(openPhoto(nobleAes, key, id, sealed)).toEqual(plain);
    });
    it(`node opens what noble sealed (${size} bytes)`, () => {
      const sealed = sealPhoto(nobleAes, key, id, plain, rnd);
      expect(openPhoto(nodeAes, key, id, sealed)).toEqual(plain);
    });
  }
});
