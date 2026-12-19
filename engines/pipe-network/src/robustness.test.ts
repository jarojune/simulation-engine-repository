/**
 * Pipe Network where a network solve is hardest (issue 86, points 1 and 4 to 8): pipes with
 * almost no flow, flows that reverse, badly conditioned networks, and large contrasts of head and
 * resistance. Flow errors are in m³/s, not percent, because a ratio means nothing near zero flow.
 */

import { readFileSync } from 'node:fs';
import { createRng } from '@simengr/kernel';
import {
  HAZEN_WILLIAMS_EXPONENT,
  chezyManningResistance,
  hazenWilliamsResistance,
} from '@simengr/equations/models/head-loss';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { EXAMPLES } from './examples.js';
import { regimeNetwork, underLaw } from './friction-cases.js';
import { randomNetwork } from './models.js';
import {
  JUNCTION_IMBALANCE,
  type Network,
  type Pipe,
  type PipeNetworkInputs,
  type PipeNetworkState,
  RQTOL,
  indexNetwork,
  junctionThroughflow,
  pipeNetwork,
} from './pipe-network.js';
import { DEFAULT_TOL, U, example, headLossOf, oneJunction, solve } from './test-support.js';

type Inputs = Partial<PipeNetworkInputs>;

const largest = (a: ArrayLike<number>) =>
  Array.from(a).reduce((m, x) => Math.max(m, Math.abs(x)), 0);
const maxGap = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  Array.from(a).reduce((m, x, i) => Math.max(m, Math.abs(x - b[i]!)), 0);

/** What `flow-accuracy` allows: twice the last correction, plus rounding, m³/s. */
const flowBound = (s: PipeNetworkState) => 2 * largest(s.flowChange) + 8 * U * s.flowRounding;

/** The balance at each junction, from the results and the network alone, m³/s. */
function imbalances(net: Network, s: PipeNetworkState, m = 1): number[] {
  const { from, to } = indexNetwork(net);
  const out = net.junctions.map((j) => -m * j.demand);
  s.flows.forEach((q, k) => {
    if (from[k]! < s.nj) out[from[k]!]! -= q;
    if (to[k]! < s.nj) out[to[k]!]! += q;
  });
  return out;
}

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
  ) as { cases: { inputs: PipeNetworkInputs; network: Network }[] }
).cases;

