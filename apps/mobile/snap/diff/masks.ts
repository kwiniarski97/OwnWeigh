/**
 * Masks for parts of a screen that never stop moving (the shot card's rotating badge, the wavy
 * weight progress). The app marks them with a testID; the runner lists those ids in SNAP_LIVE_IDS.
 *
 * Where the bounds come from: before each shot, flows/_settle.yaml waits 1 s for text that never
 * appears, and Maestro saves the screen hierarchy of that failed optional wait as
 * screen-hierarchy/step-NNN-*.json, numbered just before the shot's own step. The mask for a shot
 * is the padded bounds of the live ids in that dump, written as out/<pass>/<shot>.mask.json.
 *
 * An id written as <id>+below masks from the top of that view to the bottom of the screen, full
 * width: for a view whose content changes its height (a random id that wraps or not), so that
 * everything under it moves.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type Rect = { x1: number; y1: number; x2: number; y2: number };

/** Anti-aliased edges and shadows reach a few pixels past a view's bounds. */
const PAD = 4;

type HierarchyNode = { attributes?: Record<string, string>; children?: HierarchyNode[] };

function parseBounds(bounds: string | undefined): Rect | undefined {
  const m = /^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/.exec(bounds ?? '');
  if (!m) return undefined;
  const [x1, y1, x2, y2] = m.slice(1).map(Number);
  return { x1: x1 - PAD, y1: y1 - PAD, x2: x2 + PAD, y2: y2 + PAD };
}

const BELOW = '+below';
/** Past any screen edge; compare clamps a mask to the image. */
const FAR = 100_000;

/** The padded bounds of every node whose resource id (React Native testID) is in `ids`. */
export function liveRegions(root: unknown, ids: string[]): Rect[] {
  const plain = ids.filter((i) => !i.endsWith(BELOW));
  const below = ids.filter((i) => i.endsWith(BELOW)).map((i) => i.slice(0, -BELOW.length));
  const found: Rect[] = [];
  const walk = (n: HierarchyNode) => {
    const id = n.attributes?.['resource-id'];
    const r = id ? parseBounds(n.attributes?.bounds) : undefined;
    if (id && r && plain.includes(id)) found.push(r);
    if (id && r && below.includes(id)) found.push({ x1: 0, y1: r.y1, x2: FAR, y2: FAR });
    for (const c of n.children ?? []) walk(c);
  };
  walk(root as HierarchyNode);
  return found;
}

/** Folders under `dir` (a Maestro --test-output-dir) that hold a commands.json. */
function flowDirs(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const found: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const sub = join(dir, e.name);
    if (existsSync(join(sub, 'commands.json'))) found.push(sub);
    else found.push(...flowDirs(sub));
  }
  return found;
}

type Command = {
  command?: { takeScreenshotCommand?: { path?: string } };
  metadata?: {
    sequenceNumber?: number;
    evaluatedCommand?: { takeScreenshotCommand?: { path?: string } };
  };
};

/**
 * Writes <outPassDir>/<shot>.mask.json for each shot of a Maestro run whose own dump (one numbered
 * after the previous shot, up to this shot's step) holds a live region. Returns the shots masked.
 */
export function writeShotMasks(maestroDir: string, outPassDir: string, ids: string[]): string[] {
  const masked: string[] = [];
  for (const flowDir of flowDirs(maestroDir)) {
    const commands = JSON.parse(readFileSync(join(flowDir, 'commands.json'), 'utf8')) as Command[];
    const hierarchyDir = join(flowDir, 'screen-hierarchy');
    const dumps = existsSync(hierarchyDir)
      ? readdirSync(hierarchyDir)
          .map((f) => ({ f, step: Number(/^step-(\d+)-/.exec(f)?.[1] ?? NaN) }))
          .filter((d) => Number.isFinite(d.step))
      : [];
    let previous = -1;
    for (const c of commands) {
      // The evaluated path: a subflow's takeScreenshot: ${SHOT} is "${SHOT}" in command.
      const shot =
        c.metadata?.evaluatedCommand?.takeScreenshotCommand?.path ??
        c.command?.takeScreenshotCommand?.path;
      const seq = c.metadata?.sequenceNumber;
      if (!shot || seq === undefined) continue;
      const own = dumps
        .filter((d) => d.step > previous && d.step <= seq)
        .sort((a, b) => b.step - a.step)[0];
      previous = seq;
      if (!own) continue;
      const regions = liveRegions(JSON.parse(readFileSync(join(hierarchyDir, own.f), 'utf8')), ids);
      if (regions.length === 0) continue;
      mkdirSync(outPassDir, { recursive: true });
      writeFileSync(join(outPassDir, `${shot}.mask.json`), `${JSON.stringify(regions)}\n`);
      masked.push(shot);
    }
  }
  return masked;
}

/** The mask kept next to a shot (<dir>/<name>.mask.json), or none. */
export function readMask(dir: string, name: string): Rect[] {
  const file = join(dir, `${name}.mask.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Rect[]) : [];
}
