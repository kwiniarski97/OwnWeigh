import { describe, expect, it } from 'vitest';
import {
  fromBase64,
  generateDataKey,
  toBase64,
  unwrapWithPin,
  wrapWithPin,
  scryptDefault,
  type RandomBytes,
  type Scrypt,
} from '../src/lock/crypto';

const kdf = { N: 16, r: 8, p: 1 };

function seeded(): RandomBytes {
  let c = 1;
  return (n) => Uint8Array.from({ length: n }, () => (c = (c * 31 + 7) % 251));
}

describe('lock crypto', () => {
  it('round trips the data key with the right PIN', async () => {
    const rb = seeded();
    const key = generateDataKey(rb);
    const wrap = await wrapWithPin(key, '123456', rb, kdf);
    expect(await unwrapWithPin(wrap, '123456')).toEqual(key);
  });

  it('returns null for a wrong PIN', async () => {
    const rb = seeded();
    const wrap = await wrapWithPin(generateDataKey(rb), '123456', rb, kdf);
    expect(await unwrapWithPin(wrap, '654321')).toBeNull();
  });

  it('treats 000123 and 123 as different PINs', async () => {
    const rb = seeded();
    const wrap = await wrapWithPin(generateDataKey(rb), '000123', rb, kdf);
    expect(await unwrapWithPin(wrap, '123')).toBeNull();
    expect(await unwrapWithPin(wrap, '000123')).not.toBeNull();
  });

  it('two wraps of the same key and PIN differ', async () => {
    const rb = seeded();
    const key = generateDataKey(rb);
    const a = await wrapWithPin(key, '123456', rb, kdf);
    const b = await wrapWithPin(key, '123456', rb, kdf);
    expect(a).not.toEqual(b);
  });

  it('returns null for garbage and for a truncated blob', async () => {
    const rb = seeded();
    const wrap = await wrapWithPin(generateDataKey(rb), '123456', rb, kdf);
    const parsed = JSON.parse(wrap) as { blob: string };
    const cut = JSON.stringify({ ...parsed, blob: parsed.blob.slice(0, 20) });
    expect(await unwrapWithPin('x', '123456')).toBeNull();
    expect(await unwrapWithPin('{}', '123456')).toBeNull();
    expect(await unwrapWithPin(cut, '123456')).toBeNull();
  });

  it('generateDataKey is 32 bytes and not all zero', () => {
    const key = generateDataKey(seeded());
    expect(key).toHaveLength(32);
    expect(key.some((b) => b !== 0)).toBe(true);
  });

  it('base64 round trips every byte value', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(fromBase64(toBase64(all))).toEqual(all);
  });

  it('uses the supplied scrypt for both wrapping and unwrapping, and its output equals noble scrypt', async () => {
    const rb = seeded();
    const calls: string[] = [];
    const spy: Scrypt = (pin, salt, params) => {
      calls.push(`${pin}/${params.N}`);
      return scryptDefault(pin, salt, params);
    };
    const key = generateDataKey(rb);
    const wrap = await wrapWithPin(key, '123456', rb, kdf, spy);
    expect(await unwrapWithPin(wrap, '123456', spy)).toEqual(key);
    expect(calls).toEqual(['123456/16', '123456/16']);
    // A wrap made with the supplied scrypt opens with the default one (same standard function).
    expect(await unwrapWithPin(wrap, '123456')).toEqual(key);
  });
});
