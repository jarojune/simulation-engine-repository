/**
 * Pipe Network's claims (phase 5, step 5). Each test carries one `@claim:pipe-network/<id>` tag;
 * MODEL.md lists them with their classes and tolerances.
 *
 * The claims that solve a network independently compute each pipe's head loss here, from the
 * resistances and laws of `@simengr/equations/models/head-loss` (claimed there against EPANET's
 * formulas), and not from the engine's arrays.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRng } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './examples.js';
import { FRICTION_NETWORKS, fromDatum, underLaw as remapped } from './friction-cases.js';
import { randomNetwork } from './models.js';
import {
  FLOW_ROUNDING_BOUND,
  type Network,
  type PipeNetworkInputs,
  indexNetwork,
  pipeNetwork,
  continuityCorrection,
} from './pipe-network.js';
import {
  DEFAULT_TOL,
  U,
  adjustedDiscrepancy,
  example,
  headLossOf,
  nodeHead,
  oneJunction,
  relHead,
  solve,
} from './test-support.js';

function benchmark(name: string): Network {
  return (
    JSON.parse(readFileSync(new URL(`../networks/${name}.json`, import.meta.url), 'utf8')) as {
      network: Network;
    }
  ).network;
}

/** The same network under another law, with the roughness that law uses. */
function underLaw(net: Network, law: Network['headLoss'], roughness: number): Network {
  return { ...net, headLoss: law, pipes: net.pipes.map((p) => ({ ...p, roughness })) };
}

describe('Pipe Network: exact solutions', () => {
  const singlePipe = example('single-pipe');
  const oneJunctionCases: [string, Network, Partial<PipeNetworkInputs>][] = [
    ['one pipe, Hazen–Williams', singlePipe, {}],
    ['one pipe, Darcy–Weisbach', underLaw(singlePipe, 'darcy-weisbach', 0.0002), {}],
    ['one pipe, Chezy–Manning', underLaw(singlePipe, 'chezy-manning', 0.012), {}],
    [
      'one pipe with a minor loss, Hazen–Williams',
      { ...singlePipe, pipes: [{ ...singlePipe.pipes[0]!, minorLoss: 3 }] },
      {},
    ],
    ['two pipes in series, Chezy–Manning with a minor loss', example('series'), {}],
    ['three pipes in parallel, Darcy–Weisbach with a minor loss', example('parallel'), {}],
    ['a junction between two reservoirs', example('two-reservoirs'), {}],
    [
      'a junction between two reservoirs, peak demand',
      example('two-reservoirs'),
      { demandMultiplier: 2.5 },
    ],
    [
      'a junction between two reservoirs, flow reversed',
      example('two-reservoirs'),
      { headShift: -15 },
    ],
  ];

  it.for(oneJunctionCases)(
    '%s: the junction’s head and every flow are exact, within the solver tolerance @claim:pipe-network/one-junction',
    ([, net, inputs], ctx) => {
      const exact = oneJunction(net, inputs);
      const s = solve(net, inputs);
      // An error in a flow, as head: |ΔQ| × h′(Q) (by a central difference), so that heads and
      // flows share the head-balance ledger's scale.
      let worst = Math.abs(s.heads[0]! - exact.head);
      net.pipes.forEach((p, k) => {
        const q = exact.flows[k]!;
        const dq = 1e-6 * Math.max(Math.abs(q), 1e-6);
        const slope = (headLossOf(net, p, q + dq) - headLossOf(net, p, q - dq)) / (2 * dq);
        worst = Math.max(worst, Math.abs(s.flows[k]! - q) * slope);
      });
      if (inputs.headShift) {
        // R1 now lies below the junction: water runs back into R1 and still into R2.
        expect(s.flows[0]!).toBeLessThan(0);
        expect(exact.flows[0]!).toBeLessThan(0);
      }
      claim(ctx, {
        measured: worst / s.headRange,
        tolerance: 2 * DEFAULT_TOL,
        note: 'largest head error, m, over the head range; flows as |ΔQ| h′(Q)',
      });
    },
  );

  it('a balanced bridge carries no flow across its middle, to the rounding in the heads @claim:pipe-network/bridge-symmetry', (ctx) => {
    const net = example('bridge');
    const s = solve(net, {}, 1e-12);
    const c = net.pipes.findIndex((p) => p.id === 'C');
    // Pipe C has no flow, so it lies on the RQTOL line: 1/h′ ≈ 10⁶ m²/s turns rounding in the
    // heads at its ends into flow.
    const allowed = 8 * U * s.p[c]! * (Math.abs(s.heads[1]!) + Math.abs(s.heads[2]!));
    expect(Math.abs(s.heads[1]! - s.heads[2]!)).toBeLessThanOrEqual(1e-12 * s.headRange);
    claim(ctx, {
      measured: Math.abs(s.flows[c]!),
      tolerance: allowed,
      note: '|Q| in the cross pipe, m³/s; tolerance 8u (1/h′)(|H₂| + |H₃|)',
    });
  });
});

