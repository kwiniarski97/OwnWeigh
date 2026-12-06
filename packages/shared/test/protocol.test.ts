import { describe, expect, it } from 'vitest';
import {
  ErrorCode,
  PULL_DEFAULT_LIMIT,
  PUSH_MAX_RECORDS,
  compareCursor,
  compareVersions,
  createShareSchema,
  decodeCursor,
  encodeCursor,
  errorBodySchema,
  newId,
  pullQuerySchema,
  pushRequestSchema,
  configResponseSchema,
  META_INSTANCE_ID_KEY,
  semver,
  updateShareSchema,
} from '../src/index';
import type { ErrorCode as ErrorCodeT } from '../src/index';

describe('cursor', () => {
  it('encodes the initial cursor as 0', () => {
    expect(encodeCursor({ vrev: 0, id: '' })).toBe('0');
    expect(decodeCursor('0')).toEqual({ vrev: 0, id: '' });
  });
  it('round-trips', () => {
    const c = { vrev: 42, id: newId() };
    expect(encodeCursor(c)).toBe(`42:${c.id}`);
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
  });
  it.each(['', '-1:a', '1.5:a', 'x:y:z', '5:', ':a', 'abc', '1:a:b', '9007199254740992:a', ' 1:a'])(
    'rejects %j',
    (s) => {
      expect(() => decodeCursor(s)).toThrow(Error);
    },
  );
  it('refuses an empty id unless initial', () => {
    expect(() => encodeCursor({ vrev: 3, id: '' })).toThrow();
  });
  it('compares by vrev then id', () => {
    expect(compareCursor({ vrev: 5, id: 'b' }, { vrev: 5, id: 'a' })).toBeGreaterThan(0);
    expect(compareCursor({ vrev: 5, id: 'a' }, { vrev: 5, id: 'b' })).toBeLessThan(0);
    expect(compareCursor({ vrev: 4, id: 'z' }, { vrev: 5, id: 'a' })).toBeLessThan(0);
    expect(compareCursor({ vrev: 5, id: 'a' }, { vrev: 5, id: 'a' })).toBe(0);
  });
});

describe('compareVersions', () => {
  it('compares numerically', () => {
    expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('1.2.3', '1.3.0')).toBe(-1);
  });
  it('throws on leading zeros', () => {
    expect(() => compareVersions('01.2.3', '1.0.0')).toThrow();
    expect(() => compareVersions('1.02.3', '1.0.0')).toThrow();
  });
  it.each(['', '1', '1.2', '1.2.3.4', 'a.b.c', '1.2.-3', '1.2.3-beta', '01.2.3x'])(
    'throws on %j',
    (v) => {
      expect(() => compareVersions(v, '1.0.0')).toThrow();
      expect(() => compareVersions('1.0.0', v)).toThrow();
    },
  );
});

describe('api schemas', () => {
  it('error body', () => {
    const code: ErrorCodeT = 'NOT_OWNER';
    expect(errorBodySchema.parse({ code })).toEqual({ code });
    expect(errorBodySchema.safeParse({ code: 'NOPE' }).success).toBe(false);
    expect(ErrorCode.options).toContain('INTERNAL');
  });
  it('pull query defaults and bounds', () => {
    expect(pullQuerySchema.parse({})).toEqual({ since: '0', limit: PULL_DEFAULT_LIMIT });
    expect(pullQuerySchema.parse({ limit: '10' }).limit).toBe(10);
    expect(pullQuerySchema.safeParse({ limit: '1001' }).success).toBe(false);
    expect(pullQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
  });
  it('push request caps records', () => {
    expect(pushRequestSchema.safeParse({ records: [] }).success).toBe(true);
    const many = Array.from({ length: PUSH_MAX_RECORDS + 1 }, () => ({ id: 'a' }));
    expect(pushRequestSchema.safeParse({ records: many }).success).toBe(false);
    expect(pushRequestSchema.safeParse({ records: many.slice(1) }).success).toBe(true);
  });
  it('push request validates records per record, not as a whole', () => {
    const body = {
      records: [
        { id: 'a', entity: 'weight_entries', weightKg: -5 },
        { id: 'b', extra: 1 },
      ],
    };
    const r = pushRequestSchema.parse(body);
    expect(r.records).toHaveLength(2);
    expect(r.records[1]).toHaveProperty('extra', 1);
    expect(pushRequestSchema.safeParse({ records: [{ entity: 'x' }] }).success).toBe(false);
    expect(pushRequestSchema.safeParse({ records: [{ id: 5 }] }).success).toBe(false);
  });
  it('rejects duplicate share categories', () => {
    expect(
      createShareSchema.safeParse({ recipientId: newId(), categories: ['weight', 'weight'] })
        .success,
    ).toBe(false);
    expect(updateShareSchema.safeParse({ categories: ['weight', 'weight'] }).success).toBe(false);
    expect(updateShareSchema.safeParse({ categories: ['weight', 'notes'] }).success).toBe(true);
  });
  it('semver schema and config versions', () => {
    expect(semver.safeParse('1.2.3').success).toBe(true);
    expect(semver.safeParse('01.2.3').success).toBe(false);
    const cfg = {
      issuer: 'https://x.test',
      clientId: 'c',
      scopes: [],
      serverVersion: '1.0.0',
      minAppVersion: '0.1.0',
      instanceId: newId(),
    };
    expect(configResponseSchema.safeParse(cfg).success).toBe(true);
    expect(configResponseSchema.safeParse({ ...cfg, instanceId: 'nope' }).success).toBe(false);
    expect(configResponseSchema.safeParse({ ...cfg, instanceId: undefined }).success).toBe(false);
    expect(META_INSTANCE_ID_KEY).toBe('instance_id');
    expect(configResponseSchema.safeParse({ ...cfg, serverVersion: 'abc' }).success).toBe(false);
    expect(configResponseSchema.safeParse({ ...cfg, minAppVersion: '1.0' }).success).toBe(false);
  });
  it('share schemas need at least one category', () => {
    expect(createShareSchema.safeParse({ recipientId: newId(), categories: [] }).success).toBe(
      false,
    );
    expect(
      createShareSchema.safeParse({ recipientId: newId(), categories: ['weight'] }).success,
    ).toBe(true);
    expect(updateShareSchema.safeParse({ categories: ['bogus'] }).success).toBe(false);
  });
});
