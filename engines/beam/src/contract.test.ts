import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRng, defaultInputs, defaultParams } from '@simengr/kernel';
import {
  type GoldenFile,
  checkModelCard,
  claimIdsIn,
  conformance,
} from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { type BeamInputs, type BeamParams, MODES, beam } from './beam.js';
import { cases } from './cases.js';

const goldenUrl = new URL('../golden/beam.json', import.meta.url);
/** Recorded by `pnpm golden:record beam` once the claims pass (P4-D12). */
const golden = existsSync(goldenUrl)
  ? (JSON.parse(readFileSync(goldenUrl, 'utf8')) as GoldenFile)
  : undefined;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

describe('Beam: golden traces', () => {
  it.skipIf(!golden)('were recorded from this repository, over every case at seeds 1–3', () => {
    expect(golden!.engine).toBe('beam');
    expect(golden!.source).toMatch(/^jarojune\/simulation-engine-repository@[0-9a-f]{40}$/);
    const recorded = golden!.traces.map((t) => `${t.name} · seed ${t.seed}`);
    const expected = cases.flatMap((c) => [1, 2, 3].map((seed) => `${c.name} · seed ${seed}`));
    expect(recorded).toEqual(expected);
  });
});

conformance(beam, {
  module: { url: new URL('./beam.ts', import.meta.url).href, export: 'beam' },
  cases: [...cases],
  ...(golden && { golden }),
});

function setup(over: Partial<BeamParams> = {}) {
  const p = { ...defaultParams(beam.params), ...over } as BeamParams;
  const rng = createRng(testSeed(1));
  return { p, rng, s: beam.init(p, rng) };
}

describe('Beam: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('beam', tests);
    expect(claims.length).toBeGreaterThanOrEqual(3);
    expect(checkModelCard(beam, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(beam.manifest.version).toBe(pkg.version);
  });

  it('both loads start from the params they mirror', () => {
    const inputs = defaultInputs<BeamInputs>(beam.manifest);
    const p = defaultParams(beam.params);
    expect(inputs).toEqual({ pointLoad: p.pointLoad, uniformLoad: p.uniformLoad });
  });

  it('the frequencies and mode shapes are the lowest six, whatever the element count', () => {
    for (const elements of [8, 13, 32]) {
      const r = beam.results!(setup({ elements }).s);
      expect(r.frequencies!.length).toBe(MODES);
      expect(r.modeShapes!.length).toBe(MODES * (elements + 1));
      expect([...r.frequencies!]).toEqual([...r.frequencies!].sort((a, b) => a - b));
    }
  });

  it('a beam that starts where its load holds it stays there exactly', () => {
    const { p, rng, s } = setup({ preload: 30, pointLoad: 30 });
    const before = beam.observe(s, p).deflection!;
    for (let i = 0; i < 200; i++) beam.step(s, p, beam.timestep(p), rng);
    expect(Math.abs(beam.observe(s, p).deflection! / before - 1)).toBeLessThan(1e-11);
  });

  it('diagnostics: nothing for a preset inside the envelope', () => {
    for (const preset of beam.manifest.presets!) {
      const { p, rng, s } = setup(preset.params);
      for (let i = 0; i < 500; i++) beam.step(s, p, beam.timestep(p), rng);
      expect(beam.diagnostics!(s, p)).toEqual([]);
    }
  });

  it('diagnostics: a beam bent too far for the linear theory, before it has moved', () => {
    const { p, s } = setup({ pointLoad: 300 }); // PL³/3EI = 0.114 m on 1 m, PL²/2EI = 0.171
    const d = beam.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([
      ['large-deflection', 'maxDeflection'],
      ['large-slope', undefined],
    ]);
  });

  it('diagnostics: a ledger past its bound', () => {
    const { p, rng, s } = setup({ preload: 20 });
    beam.step(s, p, beam.timestep(p), rng);
    s.dissipated += 1e-3 * s.E0; // as if energy had left without passing the damping
    const d = beam.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['ledger-drift', 'balance']]);
  });
});
