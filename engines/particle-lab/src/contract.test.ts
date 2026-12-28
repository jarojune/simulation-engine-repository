import { readFileSync, readdirSync } from 'node:fs';
import { type Rng, createRng, defaultParams } from '@simengr/kernel';
import {
  type GoldenFile,
  type RunCase,
  checkModelCard,
  claimIdsIn,
  conformance,
  defaultCases,
} from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import {
  type ParticleLabParams,
  type ParticleLabState,
  SNAPSHOT_HEADER,
  WALLS,
  decodeParticleSnapshot,
  particleLab,
} from './particle-lab.js';

const golden = JSON.parse(
  readFileSync(new URL('../golden/particle-lab.json', import.meta.url), 'utf8'),
) as GoldenFile;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const SIGMA = 3.405e-10;

/** The presets, plus runs that take every action and change every param in place. */
const cases: RunCase[] = [
  ...defaultCases(particleLab),
  {
    name: 'every action',
    params: { N: 60 },
    steps: 500,
    every: 50,
    events: [
      { at: 0, action: 'equalSpeeds' },
      { at: 100, action: 'hotLeft' },
      { at: 200, action: 'reverse' },
      { at: 300, action: 'markOrigin' },
    ],
  },
  {
    name: 'every param changed in place, then the count (fresh init)',
    params: { N: 60, walls: WALLS.thermal },
    steps: 500,
    every: 50,
    events: [
      { at: 50, params: { Tw: 900 } },
      { at: 100, params: { g: 2e12 } },
      { at: 150, params: { attraction: 1 } },
      { at: 200, params: { m: 6.64647699833733e-27 } },
      { at: 250, params: { L: 2e-8 } },
      { at: 300, params: { walls: WALLS.periodic } },
      { at: 350, params: { T: 600 } },
      { at: 400, params: { walls: WALLS.reflecting } },
      { at: 450, params: { N: 40 } },
    ],
  },
];

describe('Particle Lab: golden traces', () => {
  // thermo-explore's baseline until the kernel's exact maths, which moved the three traces that
  // take `equalSpeeds` (sin and cos); the other 39 are the baseline's (phase 4, step 1).
  it('were recorded from this repository, over the runs of the baseline before the move', () => {
    expect(golden.source).toMatch(/^jarojune\/simulation-engine-repository@[0-9a-f]{40}$/);
    expect(golden.traces).toHaveLength(42);
  });
});

conformance(particleLab, {
  module: { url: new URL('./particle-lab.ts', import.meta.url).href, export: 'particleLab' },
  cases,
  golden,
  recounts: {
    L: 'the positions are scaled to the new box and back, which rounds',
    m: 'the velocities are scaled to keep the temperature and back, which rounds',
  },
  sets: {
    T: 'a change of T sets the gas to that temperature now, by scaling every velocity; changed back, the gas is at the old value exactly, not at the temperature it had drifted to',
  },
  resets: {
    msd: 'every change in place starts the displacements afresh (markOrigin), since a change of box, walls or forces breaks the diffusion it measures',
    tMsd: 'restarts with msd',
  },
  timeout: 300_000,
});

function run(s: ParticleLabState, p: ParticleLabParams, steps: number, rng: Rng): void {
  const dt = particleLab.timestep(p);
  for (let i = 0; i < steps; i++) particleLab.step(s, p, dt, rng);
}

function setup(over: Partial<ParticleLabParams> = {}, seed = testSeed(1)) {
  const p = { ...defaultParams(particleLab.params), ...over } as ParticleLabParams;
  const rng = createRng(seed);
  return { p, rng, s: particleLab.init(p, rng) };
}

describe('Particle Lab: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('particle-lab', tests);
    expect(claims.length).toBeGreaterThan(5);
    expect(checkModelCard(particleLab, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(particleLab.manifest.version).toBe(pkg.version);
  });

  it('declares no inputs: every param but N and d sets the timestep', () => {
    expect(particleLab.manifest.inputs ?? []).toEqual([]);
  });

  it('presets start inside the envelope and with room for the lattice', () => {
    for (const preset of particleLab.manifest.presets!) {
      const { p, rng, s } = setup(preset.params);
      run(s, p, 10, rng);
      expect(particleLab.diagnostics!(s, p), preset.id).toEqual([]);
    }
  });

  it('the snapshot layout decodes the engine’s own snapshot', () => {
    const { p, rng, s } = setup({ N: 40 });
    run(s, p, 400, rng);
    const buf = particleLab.snapshot!(s);
    const mine = decodeParticleSnapshot(buf);
    expect(buf.length).toBe(SNAPSHOT_HEADER + 4 * 40 + mine.hits.length);
    expect(mine.particles.length).toBe(4 * 40);
    // The hits were handed over: the next snapshot has none.
    expect(decodeParticleSnapshot(particleLab.snapshot!(s)).hits.length).toBe(0);
  });

  it('the energy ledger moves with a change that moves the energy, and not with heat', () => {
    const { p, rng, s } = setup({ N: 60, walls: WALLS.thermal, Tw: 600 });
    run(s, p, 2000, rng);
    const before = particleLab.observe(s, p);
    // Heat arrived through the walls; the ledger stays small.
    expect(Math.abs(before.Q)).toBeGreaterThan(0);
    expect(Math.abs(before.ledger)).toBeLessThan(5e-3 * before.K);
    const q = { ...p, T: 900, g: 2e12, attraction: 1, L: 2e-8 };
    expect(particleLab.reconfigure!(s, p, q, rng)).toBe(true);
    const after = particleLab.observe(s, q);
    expect(Math.abs(after.ledger - before.ledger)).toBeLessThan(1e-12 * after.K);
  });

  it('diagnostics: too many disks for the box, outside the envelope', () => {
    const { p, s } = setup({ N: 500, L: 30 * SIGMA, d: 2 * SIGMA });
    expect(particleLab.diagnostics!(s, p).map((d) => [d.code, d.key])).toEqual([
      ['out-of-envelope', 'N'],
      ['out-of-envelope', 'd'],
      ['crowded', 'L'],
    ]);
  });

  it('diagnostics: a count outside the envelope', () => {
    const { p, s } = setup({ N: 10 });
    expect(particleLab.diagnostics!(s, p).map((d) => [d.code, d.key])).toEqual([
      ['out-of-envelope', 'N'],
    ]);
  });
});
