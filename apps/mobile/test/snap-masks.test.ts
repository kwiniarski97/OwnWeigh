import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { liveRegions, writeShotMasks } from '../snap/diff/masks';

const node = (attrs: Record<string, string>, children: unknown[] = []) => ({
  attributes: attrs,
  children,
});

const hierarchy = node({ bounds: '[0,0][1080,2400]' }, [
  node({ 'resource-id': 'cookie-badge', bounds: '[124,972][380,1228]' }),
  node({ 'resource-id': 'other', bounds: '[0,0][10,10]' }, [
    node({ 'resource-id': 'wavy-progress', bounds: '[72,620][1008,660]' }),
  ]),
]);

describe('liveRegions', () => {
  it('returns the padded bounds of the listed ids, anywhere in the tree', () => {
    expect(liveRegions(hierarchy, ['cookie-badge', 'wavy-progress'])).toEqual([
      { x1: 120, y1: 968, x2: 384, y2: 1232 },
      { x1: 68, y1: 616, x2: 1012, y2: 664 },
    ]);
  });

  it('an id+below masks from the view to the bottom of the screen, full width', () => {
    expect(liveRegions(hierarchy, ['wavy-progress+below'])).toEqual([
      { x1: 0, y1: 616, x2: 100_000, y2: 100_000 },
    ]);
  });

  it('ignores other ids and nodes without bounds', () => {
    expect(liveRegions(node({ 'resource-id': 'cookie-badge' }), ['cookie-badge'])).toEqual([]);
    expect(liveRegions(hierarchy, ['nothing'])).toEqual([]);
  });
});

function maestroRun(root: string, steps: Array<[number, string]>, dumps: number[]): string {
  const dir = join(root, 'maestro', '2026-12-08_100000', 'today');
  mkdirSync(join(dir, 'screen-hierarchy'), { recursive: true });
  const commands = steps.map(([seq, path]) => ({
    command: path ? { takeScreenshotCommand: { path } } : { assertConditionCommand: {} },
    metadata: { sequenceNumber: seq },
  }));
  writeFileSync(join(dir, 'commands.json'), JSON.stringify(commands));
  for (const n of dumps) {
    writeFileSync(
      join(dir, 'screen-hierarchy', `step-${String(n).padStart(3, '0')}-assertCondition-x.json`),
      JSON.stringify(hierarchy),
    );
  }
  return join(root, 'maestro');
}

describe('writeShotMasks', () => {
  it('writes <shot>.mask.json from the dump taken just before each shot', () => {
    const root = mkdtempSync(join(tmpdir(), 'snap-masks-'));
    const maestro = maestroRun(
      root,
      [
        [10, ''],
        [11, 'today-main'],
        [17, ''],
        [18, 'today-scrolled'],
      ],
      [11, 18],
    );
    const out = join(root, 'out');
    expect(writeShotMasks(maestro, out, ['cookie-badge'])).toEqual([
      'today-main',
      'today-scrolled',
    ]);
    const mask: unknown = JSON.parse(readFileSync(join(out, 'today-main.mask.json'), 'utf8'));
    expect(mask).toEqual([{ x1: 120, y1: 968, x2: 384, y2: 1232 }]);
  });

  it('a shot without its own dump gets no mask (never an earlier shot’s dump)', () => {
    const root = mkdtempSync(join(tmpdir(), 'snap-masks-'));
    const maestro = maestroRun(
      root,
      [
        [11, 'today-main'],
        [14, 'today-scrolled'],
      ],
      [11],
    );
    const out = join(root, 'out');
    expect(writeShotMasks(maestro, out, ['cookie-badge'])).toEqual(['today-main']);
    expect(existsSync(join(out, 'today-scrolled.mask.json'))).toBe(false);
  });

  it('names a subflow shot by its evaluated path, not the ${SHOT} placeholder', () => {
    const root = mkdtempSync(join(tmpdir(), 'snap-masks-'));
    const maestro = maestroRun(root, [[11, '${SHOT}']], [11]);
    const file = join(maestro, '2026-12-08_100000', 'today', 'commands.json');
    const commands = JSON.parse(readFileSync(file, 'utf8')) as Array<{ metadata: object }>;
    commands[0].metadata = {
      ...commands[0].metadata,
      evaluatedCommand: { takeScreenshotCommand: { path: 'log-weight' } },
    };
    writeFileSync(file, JSON.stringify(commands));
    const out = join(root, 'out');
    expect(writeShotMasks(maestro, out, ['cookie-badge'])).toEqual(['log-weight']);
    expect(existsSync(join(out, 'log-weight.mask.json'))).toBe(true);
  });

  it('no regions → no mask file', () => {
    const root = mkdtempSync(join(tmpdir(), 'snap-masks-'));
    const maestro = maestroRun(root, [[11, 'today-main']], [11]);
    const out = join(root, 'out');
    expect(writeShotMasks(maestro, out, ['nothing'])).toEqual([]);
  });
});
