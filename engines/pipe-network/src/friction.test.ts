/**
 * Darcy–Weisbach and Chezy–Manning through their whole verified range (issue 86, point 12).
 *
 * The laws are written here again, from the textbook forms, and nothing is imported from
 * `@simengr/equations` but the viscosity EPANET takes when a network gives none. Laminar flow is
 * Hagen–Poiseuille, turbulent flow Colebrook–White (solved here) and Swamee–Jain. Between Re 2000
 * and 4000 there is no accepted law: flow there is intermittent. The engine follows EPANET's
 * cubic (Dunlop), which has exactly one definition that owes nothing to EPANET's coefficients:
 * the cubic in Re that meets 64/Re and Swamee–Jain in value and slope.
 */

import { createRng } from '@simengr/kernel';
import { EPANET_VISCOSITY } from '@simengr/equations/models/head-loss';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { flowAt, manningStar, regimeNetwork, reynoldsStar } from './friction-cases.js';
import { type Network, type Pipe, indexNetwork } from './pipe-network.js';
import { DEFAULT_TOL, relHead, solve } from './test-support.js';

/** Standard gravity, m/s², and EPANET's: 32.2 ft/s². */
const G = 9.80665;
const G_EPANET = 32.2 * 0.3048;
/** EPANET's flows reach cubic feet through 0.028317 m³, its lengths through 0.3048 m. */
const FLOW_EPANET = 0.3048 ** 3 / 0.028317;

const areaOf = (d: number) => (Math.PI * d * d) / 4;
const relErr = (a: number, b: number) => Math.abs(a / b - 1);

/** Swamee–Jain and its slope in Re. */
function swameeJain(re: number, rel: number): [number, number] {
  const x = rel / 3.7 + 5.74 / re ** 0.9;
  const l = Math.log10(x);
  const slope = (-0.5 / l ** 3) * ((-0.9 * 5.74) / re ** 1.9 / (x * Math.LN10));
  return [0.25 / (l * l), slope];
}

/** The cubic Hermite interpolant from 64/Re at 2000 to Swamee–Jain at 4000. */
function transition(re: number, rel: number): number {
  const w = 2000;
  const t = (re - 2000) / w;
  const [f1, s1] = swameeJain(4000, rel);
  const [f0, s0] = [64 / 2000, -64 / 2000 ** 2];
  return (
    (1 + 2 * t) * (1 - t) ** 2 * f0 +
    t * (1 - t) ** 2 * w * s0 +
    t * t * (3 - 2 * t) * f1 +
    t * t * (t - 1) * w * s1
  );
}

const frictionOf = (re: number, rel: number) =>
  re <= 2000 ? 64 / re : re >= 4000 ? swameeJain(re, rel)[0] : transition(re, rel);

/** Colebrook–White, by bisection on 1/√f. */
function colebrook(re: number, rel: number): number {
  let lo = 1;
  let hi = 100;
  for (let i = 0; i < 200; i++) {
    const x = 0.5 * (lo + hi);
    if (x + 2 * Math.log10(rel / 3.7 + (2.51 * x) / re) > 0) hi = x;
    else lo = x;
  }
  return 1 / (lo * lo);
}

interface Constants {
  readonly g: number;
  /** What a flow in m³/s is multiplied by before the law sees it. */
  readonly flow: number;
}
const EPANET: Constants = { g: G_EPANET, flow: FLOW_EPANET };
const SI: Constants = { g: G, flow: 1 };

const reynoldsOf = (pipe: Pipe, q: number, nu: number, c: Constants) =>
  (((Math.abs(q) * c.flow) / areaOf(pipe.diameter)) * pipe.diameter) / nu;

/** f (L/D) v²/(2g), m, with a minor loss K v²/(2g). */
function darcy(pipe: Pipe, q: number, f: number, c: Constants): number {
  const v = (Math.abs(q) * c.flow) / areaOf(pipe.diameter);
  return (f * pipe.length * v * v) / (pipe.diameter * 2 * c.g);
}

