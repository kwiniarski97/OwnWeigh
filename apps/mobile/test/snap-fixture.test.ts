import { describe, expect, it } from 'vitest';
import { MEASUREMENT_KEYS, syncRecordSchema } from '@ow/shared';
import type { LiveRecord } from '@ow/shared';
import { buildFixture } from '../snap/fixture/build-fixture';

const OWNER = '0190a000-0000-7000-8000-000000000001';
const NOW = Date.parse('2026-06-15T10:00:00+02:00');

/** The moment each record describes (not when it was written). */
function eventTimes(records: LiveRecord[]): number[] {
  const out: number[] = [];
  for (const r of records) {
    for (const key of ['measuredAt', 'takenAt', 'at', 'effectiveFrom', 'createdAt', 'updatedAt']) {
      const v = (r as Record<string, unknown>)[key];
      if (typeof v === 'number') out.push(v);
    }
  }
  return out;
}

describe('snap fixture', () => {
  const f = buildFixture(OWNER, NOW);

  it('every record is a valid sync record of the owner', () => {
    for (const r of f.records) {
      const parsed = syncRecordSchema.safeParse(r);
      expect(parsed.success, `${r.entity} ${r.id}: ${JSON.stringify(parsed.error?.issues)}`).toBe(
        true,
      );
      expect(r.ownerId).toBe(OWNER);
    }
  });

  it('is deterministic', () => expect(buildFixture(OWNER, NOW)).toEqual(f));

  it('has unique ids', () => {
    expect(new Set(f.records.map((r) => r.id)).size).toBe(f.records.length);
  });

  it('has the profile, all built-in measurement types and a custom one', () => {
    expect(f.records.filter((r) => r.entity === 'profile')).toHaveLength(1);
    const types = f.records.filter((r) => r.entity === 'measurement_types');
    expect(
      types
        .map((t) => t.key)
        .filter(Boolean)
        .sort(),
    ).toEqual([...MEASUREMENT_KEYS].sort());
    expect(types.some((t) => t.customName === 'Obwód łydki prawej (stojąc)')).toBe(true);
  });

  it('puts nothing in the last hour or the future', () => {
    for (const t of eventTimes(f.records)) expect(t).toBeLessThanOrEqual(NOW - 60 * 60_000);
  });

  it('last shot is Tuesday 2026-06-09, so the next one is due tomorrow', () => {
    const shots = f.records.filter((r) => r.entity === 'shots');
    expect(shots).toHaveLength(16);
    const last = Math.max(...shots.map((s) => s.takenAt));
    expect(new Date(last).toISOString().slice(0, 10)).toBe('2026-06-09');
  });

  it('weights fall from 104 to about 92.4 kg', () => {
    const weights = f.records
      .filter((r) => r.entity === 'weight_entries')
      .sort((a, b) => a.measuredAt - b.measuredAt);
    expect(weights[0].weightKg).toBeCloseTo(104, 0);
    expect(Math.abs(weights.at(-1)!.weightKg - 92.4)).toBeLessThanOrEqual(0.5);
  });

  it('has photos with uploads and long Polish text', () => {
    expect(f.photoIds).toHaveLength(4);
    const photos = f.records.filter((r) => r.entity === 'photos');
    expect(photos.map((p) => p.id).sort()).toEqual([...f.photoIds].sort());
    expect(
      f.records.some((r) => r.entity === 'weight_entries' && (r.note?.length ?? 0) > 120),
    ).toBe(true);
  });
});
