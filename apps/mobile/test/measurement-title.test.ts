import { describe, expect, it } from 'vitest';
import { measurementTitle } from '../src/features/timeline/measurement-title';

const label = (typeId: string, valueCm: number) => `${typeId} ${valueCm}`;

describe('measurementTitle', () => {
  it("joins every value with ' · '", () => {
    const values = ['a', 'b', 'c', 'd', 'e', 'f'].map((typeId, i) => ({ typeId, valueCm: i }));
    const title = measurementTitle(values, label);
    expect(title).toBe('a 0 · b 1 · c 2 · d 3 · e 4 · f 5');
    expect(title).not.toContain('+');
  });

  it('returns the single label for one value', () => {
    expect(measurementTitle([{ typeId: 'a', valueCm: 1 }], label)).toBe('a 1');
  });

  it("returns '' for none", () => {
    expect(measurementTitle([], label)).toBe('');
  });
});
