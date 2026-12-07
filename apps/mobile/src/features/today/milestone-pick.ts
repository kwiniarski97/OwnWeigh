import { newMilestones, type Milestone } from '@ow/shared';

/**
 * Picks the one milestone to show: goal_reached, else the highest kg_lost, else first_month. When one is shown,
 * every reached id becomes seen, so older ones never pop up one after another later.
 */
export function pickMilestone(
  reached: Milestone[],
  seen: string[],
): { show: Milestone | null; seen: string[] } {
  const fresh = newMilestones(reached, seen);
  const show =
    fresh.find((m) => m.kind === 'goal_reached') ??
    fresh
      .filter((m): m is Extract<Milestone, { kind: 'kg_lost' }> => m.kind === 'kg_lost')
      .sort((a, b) => b.kg - a.kg)[0] ??
    fresh.find((m) => m.kind === 'first_month') ??
    null;
  if (!show) return { show: null, seen };
  return { show, seen: [...new Set([...seen, ...reached.map((m) => m.id)])] };
}
