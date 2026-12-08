/**
 * Compares the last snapshot run (out/<pass>/<name>.png) with the committed baselines
 * (baselines/<pass>/<name>.png), writes diff images, a text summary and an HTML report, and
 * copies accepted shots into the baselines.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export type ShotStatus = 'same' | 'changed' | 'new' | 'missing' | 'size';

export type ShotResult = {
  pass: string;
  name: string;
  status: ShotStatus;
  ratio?: number;
  sizes?: { base: string; current: string };
  lookOnly: boolean;
};

export type RunManifest = {
  mode: 'full' | 'single';
  flows: string[];
  passes: string[];
  lookOnlyPasses: string[];
};

export type CompareOptions = { threshold?: number; maxRatio?: number };

const DEFAULT_THRESHOLD = 0.1;
const DEFAULT_MAX_RATIO = 0.0005;

/** Shot names (without .png) in a folder; none when the folder doesn't exist. */
function shotNames(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.png'))
    .map((f) => f.slice(0, -'.png'.length))
    .sort();
}

/** In single mode only the flows that ran own baselines that can go missing or stale. */
function ownedByRun(name: string, manifest: RunManifest): boolean {
  return manifest.mode === 'full' || manifest.flows.some((flow) => name.startsWith(`${flow}-`));
}

function copyInto(src: string, dest: string): void {
  mkdirSync(join(dest, '..'), { recursive: true });
  copyFileSync(src, dest);
}

export function compareRun(
  baselineRoot: string,
  outRoot: string,
  manifest: RunManifest,
  opts: CompareOptions = {},
): ShotResult[] {
  const threshold = opts.threshold ?? DEFAULT_THRESHOLD;
  const maxRatio = opts.maxRatio ?? DEFAULT_MAX_RATIO;
  const results: ShotResult[] = [];

  for (const pass of manifest.passes) {
    const lookOnly = manifest.lookOnlyPasses.includes(pass);
    const current = new Set(shotNames(join(outRoot, pass)));
    const base = new Set(
      shotNames(join(baselineRoot, pass)).filter((n) => ownedByRun(n, manifest)),
    );
    const names = [...new Set([...current, ...base])].sort();

    for (const name of names) {
      const file = `${name}.png`;
      const basePath = join(baselineRoot, pass, file);
      const curPath = join(outRoot, pass, file);
      // The report shows baselines from inside out/, so it works without the repo next to it.
      const keepBaseline = () => copyInto(basePath, join(outRoot, 'baseline', pass, file));

      if (!base.has(name)) {
        results.push({ pass, name, status: 'new', lookOnly });
        continue;
      }
      if (!current.has(name)) {
        keepBaseline();
        results.push({ pass, name, status: 'missing', lookOnly });
        continue;
      }
      const a = PNG.sync.read(readFileSync(basePath));
      const b = PNG.sync.read(readFileSync(curPath));
      if (a.width !== b.width || a.height !== b.height) {
        keepBaseline();
        results.push({
          pass,
          name,
          status: 'size',
          sizes: { base: `${a.width}x${a.height}`, current: `${b.width}x${b.height}` },
          lookOnly,
        });
        continue;
      }
      const diff = new PNG({ width: a.width, height: a.height });
      const pixels = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold });
      const ratio = pixels / (a.width * a.height);
      if (ratio > maxRatio) {
        keepBaseline();
        mkdirSync(join(outRoot, 'diff', pass), { recursive: true });
        writeFileSync(join(outRoot, 'diff', pass, file), PNG.sync.write(diff));
        results.push({ pass, name, status: 'changed', ratio, lookOnly });
      } else {
        results.push({ pass, name, status: 'same', ratio, lookOnly });
      }
    }
  }
  return results;
}

/** A run fails on any difference outside the look-only passes. */
export function failed(results: ShotResult[]): boolean {
  return results.some(
    (r) => !r.lookOnly && (r.status === 'changed' || r.status === 'size' || r.status === 'missing'),
  );
}

const LINE_ORDER: ShotStatus[] = ['changed', 'size', 'missing', 'new'];

