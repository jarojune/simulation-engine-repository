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
import { type OscillatorInputs, type OscillatorParams, __engineExport__ } from './__ENGINE_ID__.js';
import { cases } from './cases.js';

const goldenUrl = new URL('../golden/__ENGINE_ID__.json', import.meta.url);
/** Recorded by `pnpm golden:record __ENGINE_ID__` once the claims pass (P4-D12). */
const golden = existsSync(goldenUrl)
  ? (JSON.parse(readFileSync(goldenUrl, 'utf8')) as GoldenFile)
  : undefined;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

describe('__ENGINE_TITLE__: golden traces', () => {
  it.skipIf(!golden)('were recorded from this repository, over every case at seeds 1–3', () => {
    expect(golden!.engine).toBe('__ENGINE_ID__');
    expect(golden!.source).toMatch(/^jarojune\/simulation-engine-repository@[0-9a-f]{40}$/);
    const recorded = golden!.traces.map((t) => `${t.name} · seed ${t.seed}`);
    const expected = cases.flatMap((c) => [1, 2, 3].map((seed) => `${c.name} · seed ${seed}`));
    expect(recorded).toEqual(expected);
  });
});

conformance(__engineExport__, {
  module: { url: new URL('./__ENGINE_ID__.ts', import.meta.url).href, export: '__engineExport__' },
  cases: [...cases],
  ...(golden && { golden }),
});

function setup(over: Partial<OscillatorParams> = {}) {
  const p = { ...defaultParams(__engineExport__.params), ...over } as OscillatorParams;
  const rng = createRng(testSeed(1));
  return { p, rng, s: __engineExport__.init(p, rng) };
}

describe('__ENGINE_TITLE__: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('__ENGINE_ID__', tests);
    expect(claims.length).toBeGreaterThanOrEqual(3);
    expect(checkModelCard(__engineExport__, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(__engineExport__.manifest.version).toBe(pkg.version);
  });

  it('the input starts from the param it mirrors', () => {
    const inputs = defaultInputs<OscillatorInputs>(__engineExport__.manifest);
    expect(inputs.dampingRatio).toBe(defaultParams(__engineExport__.params).dampingRatio);
  });

  it('diagnostics: nothing for a preset inside the envelope', () => {
    for (const preset of __engineExport__.manifest.presets!) {
      const { p, rng, s } = setup(preset.params);
      for (let i = 0; i < 500; i++) __engineExport__.step(s, p, __engineExport__.timestep(p), rng);
      expect(__engineExport__.diagnostics!(s, p)).toEqual([]);
    }
  });

  it('diagnostics: a ledger past its bound', () => {
    const { p, rng, s } = setup();
    __engineExport__.step(s, p, __engineExport__.timestep(p), rng);
    s.dissipated += 1e-3 * s.E0; // as if energy had left without passing the drag
    const d = __engineExport__.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['ledger-drift', 'balance']]);
  });
});
