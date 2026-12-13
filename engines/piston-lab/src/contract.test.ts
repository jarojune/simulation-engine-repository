import { readFileSync, readdirSync } from 'node:fs';
import { type Rng, createRng, defaultInputs, defaultParams } from '@simengr/kernel';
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
  PARTITION,
  PISTON_SNAPSHOT_HEADER,
  PISTON_WALLS,
  type PistonLabInputs,
  type PistonLabParams,
  type PistonLabState,
  decodePistonSnapshot,
  pistonLab,
} from './piston-lab.js';

const golden = JSON.parse(
  readFileSync(new URL('../golden/piston-lab.json', import.meta.url), 'utf8'),
) as GoldenFile;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

const SIGMA = 3.405e-10;

/** The presets, plus runs that drive the inputs, take the action, and change params in place. */
const cases: RunCase[] = [
  ...defaultCases(pistonLab),
  {
    name: 'driven by inputs, then the partition removed',
    params: { N: 60, partition: PARTITION.demon },
    steps: 500,
    every: 50,
    events: [
      { at: 50, inputs: { H: 40 * SIGMA, u: 200 } },
      { at: 100, inputs: { Td: 600 } },
      { at: 300, action: 'removePartition' },
    ],
  },
  {
    name: 'walls changed in place, then the count (fresh init)',
    params: { N: 60 },
    steps: 400,
    every: 50,
    events: [
      { at: 50, params: { walls: PISTON_WALLS.thermal, Tw: 900 } },
      { at: 150, params: { H: 30 * SIGMA, u: 300 } },
      { at: 250, params: { walls: PISTON_WALLS.reflecting } },
      { at: 300, params: { N: 40 } },
    ],
  },
];

describe('Piston Lab: golden traces', () => {
  it('were recorded from thermo-explore before the move', () => {
    expect(golden.source).toBe('jarojune/thermo-explore@4dedd6c1c75c4b9faed997da6634cddcd248bac8');
    expect(golden.traces).toHaveLength(36);
  });
});

conformance(pistonLab, {
  module: { url: new URL('./piston-lab.ts', import.meta.url).href, export: 'pistonLab' },
  cases,
  golden,
  timeout: 300_000,
});

function run(s: PistonLabState, p: PistonLabParams, steps: number, rng: Rng): void {
  const dt = pistonLab.timestep(p);
  for (let i = 0; i < steps; i++) pistonLab.step(s, p, dt, rng);
}

function setup(over: Partial<PistonLabParams> = {}, seed = testSeed(1)) {
  const p = { ...defaultParams(pistonLab.params), ...over } as PistonLabParams;
  const rng = createRng(seed);
  return { p, rng, s: pistonLab.init(p, rng) };
}

describe('Piston Lab: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('piston-lab', tests);
    expect(claims.length).toBeGreaterThan(5);
    expect(checkModelCard(pistonLab, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(pistonLab.manifest.version).toBe(pkg.version);
  });

  it('presets use the engine’s partition and wall numbers', () => {
    const preset = (id: string) => pistonLab.manifest.presets!.find((x) => x.id === id)!.params;
    expect(preset('thermal-walls')).toMatchObject({ walls: PISTON_WALLS.thermal });
    expect(preset('conducting-partition')).toMatchObject({ partition: PARTITION.diathermal });
    expect(preset('free-expansion')).toMatchObject({ partition: PARTITION.adiabatic });
    expect(preset('mixing')).toMatchObject({ partition: PARTITION.adiabatic, species: 1 });
    expect(preset('demon')).toMatchObject({ partition: PARTITION.demon });
  });

  it('inputs start from the params they mirror', () => {
    const inputs = defaultInputs<PistonLabInputs>(pistonLab.manifest);
    const p = defaultParams(pistonLab.params);
    for (const k of ['H', 'u', 'Td'] as const) {
      expect(inputs[k]).toBeCloseTo(p[k], 20);
      const spec = pistonLab.manifest.inputs!.find((i) => i.key === k)!;
      expect(spec.min).toBeCloseTo(pistonLab.params[k].min, 20);
      expect(spec.max).toBeCloseTo(pistonLab.params[k].max, 20);
    }
  });

  it('the snapshot layout decodes the engine’s own snapshot', () => {
    const { p, rng, s } = setup({ N: 40 });
    run(s, p, 400, rng);
    const buf = pistonLab.snapshot!(s);
    const mine = decodePistonSnapshot(buf);
    expect(buf.length).toBe(PISTON_SNAPSHOT_HEADER + 5 * 40 + mine.hits.length);
    expect(mine.particles.length).toBe(5 * 40);
    expect(decodePistonSnapshot(pistonLab.snapshot!(s)).hits.length).toBe(0);
  });

  it('presets start inside the envelope', () => {
    for (const preset of pistonLab.manifest.presets!) {
      const { p, rng, s } = setup(preset.params);
      run(s, p, 10, rng);
      expect(pistonLab.diagnostics!(s, p), preset.id).toEqual([]);
    }
  });

  it('diagnostics: a piston input below the envelope', () => {
    const { p, s } = setup();
    pistonLab.applyInputs!(s, { H: 22 * SIGMA, u: 10, Td: 300 }, p);
    const d = pistonLab.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['out-of-envelope', 'H']]);
    expect(d[0]!.message).toMatch(/^input H = .* is outside the verified envelope/);
  });
});