function line(r: ShotResult): string {
  const id = `${r.pass}/${r.name}`;
  const tag = r.lookOnly ? ' [look-only]' : '';
  switch (r.status) {
    case 'changed':
      return `changed: ${id} (${((r.ratio ?? 0) * 100).toFixed(2)} % pixels)${tag}`;
    case 'size':
      return `size: ${id} (${r.sizes?.base} → ${r.sizes?.current})${tag}`;
    default:
      return `${r.status}: ${id}${tag}`;
  }
}

export function formatSummary(results: ShotResult[]): string {
  const lines = LINE_ORDER.flatMap((s) => results.filter((r) => r.status === s).map(line));
  const counted = results.filter((r) => !r.lookOnly);
  const count = (...s: ShotStatus[]) => counted.filter((r) => s.includes(r.status)).length;
  let total = `${count('same')} same, ${count('changed', 'size')} changed, ${count('new')} new, ${count('missing')} missing`;
  const lookOnly = results.filter((r) => r.lookOnly);
  if (lookOnly.length > 0) {
    const differ = lookOnly.filter((r) => r.status !== 'same').length;
    total += ` (look-only: ${differ} of ${lookOnly.length} differ)`;
  }
  return [...lines, total].join('\n');
}

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function figure(caption: string, src: string): string {
  return `<figure><figcaption>${esc(caption)}</figcaption><img src="${esc(src)}" loading="lazy"></figure>`;
}

function card(r: ShotResult): string {
  const file = `${r.pass}/${r.name}.png`;
  const cols: string[] = [];
  if (r.status !== 'new') cols.push(figure('baseline', `baseline/${file}`));
  if (r.status !== 'missing') cols.push(figure('current', file));
  if (r.status === 'changed') cols.push(figure('diff', `diff/${file}`));
  return `<section><h3>${esc(line(r))}</h3><div class="row">${cols.join('')}</div></section>`;
}

/** HTML for out/report.html; every image path is relative to out/. */
export function renderReport(results: ShotResult[]): string {
  const pick = (...s: ShotStatus[]) => results.filter((r) => s.includes(r.status));
  const differ = [
    ...pick('changed', 'size', 'missing').filter((r) => !r.lookOnly),
    ...pick('changed', 'size', 'missing').filter((r) => r.lookOnly),
  ];
  const same = pick('same');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Snapshot report</title>
<style>
body{font:14px system-ui,sans-serif;margin:24px;background:#f6f6f6;color:#222}
pre{background:#fff;padding:12px;border-radius:8px}
section{background:#fff;border-radius:8px;padding:12px;margin:12px 0}
h3{margin:0 0 8px;font-size:14px}
.row{display:flex;gap:12px;flex-wrap:wrap}
figure{margin:0}figcaption{color:#666;margin-bottom:4px}
img{width:300px;border:1px solid #ddd}
</style></head><body>
<h1>Snapshot report</h1>
<pre>${esc(formatSummary(results))}</pre>
<h2>Different</h2>
${differ.map(card).join('\n') || '<p>None.</p>'}
<h2>New</h2>
${pick('new').map(card).join('\n') || '<p>None.</p>'}
<details><summary>Same (${same.length})</summary>
${same.map(card).join('\n')}
</details>
</body></html>
`;
}

/**
 * Copies the last run's shots into the baselines and returns the paths (pass/name.png) it added,
 * changed or removed. Full mode removes baselines the run didn't produce; single mode removes only
 * those of the flows that ran.
 */
export function updateBaselines(
  baselineRoot: string,
  outRoot: string,
  manifest: RunManifest,
): string[] {
  const changed: string[] = [];
  for (const pass of manifest.passes) {
    const current = shotNames(join(outRoot, pass));
    for (const name of current) {
      const src = join(outRoot, pass, `${name}.png`);
      const dest = join(baselineRoot, pass, `${name}.png`);
      if (existsSync(dest) && readFileSync(dest).equals(readFileSync(src))) continue;
      copyInto(src, dest);
      changed.push(`${pass}/${name}.png`);
    }
    for (const name of shotNames(join(baselineRoot, pass))) {
      if (current.includes(name) || !ownedByRun(name, manifest)) continue;
      rmSync(join(baselineRoot, pass, `${name}.png`));
      changed.push(`${pass}/${name}.png`);
    }
  }
  return changed;
}
