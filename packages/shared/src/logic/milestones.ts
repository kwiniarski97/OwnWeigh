export type Milestone =
  | { id: string; kind: 'kg_lost'; kg: number }
  | { id: 'goal_reached'; kind: 'goal_reached' }
  | { id: 'first_month'; kind: 'first_month' };

const KG_STEP = 5;
const FIRST_MONTH_MS = 30 * 24 * 60 * 60 * 1000;

/** Milestones reached so far, from my start and goal, latest weight and first shot. A gain reaches nothing. */
export function reachedMilestones(input: {
  startWeightKg: number;
  goalWeightKg: number;
  currentKg: number | null;
  firstShotAt: number | null;
  now: number;
}): Milestone[] {
  const out: Milestone[] = [];
  const { startWeightKg, goalWeightKg, currentKg, firstShotAt, now } = input;
  if (currentKg !== null) {
    // Rounded to 0.1 kg first, so float error (85.1 - 80.1) cannot drop a step.
    const lost = Math.round((startWeightKg - currentKg) * 10) / 10;
    for (let kg = KG_STEP; kg <= lost; kg += KG_STEP)
      out.push({ id: `kg_lost:${kg}`, kind: 'kg_lost', kg });
    if (goalWeightKg < startWeightKg && currentKg <= goalWeightKg) {
      out.push({ id: 'goal_reached', kind: 'goal_reached' });
    }
  }
  if (firstShotAt !== null && now - firstShotAt >= FIRST_MONTH_MS) {
    out.push({ id: 'first_month', kind: 'first_month' });
  }
  return out;
}

/** The reached milestones whose ids are not in `seen`. */
export function newMilestones(reached: Milestone[], seen: string[]): Milestone[] {
  const known = new Set(seen);
  return reached.filter((m) => !known.has(m.id));
}