describe('Pipe Network: errors in the flows', () => {
  it.for([1e-6, 1e-8, 1e-10])(
    'tol = %s: every flow is within twice maxFlowChange of the solution at 1e-12, plus rounding @claim:pipe-network/flow-accuracy',
    (tol, ctx) => {
      const rng = createRng(testSeed(7));
      let worst = 0;
      let absolute = 0;
      const check = (net: Network, inputs: Inputs) => {
        const s = solve(net, inputs, tol);
        const gap = maxGap(s.flows, solve(net, inputs, 1e-12).flows);
        absolute = Math.max(absolute, gap);
        worst = Math.max(worst, gap / flowBound(s));
      };
      for (let i = 0; i < 200; i++) {
        const inputs = { demandMultiplier: 3 * rng.next(), headShift: -10 + 20 * rng.next() };
        check(randomNetwork(rng), inputs);
        check(regimeNetwork(rng, 'darcy-weisbach'), { demandMultiplier: inputs.demandMultiplier });
      }
      for (const c of illConditioned) check(c.network, c.inputs);
      claim(ctx, {
        measured: worst,
        tolerance: 1,
        note: `largest error over its bound, 406 networks; the largest error is ${absolute.toExponential(1)} m³/s`,
      });
    },
  );

  it('Newton’s corrections shrink by 1 − 1/n an iteration in a pipe whose flow vanishes @claim:pipe-network/newton-rate', (ctx) => {
    // The rate behind the factor 2 above and in `epanet`: an error e after a correction d is
    // ρ/(1 − ρ) d, which is 0.85 d for n = 1.852 and d for n = 2.
    // The pipe C joins two reservoirs at one head, so nothing drives it and only the solver's
    // start (1 ft/s) has to die away.
    let worst = 0;
    const rates: string[] = [];
    for (const [headLoss, roughness, n] of [
      ['hazen-williams', 120, HAZEN_WILLIAMS_EXPONENT],
      ['chezy-manning', 0.012, 2],
    ] as const) {
      const net: Network = {
        headLoss,
        junctions: [{ id: 'J', elevation: 0, demand: 0.05 }],
        reservoirs: [
          { id: 'R1', head: 50 },
          { id: 'R2', head: 50 },
        ],
        pipes: [
          { id: 'C', from: 'R1', to: 'R2', length: 500, diameter: 0.2, roughness },
          { id: 'P', from: 'R1', to: 'J', length: 500, diameter: 0.2, roughness },
        ],
      };
      const rng = createRng(testSeed(8));
      // Lowering the tolerance in small steps shows the solve one iteration at a time.
      const at = (tol: number) => ({ tol, servicePressure: 0 });
      const s = pipeNetwork.init(at(1e30), rng, net);
      let last = s.flows[0]!;
      const ratios: number[] = [];
      for (let e = 2; e > -12; e -= 0.1) {
        pipeNetwork.step(s, at(Math.pow(10, e)), 3600, rng);
        if (s.iterations === 0) continue;
        expect(s.iterations).toBe(1);
        ratios.push(s.flows[0]! / last);
        last = s.flows[0]!;
      }
      expect(ratios.length).toBeGreaterThanOrEqual(10);
      rates.push(ratios.at(-1)!.toFixed(4));
      for (const r of ratios) worst = Math.max(worst, Math.abs(r - (1 - 1 / n)));
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1e-12,
      note: `|ratio − (1 − 1/n)|; the last ratios are ${rates.join(' and ')}`,
    });
  });

  it('every junction balances on its own scale, with an absolute floor @claim:pipe-network/junction-balance', (ctx) => {
    const rng = createRng(testSeed(9));
    let worst = 0;
    let absolute = 0;
    const check = (net: Network, inputs: Inputs = {}) => {
      const s = solve(net, inputs);
      const own = imbalances(net, s, inputs.demandMultiplier);
      const through = junctionThroughflow(s);
      const reported = pipeNetwork.results!(s).imbalances!;
      own.forEach((r, i) => {
        absolute = Math.max(absolute, Math.abs(r));
        const allowed = JUNCTION_IMBALANCE.absolute + JUNCTION_IMBALANCE.relative * through[i]!;
        worst = Math.max(worst, Math.abs(r) / allowed);
        // The engine's own figure is the same sum, in another order.
        expect(Math.abs(r - reported[i]!)).toBeLessThanOrEqual(16 * U * through[i]!);
      });
    };
    for (const e of EXAMPLES) check(e.model);
    for (const n of ['net1', 'net2', 'net3']) check(benchmark(n));
    for (const c of illConditioned) check(c.network, c.inputs);
    for (let i = 0; i < 200; i++) {
      check(randomNetwork(rng), { demandMultiplier: 3 * rng.next() });
      check(regimeNetwork(rng, 'darcy-weisbach'));
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      note: `largest imbalance over 1e-9 m³/s + 1e-6 of the junction’s through-flow; ${absolute.toExponential(1)} m³/s at most`,
    });
  });
});

