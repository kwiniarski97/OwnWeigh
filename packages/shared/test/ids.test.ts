import { describe, expect, it } from 'vitest';
import { validate, version } from 'uuid';
import { CATEGORY_OF, builtinMeasurementTypeId, newId } from '../src/index';

describe('newId', () => {
  it('is a UUIDv7', () => {
    const id = newId();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7/);
    expect(validate(id)).toBe(true);
    expect(version(id)).toBe(7);
  });

  it('sorts in creation order', () => {
    const ids = Array.from({ length: 100 }, () => newId());
    expect([...ids].sort()).toEqual(ids);
    expect(new Set(ids).size).toBe(100);
  });
});

describe('builtinMeasurementTypeId', () => {
  it('is stable, distinct per key and a UUIDv5', () => {
    const a = builtinMeasurementTypeId('u1', 'waist');
    expect(builtinMeasurementTypeId('u1', 'waist')).toBe(a);
    expect(builtinMeasurementTypeId('u1', 'hips')).not.toBe(a);
    expect(builtinMeasurementTypeId('u2', 'waist')).not.toBe(a);
    expect(validate(a)).toBe(true);
    expect(version(a)).toBe(5);
  });
});

describe('CATEGORY_OF', () => {
  it('maps entities to categories', () => {
    expect(CATEGORY_OF.shots).toBe('medication');
    expect(CATEGORY_OF.reminder_rules).toBeNull();
    expect(CATEGORY_OF.profile).toBe('weight');
    expect(CATEGORY_OF.weight_entries).toBe('weight');
    expect(CATEGORY_OF.measurement_types).toBe('measurements');
    expect(CATEGORY_OF.checkins).toBe('notes');
  });
});