/** Head loss under Darcy–Weisbach or Chezy–Manning with EPANET's constants, m, signed with q. */
function independentLoss(net: Network, pipe: Pipe, q: number): number {
  if (q === 0) return 0;
  const v = (Math.abs(q) * EPANET.flow) / areaOf(pipe.diameter);
  const nu = net.viscosity ?? EPANET_VISCOSITY;
  let h: number;
  if (net.headLoss === 'darcy-weisbach') {
    const re = reynoldsOf(pipe, q, nu, EPANET);
    h = darcy(pipe, q, frictionOf(re, pipe.roughness / pipe.diameter), EPANET);
  } else {
    // v = (1.49/n) R^(2/3) S^(1/2) in feet, with EPANET's exponent 1.333 for 4/3.
    const r = pipe.diameter / 0.3048 / 4;
    h = pipe.length * ((pipe.roughness * (v / 0.3048)) / 1.49) ** 2 * r ** -1.333;
  }
  // EPANET's 0.02517 K/D⁴ in feet is 8/(π² g) rounded.
  const d = pipe.diameter / 0.3048;
  const minor = ((0.02517 * (pipe.minorLoss ?? 0)) / d ** 4) * (Math.abs(q) / 0.028317) ** 2;
  return Math.sign(q) * (h + minor * 0.3048);
}

