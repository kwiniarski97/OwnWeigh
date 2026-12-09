import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PNG } from 'pngjs';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  compareRun,
  failed,
  formatSummary,
  renderReport,
  updateBaselines,
  updateBlockedBy,
} from '../snap/diff/compare';
import type { RunManifest } from '../snap/diff/compare';

type Block = { x: number; y: number; w: number; h: number; color: [number, number, number] };

function writePng(file: string, width = 100, height = 100, block?: Block): void {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const inBlock =
        block && x >= block.x && x < block.x + block.w && y >= block.y && y < block.y + block.h;
      const [r, g, b] = inBlock ? block.color : [255, 255, 255];
      png.data[i] = r;
      png.data[i + 1] = g;
      png.data[i + 2] = b;
      png.data[i + 3] = 255;
    }
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, PNG.sync.write(png));
}

const full = (flows: string[], passes = ['font-1.0']): RunManifest => ({
  mode: 'full',
  flows,
  passes,
  lookOnlyPasses: [],
});

let base: string;
let out: string;
beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'snap-compare-'));
  base = join(root, 'baselines');
  out = join(root, 'out');
});

describe('compareRun', () => {
  it('identical images are same', () => {
    writePng(join(base, 'font-1.0/today-main.png'));
    writePng(join(out, 'font-1.0/today-main.png'));
    const results = compareRun(base, out, full(['today']));
    expect(results).toEqual([
      { pass: 'font-1.0', name: 'today-main', status: 'same', ratio: 0, lookOnly: false },
    ]);
    expect(failed(results)).toBe(false);
  });

  it('one changed block is changed with its ratio', () => {
    writePng(join(base, 'font-1.0/today-main.png'));
    writePng(join(out, 'font-1.0/today-main.png'), 100, 100, {
      x: 10,
      y: 10,
      w: 20,
      h: 20,
      color: [0, 0, 0],
    });
    const results = compareRun(base, out, full(['today']));
    expect(results[0].status).toBe('changed');
    expect(results[0].ratio).toBeCloseTo(0.04, 5);
    expect(failed(results)).toBe(true);
    expect(existsSync(join(out, 'diff/font-1.0/today-main.png'))).toBe(true);
  });

  it('no baseline folder → all new, not failed', () => {
    writePng(join(out, 'font-1.0/today-main.png'));
    writePng(join(out, 'font-1.3/today-main.png'));
    const results = compareRun(base, out, full(['today'], ['font-1.0', 'font-1.3']));
    expect(results.map((r) => r.status)).toEqual(['new', 'new']);
    expect(failed(results)).toBe(false);
  });

  it('baseline without current shot → missing (full)', () => {
    writePng(join(base, 'font-1.0/today-main.png'));
    writePng(join(base, 'font-1.0/timeline-list.png'));
    writePng(join(out, 'font-1.0/today-main.png'));
    const results = compareRun(base, out, full(['today']));
    expect(results.find((r) => r.name === 'timeline-list')?.status).toBe('missing');
    expect(failed(results)).toBe(true);
  });

  it('single mode only reports missing for flows that ran', () => {
    writePng(join(base, 'font-1.0/timeline-x.png'));
    writePng(join(base, 'font-1.0/today-y.png'));
    const results = compareRun(base, out, { ...full(['today']), mode: 'single' });
    expect(results).toEqual([
      { pass: 'font-1.0', name: 'today-y', status: 'missing', lookOnly: false },
    ]);
  });

  it('different sizes → size with both sizes, failed', () => {
    writePng(join(base, 'font-1.0/today-main.png'), 100, 100);
    writePng(join(out, 'font-1.0/today-main.png'), 100, 90);
    const results = compareRun(base, out, full(['today']));
    expect(results[0]).toEqual({
      pass: 'font-1.0',
      name: 'today-main',
      status: 'size',
      sizes: { base: '100x100', current: '100x90' },
      lookOnly: false,
    });
    expect(failed(results)).toBe(true);
  });

  it('pixels inside a mask (baseline or current) are not compared', () => {
    const block: Block = { x: 10, y: 10, w: 20, h: 20, color: [0, 0, 0] };
    writePng(join(base, 'font-1.0/today-main.png'));
    writePng(join(out, 'font-1.0/today-main.png'), 100, 100, block);
    writeFileSync(
      join(out, 'font-1.0/today-main.mask.json'),
      JSON.stringify([{ x1: 8, y1: 8, x2: 32, y2: 32 }]),
    );
    expect(compareRun(base, out, full(['today']))[0]).toMatchObject({ status: 'same', ratio: 0 });

    // The same mask kept with the baseline also counts.
    writePng(join(out, 'font-1.0/other-main.png'), 100, 100, block);
    writePng(join(base, 'font-1.0/other-main.png'));
    writeFileSync(
      join(base, 'font-1.0/other-main.mask.json'),
      JSON.stringify([{ x1: 8, y1: 8, x2: 32, y2: 32 }]),
    );
    const other = compareRun(base, out, full(['other']));
    expect(other[0]).toMatchObject({ status: 'same' });
  });

  it('a change outside the mask is still changed', () => {
    writePng(join(base, 'font-1.0/today-main.png'));
    writePng(join(out, 'font-1.0/today-main.png'), 100, 100, {
      x: 60,
      y: 60,
      w: 20,
      h: 20,
      color: [0, 0, 0],
    });
    writeFileSync(
      join(out, 'font-1.0/today-main.mask.json'),
      JSON.stringify([{ x1: 0, y1: 0, x2: 30, y2: 30 }]),
    );
    expect(compareRun(base, out, full(['today']))[0]).toMatchObject({ status: 'changed' });
    expect(existsSync(join(out, 'diff/font-1.0/today-main.png'))).toBe(true);
  });

  it('look-only pass changes never fail', () => {
    writePng(join(base, 'anim/today-main.png'));
    writePng(join(out, 'anim/today-main.png'), 100, 100, {
      x: 0,
      y: 0,
      w: 50,
      h: 50,
      color: [0, 0, 0],
    });
    const manifest: RunManifest = {
      mode: 'full',
      flows: ['today'],
      passes: ['anim'],
      lookOnlyPasses: ['anim'],
    };
    const results = compareRun(base, out, manifest);
    expect(results[0]).toMatchObject({ status: 'changed', lookOnly: true });
    expect(failed(results)).toBe(false);
    expect(formatSummary(results)).toContain('look-only');
  });

  it('a -look shot is look-only in a compared pass', () => {
    writePng(join(base, 'font-1.0/timeline-scrolled-look.png'));
    writePng(join(out, 'font-1.0/timeline-scrolled-look.png'), 100, 100, {
      x: 0,
      y: 0,
      w: 50,
      h: 50,
      color: [0, 0, 0],
    });
    const results = compareRun(base, out, full(['timeline']));
    expect(results[0]).toMatchObject({ status: 'changed', lookOnly: true });
    expect(failed(results)).toBe(false);
  });
});

