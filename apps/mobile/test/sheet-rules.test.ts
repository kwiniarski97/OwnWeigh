import { describe, expect, it } from 'vitest';
import { dragOffset, isFormDirty, releaseAction } from '../src/ui/sheet-rules';

describe('isFormDirty', () => {
  it('is clean while the values match the first ones', () => {
    expect(isFormDirty({ w: '92,4', note: '' }, { w: '92,4', note: '' })).toBe(false);
  });

  it('is dirty after any change, nested ones included', () => {
    expect(isFormDirty({ w: '92,4' }, { w: '92,5' })).toBe(true);
    expect(isFormDirty({ chosen: {} }, { chosen: { nausea: 1 } })).toBe(true);
    expect(isFormDirty({ photos: [] }, { photos: ['a'] })).toBe(true);
  });

  it('ignores key order', () => {
    expect(isFormDirty({ a: 1, b: { x: 1, y: 2 } }, { b: { y: 2, x: 1 }, a: 1 })).toBe(false);
  });
});

describe('dragOffset', () => {
  it('follows the finger down and never lifts the sheet above its place', () => {
    expect(dragOffset(120, false)).toBe(120);
    expect(dragOffset(-40, false)).toBe(0);
  });

  it('resists when the form has changes', () => {
    expect(dragOffset(120, true)).toBeLessThan(60);
    expect(dragOffset(120, true)).toBeGreaterThan(0);
  });
});

describe('releaseAction', () => {
  const height = 400;

  it('springs back after a short, slow drag', () => {
    expect(releaseAction({ translation: 60, velocity: 200, height })).toBe('stay');
  });

  it('closes after dragging past a quarter of the sheet', () => {
    expect(releaseAction({ translation: 120, velocity: 0, height })).toBe('close');
  });

  it('closes on a fast downward fling', () => {
    expect(releaseAction({ translation: 30, velocity: 1500, height })).toBe('close');
  });

  it('stays on a fling back up', () => {
    expect(releaseAction({ translation: 150, velocity: -1500, height })).toBe('stay');
  });
});
