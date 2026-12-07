import { describe, expect, it, vi } from 'vitest';
import { EXPORT_PREFIX, purgeDeviceTraces } from '../src/privacy/purge';
import { newId } from '@ow/shared';
import { makeTestDb } from './helpers/test-db';
import { createMedication } from '../src/features/medication/medication-repo';
import { ownsMedicationIn, shouldHandleTap } from '../src/reminders/tap';

function file(name: string) {
  return { name, delete: vi.fn() };
}

function setup() {
  const files = [
    file(`${EXPORT_PREFIX}2026-12-01.json`),
    file(`${EXPORT_PREFIX}2026-12-02.zip`),
    file('other.txt'),
  ];
  const calls: string[] = [];
  const deps = {
    stopReminderRuns: vi.fn(async () => void calls.push('stop')),
    cancelReminders: vi.fn(async () => void calls.push('cancel')),
    dismissNotifications: vi.fn(async () => void calls.push('dismiss')),
    listCacheFiles: () => files,
    removePhotoFolders: vi.fn(() => void calls.push('photos')),
  };
  return { files, calls, deps };
}

describe('purgeDeviceTraces', () => {
  it('stops reminder runs, cancels reminders, dismisses delivered ones and deletes only export files', async () => {
    const { files, calls, deps } = setup();
    await purgeDeviceTraces(deps);
    expect(calls).toEqual(['stop', 'cancel', 'dismiss', 'photos']);
    expect(files[0].delete).toHaveBeenCalled();
    expect(files[1].delete).toHaveBeenCalled();
    expect(files[2].delete).not.toHaveBeenCalled();
  });

  it('runs every step even when one fails, then reports the first failure', async () => {
    const { files, deps } = setup();
    deps.cancelReminders.mockRejectedValue(new Error('cancel failed'));
    deps.listCacheFiles = () => {
      throw new Error('fs failed');
    };
    await expect(purgeDeviceTraces(deps)).rejects.toThrow('cancel failed');
    expect(deps.dismissNotifications).toHaveBeenCalled();
    expect(files[0].delete).not.toHaveBeenCalled();
  });

  it('purge removes photo folders even when an earlier step fails', async () => {
    const { deps } = setup();
    deps.stopReminderRuns.mockRejectedValue(new Error('stop failed'));
    deps.listCacheFiles = () => {
      throw new Error('fs failed');
    };
    await expect(purgeDeviceTraces(deps)).rejects.toThrow('stop failed');
    expect(deps.removePhotoFolders).toHaveBeenCalledTimes(1);
  });

  it('purge still rethrows the first failure after removing photos', async () => {
    const { calls, deps } = setup();
    deps.cancelReminders.mockRejectedValue(new Error('cancel failed'));
    deps.removePhotoFolders.mockImplementation(() => {
      calls.push('photos');
      throw new Error('photos failed');
    });
    await expect(purgeDeviceTraces(deps)).rejects.toThrow('cancel failed');
    expect(calls).toContain('photos');
    // a photo failure alone is reported too
    deps.cancelReminders.mockResolvedValue(undefined);
    await expect(purgeDeviceTraces(deps)).rejects.toThrow('photos failed');
  });

  it('a file that cannot be deleted does not stop the others', async () => {
    const { files, deps } = setup();
    files[0].delete.mockImplementation(() => {
      throw new Error('locked');
    });
    await expect(purgeDeviceTraces(deps)).rejects.toThrow('locked');
    expect(files[1].delete).toHaveBeenCalled();
  });
});

describe('shouldHandleTap', () => {
  const owns = (id: string) => id === 'mine';
  it('ignores a tap while signed out', () => {
    expect(shouldHandleTap({ url: '/log/weight' }, false, owns)).toBe(false);
  });
  it('accepts a weight or measurements link', () => {
    expect(shouldHandleTap({ url: '/log/weight' }, true, owns)).toBe(true);
  });
  it('accepts a shot link for my medication only', () => {
    expect(
      shouldHandleTap({ url: '/log/shot?medicationId=mine', medicationId: 'mine' }, true, owns),
    ).toBe(true);
    expect(
      shouldHandleTap({ url: '/log/shot?medicationId=x', medicationId: 'x' }, true, owns),
    ).toBe(false);
    expect(shouldHandleTap({ url: '/log/shot' }, true, owns)).toBe(false);
  });
  it('rejects a missing or non-local url', () => {
    expect(shouldHandleTap({}, true, owns)).toBe(false);
    expect(shouldHandleTap({ url: 'https://evil.example' }, true, owns)).toBe(false);
  });
});

describe('ownsMedicationIn', () => {
  it('is true only for a live medication of that owner', () => {
    const db = makeTestDb();
    const me = newId();
    const id = createMedication(
      db,
      me,
      {
        name: 'X',
        schedule: { type: 'weekly', weekday: 7, time: '18:00' },
        startedOn: '2026-12-06',
        doseMg: 1,
      },
      1000,
    );
    expect(ownsMedicationIn(db, me)(id)).toBe(true);
    expect(ownsMedicationIn(db, newId())(id)).toBe(false);
    expect(ownsMedicationIn(db, me)(newId())).toBe(false);
  });
});
