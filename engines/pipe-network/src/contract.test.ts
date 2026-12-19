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
import { ROUGHNESS_ENVELOPE } from './manifest.js';
import {
  FLOW_ROUNDING_BOUND,
  type Network,
  type PipeNetworkParams,
  pipeNetwork,
} from './pipe-network.js';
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

  const diagnose = (model: Network, over: Partial<PipeNetworkParams> = {}) => {
    const { p, s } = setup(model, over);
    return pipeNetwork.diagnostics!(s, p);
  };

  it('diagnostics: the envelope holds at its limits and warns just past them, roughness by law', () => {
    const one = EXAMPLES.find((e) => e.id === 'single-pipe')!.model;
    const withPipe = (headLoss: Network['headLoss'], change: object): Network => ({
      ...one,
      headLoss,
      junctions: [{ ...one.junctions[0]!, demand: 1e-4, elevation: -900 }],
      pipes: [{ ...one.pipes[0]!, ...change }],
    });
    const typical = { 'hazen-williams': 120, 'darcy-weisbach': 1e-4, 'chezy-manning': 0.012 };
    for (const law of Object.keys(typical) as Network['headLoss'][]) {
      const { min, max } = ROUGHNESS_ENVELOPE[law];
      const ranges = { roughness: [min, max], diameter: [0.1, 1], length: [1, 15000] };
      for (const [key, [lo, hi]] of Object.entries(ranges)) {
        const codes = (v: number) =>
          diagnose(withPipe(law, { roughness: typical[law], [key]: v })).map((d) => [
            d.code,
            d.key,
          ]);
        const warned = [['out-of-envelope', `/pipes/0/${key}`]];
        expect(codes(lo!), `${law} ${key} = ${lo}`).toEqual([]);
        expect(codes(hi!), `${law} ${key} = ${hi}`).toEqual([]);
        expect(codes(lo! * (1 - 1e-12)), `${law} ${key} below ${lo}`).toEqual(warned);
        expect(codes(hi! * (1 + 1e-12)), `${law} ${key} above ${hi}`).toEqual(warned);
      }
    }
    const dw = withPipe('darcy-weisbach', { roughness: 1e-4 });
    expect(diagnose({ ...dw, viscosity: 3e-7 })).toEqual([]);
    expect(diagnose({ ...dw, viscosity: 2e-6 }).map((d) => d.key)).toEqual(['/viscosity']);
  });

  it('diagnostics: negative pressure always, low pressure below the service pressure the host sets', () => {
    const net = EXAMPLES.find((e) => e.id === 'loop')!.model;
    const { s } = setup(net);
    const lowest = s.minPressure;
    expect(lowest).toBeGreaterThan(0);
    expect(diagnose(net)).toEqual([]);
    expect(diagnose(net, { servicePressure: lowest })).toEqual([]);
    const low = diagnose(net, { servicePressure: lowest + 0.01 });
    expect(low.map((d) => d.code)).toEqual(['low-pressure']);
    expect(low[0]!.message).toMatch(/^1 of 6 junctions has a pressure head below .*demands as met/);

    const high = { ...net, junctions: net.junctions.map((j) => ({ ...j, elevation: 79 })) };
    const negative = diagnose(high);
    expect(negative.map((d) => d.code)).toEqual(['negative-pressure']);
    expect(negative[0]!.message).toContain('reports every demand as met');
    expect(diagnose(high, { servicePressure: 20 }).map((d) => d.code)).toEqual([
      'negative-pressure',
      'low-pressure',
    ]);
    // The supply is the whole demand all the same: that is what demand-driven means.
    const { s: dry } = setup(high);
    expect(dry.supply).toBeCloseTo(0.095, 12);
  });

  it('diagnostics: one junction out of balance is named, though the network’s scale hides it', () => {
    const { p, s } = setup(EXAMPLES.find((e) => e.id === 'bridge')!.model);
    s.excess[2] = 5e-7; // m³/s at J3, where 0.04 m³/s flows through
    s.flowImbalance = 5e-7;
    expect(s.flowImbalance).toBeLessThan(FLOW_ROUNDING_BOUND * s.flowRounding);
    const d = pipeNetwork.diagnostics!(s, p);
    expect(d.map((x) => [x.code, x.key])).toEqual([['junction-imbalance', 'J3']]);
  });

  it('the benchmark networks say they are modified, and the reference README lists every change', () => {
    const readme = readFileSync(new URL('../reference/README.md', import.meta.url), 'utf8');
    const text = readme.replace(/\s+/g, ' ');
    for (const n of ['Net1', 'Net2', 'Net3']) {
      const file = JSON.parse(
        readFileSync(new URL(`../networks/${n.toLowerCase()}.json`, import.meta.url), 'utf8'),
      ) as { name: string; note: string; changes: string[] };
      expect(file.name).toBe(`${n}, modified`);
      expect(file.note).toContain(`Not the published ${n}`);
      for (const change of file.changes) expect(text, `${n}: ${change}`).toContain(change);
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
