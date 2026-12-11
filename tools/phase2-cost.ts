/**
 * Phase 2, step 0: what a step of Heat Grid and Thermal Network costs, measured on the engines
 * as they are in a thermo-explore checkout (docs/phase-2-plan.md §3, step 0). The numbers feed
 * each engine's manifest `cost` and the spike write-up.
 *
 * Each row: warm up, then time batches of steps until a batch takes ≥ 200 ms, and report the
 * median of 7 batches. Heat Grid is reported per cell per substep, because its cost is linear
 * in both; Thermal Network per step. `observe` and `snapshot` are timed separately (hosts
 * call them once per frame, not per step).
 *
 * Usage: pnpm cost [<thermo-explore checkout>]
 *
 * With no argument it measures this repository's engines (engines/), which is where each
 * manifest's `cost` comes from from step 4 on.
 */

import { cpus, release } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clampParams, createRng, defaultParams } from '../packages/kernel/src/index.js';
import type { Engine, Observables } from '../packages/kernel/src/index.js';

type AnyEngine = Engine<Record<string, number>, unknown, Observables>;

const checkout = process.argv[2] ? resolve(process.argv[2]) : undefined;
const here = join(import.meta.dirname, '..', 'engines');
const file = (id: string) =>
  checkout
    ? join(checkout, 'packages/core/src/engines', `${id}.ts`)
    : join(here, id, 'src', `${id}.ts`);
const { heatGrid } = (await import(pathToFileURL(file('heat-grid')).href)) as {
  heatGrid: AnyEngine;
};
const { thermalNetwork } = (await import(pathToFileURL(file('thermal-network')).href)) as {
  thermalNetwork: AnyEngine;
};

function setup(
  engine: AnyEngine,
  params: Record<string, number>,
  actions: [string, number[]][] = [],
) {
  const p = clampParams(engine.params, { ...defaultParams(engine.params), ...params });
  const rng = createRng(1);
  const s = engine.init(p, rng);
  for (const [name, args] of actions) engine.actions![name]!(s, p, rng, args);
  return { p, rng, s, dt: engine.timestep(p) };
}

/** Median seconds per call of `fn`, timed in batches of ≥ 200 ms. */
function time(fn: () => void): number {
  for (let i = 0; i < 200; i++) fn();
  let n = 1;
  for (;;) {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) fn();
    if (performance.now() - t0 >= 200) break;
    n *= 2;
  }
  const runs: number[] = [];
  for (let r = 0; r < 7; r++) {
    const t0 = performance.now();
    for (let i = 0; i < n; i++) fn();
    runs.push((performance.now() - t0) / 1000 / n);
  }
  return runs.sort((a, b) => a - b)[3]!;
}

const fmt = (x: number, d = 2) => x.toFixed(d).padStart(9);
const out = (l = '') => console.log(l);

out(
  `Machine: ${cpus()[0]?.model ?? '?'} × ${cpus().length}, Linux ${release()}, Node ${process.version}`,
);
out(`Source:  ${checkout ?? 'engines/ in this repository'}`);
out();
out(
  'Heat Grid, step                                        cells  substeps   µs/step  ns/(cell·substep)',
);
const hgRows: [string, Record<string, number>, [string, number[]][]][] = [
  ['slab, steel, 16 cells', { scene: 1, nx: 16 }, []],
  ['slab, steel, 32 cells', { scene: 1, nx: 32 }, []],
  ['slab, steel, 64 cells (default)', { scene: 1, nx: 64 }, []],
  ['slab, steel, 96 cells', { scene: 1, nx: 96 }, []],
  ['block in air, convection edges, 64', { scene: 4, boundary: 2 }, []],
  [
    'wood plate with glass painted in, 64',
    { scene: 5, material: 2 },
    [['paint', [20, 12, 4, 0, 5]]],
  ],
  [
    'wood plate with copper painted in, 64',
    { scene: 5, material: 2 },
    [['paint', [20, 12, 4, 0, 8]]],
  ],
];
for (const [name, params, actions] of hgRows) {
  const { p, rng, s, dt } = setup(heatGrid, params, actions);
  const st = s as { nx: number; ny: number; substeps: number };
  heatGrid.step(s, p, dt, rng);
  const sec = time(() => heatGrid.step(s, p, dt, rng));
  const cells = st.nx * st.ny;
  out(
    `${name.padEnd(48)} ${String(cells).padStart(7)} ${String(st.substeps).padStart(9)} ${fmt(sec * 1e6)} ${fmt((sec * 1e9) / (cells * st.substeps))}`,
  );
}
{
  const { p, s } = setup(heatGrid, { scene: 1, nx: 64 });
  out(
    `Heat Grid at 64 cells: observe ${fmt(time(() => heatGrid.observe(s, p)) * 1e6).trim()} µs, snapshot ${fmt(time(() => heatGrid.snapshot!(s)) * 1e6).trim()} µs`,
  );
}
out();
out('Thermal Network, step                                  µs/step');
for (const [name, params] of [
  ['pair', { layout: 0 }],
  ['chain', { layout: 1 }],
  ['triangle', { layout: 3 }],
] as const) {
  const { p, rng, s, dt } = setup(thermalNetwork, params);
  out(`${name.padEnd(48)} ${fmt(time(() => thermalNetwork.step(s, p, dt, rng)) * 1e6, 3)}`);
}
{
  const { p, s } = setup(thermalNetwork, { layout: 3 });
  out(
    `Thermal Network: observe ${fmt(time(() => thermalNetwork.observe(s, p)) * 1e6, 3).trim()} µs, snapshot ${fmt(time(() => thermalNetwork.snapshot!(s)) * 1e6, 3).trim()} µs`,
  );
}