describe('formatSummary', () => {
  it('summary lines and totals', () => {
    const summary = formatSummary([
      { pass: 'font-1.3', name: 'today-main', status: 'changed', ratio: 0.021, lookOnly: false },
      { pass: 'font-1.0', name: 'today-new', status: 'new', lookOnly: false },
      { pass: 'font-1.0', name: 'today-same', status: 'same', ratio: 0, lookOnly: false },
    ]);
    expect(summary).toBe(
      [
        'changed: font-1.3/today-main (2.10 % pixels)',
        'new: font-1.0/today-new',
        '1 same, 1 changed, 1 new, 0 missing',
      ].join('\n'),
    );
  });

  it('size line names both sizes', () => {
    expect(
      formatSummary([
        {
          pass: 'font-1.0',
          name: 'today-main',
          status: 'size',
          sizes: { base: '1080x2400', current: '1080x2340' },
          lookOnly: false,
        },
      ]),
    ).toContain('size: font-1.0/today-main (1080x2400 → 1080x2340)');
  });
});

describe('renderReport', () => {
  it('lists changed shots first with relative image paths', () => {
    const html = renderReport([
      { pass: 'font-1.0', name: 'a-same', status: 'same', ratio: 0, lookOnly: false },
      { pass: 'font-1.3', name: 'b-changed', status: 'changed', ratio: 0.1, lookOnly: false },
    ]);
    expect(html.indexOf('b-changed')).toBeLessThan(html.indexOf('a-same'));
    expect(html).toContain('src="diff/font-1.3/b-changed.png"');
    expect(html).toContain('src="font-1.3/b-changed.png"');
    expect(html).toContain('<details');
    expect(html).not.toContain('/tmp');
  });
});

describe('updateBaselines', () => {
  it('update copies shots and removes stale ones in full mode only', () => {
    writePng(join(base, 'font-1.0/timeline-old.png'));
    writePng(join(base, 'font-1.0/today-old.png'));
    writePng(join(out, 'font-1.0/today-main.png'));

    const single = updateBaselines(base, out, { ...full(['today']), mode: 'single' });
    expect(readdirSync(join(base, 'font-1.0')).sort()).toEqual([
      'timeline-old.png',
      'today-main.png',
    ]);
    expect(single.sort()).toEqual(['font-1.0/today-main.png', 'font-1.0/today-old.png']);

    writePng(join(base, 'font-1.0/today-old.png'));
    const changed = updateBaselines(base, out, full(['today']));
    expect(readdirSync(join(base, 'font-1.0'))).toEqual(['today-main.png']);
    expect(changed.sort()).toEqual(['font-1.0/timeline-old.png', 'font-1.0/today-old.png']);
  });

  it('update carries mask files with their shots and drops stale ones', () => {
    writePng(join(out, 'font-1.0/today-main.png'));
    writeFileSync(join(out, 'font-1.0/today-main.mask.json'), '[{"x1":0,"y1":0,"x2":5,"y2":5}]');
    writePng(join(base, 'font-1.0/today-scrolled.png'));
    writePng(join(out, 'font-1.0/today-scrolled.png'));
    writeFileSync(join(base, 'font-1.0/today-scrolled.mask.json'), '[]');
    updateBaselines(base, out, full(['today']));
    expect(existsSync(join(base, 'font-1.0/today-main.mask.json'))).toBe(true);
    expect(existsSync(join(base, 'font-1.0/today-scrolled.mask.json'))).toBe(false);
  });

  it('creates the baseline folders when there are none', () => {
    writePng(join(out, 'font-1.3/today-main.png'));
    updateBaselines(base, out, full(['today'], ['font-1.3']));
    expect(existsSync(join(base, 'font-1.3/today-main.png'))).toBe(true);
  });
});

describe('updateBlockedBy', () => {
  it('blocks an update after a failed flow, and not otherwise', () => {
    expect(updateBlockedBy({ ...full(['log']), failedFlows: ['font-1.0/log'] })).toEqual([
      'font-1.0/log',
    ]);
    expect(updateBlockedBy({ ...full(['log']), failedFlows: [] })).toEqual([]);
    expect(updateBlockedBy(full(['log']))).toEqual([]);
  });
});
