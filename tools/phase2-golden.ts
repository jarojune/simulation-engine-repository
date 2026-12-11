/**
 * Phase 2, step 0: record what "the same engine" means before Heat Grid and Thermal Network
 * move (docs/phase-2-plan.md §3, step 0, and P2-D5).
 *
 * Loads `heatGrid` and `thermalNetwork` straight from a thermo-explore checkout's source (they
 * import only types from @simengr/kernel, so the checkout needs no install) and runs every case
 * below for seeds 1, 2 and 3. It drives each engine the way thermo-explore's EngineDriver does:
 * params clamped, a parameter change goes through `reconfigure` (a fresh `init` when that
 * returns false), the timestep is recomputed after every change, and actions run between steps.
 *
 * Every `every` steps it hashes, with SHA-256:
 *   obs       every observable as IEEE-754 binary64 bits, keys sorted (key, NUL, 8 bytes LE);
 *   snapshot  the engine's snapshot buffer, as stored (binary32).
 * So a later run that differs says at which step it first diverged. The final observables are
 * also stored as numbers (shortest round-trip form) to help find what changed. The driver and
 * the hashing are @simengr/verify's (`recordGolden`), which the conformance suite also uses.
 *
 * Writes golden/heat-grid.json and golden/thermal-network.json to the output folder.
 *
 * Usage:
 *   pnpm golden <thermo-explore checkout> <out folder>            record
 *   pnpm golden <thermo-explore checkout> <out folder> --check    compare with the recorded traces
 *
 * Later steps run the same cases against the moved engines, so the case list below is part of
 * the baseline: change it only together with the recorded traces.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type AnyEngine,
  type GoldenFile,
  type RunCase,
  type RunEvent,
  compareGolden,
  recordGolden,
} from '../packages/verify/src/conformance/index.js';

export type GoldenEvent = RunEvent;
export type GoldenCase = RunCase;

export const SEEDS = [1, 2, 3] as const;

// Heat Grid: PAINT tools are material 0, hot 1, cold 2, free 3, temperature 4. Materials by index:
// air 0, foam 1, wood 2, water 3, brick 4, glass 5, steel 6, aluminium 7, copper 8.
// Scenes: pulse 0, slab 1, series 2, parallel 3, block 4, blank 5. Edges: insulated 0, held 1,
// convection 2. Painting glass into wood forces a few substeps per step; copper would force
// about 500, which makes the case too slow to rerun routinely.
const HG_STEPS = { steps: 3000, every: 250 };
export const HEAT_GRID_CASES: readonly GoldenCase[] = [
  { name: 'pulse, steel', params: { scene: 0, material: 6 }, ...HG_STEPS },
  { name: 'pulse, copper', params: { scene: 0, material: 8 }, ...HG_STEPS },
  { name: 'slab, steel', params: { scene: 1 }, ...HG_STEPS },
  { name: 'slab, edges held at T0', params: { scene: 1, boundary: 1 }, ...HG_STEPS },
  { name: 'series: brick and foam', params: { scene: 2 }, ...HG_STEPS },
  { name: 'parallel: aluminium and steel', params: { scene: 3 }, ...HG_STEPS },
  {
    name: 'block in air, convection edges',
    params: { scene: 4, boundary: 2, hconv: 25 },
    ...HG_STEPS,
  },
  { name: 'slab, 16 cells', params: { scene: 1, nx: 16 }, ...HG_STEPS },
  { name: 'slab, 96 cells', params: { scene: 1, nx: 96 }, ...HG_STEPS },
  { name: 'slab, 1 cm plate', params: { scene: 1, size: 0.01 }, ...HG_STEPS },
  {
    name: 'blank wood plate, painted (glass forces substeps)',
    params: { scene: 5, material: 2 },
    ...HG_STEPS,
    events: [
      { at: 0, action: 'paint', args: [20, 12, 4, 0, 5] },
      { at: 0, action: 'paint', args: [8, 8, 2, 1, 0] },
      { at: 0, action: 'paint', args: [55, 30, 2, 2, 0] },
      { at: 750, action: 'paint', args: [32, 20, 3, 4, 600] },
      { at: 1500, action: 'paint', args: [8, 8, 2, 3, 0] },
      { at: 2250, action: 'equalize' },
    ],
  },
  {
    name: 'slab with convection, changed in place (future inputs)',
    params: { scene: 1, boundary: 2 },
    ...HG_STEPS,
    events: [
      { at: 500, params: { Thot: 500 } },
      { at: 1000, params: { Tcold: 250 } },
      { at: 1500, params: { T0: 310 } },
      { at: 2000, params: { hconv: 100 } },
      { at: 2500, params: { boundary: 1 } },
    ],
  },
  {
    name: 'slab, grid changed mid-run (fresh init)',
    params: { scene: 1 },
    ...HG_STEPS,
    events: [{ at: 1500, params: { nx: 32 } }],
  },
];

// Thermal Network: layouts pair 0, chain 1, thermometer 2, triangle 3. The default timestep is
// about 1/25 000 of the A–B time constant, so 150 000 steps cover about six time constants.
const TN_STEPS = { steps: 150_000, every: 10_000 };
export const THERMAL_NETWORK_CASES: readonly GoldenCase[] = [
  { name: 'pair', params: { layout: 0 }, ...TN_STEPS },
  { name: 'chain', params: { layout: 1 }, ...TN_STEPS },
  { name: 'triangle', params: { layout: 3 }, ...TN_STEPS },
  {
    name: 'thermometer, moved twice',
    params: { layout: 2, CC: 50 },
    ...TN_STEPS,
    events: [
      { at: 50_000, action: 'moveThermometer' },
      { at: 100_000, action: 'moveThermometer' },
    ],
  },
  {
    name: 'unequal bodies',
    params: { layout: 3, TA: 900, TB: 120, TC: 500, CA: 1e6, CB: 10, CC: 2000, G: 250 },
    ...TN_STEPS,
  },
  {
    name: 'chain, changed in place (contact G, then layout)',
    params: { layout: 1 },
    ...TN_STEPS,
    events: [
      { at: 40_000, params: { G: 40 } },
      { at: 80_000, params: { layout: 3 } },
    ],
  },
  {
    name: 'pair, restarted by a new start temperature (fresh init)',
    params: { layout: 0 },
    ...TN_STEPS,
    events: [{ at: 75_000, params: { TA: 400 } }],
  },
];

export function record(
  engine: AnyEngine,
  cases: readonly GoldenCase[],
  source: string,
): GoldenFile {
  return recordGolden(engine, cases, { seeds: SEEDS, source });
}

async function loadEngines(checkout: string): Promise<Record<string, AnyEngine>> {
  const dir = join(checkout, 'packages/core/src/engines');
  const hg = (await import(pathToFileURL(join(dir, 'heat-grid.ts')).href)) as {
    heatGrid: AnyEngine;
  };
  const tn = (await import(pathToFileURL(join(dir, 'thermal-network.ts')).href)) as {
    thermalNetwork: AnyEngine;
  };
  return { 'heat-grid': hg.heatGrid, 'thermal-network': tn.thermalNetwork };
}

const CASES: Record<string, readonly GoldenCase[]> = {
  'heat-grid': HEAT_GRID_CASES,
  'thermal-network': THERMAL_NETWORK_CASES,
};

async function main() {
  const [checkoutArg, outArg, flag] = process.argv.slice(2);
  if (!checkoutArg || !outArg || (flag && flag !== '--check')) {
    console.error('Usage: pnpm golden <thermo-explore checkout> <out folder> [--check]');
    process.exit(2);
  }
  const checkout = resolve(checkoutArg);
  const outDir = join(resolve(outArg), 'golden');
  const commit = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim();
  const source = `jarojune/thermo-explore@${commit}`;
  const engines = await loadEngines(checkout);

  let problems: string[] = [];
  for (const [id, engine] of Object.entries(engines)) {
    const t0 = performance.now();
    const file = record(engine, CASES[id]!, source);
    const ms = Math.round(performance.now() - t0);
    const path = join(outDir, `${id}.json`);
    // Seeds should not matter: neither engine draws random numbers.
    const bySeed = new Map<string, Set<string>>();
    for (const t of file.traces) {
      const set = bySeed.get(t.name) ?? new Set<string>();
      set.add(t.checkpoints.map((c) => c.obs + c.snapshot).join());
      bySeed.set(t.name, set);
    }
    const seedDependent = [...bySeed].filter(([, s]) => s.size > 1).map(([n]) => n);
    console.log(
      `${id}: ${file.traces.length} traces (${CASES[id]!.length} cases × ${SEEDS.length} seeds) in ${ms} ms;` +
        ` ${seedDependent.length ? `seed-dependent: ${seedDependent.join(', ')}` : 'identical across seeds'}`,
    );
    if (flag === '--check') {
      if (!existsSync(path)) throw new Error(`${path} is missing: record first.`);
      const expected = JSON.parse(readFileSync(path, 'utf8')) as GoldenFile;
      problems = problems.concat(compareGolden(expected, file));
    } else {
      mkdirSync(outDir, { recursive: true });
      writeFileSync(path, JSON.stringify(file, null, 1) + '\n');
    }
  }
  if (flag === '--check') {
    if (problems.length) {
      console.error(problems.join('\n'));
      process.exit(1);
    }
    console.log('Every golden trace matches.');
  } else {
    console.log(`Recorded from ${source} → ${outDir}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]!).href) await main();
