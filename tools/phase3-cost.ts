/**
 * Phase 3, step 0: what a step of each stochastic engine costs, measured on the engines as they
 * are in a thermo-explore checkout (docs/phase-3-plan.md §3, step 0). The numbers feed each
 * engine's manifest `cost` and the baseline write-up.
 *
 * As in tools/phase2-cost.ts: warm up, then time batches of steps until a batch takes ≥ 200 ms,
 * and report the median of 7 batches. Particle Lab and Piston Lab are reported per particle per
 * step as well (cell lists keep them roughly linear in N), Monte Carlo per spin per sweep, and
 * Quanta Exchange per step. `observe` and `snapshot` are timed separately at the defaults.
 *
 * The checkout must be installed (`pnpm install`), since these engines import values from
 * @simengr/kernel and @simengr/equations.
 *
 * Usage: pnpm cost:phase3 <thermo-explore checkout>
 */

import { cpus, release } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { clampParams, createRng, defaultParams } from '../packages/kernel/src/index.js';
import type { Engine, Observables } from '../packages/kernel/src/index.js';

type AnyEngine = Engine<Record<string, number>, unknown, Observables>;

if (!process.argv[2]) {
  console.error('Usage: pnpm cost:phase3 <thermo-explore checkout>');
  process.exit(2);
}
const dir = join(resolve(process.argv[2]), 'packages/core/src/engines');
const load = async (id: string, name: string) =>
  ((await import(pathToFileURL(join(dir, `${id}.ts`)).href)) as Record<string, AnyEngine>)[name]!;
const particleLab = await load('particle-lab', 'particleLab');
const pistonLab = await load('piston-lab', 'pistonLab');
const quantaExchange = await load('quanta-exchange', 'quantaExchange');
const monteCarlo = await load('monte-carlo', 'monteCarlo');

function setup(engine: AnyEngine, params: Record<string, number>) {
  const p = clampParams(engine.params, { ...defaultParams(engine.params), ...params });
  const rng = createRng(1);
  const s = engine.init(p, rng);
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

function perUnit(
  title: string,
  unit: string,
  engine: AnyEngine,
  rows: [string, Record<string, number>, number][],
) {
  out(`${title.padEnd(48)}    count   µs/step  ${unit ? `ns/(${unit}·step)` : 'ns/step'}`);
  for (const [name, params, count] of rows) {
    const { p, rng, s, dt } = setup(engine, params);
    const sec = time(() => engine.step(s, p, dt, rng));
    out(
      `${name.padEnd(48)} ${String(count).padStart(8)} ${fmt(sec * 1e6)} ${fmt((sec * 1e9) / count)}`,
    );
  }
}

function frame(name: string, engine: AnyEngine) {
  const { p, s } = setup(engine, {});
  const o = engine.observe(s, p);
  out(
    `${name} at the defaults: observe ${fmt(time(() => engine.observe(s, p)) * 1e6, 3).trim()} µs, ` +
      `snapshot ${fmt(time(() => engine.snapshot!(s)) * 1e6, 3).trim()} µs` +
      (engine.measure
        ? `, measure ${fmt(time(() => engine.measure!(o, o)) * 1e6, 3).trim()} µs`
        : ''),
  );
}

out(
  `Machine: ${cpus()[0]?.model ?? '?'} × ${cpus().length}, Linux ${release()}, Node ${process.version}`,
);
out(`Source:  ${dir}`);
out();
perUnit('Particle Lab, step', 'particle', particleLab, [
  ['30 particles, reflecting walls', { N: 30 }, 30],
  ['150 particles, reflecting walls (default)', { N: 150 }, 150],
  ['300 particles, reflecting walls', { N: 300 }, 300],
  ['500 particles, reflecting walls', { N: 500 }, 500],
  ['150 particles, thermal walls', { N: 150, walls: 1 }, 150],
  ['150 particles, periodic', { N: 150, walls: 2 }, 150],
  ['150 particles, periodic, Lennard-Jones', { N: 150, walls: 2, attraction: 1 }, 150],
  ['150 particles, thermal walls, gravity', { N: 150, walls: 1, g: 5.2e12 }, 150],
]);
frame('Particle Lab', particleLab);
out();
perUnit('Piston Lab, step', 'particle', pistonLab, [
  ['4 particles', { N: 4 }, 4],
  ['120 particles (default)', { N: 120 }, 120],
  ['400 particles', { N: 400 }, 400],
  ['120 particles, thermal walls', { N: 120, walls: 1 }, 120],
  ['120 particles, conducting partition', { N: 120, partition: 2 }, 120],
  ['200 particles, demon', { N: 200, partition: 3 }, 200],
]);
frame('Piston Lab', pistonLab);
out();
perUnit('Quanta Exchange, step (one hop attempt)', '', quantaExchange, [
  ['two solids of 40, 80 quanta (default)', {}, 1],
  ['solids of 300 and 1000, 2000 quanta', { NA: 300, NB: 1000, q: 2000 }, 1],
  ['urn, 100 balls', { mode: 1 }, 1],
  ['urn, 1000 balls', { mode: 1, balls: 1000 }, 1],
]);
frame('Quanta Exchange', quantaExchange);
out();
perUnit('Monte Carlo, step (one sweep)', 'spin', monteCarlo, [
  ['Ising, 16², kT = 2', { L: 16 }, 256],
  ['Ising, 32², kT = 2', { L: 32 }, 1024],
  ['Ising, 64², kT = 2 (default)', { L: 64 }, 4096],
  ['Ising, 128², kT = 2', { L: 128 }, 16384],
  ['Ising, 64², kT = 5', { L: 64, kT: 5 }, 4096],
  ['paramagnet, 64², h = 1', { model: 0, h: 1 }, 4096],
]);
frame('Monte Carlo', monteCarlo);
