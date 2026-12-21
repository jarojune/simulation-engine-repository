/**
 * Pipe Network's input checker and continuity correction estimate (docs/exploration-rattle.md,
 * section 5.3).
 *
 * `checkNetwork` refuses, before any solve, the networks no solve can handle. As Rattle's
 * `tests/flaws` do for its scene checker, each refusal is tested with the reason it must give
 * and beside a near miss that it must accept, so that a checker refusing too much fails as
 * surely as one refusing too little.
 *
 * The continuity correction estimate is the head change that would remove, to first order, the
 * junction imbalances a solve leaves: in the networks studied, mostly rounding. It is an
 * empirical estimate, not a bound; the claim `convergence` allows for it.
 */

import { readFileSync } from 'node:fs';
import { createRng, prepareModel } from '@simengr/kernel';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { randomNetwork } from './models.js';
import {
  type Network,
  type NetworkProblemCode,
  type PipeNetworkInputs,
  type PipeNetworkParams,
  type PipeNetworkState,
  CONVERGENCE_TARGET_FACTOR,
  checkNetwork,
  continuityCorrection,
  pipeNetwork,
} from './pipe-network.js';
import { adjustedDiscrepancy, example, solve } from './test-support.js';

const base = example('loop');

/** The network with one pipe changed. */
const withPipe = (net: Network, k: number, change: object): Network => ({
  ...net,
  pipes: net.pipes.map((p, i) => (i === k ? { ...p, ...change } : p)),
});

function benchmark(name: string): Network {
  return (
    JSON.parse(readFileSync(new URL(`../networks/${name}.json`, import.meta.url), 'utf8')) as {
      network: Network;
    }
  ).network;
}

const illConditioned = (
  JSON.parse(
    readFileSync(new URL('../networks/ill-conditioned.json', import.meta.url), 'utf8'),
  ) as { cases: { network: Network; inputs: Partial<PipeNetworkInputs> }[] }
).cases;

describe('Pipe Network: the input checker', () => {
  const junction = base.junctions[0]!;
  const reservoir = base.reservoirs[0]!;
  const pipe = base.pipes[0]!;

  /** Each condition: a network it refuses, the reason and place, and a near miss it accepts. */
  const flaws: [string, Network, [NetworkProblemCode, string][], Network][] = [
    [
      'a junction and a reservoir share an id',
      { ...base, reservoirs: [reservoir, { ...reservoir, id: junction.id }] },
      [['duplicate-node', '/reservoirs/1/id']],
      // A pipe may share an id with a node: EPANET keeps them apart too.
      withPipe(base, 0, { id: junction.id }),
    ],
    [
      'two pipes share an id',
      withPipe(base, 1, { id: pipe.id }),
      [['duplicate-pipe', '/pipes/1/id']],
      // Ids are compared exactly: one that differs only in case is another pipe.
      withPipe(base, 1, { id: pipe.id.toLowerCase() }),
    ],
    [
      'a pipe ends at no node',
      withPipe(base, 1, { to: `${base.pipes[1]!.to}x` }),
      [['unknown-node', '/pipes/1/to']],
      // A pipe may end at a reservoir, which is a node.
      withPipe(base, 1, { to: reservoir.id }),
    ],
    [
      'a pipe starts at no node',
      withPipe(base, 1, { from: 'nowhere' }),
      [['unknown-node', '/pipes/1/from']],
      withPipe(base, 1, { from: reservoir.id }),
    ],
    [
      'a pipe starts and ends at one junction',
      withPipe(base, 0, { from: junction.id, to: junction.id }),
      [['self-loop', '/pipes/0']],
      // Two pipes in parallel between the same two nodes are allowed.
      { ...base, pipes: [...base.pipes, { ...pipe, id: 'twin' }] },
    ],
    [
      'a junction with no pipe',
      { ...base, junctions: [...base.junctions, { id: 'K', elevation: 0, demand: 0.01 }] },
      [['isolated-junction', `/junctions/${base.junctions.length}`]],
      // Joined to the network by one pipe from another junction, it reaches the reservoir.
      {
        ...base,
        junctions: [...base.junctions, { id: 'K', elevation: 0, demand: 0.01 }],
        pipes: [...base.pipes, { ...pipe, id: 'toK', from: junction.id, to: 'K' }],
      },
    ],
    [
      'two junctions joined to each other only',
      {
        ...base,
        junctions: [
          ...base.junctions,
          { id: 'K', elevation: 0, demand: 0.01 },
          { id: 'L', elevation: 0, demand: 0 },
        ],
        pipes: [...base.pipes, { ...pipe, id: 'KL', from: 'K', to: 'L' }],
      },
      [
        ['isolated-junction', `/junctions/${base.junctions.length}`],
        ['isolated-junction', `/junctions/${base.junctions.length + 1}`],
      ],
      // The same pair hung from the reservoir directly.
      {
        ...base,
        junctions: [
          ...base.junctions,
          { id: 'K', elevation: 0, demand: 0.01 },
          { id: 'L', elevation: 0, demand: 0 },
        ],
        pipes: [
          ...base.pipes,
          { ...pipe, id: 'KL', from: 'K', to: 'L' },
          { ...pipe, id: 'RL', from: reservoir.id, to: 'L' },
        ],
      },
    ],
  ];

  it.for(flaws)(
    'refuses %s, saying why and where, and accepts the near miss',
    ([, bad, why, near]) => {
      expect(checkNetwork(bad).map((p) => [p.code, p.path])).toEqual(why);
      expect(checkNetwork(near)).toEqual([]);
      // The near miss solves; the refused network never reaches the solve.
      expect(solve(near).status).toBe(1);
      expect(() => solve(bad)).toThrow(checkNetwork(bad)[0]!.message);
    },
  );

  it('accepts every example, benchmark and ill-conditioned network, and 3000 random ones', () => {
    for (const net of [
      ...['single-pipe', 'series', 'parallel', 'loop', 'bridge', 'two-reservoirs'].map(example),
      ...['net1', 'net2', 'net3'].map(benchmark),
      ...illConditioned.map((c) => c.network),
    ])
      expect(checkNetwork(net)).toEqual([]);
    const rng = createRng(testSeed(41));
    for (let i = 0; i < 3000; i++) expect(checkNetwork(randomNetwork(rng))).toEqual([]);
  });

  it('lists every problem in one pass, and init names them all', () => {
    const bad: Network = {
      ...base,
      reservoirs: [...base.reservoirs, { ...reservoir }],
      pipes: [
        ...base.pipes,
        { ...pipe, id: 'a', to: 'nowhere' },
        { ...pipe, id: 'b', from: junction.id, to: junction.id },
        { ...pipe, id: 'b' },
      ],
    };
    const problems = checkNetwork(bad);
    expect(problems.map((p) => p.code)).toEqual([
      'duplicate-node',
      'unknown-node',
      'self-loop',
      'duplicate-pipe',
    ]);
    expect(() => solve(bad)).toThrow(problems.map((p) => p.message).join('\n'));
  });
});

