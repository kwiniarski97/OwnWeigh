import { describe, expect, it } from 'vitest';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { insertOwn, listDirty } from '../src/db/repo';
import { shots } from '../src/db/schema';
import { createMedication, changeDose } from '../src/features/medication/medication-repo';
import { listActiveMedications, saveShot, shotDefaults } from '../src/features/log/shot-defaults';

const me = newId();
const other = newId();
const schedule = { type: 'weekly', weekday: 7, time: '18:00' } as const;
const nov = new Date(2026, 10, 1).getTime();
const dec1 = new Date(2026, 11, 1).getTime();
const dec6 = new Date(2026, 11, 6, 12, 0).getTime();

function setup() {
  const db = makeTestDb();
  const medId = createMedication(
    db,
    me,
    { name: 'Ozempic', schedule, startedOn: '2026-11-01', doseMg: 0.25 },
    1,
  );
  changeDose(db, me, medId, 0.5, dec1, 2);
  return { db, medId };
}

const shot = (ownerId: string, medicationId: string, takenAt: number, site: string) => ({
  ownerId,
  medicationId,
  takenAt,
  doseMg: 0.25,
  site: site as never,
  note: null,
});

describe('shotDefaults', () => {
  it('uses the current dose and the site after my last shot', () => {
    const { db, medId } = setup();
    insertOwn(db, 'shots', shot(me, medId, nov + 1000, 'thigh_right'), 3);
    expect(shotDefaults(db, me, medId, dec6)).toEqual({
      doseMg: 0.5,
      site: 'arm_left',
      takenAt: dec6,
    });
  });

  it('ignores other people shots and starts at the first site', () => {
    const { db, medId } = setup();
    insertOwn(db, 'shots', shot(other, medId, nov + 1000, 'thigh_right'), 3);
    expect(shotDefaults(db, me, medId, dec6).site).toBe('abdomen_left');
  });

  it('has a null dose when no dose applies yet', () => {
    const { db, medId } = setup();
    expect(shotDefaults(db, me, medId, nov - 1000).doseMg).toBeNull();
  });
});

describe('listActiveMedications', () => {
  it('lists only my active, non-deleted medications', () => {
    const { db, medId } = setup();
    const otherMed = insertOwn(
      db,
      'medications',
      { ownerId: other, name: 'X', schedule, active: true, startedOn: '2026-11-01' },
      1,
    );
    insertOwn(
      db,
      'medications',
      { ownerId: me, name: 'Off', schedule, active: false, startedOn: '2026-11-01' },
      1,
    );
    const ids = listActiveMedications(db, me).map((m) => m.id);
    expect(ids).toEqual([medId]);
    expect(ids).not.toContain(otherMed.id);
  });
});

describe('saveShot', () => {
  it('inserts a dirty shot of mine', () => {
    const { db, medId } = setup();
    const before = listDirty(db).length;
    saveShot(
      db,
      me,
      { medicationId: medId, takenAt: dec6, doseMg: 0.5, site: 'arm_left', note: null },
      9,
    );
    expect(db.select().from(shots).all()).toHaveLength(1);
    expect(listDirty(db)).toHaveLength(before + 1);
  });

  it('refuses another person medication', () => {
    const { db } = setup();
    const otherMed = insertOwn(
      db,
      'medications',
      { ownerId: other, name: 'X', schedule, active: true, startedOn: '2026-11-01' },
      1,
    );
    expect(() =>
      saveShot(
        db,
        me,
        { medicationId: otherMed.id, takenAt: dec6, doseMg: 0.5, site: 'arm_left', note: null },
        9,
      ),
    ).toThrow();
    expect(db.select().from(shots).all()).toHaveLength(0);
  });
});
