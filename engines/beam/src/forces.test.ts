import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import { type BeamParams, type BeamState, SUPPORTS, beam as engine } from './beam.js';

/**
 * The static bending moments, shear forces and support reactions, and their extremes
 * (docs/exploration-beam-roadmap.md, 1a). The closed forms below come from statics and, for fixed
 * ends, the textbook end couples; they share nothing with the engine's finite elements.
 */

/** Unit roundoff. */
const U = 2 ** -53;

const SUPPORT_CASES = [
  ['a cantilever', SUPPORTS.cantilever],
  ['simple supports', SUPPORTS.simplySupported],
  ['fixed ends', SUPPORTS.fixed],
] as const;

const params = (over: Partial<BeamParams>) =>
  ({ ...defaultParams(engine.params), ...over }) as BeamParams;
const start = (p: BeamParams): BeamState => engine.init(p, createRng(testSeed(1)));
const forces = (p: BeamParams) => engine.results!(start(p));

/**
 * What only rounding can spoil. The solve leaves each of its equations open by about
 * U × |K̂| × |u|: K̂'s norm is 48, and the largest unknown, a cantilever's tip, is P n³/3 in the
 * units where the loads are in newtons. So 16 n³ U of the loads an equation, and n equations add
 * up to a shear or a moment: 16 n⁴ U if every one went the same way. They do not; 4 n⁴ U, the
 * tolerance of the static deflections, is allowed.
 */
const tolerance = (n: number) => 4 * n ** 4 * U;

interface Exact {
  /** Reactions: forces against the loads, couples against a positive slope. */
  readonly R: readonly [number, number];
  readonly C: readonly [number, number];
  /** At x, on the side given: the moment, and the shear. */
  M(x: number): number;
  V(x: number, side: 'left' | 'right'): number;
}

/** P at a and q on a beam of length L: the support forces first, then equilibrium of the left part. */
function exact(supports: number, L: number, P: number, a: number, q: number): Exact {
  const b = L - a;
  let R: [number, number];
  let C: [number, number];
  if (supports === SUPPORTS.cantilever) {
    R = [P + q * L, 0];
    C = [P * a + (q * L * L) / 2, 0];
  } else if (supports === SUPPORTS.simplySupported) {
    R = [(P * b) / L + (q * L) / 2, (P * a) / L + (q * L) / 2];
    C = [0, 0];
  } else {
    R = [
      (P * b * b * (3 * a + b)) / L ** 3 + (q * L) / 2,
      (P * a * a * (a + 3 * b)) / L ** 3 + (q * L) / 2,
    ];
    C = [(P * a * b * b) / L ** 2 + (q * L * L) / 12, -(P * a * a * b) / L ** 2 - (q * L * L) / 12];
  }
  return {
    R,
    C,
    M: (x) => -C[0] + R[0] * x - (q * x * x) / 2 - P * Math.max(0, x - a),
    V: (x, side) => R[0] - q * x - (x > a || (x === a && side === 'right') ? P : 0),
  };
}

/** The loads' scale: what an error in a force, and in a moment over L, is measured against. */
const scale = (p: BeamParams) => Math.abs(p.pointLoad) + Math.abs(p.uniformLoad) * p.L;

const LOADS = [
  [40, 0],
  [0, 30],
  [40, 30],
  [40, -25],
] as const;

/** At nodes, between them, near a support and at both ends of the beam. */
const PLACES = [0, 0.07, 0.3, 0.5, 0.75, 0.99, 1] as const;

function* cases(supports: number, elements: number): Generator<BeamParams> {
  for (const [pointLoad, uniformLoad] of LOADS)
    for (const loadPosition of PLACES)
      yield params({ supports, elements, L: 2.5, loadPosition, pointLoad, uniformLoad });
}

