import {
  FOLLOW_UP_DELAY_MS,
  nextSlots,
  shotStatus,
  slotSatisfied,
  type Schedule,
} from '@wr/shared';

export type PlannedNotification = {
  id: string;
  at: Date;
  kind: 'shot' | 'shot_follow_up' | 'measurement' | 'weigh_in';
  url: string;
  params: Record<string, string>;
};

export type PlanMedication = {
  id: string;
  ownerId: string;
  name: string;
  schedule: Schedule;
  /** YYYY-MM-DD */
  startedOn: string;
  active: boolean;
  /** Current dose, if known; shown in the notification text. */
  doseMg: number | null;
};

export type PlanRule = {
  id: string;
  ownerId: string;
  kind: 'measurement' | 'weigh_in';
  schedule: Schedule;
  enabled: boolean;
};

export type PlanInput = {
  /** The signed-in user: reminders are only ever for their own medications and rules. */
  me: string;
  medications: PlanMedication[];
  shotsByMed: Record<string, { takenAt: number }[]>;
  rules: PlanRule[];
  now: Date;
  perRule?: number;
};

const MAX_SKIPPED_SLOTS = 200;

function startOfLocalDate(s: string): Date {
  const [y, m, d] = s.split('-');
  return new Date(Number(y), Number(m) - 1, Number(d));
}

function item(
  kind: PlannedNotification['kind'],
  sourceId: string,
  at: Date,
  url: string,
  params: Record<string, string>,
): PlannedNotification {
  return { id: `${kind}:${sourceId}:${at.getTime()}`, at, kind, url, params };
}

function medicationItems(
  med: PlanMedication,
  shots: { takenAt: number }[],
  now: Date,
  perRule: number,
): PlannedNotification[] {
  const url = `/log/shot?medicationId=${encodeURIComponent(med.id)}`;
  const params: Record<string, string> = { medicationId: med.id, name: med.name };
  if (med.doseMg !== null) params.doseMg = String(med.doseMg);
  const out: PlannedNotification[] = [];

  // An overdue slot has no shot reminder left, but its follow-up may still be ahead.
  const status = shotStatus(med, shots, now);
  if (status.state === 'overdue') {
    const at = new Date(status.slot.getTime() + FOLLOW_UP_DELAY_MS);
    if (at.getTime() > now.getTime()) out.push(item('shot_follow_up', med.id, at, url, params));
  }

  const from = new Date(Math.max(now.getTime() + 1, startOfLocalDate(med.startedOn).getTime()));
  let cursor = from;
  let planned = 0;
  for (let i = 0; i < MAX_SKIPPED_SLOTS && planned < perRule; i++) {
    const [slot] = nextSlots(med.schedule, cursor, 1) as [Date];
    cursor = new Date(slot.getTime() + 1);
    if (slotSatisfied(med.schedule, slot, shots)) continue;
    planned++;
    out.push(item('shot', med.id, slot, url, params));
    const followUp = new Date(slot.getTime() + FOLLOW_UP_DELAY_MS);
    if (followUp.getTime() > now.getTime())
      out.push(item('shot_follow_up', med.id, followUp, url, params));
  }
  return out;
}

/** Pure: everything that should be scheduled from `now` on, in time order. */
export function buildReminderPlan(input: PlanInput): PlannedNotification[] {
  const { me, medications, shotsByMed, rules, now, perRule = 10 } = input;
  const out: PlannedNotification[] = [];
  for (const med of medications) {
    if (!med.active || med.ownerId !== me) continue;
    out.push(...medicationItems(med, shotsByMed[med.id] ?? [], now, perRule));
  }
  for (const rule of rules) {
    if (!rule.enabled || rule.ownerId !== me) continue;
    const url = rule.kind === 'weigh_in' ? '/log/weight' : '/log/measurements';
    for (const at of nextSlots(rule.schedule, new Date(now.getTime() + 1), perRule))
      out.push(item(rule.kind, rule.id, at, url, {}));
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}
