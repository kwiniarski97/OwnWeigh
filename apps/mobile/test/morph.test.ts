import { describe, expect, it } from 'vitest';
import { resampleToCommonPath } from '../src/ui/morph';
import { checkPath, scallopPath } from '../src/ui/shapes';

const points = (d: string) =>
  [...d.matchAll(/([ML])\s*(-?[\d.]+)\s+(-?[\d.]+)/g)].map((m) => ({
    cmd: m[1],
    x: Number(m[2]),
    y: Number(m[3]),
  }));

describe('resampleToCommonPath', () => {
  const scallop = scallopPath(44, 44, 43, 37, 9);
  const check = checkPath(44, 44, 30);

  it('gives both paths the same point count', () => {
    const [a, b] = resampleToCommonPath(scallop, check);
    expect(points(a)).toHaveLength(64);
    expect(points(b)).toHaveLength(64);
  });

  it('honours a custom sample count and emits only M then L commands', () => {
    const [a, b] = resampleToCommonPath(scallop, check, 100);
    for (const d of [a, b]) {
      const pts = points(d);
      expect(pts).toHaveLength(100);
      expect(pts[0].cmd).toBe('M');
      expect(pts.slice(1).every((p) => p.cmd === 'L')).toBe(true);
      expect(d).not.toMatch(/[AZ]/);
    }
  });

  it('starts and ends the check at its own endpoints', () => {
    const [, b] = resampleToCommonPath(scallop, check);
    const pts = points(b);
    expect(pts[0].x).toBeCloseTo(29, 1);
    expect(pts[0].y).toBeCloseTo(44, 1);
    expect(pts[63].x).toBeCloseTo(59, 1);
    expect(pts[63].y).toBeCloseTo(44 - 9, 1);
  });

  it('keeps scallop points between the valley and peak radii and closes the loop', () => {
    const [a] = resampleToCommonPath(scallop, check);
    const pts = points(a);
    for (const p of pts) {
      const r = Math.hypot(p.x - 44, p.y - 44);
      expect(r).toBeGreaterThan(36.5);
      expect(r).toBeLessThan(43.5);
    }
    expect(pts[63].x).toBeCloseTo(pts[0].x, 1);
    expect(pts[63].y).toBeCloseTo(pts[0].y, 1);
  });

  it('spaces points evenly along a straight line', () => {
    const [a] = resampleToCommonPath('M0 0 L100 0', 'M0 0 L0 10', 11);
    expect(points(a).map((p) => p.x)).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]);
  });

  it('handles a degenerate single-point path without NaN', () => {
    const [a] = resampleToCommonPath('M5 5', check, 8);
    expect(points(a)).toHaveLength(8);
    expect(a).not.toMatch(/NaN/);
  });
});
