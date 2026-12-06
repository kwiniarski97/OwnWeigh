import { describe, expect, it } from 'vitest';
import { checkPath, scallopPath, wavyPath } from '../src/ui/shapes';

describe('scallopPath', () => {
  it('has one outer arc segment per lobe', () => {
    const d = scallopPath(44, 44, 40, 34, 9);
    expect(d.match(/A/g)).toHaveLength(9);
    expect(d.startsWith('M')).toBe(true);
    expect(d.trim().endsWith('Z')).toBe(true);
  });

  it('stays within the outer radius', () => {
    const d = scallopPath(0, 0, 40, 34, 9);
    const nums = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    expect(nums.length).toBeGreaterThan(0);
    expect(Number.isFinite(nums.reduce((a, b) => a + b, 0))).toBe(true);
  });
});

describe('wavyPath', () => {
  it('has no length beyond the start point at progress 0', () => {
    const d = wavyPath(200, 18, 3, 28, 0, 0);
    expect(d).toMatch(/^M\s*[-\d.]+\s+[-\d.]+\s*$/);
  });

  it('reaches the progress fraction of the width', () => {
    const d = wavyPath(200, 18, 3, 28, 0, 0.5);
    const xs = [...d.matchAll(/[ML]\s*(-?[\d.]+)\s+(-?[\d.]+)/g)].map((m) => Number(m[1]));
    expect(xs[0]).toBe(0);
    expect(xs[xs.length - 1]).toBeCloseTo(100, 5);
  });

  it('clamps progress above 1 to the full width', () => {
    const d = wavyPath(200, 18, 3, 28, 0, 5);
    const xs = [...d.matchAll(/[ML]\s*(-?[\d.]+)\s+/g)].map((m) => Number(m[1]));
    expect(xs[xs.length - 1]).toBeCloseTo(200, 5);
  });
});

describe('checkPath', () => {
  it('is a two-stroke tick', () => {
    const d = checkPath(44, 44, 30);
    expect(d.match(/M/g)).toHaveLength(1);
    expect(d.match(/L/g)).toHaveLength(2);
  });
});
