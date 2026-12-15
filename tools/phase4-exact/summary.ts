/**
 * Phase 4, step 0 spike: merge the output folders of spike.ts and gallery-fps.ts into one file
 * small enough to keep. Runs are compared, and only where they first differ is recorded.
 *
 * Usage: tsx tools/phase4-exact/summary.ts <results.json> <out folder>...
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Run } from './engines.js';

const [target, ...folders] = process.argv.slice(2);
if (!target || !folders.length) {
  console.error('Usage: tsx tools/phase4-exact/summary.ts <results.json> <out folder>...');
  process.exit(2);
}
const runtimes: Record<string, Record<string, unknown>> = {};
let head: Record<string, unknown> = {};
let gallery: unknown;
for (const f of folders) {
  const { results, ...rest } = JSON.parse(readFileSync(join(f, 'spike.json'), 'utf8'));
  head = rest;
  for (const [k, r] of Object.entries(results as Record<string, object>))
    runtimes[k] = { ...runtimes[k], ...r };
  if (existsSync(join(f, 'gallery-fps.json')))
    gallery = JSON.parse(readFileSync(join(f, 'gallery-fps.json'), 'utf8'));
}

/** Per engine: how many runs agree bit for bit, and where the others first differ. */
function compare(a: Run[], b: Run[]) {
  const out: Record<string, { runs: number; same: number; firstDiffers: string[] }> = {};
  a.forEach((r, i) => {
    const t = (out[r.engine] ??= { runs: 0, same: 0, firstDiffers: [] });
    t.runs++;
    const at = r.frames.findIndex((f, k) => f !== b[i]!.frames[k]);
    if (at < 0) t.same++;
    else t.firstDiffers.push(`${r.preset}: frame ${at}`);
  });
  return out;
}

const comparisons: Record<string, unknown> = {};
for (const job of ['runs', 'random']) {
  for (const [k, r] of Object.entries(runtimes))
    for (const v of ['Math', 'fdlibm', 'correct']) {
      const key = `${job}:${v}`;
      const mine = r[key] as Run[] | undefined;
      if (!mine) continue;
      if (k !== 'node')
        comparisons[`${job}, ${v}: ${k} against node`] = compare(
          mine,
          runtimes.node![key] as Run[],
        );
      else if (v !== 'Math')
        comparisons[`${job}, node: ${v} against Math`] = compare(mine, r[`${job}:Math`] as Run[]);
    }
}
for (const r of Object.values(runtimes))
  for (const k of Object.keys(r)) if (/^(runs|random):/.test(k)) delete r[k];
const round = (_: string, x: unknown) =>
  typeof x === 'number' && !Number.isInteger(x) ? Number(x.toPrecision(4)) : x;
writeFileSync(target, JSON.stringify({ ...head, runtimes, comparisons, gallery }, round, 1) + '\n');
