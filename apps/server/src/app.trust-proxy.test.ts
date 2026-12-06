import { describe, expect, it } from 'vitest';
import { parseTrustProxy } from './app';

describe('parseTrustProxy', () => {
  it('maps booleans, hop counts and presets', () => {
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('2')).toBe(2);
    expect(parseTrustProxy('loopback')).toBe('loopback');
  });
});