describe('Pipe Network: Darcy–Weisbach and Chezy–Manning', () => {
  const stars: [string, Network][] = [
    ['ν at 20 °C', reynoldsStar()],
    ['ν = 3 × 10⁻⁷ m²/s, hot water', reynoldsStar(3e-7)],
    ['ν = 1.8 × 10⁻⁶ m²/s, cold water', reynoldsStar(1.8e-6)],
  ];

  it.for(stars)(
    '%s: from Re 100 to 10⁷, every head is the loss of the law written independently @claim:pipe-network/darcy-weisbach',
    ([, net], ctx) => {
      const s = solve(net, {}, 1e-12);
      let worst = 0;
      const regimes = [0, 0, 0];
      net.pipes.forEach((pipe, k) => {
        const q = net.junctions[k]!.demand;
        const re = reynoldsOf(pipe, q, net.viscosity ?? EPANET_VISCOSITY, EPANET);
        regimes[re <= 2000 ? 0 : re < 4000 ? 1 : 2]!++;
        worst = Math.max(worst, relErr(-s.heads[k]!, independentLoss(net, pipe, q)));
      });
      expect(Math.min(...regimes)).toBeGreaterThanOrEqual(28);
      claim(ctx, {
        measured: worst,
        tolerance: 1e-9,
        note: `relative error in head loss; ${regimes.join(', ')} pipes laminar, transitional, turbulent`,
      });
    },
  );

  it('laminar flow is Hagen–Poiseuille’s, h = 128 ν L Q/(π g D⁴), with exact SI constants @claim:pipe-network/laminar', (ctx) => {
    let worst = 0;
    for (const [, net] of stars) {
      const s = solve(net, {}, 1e-12);
      const nu = net.viscosity ?? EPANET_VISCOSITY;
      net.pipes.forEach((pipe, k) => {
        const q = net.junctions[k]!.demand;
        if (reynoldsOf(pipe, q, nu, SI) > 2000) return;
        const exact = (128 * nu * pipe.length * q) / (Math.PI * G * pipe.diameter ** 4);
        worst = Math.max(worst, relErr(-s.heads[k]!, exact));
      });
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1e-3,
      note: 'relative; EPANET’s g = 32.2 ft/s² is 0.081 % above standard gravity',
    });
  });

  it('turbulent flow is within 3.6 % of Colebrook–White, with exact SI constants @claim:pipe-network/turbulent', (ctx) => {
    let worst = 0;
    for (const [, net] of stars) {
      const s = solve(net, {}, 1e-12);
      const nu = net.viscosity ?? EPANET_VISCOSITY;
      net.pipes.forEach((pipe, k) => {
        const q = net.junctions[k]!.demand;
        const re = reynoldsOf(pipe, q, nu, SI);
        const rel = pipe.roughness / pipe.diameter;
        if (re < 4000 || rel > 0.01) return;
        worst = Math.max(worst, relErr(-s.heads[k]!, darcy(pipe, q, colebrook(re, rel), SI)));
      });
    }
    claim(ctx, {
      measured: worst,
      tolerance: 0.036,
      note: 'relative; Swamee–Jain’s own 3.5 % for ε/D ≤ 0.01, and 0.1 % for EPANET’s constants',
    });
  });

  it('head loss rises with flow without a jump through Re 2000 and 4000, so the solution is unique', () => {
    const pipe = { id: 'P', from: 'R', to: 'J', length: 100, diameter: 0.1, roughness: 0 };
    for (const rel of [1e-4, 1e-3, 1e-2, 5e-2]) {
      let last = 0;
      for (let re = 1500; re <= 5000; re += 5) {
        const net: Network = {
          headLoss: 'darcy-weisbach',
          junctions: [{ id: 'J', elevation: -900, demand: flowAt(re, 0.1) }],
          reservoirs: [{ id: 'R', head: 0 }],
          pipes: [{ ...pipe, roughness: rel * 0.1 }],
        };
        const h = -solve(net).heads[0]!;
        expect(h, `Re ${re}, ε/D ${rel}`).toBeGreaterThan(last);
        // Between neighbours 5 apart in Re, h ∝ Re^n moves by n × 5/Re; n is at most about 5.
        if (last > 0) expect(h / last - 1, `Re ${re}, ε/D ${rel}`).toBeLessThan(25 / re);
        last = h;
      }
    }
  });

  it('Chezy–Manning: every head is the loss of the law written independently, and within 0.75 % of v = R^(2/3) S^(1/2)/n in SI @claim:pipe-network/chezy-manning', (ctx) => {
    const net = manningStar();
    const s = solve(net, {}, 1e-12);
    let worst = 0;
    net.pipes.forEach((pipe, k) => {
      const q = net.junctions[k]!.demand;
      const si =
        pipe.length *
        ((pipe.roughness * q) / areaOf(pipe.diameter)) ** 2 *
        (pipe.diameter / 4) ** (-4 / 3);
      expect(relErr(-s.heads[k]!, si), pipe.id).toBeLessThan(0.0075);
      worst = Math.max(worst, relErr(-s.heads[k]!, independentLoss(net, pipe, q)));
    });
    claim(ctx, { measured: worst, tolerance: 1e-9, note: 'relative error in head loss' });
  });

  it.for(['darcy-weisbach', 'chezy-manning'] as const)(
    '%s: 300 random looped networks balance every pipe’s head by the law written independently @claim:pipe-network/friction-networks',
    (law, ctx) => {
      const rng = createRng(testSeed(6));
      let worst = 0;
      let iterations = 0;
      const regimes = [0, 0, 0];
      for (let i = 0; i < 300; i++) {
        const net = regimeNetwork(rng, law);
        const s = solve(net, { demandMultiplier: 3 * rng.next() });
        iterations = Math.max(iterations, s.iterations);
        const { from, to } = indexNetwork(net);
        net.pipes.forEach((pipe, k) => {
          const q = s.flows[k]!;
          const drop = relHead(s, from[k]!) - relHead(s, to[k]!);
          const loss = independentLoss(net, pipe, q);
          worst = Math.max(worst, Math.abs(drop - loss) / s.headRange);
          const re = reynoldsOf(pipe, q, EPANET_VISCOSITY, EPANET);
          regimes[re <= 2000 ? 0 : re < 4000 ? 1 : 2]!++;
        });
      }
      expect(iterations).toBeLessThanOrEqual(30);
      if (law === 'darcy-weisbach') expect(Math.min(...regimes)).toBeGreaterThan(100);
      claim(ctx, {
        measured: worst,
        tolerance: 1.01 * DEFAULT_TOL,
        note: `largest |H_from − H_to − h(Q)| over the head range; ${regimes.join(', ')} pipes laminar, transitional, turbulent`,
      });
    },
  );
});
