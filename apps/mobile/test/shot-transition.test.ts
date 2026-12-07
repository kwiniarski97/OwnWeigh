import { describe, expect, it } from 'vitest';
import { shotSatisfied, type ShotSlotKey } from '../src/features/today/shot-transition';

const key = (over: Partial<ShotSlotKey> = {}): ShotSlotKey => ({
  ownerId: 'me',
  medicationId: 'med',
  slotMs: 1000,
  lastShotId: 's1',
  ...over,
});

describe('shotSatisfied', () => {
  it('is false on first mount (nothing before)', () => {
    expect(shotSatisfied(null, key())).toBe(false);
  });

  it('is true when the same person and medication move to a later slot', () => {
    expect(shotSatisfied(key(), key({ slotMs: 2000, lastShotId: 's2' }))).toBe(true);
  });

  it('is false while the slot is unchanged (including becoming overdue)', () => {
    expect(shotSatisfied(key(), key())).toBe(false);
  });

  it('is false on a person switch', () => {
    expect(shotSatisfied(key(), key({ ownerId: 'other', slotMs: 2000, lastShotId: 's2' }))).toBe(
      false,
    );
  });

  it('is false for a different medication', () => {
    expect(shotSatisfied(key(), key({ medicationId: 'x', slotMs: 2000, lastShotId: 's2' }))).toBe(
      false,
    );
  });

  it('is false when the slot moves earlier or the shot disappears', () => {
    expect(shotSatisfied(key({ slotMs: 2000 }), key())).toBe(false);
    expect(shotSatisfied(key(), null)).toBe(false);
  });

  it('is false when the slot moves later but the latest shot is unchanged (schedule edit, missed slot)', () => {
    expect(shotSatisfied(key(), key({ slotMs: 2000 }))).toBe(false);
  });

  it('is true for the first shot ever (null to a shot) with the slot moving later', () => {
    expect(shotSatisfied(key({ lastShotId: null }), key({ slotMs: 2000, lastShotId: 's1' }))).toBe(
      true,
    );
  });

  it('is false when the latest shot disappears', () => {
    expect(shotSatisfied(key(), key({ slotMs: 2000, lastShotId: null }))).toBe(false);
  });
});