describe('Pipe Network: the continuity correction estimate', () => {
  const params = (tol: number): PipeNetworkParams => ({ tol, servicePressure: 0 });
  const warnings = (s: PipeNetworkState, tol: number) =>
    pipeNetwork.diagnostics!(s, params(tol)).filter((d) => d.code === 'continuity-correction');

  /** max |A⁻¹e| by dense Gaussian elimination, from the state's P and imbalances alone. */
  function denseEstimate(s: PipeNetworkState): number {
    const n = s.nj;
    const a = Array.from({ length: n }, () => new Float64Array(n + 1));
    for (let k = 0; k < s.np; k++) {
      const i = s.from[k]!;
      const j = s.to[k]!;
      const pk = s.p[k]!;
      if (i < n) a[i]![i]! += pk;
      if (j < n) a[j]![j]! += pk;
      if (i < n && j < n) {
        a[i]![j]! -= pk;
        a[j]![i]! -= pk;
      }
    }
    for (let i = 0; i < n; i++) a[i]![n] = s.excess[i]!;
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[piv]![c]!)) piv = r;
      [a[c], a[piv]] = [a[piv]!, a[c]!];
      for (let r = c + 1; r < n; r++) {
        const f = a[r]![c]! / a[c]![c]!;
        for (let k = c; k <= n; k++) a[r]![k]! -= f * a[c]![k]!;
      }
    }
    const x = new Float64Array(n);
    for (let r = n - 1; r >= 0; r--) {
      let sum = a[r]![n]!;
      for (let k = r + 1; k < n; k++) sum -= a[r]![k]! * x[k]!;
      x[r] = sum / a[r]![r]!;
    }
    return x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  }

  it('is reported, in metres against the target, where it passes 10 tol of the head range', () => {
    // Net3 at the default tol: its estimate is 3.6 tol of the range, within the target.
    expect(warnings(solve(benchmark('net3')), 1e-10)).toEqual([]);
    // At 10⁻¹² it is 460 tol, and the bridge's 34 tol.
    for (const net of [benchmark('net3'), example('bridge')]) {
      const s = solve(net, {}, 1e-12);
      const target = CONVERGENCE_TARGET_FACTOR * 1e-12 * s.headRange;
      expect(continuityCorrection(s)).toBeGreaterThan(target);
      const [warning, ...rest] = warnings(s, 1e-12);
      expect(rest).toEqual([]);
      expect(warning).toMatchObject({ severity: 'warning', key: 'tol' });
      expect(warning!.message).toContain(`(${continuityCorrection(s).toPrecision(2)} m)`);
      expect(warning!.message).toContain(`(${target.toPrecision(2)} m,`);
      expect(warning!.message).toContain('may not provide a corresponding improvement');
    }
    // A single path carries no imbalance: the estimate is 0.
    expect(continuityCorrection(solve(example('single-pipe'), {}, 1e-12))).toBe(0);
  });

  it('agrees with a dense solve of the same system', () => {
    for (const net of [
      benchmark('net3'),
      example('bridge'),
      ...illConditioned.map((c) => c.network),
    ]) {
      const s = solve(net, {}, 1e-12);
      expect(continuityCorrection(s)).toBeCloseTo(denseEstimate(s), 12);
      expect(Math.abs(continuityCorrection(s) - denseEstimate(s))).toBeLessThanOrEqual(
        1e-6 * denseEstimate(s),
      );
    }
  });

  it('survives save and restore exactly, and is kept while nothing changes', () => {
    for (const net of [benchmark('net3'), ...illConditioned.map((c) => c.network)]) {
      const p = params(1e-12);
      const rng = createRng(1);
      const s = pipeNetwork.init(p, rng, net);
      pipeNetwork.applyInputs!(s, { demandMultiplier: 1.7, headShift: 3 }, p);
      pipeNetwork.step(s, p, 3600, rng);
      const back = pipeNetwork.restore!(pipeNetwork.save!(s, p), p, net);
      expect(continuityCorrection(back)).toBe(continuityCorrection(s));
      // A step with the inputs unchanged does not iterate, and keeps the estimate.
      pipeNetwork.step(back, p, 3600, rng);
      expect(back.iterations).toBe(0);
      expect(continuityCorrection(back)).toBe(continuityCorrection(s));
    }
  });

  it('is computed afresh after a demand change the solve accepts with no iteration (CR-04)', () => {
    const net = benchmark('net3');
    const p = params(1e-10);
    const rng = createRng(1);
    const s = pipeNetwork.init(p, rng, net);
    const before = continuityCorrection(s);
    const excess = Float64Array.from(s.excess);
    // A change so small that the balances still hold, yet one that moves every imbalance.
    pipeNetwork.applyInputs!(s, { demandMultiplier: 1 + 1e-9, headShift: 0 }, p);
    pipeNetwork.step(s, p, 3600, rng);
    expect(s.iterations).toBe(0);
    expect(Array.from(s.excess).some((e, i) => e !== excess[i])).toBe(true);
    expect(continuityCorrection(s)).not.toBe(before);
    expect(continuityCorrection(s)).toBeCloseTo(denseEstimate(s), 12);
    const back = pipeNetwork.restore!(pipeNetwork.save!(s, p), p, net);
    expect(continuityCorrection(back)).toBe(continuityCorrection(s));
  });

  it('when unavailable, says so, and cannot pass the convergence measure (CR-05)', () => {
    const p = params(1e-10);
    const net = example('loop');
    const rng = createRng(1);
    const s = pipeNetwork.init(p, rng, net);
    // A state whose head system cannot be solved, though it claims a converged solve.
    s.flows[0] = Number.NaN;
    const broken = pipeNetwork.restore!(pipeNetwork.save!(s, p), p, net);
    expect(broken.status).toBe(1);
    expect(continuityCorrection(broken)).toBeNaN();
    const [warning, ...rest] = warnings(broken, 1e-10);
    expect(rest).toEqual([]);
    expect(warning!.message).toContain('unavailable');
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY])
      expect(adjustedDiscrepancy(1e-6, [bad, 0], 1e-8)).toBe(Number.POSITIVE_INFINITY);
    expect(adjustedDiscrepancy(Number.NaN, [0, 0], 1e-8)).toBe(Number.POSITIVE_INFINITY);
    // A solve that does not converge has no estimate, and stays an error.
    pipeNetwork.step(s, p, 3600, rng);
    expect(s.status).not.toBe(1);
    expect(continuityCorrection(s)).toBeNaN();
    expect(pipeNetwork.diagnostics!(s, p).map((d) => [d.code, d.severity])).toContainEqual([
      'not-converged',
      'error',
    ]);
  });

  it('handles a zero head range and a network with no junction', () => {
    // No demand and one reservoir: every head is the reservoir's and nothing flows.
    const still = solve(example('loop'), { demandMultiplier: 0 });
    expect(still.headRange).toBe(0);
    expect(continuityCorrection(still)).toBe(0);
    expect(warnings(still, 1e-10)).toEqual([]);
    expect(adjustedDiscrepancy(0, [0, 0], 0)).toBe(0);
    expect(adjustedDiscrepancy(1e-15, [0, 0], 0)).toBe(Number.POSITIVE_INFINITY);
    // The schema asks for a junction; without one the engine has no head system to estimate.
    const bare: Network = {
      headLoss: 'hazen-williams',
      junctions: [],
      reservoirs: [
        { id: 'A', head: 50 },
        { id: 'B', head: 40 },
      ],
      pipes: [{ id: 'P', from: 'A', to: 'B', length: 100, diameter: 0.2, roughness: 120 }],
    };
    expect(() => prepareModel(pipeNetwork.manifest, bare)).toThrow();
    const s = pipeNetwork.init(params(1e-10), createRng(1), bare);
    expect(s.status).toBe(1);
    expect(continuityCorrection(s)).toBe(0);
    expect(warnings(s, 1e-10)).toEqual([]);
  });
});
