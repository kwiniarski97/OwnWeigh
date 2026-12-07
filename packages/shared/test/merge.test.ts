import { describe, expect, it } from 'vitest';
import { isVisibleTo, newId, resolveIncoming, shouldServerAccept } from '../src/index';
import type { SyncRecord, VisibilityEntry } from '../src/index';

const owner = newId();
const live = (updatedAt: number): SyncRecord => ({
  entity: 'weight_entries',
  id: newId(),
  ownerId: owner,
  createdAt: 1,
  updatedAt,
  deletedAt: null,
  measuredAt: 5000,
  weightKg: 90,
  note: null,
});
const tomb = (updatedAt: number): SyncRecord => ({
  entity: 'weight_entries',
  id: newId(),
  ownerId: owner,
  createdAt: 1,
  updatedAt,
  deletedAt: updatedAt,
});

describe('shouldServerAccept', () => {
  it('accepts when nothing stored', () => {
    expect(shouldServerAccept(null, live(1))).toBe(true);
    expect(shouldServerAccept(null, tomb(1))).toBe(true);
  });
  it('never overwrites a stored tombstone', () => {
    const stored = { updatedAt: 100, deleted: true };
    expect(shouldServerAccept(stored, live(500))).toBe(false);
    expect(shouldServerAccept(stored, tomb(500))).toBe(false);
  });
  it('incoming tombstone beats live regardless of updatedAt', () => {
    expect(shouldServerAccept({ updatedAt: 500, deleted: false }, tomb(100))).toBe(true);
  });
  it('last write wins for live over live, ties to incoming', () => {
    const stored = { updatedAt: 100, deleted: false };
    expect(shouldServerAccept(stored, live(101))).toBe(true);
    expect(shouldServerAccept(stored, live(100))).toBe(true);
    expect(shouldServerAccept(stored, live(99))).toBe(false);
  });
});

describe('resolveIncoming', () => {
  it('incoming tombstone always deletes', () => {
    expect(resolveIncoming({ updatedAt: 500, dirty: true, deleted: false }, tomb(1))).toBe(
      'delete',
    );
    expect(resolveIncoming({ updatedAt: 1, dirty: false, deleted: true }, tomb(1))).toBe('delete');
    expect(resolveIncoming(null, tomb(1))).toBe('delete');
  });
  it('local tombstone beats incoming live', () => {
    expect(resolveIncoming({ updatedAt: 100, dirty: true, deleted: true }, live(900))).toBe('skip');
    expect(resolveIncoming({ updatedAt: 100, dirty: false, deleted: true }, live(900))).toBe(
      'skip',
    );
  });
  it('dirty local row: newer wins', () => {
    expect(resolveIncoming({ updatedAt: 200, dirty: true, deleted: false }, live(100))).toBe(
      'skip',
    );
    expect(resolveIncoming({ updatedAt: 100, dirty: true, deleted: false }, live(200))).toBe(
      'apply',
    );
  });
  it('clean or missing local row applies', () => {
    expect(resolveIncoming({ updatedAt: 900, dirty: false, deleted: false }, live(1))).toBe(
      'apply',
    );
    expect(resolveIncoming(null, live(1))).toBe('apply');
  });
});

describe('isVisibleTo', () => {
  const me = newId();
  const vis = (categories: VisibilityEntry['categories']): VisibilityEntry[] => [
    { ownerId: owner, displayName: 'A', categories },
  ];
  it('own records are visible', () => {
    expect(isVisibleTo({ ownerId: me, entity: 'reminder_rules' }, me, [])).toBe(true);
  });
  it('reminder_rules of others never visible', () => {
    expect(
      isVisibleTo(
        { ownerId: owner, entity: 'reminder_rules' },
        me,
        vis(['weight', 'measurements', 'medication', 'notes']),
      ),
    ).toBe(false);
  });
  it('shots need the medication category', () => {
    const rec = { ownerId: owner, entity: 'shots' as const };
    expect(isVisibleTo(rec, me, vis(['medication']))).toBe(true);
    expect(isVisibleTo(rec, me, vis(['weight', 'notes']))).toBe(false);
    expect(isVisibleTo(rec, me, [])).toBe(false);
  });
  it('isVisibleTo: photo visible only with photos category', () => {
    const rec = { ownerId: owner, entity: 'photos' as const };
    expect(isVisibleTo(rec, me, vis(['measurements']))).toBe(false);
    expect(isVisibleTo(rec, me, vis(['photos']))).toBe(true);
  });
});