/** The networks the balance claims run over: the examples, Net1 to Net3, and random networks. */
function balanceNetworks(): [string, Network, Partial<PipeNetworkInputs>][] {
  const rng = createRng(testSeed(2));
  return [
    ...EXAMPLES.map((e): [string, Network, Partial<PipeNetworkInputs>] => [e.id, e.model, {}]),
    ['loop, demand × 2.5', example('loop'), { demandMultiplier: 2.5 }],
    ['two reservoirs, reversed', example('two-reservoirs'), { headShift: -15 }],
    ...(['net1', 'net2', 'net3'] as const).map(
      (n): [string, Network, Partial<PipeNetworkInputs>] => [n, benchmark(n), {}],
    ),
    ...Array.from({ length: 200 }, (_, i): [string, Network, Partial<PipeNetworkInputs>] => [
      `random ${i}`,
      randomNetwork(rng),
      { demandMultiplier: 3 * rng.next(), headShift: -10 + 20 * rng.next() },
    ]),
  ];
}

describe('Pipe Network: conservation', () => {
  it('every junction balances its flows, and the reservoirs supply the demand, to rounding @claim:pipe-network/flow-balance', (ctx) => {
    let worst = 0;
    for (const [name, net, inputs] of balanceNetworks()) {
      const s = solve(net, inputs);
      const r = pipeNetwork.results!(s);
      const flows = r.flows!;
      const { from, to } = indexNetwork(net);
      const nj = net.junctions.length;
      const m = inputs.demandMultiplier ?? 1;
      const excess = net.junctions.map((j) => -m * j.demand);
      const supply = new Float64Array(net.reservoirs.length);
      for (let k = 0; k < flows.length; k++) {
        const q = flows[k]!;
        if (from[k]! < nj) excess[from[k]!]! -= q;
        else supply[from[k]! - nj]! += q;
        if (to[k]! < nj) excess[to[k]!]! += q;
        else supply[to[k]! - nj]! -= q;
      }
      const totalDemand = m * net.junctions.reduce((a, j) => a + j.demand, 0);
      const totalSupply = r.outflows!.reduce((a, q) => a + q, 0);
      supply.forEach((q, i) => expect(r.outflows![i], `${name} outflow ${i}`).toBe(q));
      const imbalance = Math.max(...excess.map(Math.abs), Math.abs(totalSupply - totalDemand));
      worst = Math.max(worst, imbalance / s.flowRounding);
    }
    claim(ctx, {
      measured: worst,
      tolerance: FLOW_ROUNDING_BOUND,
      note: 'largest junction imbalance, or supply less demand, over flowRounding',
    });
  });

  it('every pipe loses the head between its ends, within the solver tolerance @claim:pipe-network/head-balance', (ctx) => {
    let worst = 0;
    for (const [, net, inputs] of balanceNetworks()) {
      const s = solve(net, inputs);
      const { from, to } = indexNetwork(net);
      net.pipes.forEach((p, k) => {
        const drop = relHead(s, from[k]!) - relHead(s, to[k]!);
        worst = Math.max(worst, Math.abs(drop - headLossOf(net, p, s.flows[k]!)) / s.headRange);
      });
    }
    claim(ctx, {
      measured: worst,
      tolerance: DEFAULT_TOL,
      note: 'largest |H_from − H_to − h(Q)| over the head range, heads from the datum, at tol = 1e-10',
    });
  });
});

describe('Pipe Network: convergence', () => {
  const tolerances = [1e-6, 1e-8, 1e-10];
  const illConditioned = (
    JSON.parse(
      readFileSync(new URL('../networks/ill-conditioned.json', import.meta.url), 'utf8'),
    ) as { cases: { network: Network; inputs: Partial<PipeNetworkInputs> }[] }
  ).cases;
  it.for(tolerances)(
    'tol = %s: every head within 10 tol of the head range of the solution at 1e-12 plus both solves’ continuity correction estimates, in at most 30 iterations, on 306 networks (empirical) @claim:pipe-network/convergence',
    (tol, ctx) => {
      const rng = createRng(testSeed(3));
      const cases = Array.from({ length: 300 }, () => ({
        network: randomNetwork(rng),
        inputs: { demandMultiplier: 3 * rng.next(), headShift: -10 + 20 * rng.next() },
      }));
      let adjusted = 0;
      let raw = 0;
      let iterations = 0;
      for (const { network, inputs } of [...illConditioned, ...cases]) {
        const s = solve(network, inputs, tol);
        const tight = solve(network, inputs, 1e-12);
        iterations = Math.max(iterations, s.iterations, tight.iterations);
        // Each solve's heads carry the head correction its junction imbalances call for, mostly
        // rounding, which no tol removes (docs/spikes/pipe-network-input-checker.md). The
        // estimates are empirical; an unavailable one makes the measure infinite.
        const estimates = [continuityCorrection(s), continuityCorrection(tight)];
        const scale = tol * s.headRange;
        for (let k = 0; k < s.nj; k++) {
          const error = Math.abs(s.relHeads[k]! - tight.relHeads[k]!);
          adjusted = Math.max(adjusted, adjustedDiscrepancy(error, estimates, scale));
          raw = Math.max(raw, adjustedDiscrepancy(error, [], scale));
        }
      }
      expect(iterations).toBeLessThanOrEqual(30);
      // At 1e-10 the six ill-conditioned networks break the factor 10 unless the estimates are
      // allowed for: the raw and adjusted measures are reported apart.
      if (tol === 1e-10) expect(raw).toBeGreaterThan(10);
      claim(ctx, {
        measured: adjusted,
        tolerance: 10,
        note: `empirical, over these 306 networks: largest datum-relative head discrepancy less both continuity correction estimates, over tol × head range (raw, without them: ${raw.toPrecision(3)}); at most ${iterations} iterations`,
      });
    },
  );
});