describe('Beam: static moments, shears and reactions', () => {
  it.for(SUPPORT_CASES)(
    'gives the exact moment and shear at both ends of every element and beside the point load, %s @claim:beam/static-moment-shear',
    ([, supports], ctx) => {
      for (const n of [8, 13, 16, 20, 32]) {
        let worst = 0;
        for (const p of cases(supports, n)) {
          const r = forces(p);
          const a = p.loadPosition * p.L;
          const e = exact(supports, p.L, p.pointLoad, a, p.uniformLoad);
          const check = (M: number, V: number, x: number, side: 'left' | 'right') => {
            worst = Math.max(worst, Math.abs(M - e.M(x)) / p.L / scale(p));
            worst = Math.max(worst, Math.abs(V - e.V(x, side)) / scale(p));
          };
          for (let i = 0; i < n; i++) {
            // An element's left end is on the right of its node, and its right end on the left.
            // Where the load is at the node, use its own position, so rounding picks no side.
            const at = (node: number) =>
              Math.abs(node - p.loadPosition * n) < 1e-9 ? a : (node * p.L) / n;
            check(r.staticMoments![2 * i]!, r.staticShears![2 * i]!, at(i), 'right');
            check(r.staticMoments![2 * i + 1]!, r.staticShears![2 * i + 1]!, at(i + 1), 'left');
          }
          check(r.staticMomentsAtLoad![0]!, r.staticShearsAtLoad![0]!, a, 'left');
          check(r.staticMomentsAtLoad![1]!, r.staticShearsAtLoad![1]!, a, 'right');
        }
        claim(ctx, {
          measured: worst,
          tolerance: tolerance(n),
          note: `largest error over the loads (moments: over the loads × L), ${n} elements`,
        });
      }
    },
  );

  it.for(SUPPORT_CASES)(
    'gives the exact force and couple of each support, %s @claim:beam/static-reactions',
    ([, supports], ctx) => {
      for (const n of [8, 16, 32]) {
        let worst = 0;
        for (const p of cases(supports, n)) {
          const r = forces(p);
          const e = exact(supports, p.L, p.pointLoad, p.loadPosition * p.L, p.uniformLoad);
          for (const k of [0, 1] as const)
            worst = Math.max(
              worst,
              Math.abs(r.staticReactions![k]! - e.R[k]) / scale(p),
              Math.abs(r.staticReactionCouples![k]! - e.C[k]) / p.L / scale(p),
            );
          if (supports === SUPPORTS.cantilever)
            expect([r.staticReactions![1], r.staticReactionCouples![1]]).toEqual([0, 0]);
          if (supports === SUPPORTS.simplySupported)
            expect([...r.staticReactionCouples!]).toEqual([0, 0]);
        }
        claim(ctx, {
          measured: worst,
          tolerance: tolerance(n),
          note: `largest error over the loads (couples: over the loads × L), ${n} elements`,
        });
      }
    },
  );

  it('the reactions balance the loads, the shear falls by the point load and the moment does not jump, over random beams @claim:beam/static-equilibrium', (ctx) => {
    // None of this is used to work the forces out: each element's come from its own stiffness.
    const rng = createRng(testSeed(3));
    const spread = (lo: number, hi: number) => lo * Math.exp(rng.next() * Math.log(hi / lo));
    let worst = 0;
    for (let run = 0; run < 1000; run++) {
      const n = 8 + rng.int(25);
      const p = params({
        EI: spread(0.1, 1e8),
        L: spread(0.1, 50),
        supports: rng.int(3),
        elements: n,
        // At a node in half the runs, both ends among them.
        loadPosition: rng.next() < 0.5 ? rng.int(n + 1) / n : rng.next(),
        pointLoad: rng.uniform(-1000, 1000),
        uniformLoad: rng.uniform(-1000, 1000),
      });
      const r = forces(p);
      const { L, pointLoad: P, uniformLoad: q } = p;
      const [R, C] = [r.staticReactions!, r.staticReactionCouples!];
      const [M, V] = [r.staticMoments!, r.staticShears!];
      const a = p.loadPosition * L;
      const errors = [
        R[0]! + R[1]! - P - q * L,
        (C[0]! + C[1]! + R[1]! * L - P * a - (q * L * L) / 2) / L,
        r.staticShearsAtLoad![0]! - r.staticShearsAtLoad![1]! - P,
        (r.staticMomentsAtLoad![0]! - r.staticMomentsAtLoad![1]!) / L,
      ];
      // At every node between elements too: the moment goes through, and the shear falls by the
      // point load if it is there.
      for (let i = 1; i < n; i++) {
        const here = Math.abs(p.loadPosition * n - i) < 1e-9 ? P : 0;
        errors.push((M[2 * i - 1]! - M[2 * i]!) / L, V[2 * i - 1]! - V[2 * i]! - here);
      }
      for (const error of errors)
        worst = Math.max(worst, Math.abs(error) / scale(p) / tolerance(n));
    }
    claim(ctx, {
      measured: worst,
      tolerance: 1,
      note: 'largest imbalance over the loads, as a share of 4n⁴ × 2⁻⁵³, 1,000 beams of 8 to 32 elements',
    });
  });

  it.for(SUPPORT_CASES)(
    'finds the largest and smallest moment and shear anywhere along the beam, and where, %s @claim:beam/static-extremes',
    ([, supports], ctx) => {
      // The exact force at the place reported is the value reported, to rounding. And no point of a
      // fine grid, which holds both sides of the load, has an exact force beyond it: there, places
      // that tie to within 10⁻⁹ of the largest in size count as one, so that is allowed on top.
      const grid = 4000;
      for (const n of [8, 13, 32]) {
        let worst = 0;
        let past = 0;
        for (const p of cases(supports, n)) {
          const r = forces(p);
          const a = p.loadPosition * p.L;
          const e = exact(supports, p.L, p.pointLoad, a, p.uniformLoad);
          const xs = Array.from({ length: grid + 1 }, (_, i) => (p.L * i) / grid);
          const Ms = xs.map((x) => e.M(x)).concat(e.M(a));
          // The shear inside the beam: not outside a load that sits at one of its ends.
          const Vs = xs.flatMap((x) => [
            ...(x > 0 ? [e.V(x, 'left')] : []),
            ...(x < p.L ? [e.V(x, 'right')] : []),
          ]);
          if (a > 0 && a < p.L) Vs.push(e.V(a, 'left'), e.V(a, 'right'));
          for (const [k, sign] of [
            [0, -1],
            [1, 1],
          ] as const) {
            const [M, x] = [r.staticMomentExtremes![k]!, r.staticMomentExtremePositions![k]!];
            const [V, y] = [r.staticShearExtremes![k]!, r.staticShearExtremePositions![k]!];
            const beyond = (all: number[], found: number) =>
              all.reduce((past, v) => Math.max(past, sign * (v - found)), 0);
            // A place on the load can be read on either side of it.
            const near = Math.abs(y - a) < 1e-9 ? a : y;
            const off = Math.min(Math.abs(V - e.V(near, 'left')), Math.abs(V - e.V(near, 'right')));
            expect(x >= 0 && x <= p.L && y >= 0 && y <= p.L).toBe(true);
            worst = Math.max(worst, Math.abs(M - e.M(x)) / p.L / scale(p), off / scale(p));
            past = Math.max(past, beyond(Ms, M) / p.L / scale(p), beyond(Vs, V) / scale(p));
          }
        }
        expect(past).toBeLessThan(tolerance(n) + 1e-9);
        claim(ctx, {
          measured: worst,
          tolerance: tolerance(n),
          note: `largest error of an extreme at its place, over the loads (moments: over the loads × L), ${n} elements`,
        });
      }
    },
  );

  // The roadmap's table: PL, PL/4 and qL²/12, for the strips of the three presets.
  it.each([
    ['a cantilever, 20 N at its tip', { pointLoad: 20 }, [-20, 0], [0, 1]],
    [
      'simple supports, 100 N at midspan',
      { supports: SUPPORTS.simplySupported, loadPosition: 0.5, pointLoad: 100 },
      [0, 25],
      [0, 0.5],
    ],
    [
      'fixed ends, 500 N/m',
      { supports: SUPPORTS.fixed, uniformLoad: 500 },
      [-500 / 12, 500 / 24],
      [0, 0.5],
    ],
  ])('the largest moments of %s', (_, over, moments, places) => {
    const r = forces(params(over));
    for (const k of [0, 1]) {
      expect(r.staticMomentExtremes![k]).toBeCloseTo(moments[k]!, 9);
      expect(r.staticMomentExtremePositions![k]).toBeCloseTo(places[k]!, 9);
    }
  });

  it('a peak between nodes, where the shear crosses zero', () => {
    // Simple supports under 30 N/m with 13 elements: midspan is the middle of the seventh.
    const r = forces(params({ supports: SUPPORTS.simplySupported, elements: 13, uniformLoad: 30 }));
    expect(r.staticMomentExtremes![1]).toBeCloseTo(30 / 8, 10);
    expect(r.staticMomentExtremePositions![1]).toBeCloseTo(0.5, 9);
    expect(Math.max(...r.staticMoments!)).toBeLessThan(30 / 8 - 0.01);
  });

  it('a load whose place is a node but for rounding jumps between the two elements', () => {
    expect(0.28 * 25).toBeGreaterThan(7);
    const p = params({ supports: SUPPORTS.simplySupported, elements: 25, loadPosition: 0.28 });
    const V = forces({ ...p, pointLoad: 100 }).staticShears!;
    expect([V[13], V[14]].map((v) => Math.round(v! * 1e6) / 1e6)).toEqual([72, -28]);
  });

  it('follows the loads and the load’s place as they change, and nothing else', () => {
    const p = params({ supports: SUPPORTS.fixed, loadPosition: 0.3, pointLoad: 50 });
    const s = start(p);
    const copy = (state: BeamState) =>
      Object.entries(engine.results!(state))
        .filter(([key]) => /^static/.test(key))
        .map(([key, a]) => [key, [...a]]);
    const next = { ...p, loadPosition: 0.8, pointLoad: -20, uniformLoad: 60 };
    expect(engine.reconfigure!(s, p, next, createRng(testSeed(1)))).toBe(true);
    expect(copy(s)).toEqual(copy(start(next)));
    const before = copy(s);
    for (let i = 0; i < 100; i++) engine.step(s, next, engine.timestep(next), createRng(1));
    expect(copy(s)).toEqual(before);
    engine.applyInputs!(s, { pointLoad: 50, uniformLoad: 0 }, next);
    expect(copy(s)).toEqual(copy(start({ ...next, pointLoad: 50, uniformLoad: 0 })));
  });

  it('does not depend on the beam’s stiffness or mass, to the last bit', () => {
    const p = params({ supports: SUPPORTS.fixed, loadPosition: 0.3, pointLoad: 50 });
    const [a, b] = [forces(p), forces({ ...p, EI: 3e4, rhoA: 70 })];
    for (const key of Object.keys(a).filter((k) => /Moment|Shear|Reaction/.test(k)))
      expect([...a[key]!], key).toEqual([...b[key]!]);
  });

  it('a straight, unloaded beam carries nothing', () => {
    const r = forces(params({}));
    for (const key of Object.keys(r).filter((k) => /Moment|Shear|Reaction/.test(k)))
      expect(
        [...r[key]!].every((v) => v === 0),
        key,
      ).toBe(true);
  });
});
