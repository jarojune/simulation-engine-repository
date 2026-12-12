/**
 * Phase 3, step 0: record what "the same engine" means before the four stochastic engines move
 * (docs/phase-3-plan.md §3, step 0, and P2-D5).
 *
 * Loads `particleLab`, `pistonLab`, `quantaExchange` and `monteCarlo` straight from a
 * thermo-explore checkout's source and runs every case below for seeds 1, 2 and 3, with the
 * same driver and hashing as phase 2 (tools/phase2-golden.ts, `recordGolden` in
 * @simengr/verify). Unlike Heat Grid and Thermal Network, these engines import values, not
 * just types, from `@simengr/kernel` and `@simengr/equations`, so the checkout must be
 * installed (`pnpm install`): the engines then run against the package versions in
 * thermo-explore's own lockfile, which is the baseline. The random number generator is the
 * kernel's `createRng`, so traces differ by seed.
 *
 * Writes golden/<engine>.json for each engine to the output folder.
 *
 * Usage:
 *   pnpm golden:phase3 <thermo-explore checkout> <out folder>            record
 *   pnpm golden:phase3 <thermo-explore checkout> <out folder> --check    compare
 *
 * The cases follow the setups thermo-explore's pages use (params in SI; the pages show nm and
 * Å), then the paths a host takes: params changed in place (candidate inputs, P2-D3), every
 * action, and a change that re-creates the state. The case list is part of the baseline: change
 * it only together with the recorded traces.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  type AnyEngine,
  type GoldenFile,
  compareGolden,
} from '../packages/verify/src/conformance/index.js';
import { type GoldenCase, SEEDS, record } from './phase2-golden.js';

const nm = 1e-9;
const u = 1.66053906892e-27; // kg, as in @simengr/kernel/constants
const HELIUM = 4.002602 * u;
const XENON = 131.293 * u;

// Particle Lab: walls reflecting 0, thermal 1, periodic 2. About 15 µs per step at N = 150.
const PL = { steps: 10_000, every: 1000 };
export const PARTICLE_LAB_CASES: readonly GoldenCase[] = [
  { name: 'defaults: 150 argon atoms, reflecting walls', params: {}, ...PL },
  { name: 'particles in a box (1.2)', params: { N: 30, L: 15.3 * nm }, ...PL },
  { name: 'pressure from collisions (1.3)', params: { N: 60, L: 27.24 * nm }, ...PL },
  { name: 'Maxwell–Boltzmann (1.5)', params: { N: 300, L: 15.3 * nm }, ...PL },
  {
    name: 'thermal walls heat a cold gas (1.4)',
    params: { N: 100, L: 13.6 * nm, T: 150, walls: 1, Tw: 600 },
    ...PL,
  },
  {
    name: 'gravity with thermal walls (3.1)',
    params: { N: 100, T: 300, walls: 1, Tw: 300, g: 5.2e12 },
    ...PL,
  },
  {
    name: 'Lennard-Jones gas, periodic (4.3)',
    params: { N: 150, T: 100, L: 20.4 * nm, walls: 2, attraction: 1 },
    ...PL,
  },
  {
    name: 'Lennard-Jones, cold walls condense (4.4)',
    params: { N: 150, T: 300, L: 10.215 * nm, walls: 1, Tw: 60, attraction: 1 },
    ...PL,
  },
  {
    name: 'diffusion, periodic, origin marked (5.4)',
    params: { N: 150, T: 300, L: 12 * nm, walls: 2 },
    ...PL,
    events: [{ at: 2000, action: 'markOrigin' }],
  },
  { name: 'helium, large disks', params: { m: HELIUM, d: 6.81e-10 }, ...PL },
  { name: 'xenon, small disks, hot', params: { m: XENON, d: 1.7025e-10, T: 1200 }, ...PL },
  {
    name: 'every action',
    params: {},
    ...PL,
    events: [
      { at: 0, action: 'equalSpeeds' },
      { at: 3000, action: 'hotLeft' },
      { at: 6000, action: 'reverse' },
      { at: 8000, action: 'markOrigin' },
    ],
  },
  {
    name: 'changed in place (future inputs)',
    params: { walls: 1 },
    ...PL,
    events: [
      { at: 1000, params: { Tw: 900 } },
      { at: 2000, params: { g: 2e12 } },
      { at: 3000, params: { attraction: 1 } },
      { at: 4000, params: { m: HELIUM } },
      { at: 5000, params: { L: 20 * nm } },
      { at: 6000, params: { walls: 2 } },
      { at: 7000, params: { walls: 0 } },
    ],
  },
  {
    name: 'particle count changed mid-run (fresh init)',
    params: {},
    ...PL,
    events: [{ at: 5000, params: { N: 80 } }],
  },
];

// Piston Lab: walls insulating 0, thermal 1; partition none 0, insulating 1, conducting 2,
// demon 3. About 11 µs per step. The piston moves u·dt per step, about 3 fm at 1 m/s, so the
// cases that move it use the fastest piston to get somewhere within the run.
const PS = { steps: 20_000, every: 2000 };
export const PISTON_LAB_CASES: readonly GoldenCase[] = [
  { name: 'defaults: 120 atoms, insulated cylinder', params: {}, ...PS },
  {
    name: 'adiabatic compression (2.2)',
    params: { N: 120, T: 300, H: 34.05 * nm, u: 300, walls: 0 },
    ...PS,
    events: [{ at: 0, params: { H: 20 * nm } }],
  },
  {
    name: 'compression with thermal walls (2.3)',
    params: { N: 120, T: 300, H: 34.05 * nm, u: 300, walls: 1, Tw: 450 },
    ...PS,
    events: [{ at: 0, params: { H: 20 * nm } }],
  },
  {
    name: 'compress, then expand (2.5)',
    params: { N: 80, T: 300, H: 27.24 * nm, u: 300, walls: 0 },
    ...PS,
    events: [
      { at: 0, params: { H: 15 * nm } },
      { at: 12_000, params: { H: 27.24 * nm } },
    ],
  },
  {
    name: 'conducting partition, hot and cold (2.1)',
    params: { N: 120, T: 600, T2: 150, partition: 2 },
    ...PS,
  },
  {
    name: 'insulating partition, hot and cold',
    params: { N: 120, T: 600, T2: 150, partition: 1 },
    ...PS,
  },
  {
    name: 'free expansion (2.6)',
    params: { N: 120, T: 300, H: 20.43 * nm, partition: 1, leftOnly: 1 },
    ...PS,
    events: [{ at: 4000, action: 'removePartition' }],
  },
  {
    name: 'mixing two gases',
    params: { N: 120, partition: 1, species: 1, mB: HELIUM },
    ...PS,
    events: [{ at: 4000, action: 'removePartition' }],
  },
  {
    name: "Maxwell's demon (6.3)",
    params: { N: 200, T: 300, T2: 300, partition: 3, Td: 300 },
    ...PS,
  },
  { name: 'a small gas', params: { N: 4 }, ...PS },
  {
    name: 'changed in place (future inputs)',
    params: { walls: 1 },
    ...PS,
    events: [
      { at: 2000, params: { Tw: 900 } },
      { at: 4000, params: { u: 300 } },
      { at: 4000, params: { H: 12 * nm } },
      { at: 12_000, params: { walls: 0 } },
    ],
  },
  {
    name: 'particle count changed mid-run (fresh init)',
    params: {},
    ...PS,
    events: [{ at: 10_000, params: { N: 60 } }],
  },
];

// Quanta Exchange: mode solids 0, urn 1; contact separated 0, touching 1. About 0.1 µs a step.
const QX = { steps: 100_000, every: 10_000 };
export const QUANTA_EXCHANGE_CASES: readonly GoldenCase[] = [
  { name: 'defaults: two solids of 40, all 80 quanta in A (2.6)', params: {}, ...QX },
  { name: 'few quanta (2.8)', params: { NA: 40, NB: 40, q: 4 }, ...QX },
  {
    name: 'one oscillator against a reservoir (3.1)',
    params: { NA: 1, NB: 1000, q: 1000, startA: 0 },
    ...QX,
  },
  { name: 'Ehrenfest urn, 100 balls on the left (2.6)', params: { mode: 1 }, ...QX },
  {
    name: 'Ehrenfest urn, 10 balls, half each side',
    params: { mode: 1, balls: 10, startL: 0.5 },
    ...QX,
  },
  { name: 'unequal solids', params: { NA: 300, NB: 1000, q: 2000, startA: 0.25 }, ...QX },
  {
    name: 'changed in place (contact, quantum size), and gathered',
    params: { contact: 0 },
    ...QX,
    events: [
      { at: 20_000, params: { contact: 1 } },
      { at: 40_000, params: { eps: 1e-20 } },
      { at: 60_000, action: 'gather' },
      { at: 80_000, params: { contact: 0 } },
    ],
  },
  {
    name: 'urn gathered mid-run',
    params: { mode: 1 },
    ...QX,
    events: [{ at: 50_000, action: 'gather' }],
  },
  {
    name: 'quanta changed mid-run (fresh init)',
    params: {},
    ...QX,
    events: [{ at: 50_000, params: { q: 200 } }],
  },
];

// Monte Carlo: model paramagnet 0, Ising 1; start random 0, all up 1. One step is one sweep of
// the lattice, about 170 µs at L = 64.
const MC = { steps: 400, every: 50 };
export const MONTE_CARLO_CASES: readonly GoldenCase[] = [
  { name: 'defaults: Ising, 64², kT = 2, random start (3.5)', params: {}, ...MC },
  { name: 'paramagnet in a field (3.4)', params: { model: 0, h: 1 }, ...MC },
  { name: 'Ising near T_c, cold start', params: { kT: 2.269, start: 1 }, ...MC },
  { name: 'Ising, ordered, small field', params: { kT: 1.5, h: 0.1 }, ...MC },
  { name: 'Ising, 16², hot', params: { L: 16, kT: 5 }, ...MC },
  { name: 'Ising, 128²', params: { L: 128 }, steps: 100, every: 25 },
  {
    name: 'changed in place (temperature, field) and every action',
    params: {},
    ...MC,
    events: [
      { at: 50, params: { kT: 3 } },
      { at: 100, params: { h: -0.5 } },
      { at: 150, action: 'allUp' },
      { at: 200, action: 'flipAll' },
      { at: 250, action: 'randomize' },
      { at: 300, params: { model: 0 } },
    ],
  },
  {
    name: 'lattice size changed mid-run (fresh init)',
    params: {},
    ...MC,
    events: [{ at: 200, params: { L: 32 } }],
  },
];

export const CASES: Record<string, readonly GoldenCase[]> = {
  'particle-lab': PARTICLE_LAB_CASES,
  'piston-lab': PISTON_LAB_CASES,
  'quanta-exchange': QUANTA_EXCHANGE_CASES,
  'monte-carlo': MONTE_CARLO_CASES,
};

const EXPORTS: Record<string, string> = {
  'particle-lab': 'particleLab',
  'piston-lab': 'pistonLab',
  'quanta-exchange': 'quantaExchange',
  'monte-carlo': 'monteCarlo',
};

async function loadEngines(checkout: string): Promise<Record<string, AnyEngine>> {
  const dir = join(checkout, 'packages/core/src/engines');
  if (!existsSync(join(checkout, 'packages/core/node_modules/@simengr/kernel')))
    throw new Error(`${checkout} is not installed: run pnpm install there first.`);
  const out: Record<string, AnyEngine> = {};
  for (const [id, name] of Object.entries(EXPORTS)) {
    const mod = (await import(pathToFileURL(join(dir, `${id}.ts`)).href)) as Record<
      string,
      AnyEngine
    >;
    out[id] = mod[name]!;
  }
  return out;
}

async function main() {
  const [checkoutArg, outArg, flag] = process.argv.slice(2);
  if (!checkoutArg || !outArg || (flag && flag !== '--check')) {
    console.error('Usage: pnpm golden:phase3 <thermo-explore checkout> <out folder> [--check]');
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
    const cases = CASES[id]!;
    const t0 = performance.now();
    const file = record(engine, cases, source);
    const ms = Math.round(performance.now() - t0);
    // Every case should depend on the seed: all four engines draw random numbers from the start.
    const bySeed = new Map<string, Set<string>>();
    for (const t of file.traces) {
      const set = bySeed.get(t.name) ?? new Set<string>();
      set.add(t.checkpoints.map((c) => c.obs + c.snapshot).join());
      bySeed.set(t.name, set);
    }
    const same = [...bySeed].filter(([, s]) => s.size < SEEDS.length).map(([n]) => n);
    console.log(
      `${id}: ${file.traces.length} traces (${cases.length} cases × ${SEEDS.length} seeds) in ${ms} ms;` +
        ` ${same.length ? `identical across seeds: ${same.join(', ')}` : 'every case differs by seed'}`,
    );
    const path = join(outDir, `${id}.json`);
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
