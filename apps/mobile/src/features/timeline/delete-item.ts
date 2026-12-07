import { softDeleteOwn } from '../../db/repo';
import { type AppDb } from '../../db/schema';
import { getOwnCheckin } from '../log/checkin-repo';
import { getOwnShot } from '../log/shot-defaults';
import { getOwnWeight } from '../log/weight-repo';
import { deleteMeasurementSession } from '../measurements/sessions-repo';
import type { TimelineItem } from './items';

/**
 * Soft-deletes one of my timeline items. The row itself is checked for ownership (the local db also holds
 * other people's shared rows). A check-in takes its live side effects with it, a measurement item its
 * session's entries and photos.
 */
export function deleteOwnItem(db: AppDb, me: string, item: TimelineItem, now: number): void {
  if (item.ownerId !== me) throw new Error('not my item');
  db.transaction((tx) => {
    switch (item.kind) {
      case 'weight':
        if (getOwnWeight(tx, me, item.id) === null) throw new Error('weight row not found');
        softDeleteOwn(tx, 'weight_entries', item.id, now);
        return;
      case 'shot':
        if (getOwnShot(tx, me, item.id) === null) throw new Error('shot row not found');
        softDeleteOwn(tx, 'shots', item.id, now);
        return;
      case 'checkin': {
        const checkin = getOwnCheckin(tx, me, item.id);
        if (checkin === null) throw new Error('checkin row not found');
        for (const s of checkin.sideEffects) softDeleteOwn(tx, 'side_effects', s.id, now);
        softDeleteOwn(tx, 'checkins', item.id, now);
        return;
      }
      case 'measurement':
        deleteMeasurementSession(tx, me, item.id, now);
        return;
      default:
        throw new Error('this item cannot be deleted here');
    }
  });
}
