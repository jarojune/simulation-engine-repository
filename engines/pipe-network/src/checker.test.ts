/**
 * Pipe Network's input checker and rounding floor (docs/exploration-rattle.md, section 5.3).
 *
 * `checkNetwork` refuses, before any solve, the networks no solve can handle. As Rattle's
 * `tests/flaws` do for its scene checker, each refusal is tested with the reason it must give
 * and beside a near miss that it must accept, so that a checker refusing too much fails as
 * surely as one refusing too little.
 *
 * The rounding floor is what a network allows once accepted: how far rounding leaves the heads
 * from a solution, whatever the tolerance. The claim `rounding-floor` shows that it accounts for
 * the head errors `convergence` finds in rare networks.
 */

import { readFileSync } from 'node:fs';
import { createRng } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { randomNetwork } from './models.js';
import {
  type Network,
  type NetworkProblemCode,
  type PipeNetworkInputs,
  type PipeNetworkParams,
  ROUNDING_FLOOR_FACTOR,
  checkNetwork,
  pipeNetwork,
  roundingFloor,
} from './pipe-network.js';
import { example, solve } from './test-support.js';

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

describe('Pipe Network: the rounding floor', () => {
  const params = (tol: number): PipeNetworkParams => ({ tol, servicePressure: 0 });
  const floorWarning = (net: Network, tol: number) => {
    const s = solve(net, {}, tol);
    return pipeNetwork.diagnostics!(s, params(tol)).filter((d) => d.code === 'rounding-floor');
  };

  it('is reported where it passes 10 tol of the head range, and not before', () => {
    // Net3 at the default tol: its floor is 3.6 tol of the range, within the factor.
    expect(floorWarning(benchmark('net3'), 1e-10)).toEqual([]);
    // At 10⁻¹² it is 460 tol, and the bridge's 34 tol: a smaller tol buys nothing there.
    for (const net of [benchmark('net3'), example('bridge')]) {
      const [warning, ...rest] = floorWarning(net, 1e-12);
      expect(rest).toEqual([]);
      expect(warning).toMatchObject({ severity: 'warning', key: 'tol' });
      const s = solve(net, {}, 1e-12);
      expect(roundingFloor(s)).toBeGreaterThan(ROUNDING_FLOOR_FACTOR * 1e-12 * s.headRange);
    }
    // A network whose single path has no rounding to carry has no floor at all.
    expect(roundingFloor(solve(example('single-pipe'), {}, 1e-12))).toBe(0);
  });

  it('survives save and restore exactly, as the solve computed it', () => {
    for (const net of [benchmark('net3'), ...illConditioned.map((c) => c.network)]) {
      const p = params(1e-12);
      const rng = createRng(1);
      const s = pipeNetwork.init(p, rng, net);
      pipeNetwork.applyInputs!(s, { demandMultiplier: 1.7, headShift: 3 }, p);
      pipeNetwork.step(s, p, 3600, rng);
      const back = pipeNetwork.restore!(pipeNetwork.save!(s, p), p, net);
      expect(roundingFloor(back)).toBe(roundingFloor(s));
      // A step with the inputs unchanged does not iterate, and keeps the floor.
      pipeNetwork.step(back, p, 3600, rng);
      expect(back.iterations).toBe(0);
      expect(roundingFloor(back)).toBe(roundingFloor(s));
    }
  });

  const tolerances = [1e-6, 1e-8, 1e-10];
  it.for(tolerances)(
    'tol = %s: every head within 10 tol of the head range of the solution at 1e-12, beyond the two solves’ rounding floors @claim:pipe-network/rounding-floor',
    (tol, ctx) => {
      const rng = createRng(testSeed(43));
      const cases = Array.from({ length: 300 }, () => ({
        network: randomNetwork(rng),
        inputs: { demandMultiplier: 3 * rng.next(), headShift: -10 + 20 * rng.next() },
      }));
      let worst = 0;
      let unexplained = 0;
      for (const { network, inputs } of [...illConditioned, ...cases]) {
        const s = solve(network, inputs, tol);
        const tight = solve(network, inputs, 1e-12);
        const floors = roundingFloor(s) + roundingFloor(tight);
        const scale = tol * s.headRange;
        for (let k = 0; k < s.nj; k++) {
          const error = Math.abs(s.relHeads[k]! - tight.relHeads[k]!);
          worst = Math.max(worst, (error - floors) / scale);
          if (tol === 1e-10) unexplained = Math.max(unexplained, error / scale);
        }
      }
      // At 1e-10 the six ill-conditioned networks break 10 tol without the floors (the
      // `ill-conditioned` claim), so this claim says something `convergence` cannot.
      if (tol === 1e-10) expect(unexplained).toBeGreaterThan(ROUNDING_FLOOR_FACTOR);
      claim(ctx, {
        measured: worst,
        tolerance: ROUNDING_FLOOR_FACTOR,
        note: 'largest head error less both rounding floors, over tol × head range; six ill-conditioned and 300 random networks',
      });
    },
  );
});
