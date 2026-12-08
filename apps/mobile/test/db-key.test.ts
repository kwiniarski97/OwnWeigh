import { hkdfSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { deriveDbKey, keyPragmaValue } from '../src/db/db-key';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const dataKey = new Uint8Array(32).fill(1);

describe('db key', () => {
  it('the same data key gives the same db key', () => {
    expect(hex(deriveDbKey(dataKey))).toBe(hex(deriveDbKey(new Uint8Array(32).fill(1))));
  });

  it('the db key differs from the data key and from the key for another info string', () => {
    const k = deriveDbKey(dataKey);
    expect(k).toHaveLength(32);
    expect(hex(k)).not.toBe(hex(dataKey));
    const other = new Uint8Array(
      hkdfSync('sha256', dataKey, new Uint8Array(0), 'ownweigh-photo-v1', 32),
    );
    expect(hex(k)).not.toBe(hex(other));
  });

  it('an all-zero data key (a wiped key) throws', () => {
    expect(() => deriveDbKey(new Uint8Array(32))).toThrow();
  });

  it('a 16-byte data key throws', () => {
    expect(() => deriveDbKey(new Uint8Array(16))).toThrow();
  });

  it('keyPragmaValue is a quoted raw hex key', () => {
    expect(keyPragmaValue(deriveDbKey(dataKey))).toMatch(/^"x'[0-9a-f]{64}'"$/);
  });

  it('a known vector', () => {
    expect(hex(deriveDbKey(dataKey))).toBe(
      '7758f1e418ae40a913777f2623ddfff5c75d8823266e5427cfe53282447b85fc',
    );
  });
});
