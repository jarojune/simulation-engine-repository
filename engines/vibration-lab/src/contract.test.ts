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
import { type VibrationInputs, type VibrationParams, vibrationLab } from './vibration-lab.js';
import { cases } from './cases.js';

const goldenUrl = new URL('../golden/vibration-lab.json', import.meta.url);
/** Recorded by `pnpm golden:record vibration-lab` once the claims pass (P4-D12). */
const golden = existsSync(goldenUrl)
  ? (JSON.parse(readFileSync(goldenUrl, 'utf8')) as GoldenFile)
  : undefined;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

describe('Vibration Lab: golden traces', () => {
  it.skipIf(!golden)('were recorded from this repository, over every case at seeds 1–3', () => {
    expect(golden!.engine).toBe('vibration-lab');
    expect(golden!.source).toMatch(/^jarojune\/simulation-engine-repository@[0-9a-f]{40}$/);
    const recorded = golden!.traces.map((t) => `${t.name} · seed ${t.seed}`);
    const expected = cases.flatMap((c) => [1, 2, 3].map((seed) => `${c.name} · seed ${seed}`));
    expect(recorded).toEqual(expected);
  });
});

conformance(vibrationLab, {
  module: { url: new URL('./vibration-lab.ts', import.meta.url).href, export: 'vibrationLab' },
  cases: [...cases],
  ...(golden && { golden }),
});

function setup(over: Partial<VibrationParams> = {}) {
  const p = { ...defaultParams(vibrationLab.params), ...over } as VibrationParams;
  const rng = createRng(testSeed(1));
  return { p, rng, s: vibrationLab.init(p, rng) };
}

describe('Vibration Lab: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('vibration-lab', tests);
    expect(claims.length).toBeGreaterThanOrEqual(3);
    expect(checkModelCard(vibrationLab, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(vibrationLab.manifest.version).toBe(pkg.version);
  });

  it('the input force starts at zero, so a run without inputs is the free or driven motion', () => {
    const inputs = defaultInputs<VibrationInputs>(vibrationLab.manifest);
    expect(inputs).toEqual({ force: 0 });
  });

  it('diagnostics: nothing for a preset inside the envelope', () => {
    for (const preset of vibrationLab.manifest.presets!) {
      const { p, rng, s } = setup(preset.params);
      for (let i = 0; i < 500; i++) vibrationLab.step(s, p, vibrationLab.timestep(p), rng);
      expect(vibrationLab.diagnostics!(s, p)).toEqual([]);
    }
  });

  it('diagnostics: a ledger past its bound', () => {
    const { p, rng, s } = setup();
    vibrationLab.step(s, p, vibrationLab.timestep(p), rng);
    s.dissipated += 1e-3 * s.turnover; // as if energy had left without passing the damper
    const d = vibrationLab.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['ledger-drift', 'balance']]);
  });
});
