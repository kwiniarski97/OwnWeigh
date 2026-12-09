/**
 * tsx snap/diff/cli.ts compare   write out/summary.txt and out/report.html, exit 1 on a difference
 * tsx snap/diff/cli.ts update    copy the last run (out/run.json) into baselines/
 * tsx snap/diff/cli.ts masks <maestro-output-dir> <out/pass-dir> <live-id>...
 *                                write <shot>.mask.json for the moving parts of each shot
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { writeShotMasks } from './masks';
import {
  compareRun,
  failed,
  formatSummary,
  renderReport,
  updateBaselines,
  updateBlockedBy,
} from './compare';
import type { RunManifest } from './compare';

const snapDir = fileURLToPath(new URL('..', import.meta.url));
const baselines = join(snapDir, 'baselines');
const out = join(snapDir, 'out');

function manifest(): RunManifest {
  const file = join(out, 'run.json');
  if (!existsSync(file)) {
    console.error('No run to use: out/run.json is missing. Run pnpm snap first.');
    process.exit(2);
  }
  return JSON.parse(readFileSync(file, 'utf8')) as RunManifest;
}

const command = process.argv[2];
if (command === 'compare') {
  const results = compareRun(baselines, out, manifest());
  const summary = formatSummary(results);
  writeFileSync(join(out, 'summary.txt'), `${summary}\n`);
  writeFileSync(join(out, 'report.html'), renderReport(results));
  console.log(summary);
  console.log(`report: ${join(out, 'report.html')}`);
  process.exit(failed(results) ? 1 : 0);
} else if (command === 'update') {
  const run = manifest();
  const blocked = updateBlockedBy(run);
  if (blocked.length > 0) {
    console.error(`Not updating: these flows failed in the last run: ${blocked.join(' ')}.`);
    console.error(
      'Fix them and run again; accepting would drop their missing shots from the baselines.',
    );
    process.exit(1);
  }
  const changed = updateBaselines(baselines, out, run);
  for (const path of changed) console.log(`updated: ${path}`);
  console.log(`${changed.length} baseline file(s) changed`);
} else if (command === 'masks') {
  const [maestroDir, passDir, ...ids] = process.argv.slice(3);
  if (!maestroDir || !passDir) {
    console.error('usage: cli.ts masks <maestro-output-dir> <out/pass-dir> <live-id>...');
    process.exit(2);
  }
  writeShotMasks(maestroDir, passDir, ids);
} else {
  console.error('usage: cli.ts compare | update | masks');
  process.exit(2);
}