describe('Pipe Network: almost no flow', () => {
  const pipe: Pipe = { id: 'P', from: 'R', to: 'J', length: 500, diameter: 0.2, roughness: 0 };
  const laws = [
    ['hazen-williams', 120, HAZEN_WILLIAMS_EXPONENT, hazenWilliamsResistance(500, 0.2, 120)],
    ['chezy-manning', 0.012, 2, chezyManningResistance(500, 0.2, 0.012)],
  ] as const;

  it('each side of the threshold where the straight line replaces the law, the head loss is the formula’s, in both directions @claim:pipe-network/near-zero-flow', (ctx) => {
    let worst = 0;
    for (const [headLoss, roughness, n, r] of laws) {
      // The flow at which the law's gradient n r Q^(n−1) equals RQTOL.
      const q0 = Math.pow(RQTOL / (n * r), 1 / (n - 1));
      for (const x of [1e-6, 0.1, 0.9, 0.999999, 1.000001, 1.1, 10, 1e3, 1e6])
        for (const sign of [1, -1]) {
          const q = sign * x * q0;
          const s = solve({
            headLoss,
            junctions: [{ id: 'J', elevation: 0, demand: q }],
            reservoirs: [{ id: 'R', head: 80 }],
            pipes: [{ ...pipe, roughness }],
          });
          const h = x < 1 ? RQTOL * q : sign * r * Math.pow(Math.abs(q), n);
          expect(Math.abs(s.flows[0]! / q - 1)).toBeLessThan(1e-12);
          worst = Math.max(worst, Math.abs(-s.relHeads[0]! / h - 1));
        }
    }
    claim(ctx, {
      measured: worst,
      tolerance: 2 * DEFAULT_TOL,
      note: 'relative error in head loss',
    });
  });

  it('demand swept down through the threshold to nothing and back up: converged, balanced, and the same on the way up', () => {
    // At the threshold the straight line meets the law with a jump in head loss, so two pipes in a
    // loop can share a flow of that size in more than one way. The two passes may differ by it.
    const threshold = (net: Network) =>
      net.headLoss === 'darcy-weisbach'
        ? 0
        : Math.max(
            ...net.pipes.map((p) => {
              const hw = net.headLoss === 'hazen-williams';
              const n = hw ? HAZEN_WILLIAMS_EXPONENT : 2;
              const r = (hw ? hazenWilliamsResistance : chezyManningResistance)(
                p.length,
                p.diameter,
                p.roughness,
              );
              return Math.pow(RQTOL / (n * r), 1 / (n - 1));
            }),
          );
    const base = example('loop');
    for (const net of [base, underLaw(base, 'darcy-weisbach'), underLaw(base, 'chezy-manning')]) {
      const rng = createRng(testSeed(10));
      const p = { tol: DEFAULT_TOL, servicePressure: 0 };
      const s = pipeNetwork.init(p, rng, net);
      const powers = Array.from({ length: 29 }, (_, i) => -i / 2); // 1 to 10⁻¹⁴ of the demand
      const down = new Map<number, Float64Array>();
      for (const [pass, list] of [powers, [...powers].reverse()].entries())
        for (const e of list) {
          const m = Math.pow(10, e);
          pipeNetwork.applyInputs!(s, { demandMultiplier: m, headShift: 0 }, p);
          pipeNetwork.step(s, p, 3600, rng);
          const at = `${net.headLoss}, demand × 1e${e}, pass ${pass}`;
          expect(s.status, at).toBe(1);
          expect(s.iterations, at).toBeLessThanOrEqual(30);
          for (const r of imbalances(net, s, m)) expect(Math.abs(r), at).toBeLessThan(1e-15);
          if (pass === 0) down.set(e, s.flows.slice());
          else
            expect(maxGap(s.flows, down.get(e)!), at).toBeLessThanOrEqual(
              2 * flowBound(s) + threshold(net),
            );
        }
    }
  });

  it.for([
    ['hazen-williams', example('two-reservoirs')],
    ['darcy-weisbach', underLaw(example('two-reservoirs'), 'darcy-weisbach')],
    ['chezy-manning', underLaw(example('two-reservoirs'), 'chezy-manning')],
  ] as [string, Network][])(
    '%s: a flow passes through zero and reverses, right on both sides in m³/s @claim:pipe-network/flow-reversal',
    ([, net], ctx) => {
      // The shift at which pipe P1 stops: the first reservoir then stands at the junction's head,
      // which the second reservoir sets alone.
      const j = net.junctions[0]!;
      const p2 = net.pipes[1]!;
      const still =
        net.reservoirs[1]!.head - headLossOf(net, p2, j.demand) - net.reservoirs[0]!.head;
      let worst = 0;
      let absolute = 0;
      let before = -Infinity;
      for (const d of [-1, -1e-2, -1e-4, -1e-6, -1e-8, 1e-8, 1e-6, 1e-4, 1e-2, 1]) {
        const inputs = { headShift: still + d };
        const s = solve(net, inputs);
        const exact = oneJunction(net, inputs);
        const q = s.flows[0]!;
        expect(Math.sign(q), `${d} m from still`).toBe(Math.sign(d));
        expect(q).toBeGreaterThan(before);
        before = q;
        // Bisection finds J's head to 2 ulp of 40 m; the pipe turns that into flow.
        const reference = 4 * U * 40 * largest(s.p);
        const gap = maxGap(s.flows, exact.flows);
        absolute = Math.max(absolute, gap);
        worst = Math.max(worst, gap / (flowBound(s) + reference));
      }
      claim(ctx, {
        measured: worst,
        tolerance: 1,
        note: `largest flow error over its bound; ${absolute.toExponential(1)} m³/s at most`,
      });
    },
  );

  it('turning every pipe round changes the sign of its flow and nothing else', () => {
    const rng = createRng(testSeed(11));
    for (let i = 0; i < 50; i++) {
      const net = i % 2 ? randomNetwork(rng) : regimeNetwork(rng, 'darcy-weisbach');
      const turned = {
        ...net,
        pipes: net.pipes.map((p) => ({ ...p, from: p.to, to: p.from })),
      };
      const [a, b] = [solve(net, {}, 1e-12), solve(turned, {}, 1e-12)];
      expect(
        maxGap(
          a.flows,
          b.flows.map((q) => -q),
        ),
      ).toBeLessThanOrEqual(flowBound(a) + flowBound(b));
      // Along any path the heads differ by the two residuals of each pipe and by what the
      // difference in its flow costs, which a steep pipe makes large.
      const heads = net.pipes.reduce(
        (sum, p, k) =>
          sum +
          (2e-12 + 8 * U) * a.headRange +
          Math.abs(headLossOf(net, p, a.flows[k]!) - headLossOf(net, p, -b.flows[k]!)),
        0,
      );
      expect(maxGap(a.relHeads, b.relHeads)).toBeLessThanOrEqual(heads);
    }
  });
});

