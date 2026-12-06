import { currentDose, type Schedule } from '@wr/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { insertOwn, updateOwn } from '../db/repo';
import { doseChanges, reminderRules, shots, type AppDb } from '../db/schema';
import { listActiveMedications } from '../features/log/shot-defaults';
import type { PlanInput } from './plan';

export type RuleKind = 'measurement' | 'weigh_in';
export type RuleValue = { enabled: boolean; schedule: Schedule };

export const DEFAULT_RULE_SCHEDULES: Record<RuleKind, Schedule> = {
  measurement: { type: 'weekly', weekday: 7, time: '09:00' },
  weigh_in: { type: 'weekly', weekday: 1, time: '08:00' },
};

/** My live rule of this kind. The local db also holds shared rows of others, so always filter by owner. */
export function getRule(db: AppDb, me: string, kind: RuleKind) {
  return (
    db
      .select()
      .from(reminderRules)
      .where(
        and(
          eq(reminderRules.ownerId, me),
          eq(reminderRules.kind, kind),
          isNull(reminderRules.deletedAt),
        ),
      )
      .limit(1)
      .all()[0] ?? null
  );
}

/** One rule per kind: updates mine if it exists, otherwise creates it. */
export function saveRule(
  db: AppDb,
  me: string,
  kind: RuleKind,
  value: RuleValue,
  now: number,
): void {
  const existing = getRule(db, me, kind);
  if (existing) updateOwn(db, 'reminder_rules', existing.id, value, now);
  else insertOwn(db, 'reminder_rules', { ownerId: me, kind, ...value }, now);
}

/** Reads what buildReminderPlan needs: only the signed-in user's own rows. */
export function loadPlanInput(db: AppDb, me: string, now: Date): Omit<PlanInput, 'perRule'> {
  const meds = listActiveMedications(db, me);
  const shotsByMed: PlanInput['shotsByMed'] = {};
  for (const s of db
    .select()
    .from(shots)
    .where(and(eq(shots.ownerId, me), isNull(shots.deletedAt)))
    .all()) {
    (shotsByMed[s.medicationId] ??= []).push({ takenAt: s.takenAt });
  }
  const changes = db
    .select()
    .from(doseChanges)
    .where(and(eq(doseChanges.ownerId, me), isNull(doseChanges.deletedAt)))
    .all();
  return {
    me,
    now,
    shotsByMed,
    medications: meds.map((m) => ({
      id: m.id,
      ownerId: m.ownerId,
      name: m.name,
      schedule: m.schedule,
      startedOn: m.startedOn,
      active: m.active,
      doseMg: currentDose(
        changes.filter((c) => c.medicationId === m.id),
        now.getTime(),
      ),
    })),
    rules: db
      .select()
      .from(reminderRules)
      .where(and(eq(reminderRules.ownerId, me), isNull(reminderRules.deletedAt)))
      .all()
      .map((r) => ({
        id: r.id,
        ownerId: r.ownerId,
        kind: r.kind as RuleKind,
        schedule: r.schedule,
        enabled: r.enabled,
      })),
  };
}