// --- EPANET ----------------------------------------------------------------------------------

interface ReferenceCase {
  name: string;
  network: string;
  law?: 'darcy-weisbach' | 'chezy-manning';
  datum?: true;
  inputs: Partial<PipeNetworkInputs>;
  iterations: number;
  heads: number[];
  flows: number[];
  outflows: number[];
  headCorrections: number[];
  flowCorrections: number[];
  sparse: { junctions: number; links: number; fill: number; factorEntries: number };
}

const reference = JSON.parse(
  readFileSync(new URL('../reference/epanet.json', import.meta.url), 'utf8'),
) as { scripts: { file: string; sha256: string }[]; cases: ReferenceCase[] };

function referenceNetwork(c: ReferenceCase): Network {
  const [kind, id] = c.network.split(':');
  const net =
    kind === 'example'
      ? example(id!)
      : kind === 'friction'
        ? FRICTION_NETWORKS[id!]!
        : benchmark(c.network.replace(/^networks\/|\.json$/g, ''));
  const under = c.law ? remapped(net, c.law) : net;
  return c.datum ? fromDatum(under) : under;
}

describe('Pipe Network: EPANET', () => {
  it('the reference figures were recorded by the scripts in this repository', () => {
    for (const { file, sha256 } of reference.scripts) {
      const text = readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8');
      const hash = createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex');
      expect(hash, `${file}: run pnpm reference:pipe-network`).toBe(sha256);
    }
    expect(reference.cases.map((c) => c.name)).toEqual([
      ...EXAMPLES.map((e) => e.id),
      'two-reservoirs-reversed',
      'loop-peak-demand',
      'net1',
      'net2',
      'net3',
      ...Object.keys(FRICTION_NETWORKS),
      ...['darcy-weisbach', 'chezy-manning'].flatMap((law) =>
        ['loop', 'net1', 'net2', 'net3'].map((n) => `${n}-${law}`),
      ),
      'loop-darcy-weisbach-x0.1',
      'loop-darcy-weisbach-x0.02',
      'loop-darcy-weisbach-x0.005',
      'net2-darcy-weisbach-x0.05',
    ]);
  });

  it.for(reference.cases.map((c) => [c.name, c] as const))(
    '%s: heads and flows match EPANET 2.2, within both solvers’ last corrections @claim:pipe-network/epanet',
    ([, c], ctx) => {
      const net = referenceNetwork(c);
      const s = solve(net, c.inputs, 1e-12);
      // Each solver's error is about its last Newton correction (EPANET's from a run one
      // iteration shorter); twice their sum allows Newton's linear rate where a power law's flow
      // tends to zero. Rounding in the heads moves a pipe's flow by 8u (1/h′)(|H_a| + |H_b|), and
      // every junction stays balanced, so the pipes round it carry that error too: each flow is
      // allowed the network's largest. It matters only where a pipe has no flow (the bridge and
      // Net3), since 1/h′ is then about 10⁶ m²/s.
      let worst = 0;
      c.heads.forEach((h, i) => {
        const allowed = 2 * (c.headCorrections[i]! + s.headChange[i]!) + 1e-12 * s.headRange;
        worst = Math.max(worst, Math.abs(s.heads[i]! - h) / allowed);
      });
      let rounding = 0;
      c.flows.forEach((_, k) => {
        const ends = Math.abs(nodeHead(s, s.from[k]!)) + Math.abs(nodeHead(s, s.to[k]!));
        rounding = Math.max(rounding, 8 * U * s.p[k]! * ends);
      });
      c.flows.forEach((q, k) => {
        const allowed =
          2 * (c.flowCorrections[k]! + s.flowChange[k]!) + rounding + 1e-12 * s.flowScale;
        worst = Math.max(worst, Math.abs(s.flows[k]! - q) / allowed);
      });
      claim(ctx, {
        measured: worst,
        tolerance: 1,
        note: 'largest head or flow difference over its allowance',
      });
    },
  );

  it.for(reference.cases.filter((c) => c.sparse.fill > 0).map((c) => [c.name, c] as const))(
    '%s: the head system’s factor is no more than 10 % larger than EPANET’s @claim:pipe-network/epanet-fill',
    ([, c], ctx) => {
      const s = solve(referenceNetwork(c), c.inputs);
      claim(ctx, {
        measured: s.solver!.nnzL / c.sparse.factorEntries,
        tolerance: 1.1,
        note: `entries below the diagonal: ${s.solver!.nnzL} here, ${c.sparse.factorEntries} in EPANET`,
      });
    },
  );
});
