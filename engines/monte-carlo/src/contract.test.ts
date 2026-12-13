import { readFileSync, readdirSync } from 'node:fs';
import { createRng, defaultInputs, defaultParams } from '@simengr/kernel';
import {
  type GoldenFile,
  type RunCase,
  checkModelCard,
  claimIdsIn,
  conformance,
  defaultCases,
} from '@simengr/verify/conformance';
import { describe, expect, it } from 'vitest';
import {
  MC_MODELS,
  MC_START,
  type MonteCarloInputs,
  type MonteCarloParams,
  decodeMonteCarloSnapshot,
  monteCarlo,
  totals,
} from './monte-carlo.js';

const golden = JSON.parse(
  readFileSync(new URL('../golden/monte-carlo.json', import.meta.url), 'utf8'),
) as GoldenFile;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

/** The presets, plus runs that drive the inputs, take every action, and re-initialise. */
const cases: RunCase[] = [
  ...defaultCases(monteCarlo),
  {
    name: 'Ising, driven by inputs, every action, then the model changed in place',
    params: { model: MC_MODELS.ising, L: 32 },
    steps: 400,
    every: 50,
    events: [
      { at: 50, inputs: { kT: 3 } },
      { at: 100, inputs: { h: -0.5 } },
      { at: 150, action: 'allUp' },
      { at: 200, action: 'flipAll' },
      { at: 250, action: 'randomize' },
      { at: 300, params: { model: MC_MODELS.paramagnet } },
    ],
  },
  {
    name: 'lattice size changed mid-run (fresh init)',
    params: { L: 16 },
    steps: 300,
    every: 50,
    events: [{ at: 150, params: { L: 24 } }],
  },
];

describe('Monte Carlo: golden traces', () => {
  it('were recorded from thermo-explore before the move', () => {
    expect(golden.source).toBe('jarojune/thermo-explore@4dedd6c1c75c4b9faed997da6634cddcd248bac8');
    expect(golden.traces).toHaveLength(24);
  });
});

conformance(monteCarlo, {
  module: { url: new URL('./monte-carlo.ts', import.meta.url).href, export: 'monteCarlo' },
  cases,
  golden,
  recounts: {
    h: 'the energy is recounted from the spins with the new field; the running total it replaces carries the rounding of its flip-by-flip sum',
    model: 'the energy is recounted from the spins with the new coupling, as for h',
  },
  timeout: 300_000,
});

function setup(over: Partial<MonteCarloParams> = {}) {
  const p = { ...defaultParams(monteCarlo.params), ...over } as MonteCarloParams;
  const rng = createRng(1);
  return { p, rng, s: monteCarlo.init(p, rng) };
}

describe('Monte Carlo: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('monte-carlo', tests);
    expect(claims.length).toBeGreaterThan(5);
    expect(checkModelCard(monteCarlo, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(monteCarlo.manifest.version).toBe(pkg.version);
  });

  it('presets use the engine’s model and start numbers', () => {
    const preset = (id: string) => monteCarlo.manifest.presets!.find((x) => x.id === id)!.params;
    expect(preset('ising')).toEqual({
      model: MC_MODELS.ising,
      kT: 2,
      h: 0,
      start: MC_START.random,
    });
    expect(preset('near-critical')).toMatchObject({ model: MC_MODELS.ising, start: MC_START.up });
    expect(preset('hot')).toMatchObject({ model: MC_MODELS.ising });
    expect(preset('paramagnet')).toMatchObject({ model: MC_MODELS.paramagnet, h: 1 });
  });

  it('inputs start from the params they mirror', () => {
    const inputs = defaultInputs<MonteCarloInputs>(monteCarlo.manifest);
    const p = defaultParams(monteCarlo.params);
    for (const k of ['kT', 'h'] as const) {
      expect(inputs[k]).toBe(p[k]);
      const spec = monteCarlo.manifest.inputs!.find((i) => i.key === k)!;
      expect([spec.min, spec.max]).toEqual([monteCarlo.params[k].min, monteCarlo.params[k].max]);
    }
  });

  it('the snapshot layout decodes the engine’s own snapshot', () => {
    const { p, rng, s } = setup({ L: 16 });
    monteCarlo.step(s, p, 5, rng);
    const buf = monteCarlo.snapshot!(s);
    const mine = decodeMonteCarloSnapshot(buf);
    expect(buf.length).toBe(8 + 16 * 16);
    expect(mine.spins.length).toBe(16 * 16);
    expect(Array.from(mine.spins).reduce((a, b) => a + b, 0) / 256).toBeCloseTo(mine.m, 6);
  });

  it('an input changes the lattice’s conditions exactly as a param change does', () => {
    const { p, rng, s } = setup({ L: 16 });
    const ref = setup({ L: 16 });
    monteCarlo.step(s, p, 20, rng);
    monteCarlo.step(ref.s, ref.p, 20, ref.rng);
    monteCarlo.applyInputs!(s, { kT: 3, h: 0.4 }, p);
    monteCarlo.reconfigure!(ref.s, ref.p, { ...ref.p, kT: 3, h: 0.4 }, ref.rng);
    expect([s.kT, s.h, s.E]).toEqual([ref.s.kT, ref.s.h, ref.s.E]);
    expect(s.E).toBe(totals(s).E);
  });

  it('re-applying the inputs in effect leaves the running energy alone, bit for bit', () => {
    // setConditions recounts E from scratch; after many flips that differs in the last bits.
    const { p, rng, s } = setup({ L: 32, kT: 2.3, h: 0.3 });
    monteCarlo.step(s, p, 200, rng);
    const E = s.E;
    monteCarlo.applyInputs!(s, { kT: 2.3, h: 0.3 }, p);
    expect(Object.is(s.E, E)).toBe(true);
  });

  it('diagnostics: nothing for a preset inside the envelope', () => {
    for (const preset of monteCarlo.manifest.presets!) {
      const { p, rng, s } = setup(preset.params);
      monteCarlo.step(s, p, 10, rng);
      expect(monteCarlo.diagnostics!(s, p)).toEqual([]);
    }
  });

  it('diagnostics: a temperature below the envelope, from the param and from the input', () => {
    const { p, s } = setup({ kT: 0.2 });
    expect(monteCarlo.diagnostics!(s, p).map((d) => [d.code, d.key])).toEqual([
      ['out-of-envelope', 'kT'],
      ['out-of-envelope', 'kT'],
    ]);
    const q = setup();
    monteCarlo.applyInputs!(q.s, { kT: 0.3, h: 0 }, q.p);
    const d = monteCarlo.diagnostics!(q.s, q.p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['out-of-envelope', 'kT']]);
    expect(d[0]!.message).toMatch(/^input kT = 0.3 is outside the verified envelope/);
  });
});
