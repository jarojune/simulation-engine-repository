import { existsSync, readFileSync, readdirSync } from 'node:fs';
import {
  createRng,
  decodeSnapshot,
  defaultInputs,
  defaultParams,
  prepareModel,
} from '@simengr/kernel';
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

  it('a network with little or no demand converges, with its heads at the reservoir’s', () => {
    for (const id of ['loop', 'single-pipe', 'parallel', 'bridge']) {
      const { p, rng, s } = setup(EXAMPLES.find((e) => e.id === id)!.model);
      for (const demandMultiplier of [1e-5, 1e-7, 0]) {
        pipeNetwork.applyInputs!(s, { demandMultiplier, headShift: 0 }, p);
        pipeNetwork.step(s, p, pipeNetwork.timestep(p), rng);
        expect(pipeNetwork.diagnostics!(s, p), `${id} × ${demandMultiplier}`).toEqual([]);
      }
      expect(s.headRange, id).toBe(0);
      for (const h of pipeNetwork.results!(s).heads!) expect(h, id).toBe(s.reservoirHead[0]);
      for (const q of pipeNetwork.results!(s).flows!) expect(Math.abs(q), id).toBe(0);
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

  it('the snapshot draws the solution the results give, node by node and pipe by pipe', () => {
    for (const e of EXAMPLES) {
      const { p, rng, s } = setup(e.model);
      pipeNetwork.applyInputs!(s, { demandMultiplier: 1.5, headShift: -3 }, p);
      pipeNetwork.step(s, p, pipeNetwork.timestep(p), rng);
      const { header, arrays } = decodeSnapshot(
        pipeNetwork.manifest.snapshot!,
        pipeNetwork.snapshot!(s),
      );
      const r = pipeNetwork.results!(s);
      const model: Network = e.model;
      const nodes = [...model.junctions, ...model.reservoirs];
      expect(header).toEqual({ nodeCount: nodes.length, pipeCount: model.pipes.length, t: 3600 });
      nodes.forEach((n, k) => {
        const junction = k < model.junctions.length;
        const head = junction
          ? r.heads![k]!
          : model.reservoirs[k - model.junctions.length]!.head +
            (n.id === 'R' || n.id === 'R1' ? -3 : 0);
        expect([...arrays.nodes!.subarray(5 * k, 5 * k + 5)], `${e.id} ${n.id}`).toEqual(
          [n.x!, n.y!, junction ? 0 : 1, head, junction ? r.pressures![k]! : 0].map(Math.fround),
        );
      });
      model.pipes.forEach((pipe, k) => {
        const [from, to, flow] = arrays.pipes!.subarray(3 * k, 3 * k + 3);
        expect([nodes[from!]!.id, nodes[to!]!.id]).toEqual([pipe.from, pipe.to]);
        expect(flow).toBe(Math.fround(r.flows![k]!));
      });
    }
  });

  it('the snapshot places the nodes on a circle when the model does not place every one', () => {
    const base: Network = EXAMPLES[0]!.model;
    const { x: _x, y: _y, ...bare } = base.junctions[2]!;
    const { s } = setup({
      ...base,
      junctions: base.junctions.map((j, k) => (k === 2 ? bare : j)),
    });
    const { arrays } = decodeSnapshot(pipeNetwork.manifest.snapshot!, pipeNetwork.snapshot!(s));
    const at = Array.from({ length: 7 }, (_, k) => [...arrays.nodes!.subarray(5 * k, 5 * k + 2)]);
    for (const [x, y] of at) expect(Math.hypot(x!, y!)).toBeCloseTo(1, 6);
    expect(new Set(at.map(String)).size).toBe(7);
  });

  it('random networks satisfy the schema', () => {
    const rng = createRng(testSeed(2));
    for (let i = 0; i < 50; i++)
      expect(() => prepareModel(pipeNetwork.manifest, randomNetworks(rng))).not.toThrow();
  });
});
