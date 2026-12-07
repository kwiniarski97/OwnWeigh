import type { VisibilityEntry } from '@ow/shared';

/** Whose data the tabs show: the selected owner while they still share with me, otherwise me. */
export function resolveViewing(
  meId: string,
  selected: string | null,
  visibility: VisibilityEntry[],
): string {
  if (selected && selected !== meId && visibility.some((v) => v.ownerId === selected)) {
    return selected;
  }
  return meId;
}
