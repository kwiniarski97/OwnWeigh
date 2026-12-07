import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn } from '../src/db/repo';
import { createMedication } from '../src/features/medication/medication-repo';
import { getRule, loadPlanInput, saveRule } from '../src/reminders/rules-repo';

const me = newId();
const other = newId();
const weekly = { type: 'weekly', weekday: 1, time: '08:00' } as const;
const sunday = { type: 'weekly', weekday: 7, time: '18:00' } as const;

describe('rules repo', () => {
  it('creates a rule once and updates it afterwards', () => {
    const db = makeTestDb();
    expect(getRule(db, me, 'weigh_in')).toBeNull();
    saveRule(db, me, 'weigh_in', { enabled: true, schedule: weekly }, 1);
    saveRule(db, me, 'weigh_in', { enabled: false, schedule: weekly }, 2);
    const rule = getRule(db, me, 'weigh_in');
    expect(rule).toMatchObject({ kind: 'weigh_in', enabled: false });
    expect(getRule(db, me, 'measurement')).toBeNull();
  });

  it('never reads or edits another person rule', () => {
    const db = makeTestDb();
    insertOwn(
      db,
      'reminder_rules',
      { ownerId: other, kind: 'weigh_in', schedule: weekly, enabled: true },
      1,
    );
    expect(getRule(db, me, 'weigh_in')).toBeNull();
    saveRule(db, me, 'weigh_in', { enabled: true, schedule: weekly }, 2);
    expect(getRule(db, other, 'weigh_in')).toMatchObject({ enabled: true });
    expect(getRule(db, me, 'weigh_in')?.ownerId).toBe(me);
  });
});

describe('loadPlanInput', () => {
  it('gathers my active medications with dose, my shots and my enabled rules', () => {
    const db = makeTestDb();
    const medId = createMedication(
      db,
      me,
      { name: 'Ozempic', schedule: sunday, startedOn: '2026-11-01', doseMg: 0.5 },
      1,
    );
    createMedication(
      db,
      other,
      { name: 'X', schedule: sunday, startedOn: '2026-11-01', doseMg: 1 },
      1,
    );
    insertOwn(
      db,
      'shots',
      {
        ownerId: me,
        medicationId: medId,
        takenAt: 1000,
        doseMg: 0.5,
        site: 'abdomen_left',
        note: null,
      },
      2,
    );
    saveRule(db, me, 'weigh_in', { enabled: true, schedule: weekly }, 3);
    const input = loadPlanInput(db, me, new Date(2026, 11, 9));
    expect(input.medications).toHaveLength(1);
    expect(input.medications[0]).toMatchObject({ id: medId, name: 'Ozempic', doseMg: 0.5 });
    expect(input.shotsByMed[medId]).toEqual([{ takenAt: 1000 }]);
    expect(input.rules).toHaveLength(1);
  });
});
