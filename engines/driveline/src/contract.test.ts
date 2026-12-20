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
import { type DrivelineInputs, type DrivelineParams, SCENE, driveline } from './driveline.js';
import { cases } from './cases.js';

const goldenUrl = new URL('../golden/driveline.json', import.meta.url);
/** Recorded by `pnpm golden:record driveline` once the claims pass (P4-D12). */
const golden = existsSync(goldenUrl)
  ? (JSON.parse(readFileSync(goldenUrl, 'utf8')) as GoldenFile)
  : undefined;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

describe('Driveline: golden traces', () => {
  it.skipIf(!golden)('were recorded from this repository, over every case at seeds 1–3', () => {
    expect(golden!.engine).toBe('driveline');
    expect(golden!.source).toMatch(/^jarojune\/simulation-engine-repository@[0-9a-f]{40}$/);
    const recorded = golden!.traces.map((t) => `${t.name} · seed ${t.seed}`);
    const expected = cases.flatMap((c) => [1, 2, 3].map((seed) => `${c.name} · seed ${seed}`));
    expect(recorded).toEqual(expected);
  });
});

conformance(driveline, {
  module: { url: new URL('./driveline.ts', import.meta.url).href, export: 'driveline' },
  cases: [...cases],
  ...(golden && { golden }),
});

function setup(over: Partial<DrivelineParams> = {}) {
  const p = { ...defaultParams(driveline.params), ...over } as DrivelineParams;
  const rng = createRng(testSeed(1));
  return { p, rng, s: driveline.init(p, rng) };
}

describe('Driveline: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('driveline', tests);
    expect(claims.length).toBeGreaterThanOrEqual(3);
    expect(checkModelCard(driveline, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(driveline.manifest.version).toBe(pkg.version);
  });

  it('each input starts from the param it mirrors', () => {
    const inputs = defaultInputs<DrivelineInputs>(driveline.manifest);
    const p = defaultParams(driveline.params);
    expect(inputs).toEqual({
      driveTorque: p.driveTorque,
      loadTorque: p.loadTorque,
      clutch: p.clutch,
    });
  });

  it('the presets cover every scene', () => {
    const scenes = driveline.manifest.presets!.map((x) => x.params.scene);
    expect(scenes).toEqual(Object.values(SCENE));
  });

  it('diagnostics: nothing for a preset inside the envelope', () => {
    for (const preset of driveline.manifest.presets!) {
      const { p, rng, s } = setup(preset.params);
      for (let i = 0; i < 500; i++) driveline.step(s, p, driveline.timestep(p), rng);
      expect(driveline.diagnostics!(s, p)).toEqual([]);
    }
  });

  it('diagnostics: either ledger past its bound', () => {
    const { p, rng, s } = setup({ omega0: 10 });
    driveline.step(s, p, driveline.timestep(p), rng);
    s.damperLoss += 1e-3 * s.turnover; // as if energy had left without passing a damper
    s.driveImpulse += 1e-3 * s.momentumTurnover; // as if the drive had pushed without moving
    const d = driveline.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([
      ['ledger-drift', 'balance'],
      ['ledger-drift', 'momentumBalance'],
    ]);
  });

  it('a state saved in one scene is refused under another', () => {
    const { p, s } = setup({ scene: SCENE.threeInertia });
    const data = driveline.save!(s, p);
    expect(() => driveline.restore!(data, { ...p, scene: SCENE.twoInertia })).toThrow(/scene/);
  });
});
