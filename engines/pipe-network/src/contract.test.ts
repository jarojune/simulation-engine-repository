import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createRng, defaultInputs, defaultParams, prepareModel } from '@simengr/kernel';
import {
  type GoldenFile,
  checkModelCard,
  claimIdsIn,
  conformance,
} from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { type Network, type PipeNetworkParams, pipeNetwork } from './pipe-network.js';
import { cases } from './cases.js';
import { EXAMPLES } from './examples.js';
import { randomNetworks } from './models.js';

const goldenUrl = new URL('../golden/pipe-network.json', import.meta.url);
/** Recorded by `pnpm golden:record pipe-network` once the claims pass (P4-D12). */
const golden = existsSync(goldenUrl)
  ? (JSON.parse(readFileSync(goldenUrl, 'utf8')) as GoldenFile)
  : undefined;
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

describe('Pipe Network: golden traces', () => {
  it.skipIf(!golden)('were recorded from this repository, over every case at seeds 1–3', () => {
    expect(golden!.engine).toBe('pipe-network');
    expect(golden!.source).toMatch(/^jarojune\/simulation-engine-repository@[0-9a-f]{40}$/);
    const recorded = golden!.traces.map((t) => `${t.name} · seed ${t.seed}`);
    const expected = cases.flatMap((c) => [1, 2, 3].map((seed) => `${c.name} · seed ${seed}`));
    expect(recorded).toEqual(expected);
  });
});

conformance(pipeNetwork, {
  module: { url: new URL('./pipe-network.ts', import.meta.url).href, export: 'pipeNetwork' },
  cases: [...cases],
  models: randomNetworks,
  ...(golden && { golden }),
});

function setup(model: Network, over: Partial<PipeNetworkParams> = {}) {
  const p = { ...defaultParams(pipeNetwork.params), ...over } as PipeNetworkParams;
  const rng = createRng(testSeed(1));
  const m = prepareModel(pipeNetwork.manifest, model) as unknown as Network;
  return { p, rng, s: pipeNetwork.init(p, rng, m) };
}

describe('Pipe Network: contract v2', () => {
  it('the model card is in step with the manifest and the claims', () => {
    const card = readFileSync(new URL('../MODEL.md', import.meta.url), 'utf8');
    const dir = new URL('./', import.meta.url);
    const tests = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => readFileSync(new URL(f, dir), 'utf8'));
    const claims = claimIdsIn('pipe-network', tests);
    expect(claims.length).toBeGreaterThanOrEqual(3);
    expect(checkModelCard(pipeNetwork, card, claims)).toEqual([]);
  });

  it('the manifest names the package version', () => {
    expect(pipeNetwork.manifest.version).toBe(pkg.version);
  });

  it('the inputs start where they change nothing: demands as given, heads as given', () => {
    expect(defaultInputs(pipeNetwork.manifest)).toEqual({ demandMultiplier: 1, headShift: 0 });
  });

  it('diagnostics: nothing for any example network inside the envelope', () => {
    for (const e of EXAMPLES) {
      const { p, rng, s } = setup(e.model);
      pipeNetwork.step(s, p, pipeNetwork.timestep(p), rng);
      expect(pipeNetwork.diagnostics!(s, p)).toEqual([]);
    }
  });

  it('diagnostics: a solve that cannot converge says so', () => {
    const { p, rng, s } = setup(EXAMPLES[0]!.model);
    s.flows[0] = Number.NaN; // as if the solve had blown up
    pipeNetwork.step(s, p, pipeNetwork.timestep(p), rng);
    const d = pipeNetwork.diagnostics!(s, p);
    expect(d.map((x) => x.code)).toContain('not-converged');
  });

  it('refuses a network the schema allows but no solve can: an unknown node, an isolated junction', () => {
    const base = EXAMPLES[1]!.model;
    expect(() => setup({ ...base, pipes: [{ ...base.pipes[0]!, to: 'nowhere' }] })).toThrow(
      'pipe "P" ends at "nowhere", which is not a node',
    );
    expect(() =>
      setup({
        ...base,
        junctions: [...base.junctions, { id: 'K', elevation: 0, demand: 0.01 }],
      }),
    ).toThrow('junction "K" is not connected to any reservoir');
  });

  it('random networks satisfy the schema', () => {
    const rng = createRng(testSeed(2));
    for (let i = 0; i < 50; i++)
      expect(() => prepareModel(pipeNetwork.manifest, randomNetworks(rng))).not.toThrow();
  });
});