describe('Pipe Network: conditioning and contrast', () => {
  it('the worst-conditioned networks found still converge, to 100 tol of the head range @claim:pipe-network/ill-conditioned', (ctx) => {
    let worst = 0;
    let metres = 0;
    for (const { network, inputs } of illConditioned) {
      const s = solve(network, inputs);
      const tight = solve(network, inputs, 1e-12);
      expect(Math.max(s.iterations, tight.iterations)).toBeLessThanOrEqual(30);
      const gap = maxGap(s.relHeads, tight.relHeads);
      metres = Math.max(metres, gap);
      worst = Math.max(worst, gap / (DEFAULT_TOL * s.headRange));
    }
    // These networks were kept because they pass the 10 tol that `convergence` finds typical.
    expect(worst).toBeGreaterThan(10);
    claim(ctx, {
      measured: worst,
      tolerance: 100,
      note: `head error over tol × head range, six networks; ${metres.toExponential(1)} m at most`,
    });
  });

  it('in a tree, whatever the contrast, a head is the sum of its pipes’ losses, to tol a pipe and the reported imbalances @claim:pipe-network/contrast', (ctx) => {
    // A tree's flows follow from the demands alone, so its heads are known exactly. Each pipe adds
    // at most tol of the range, and the head its flow error costs; that error is the sum of the
    // junction imbalances beyond the pipe, which the results report. So this is a true bound. The
    // second part matters where heads span kilometres and a pipe is nearly still: its 1/h′ of
    // 10⁶ m²/s turns rounding in the heads into 10⁻⁷ to 10⁻⁵ m³/s.
    const rng = createRng(testSeed(12));
    let worst = 0;
    let contrast = 0;
    let imbalance = 0;
    for (let i = 0; i < 300; i++) {
      const headLoss = (['hazen-williams', 'darcy-weisbach', 'chezy-manning'] as const)[i % 3]!;
      const nj = 2 + Math.floor(rng.next() * 14);
      const parent = Array.from({ length: nj }, (_, k) => Math.floor(rng.next() * (k + 1)) - 1);
      // Demands over six decades, sizes over the whole envelope: resistances over ten decades.
      const net: Network = {
        headLoss,
        junctions: parent.map((_, k) => ({
          id: `J${k}`,
          elevation: 0,
          demand: Math.pow(10, -7 + 6 * rng.next()),
        })),
        reservoirs: [{ id: 'R', head: 100 }],
        pipes: parent.map((a, k) => ({
          id: `P${k}`,
          from: a < 0 ? 'R' : `J${a}`,
          to: `J${k}`,
          length: Math.pow(15000, rng.next()),
          diameter: 0.1 * Math.pow(10, rng.next()),
          roughness: { 'hazen-williams': 120, 'darcy-weisbach': 1e-4, 'chezy-manning': 0.012 }[
            headLoss
          ],
        })),
      };
      const flow = net.junctions.map((j) => j.demand);
      for (let k = nj - 1; k >= 0; k--) if (parent[k]! >= 0) flow[parent[k]!]! += flow[k]!;
      const s = solve(net);
      const off = Array.from(pipeNetwork.results!(s).imbalances!, Math.abs);
      for (let k = nj - 1; k >= 0; k--) if (parent[k]! >= 0) off[parent[k]!]! += off[k]!;
      const rel: number[] = [];
      const allowed: number[] = [];
      parent.forEach((a, k) => {
        rel[k] = (a < 0 ? 0 : rel[a]!) - headLossOf(net, net.pipes[k]!, flow[k]!);
        const h = (q: number) => headLossOf(net, net.pipes[k]!, q);
        const q = flow[k]!;
        const swing = Math.max(h(q + off[k]!) - h(q), h(q) - h(q - off[k]!));
        allowed[k] = (a < 0 ? 0 : allowed[a]!) + (DEFAULT_TOL + 8 * U) * s.headRange + swing;
        worst = Math.max(worst, Math.abs(s.relHeads[k]! - rel[k]!) / allowed[k]!);
        imbalance = Math.max(imbalance, off[k]!);
      });
      const losses = net.pipes.map((p, k) => headLossOf(net, p, flow[k]!));
      contrast = Math.max(contrast, Math.max(...losses) / Math.min(...losses));
    }
    expect(contrast).toBeGreaterThan(1e10);
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      note: `largest head error over its bound, 300 trees; head losses differ by up to ${contrast.toExponential(0)} within one tree, and imbalances reach ${imbalance.toExponential(1)} m³/s`,
    });
  });

  it('a flat looped district behind a steep main keeps its flows, though the stopping rule is on the main’s scale', () => {
    // 5 km of 0.1 m main lose about 1 km of head; the district beyond loses centimetres.
    const base = example('loop');
    for (const law of ['hazen-williams', 'darcy-weisbach', 'chezy-manning'] as const) {
      const net0 = law === 'hazen-williams' ? base : underLaw(base, law);
      const net: Network = {
        ...net0,
        junctions: net0.junctions.map((j) => ({ ...j, demand: 0.3 * j.demand })),
        pipes: net0.pipes.map((p) =>
          p.id === 'P0' ? { ...p, length: 5000, diameter: 0.1 } : { ...p, diameter: 0.4 },
        ),
      };
      const s = solve(net);
      const tight = solve(net, {}, 1e-12);
      const district = Math.max(...s.heads) - Math.min(...s.heads);
      expect(s.headRange / district, law).toBeGreaterThan(1e3);
      expect(maxGap(s.relHeads, tight.relHeads), law).toBeLessThan(10 * DEFAULT_TOL * s.headRange);
      expect(maxGap(s.flows, tight.flows), law).toBeLessThan(1e-7);
    }
  });
});
