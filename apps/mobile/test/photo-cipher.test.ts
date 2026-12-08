import { describe, expect, it } from 'vitest';
import {
  isSealed,
  nobleAes,
  openPhoto,
  PhotoCryptoError,
  sealPhoto,
} from '../src/features/photos/photo-cipher';

function countingRandom() {
  let n = 0;
  return (len: number) => new Uint8Array(len).fill(++n);
}

const key = new Uint8Array(32).fill(7);
const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const plain = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]);

describe('photo cipher', () => {
  it('round trip returns the original bytes', () => {
    const sealed = sealPhoto(nobleAes, key, id, plain, countingRandom());
    expect(openPhoto(nobleAes, key, id, sealed)).toEqual(plain);
  });

  it('sealed output starts with OWP1 and isSealed is true, a JPEG header (FF D8 FF E0) is not sealed', () => {
    const sealed = sealPhoto(nobleAes, key, id, plain, countingRandom());
    expect(Array.from(sealed.subarray(0, 4))).toEqual([0x4f, 0x57, 0x50, 0x31]);
    expect(isSealed(sealed)).toBe(true);
    expect(isSealed(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
  });

  it('a different key throws PhotoCryptoError', () => {
    const sealed = sealPhoto(nobleAes, key, id, plain, countingRandom());
    expect(() => openPhoto(nobleAes, new Uint8Array(32).fill(8), id, sealed)).toThrow(
      PhotoCryptoError,
    );
  });

  it('a different id throws PhotoCryptoError', () => {
    const sealed = sealPhoto(nobleAes, key, id, plain, countingRandom());
    expect(() => openPhoto(nobleAes, key, 'another-id', sealed)).toThrow(PhotoCryptoError);
  });

  it('one flipped byte anywhere throws', () => {
    const sealed = sealPhoto(nobleAes, key, id, plain, countingRandom());
    for (let i = 0; i < sealed.length; i++) {
      const bad = sealed.slice();
      bad[i] ^= 1;
      expect(() => openPhoto(nobleAes, key, id, bad)).toThrow(PhotoCryptoError);
    }
  });

  it('input shorter than magic+nonce+tag throws', () => {
    const sealed = sealPhoto(nobleAes, key, id, plain, countingRandom());
    expect(() => openPhoto(nobleAes, key, id, sealed.subarray(0, 31))).toThrow(PhotoCryptoError);
    expect(() => openPhoto(nobleAes, key, id, new Uint8Array(0))).toThrow(PhotoCryptoError);
  });

  it('two seals of the same photo differ', () => {
    const rnd = countingRandom();
    const a = sealPhoto(nobleAes, key, id, plain, rnd);
    const b = sealPhoto(nobleAes, key, id, plain, rnd);
    expect(a).not.toEqual(b);
  });
});
