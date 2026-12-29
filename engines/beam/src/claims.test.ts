import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import {
  type BeamParams,
  type BeamState,
  MODES,
  SUPPORTS,
  beam as engine,
  firstFrequency,
} from './beam.js';

/**
 * Beam's claims (ADR 0017): each test carries one `@claim:beam/<id>` tag, and `claim()` records
 * its measured error against its tolerance in verification.json. Every tolerance comes from an
 * error analysis written beside it; docs/spikes/beam.md gives the margins measured.
 *
 * The independent-routes claims against PyChrono and ROSS are in `reference.test.ts`.
 */

/** Unit roundoff. */
const U = 2 ** -53;

const SUPPORT_CASES = [
  ['a cantilever', SUPPORTS.cantilever],
  ['simple supports', SUPPORTS.simplySupported],
  ['fixed ends', SUPPORTS.fixed],
] as const;

function params(over: Partial<BeamParams>): BeamParams {
  return { ...defaultParams(engine.params), ...over } as BeamParams;
}

function start(p: BeamParams): BeamState {
  return engine.init(p, createRng(testSeed(1)));
}

function advance(s: BeamState, p: BeamParams, steps: number, dt = engine.timestep(p)): void {
  const rng = createRng(testSeed(1));
  for (let i = 0; i < steps; i++) engine.step(s, p, dt, rng);
}

const largest = (a: ArrayLike<number>) => Math.max(...Array.from(a, Math.abs));

/** The largest difference between a result and an exact function of x, over the exact's largest. */
function shapeError(values: Float64Array, exact: readonly number[]): number {
  return largest(exact.map((w, i) => values[i]! - w)) / largest(exact);
}

// ---- Exact solutions, for EI = 1 and length 1 --------------------------------------------------

/** Deflection at x under a unit point load at a. */
function pointDeflection(supports: number, a: number, x: number): number {
  if (supports === SUPPORTS.cantilever)
    return x < a ? (x * x * (3 * a - x)) / 6 : (a * a * (3 * x - a)) / 6;
  const b = 1 - a;
  if (supports === SUPPORTS.simplySupported)
    return x < a ? (b * x * (1 - b * b - x * x)) / 6 : (a * (1 - x) * (2 * x - x * x - a * a)) / 6;
  return x < a
    ? (b * b * x * x * (3 * a - x * (3 * a + b))) / 6
    : (a * a * (1 - x) ** 2 * (3 * b - (1 - x) * (3 * b + a))) / 6;
}

/** Deflection at x under a unit uniform load. */
function uniformDeflection(supports: number, x: number): number {
  if (supports === SUPPORTS.cantilever) return (x * x * (6 - 4 * x + x * x)) / 24;
  if (supports === SUPPORTS.simplySupported) return (x * (1 - 2 * x * x + x ** 3)) / 24;
  return (x * x * (1 - x) ** 2) / 24;
}

/**
 * β_k L, the k-th root (from 1) of the frequency equation: cos z cosh z = −1 for a cantilever,
 * sin z = 0 for simple supports, cos z cosh z = 1 for fixed ends. Newton's method on the equation
 * divided by cosh z, from the root's large-z limit.
 */
function frequencyRoot(supports: number, k: number): number {
  if (supports === SUPPORTS.simplySupported) return k * Math.PI;
  const sign = supports === SUPPORTS.cantilever ? 1 : -1;
  let z = (k - 0.5 * sign) * Math.PI;
  for (let i = 0; i < 20; i++) {
    const sech = 1 / Math.cosh(z);
    z -= (Math.cos(z) + sign * sech) / (-Math.sin(z) - sign * sech * Math.tanh(z));
  }
  return z;
}

/** The mode shape for the root z, at x. */
function exactShape(supports: number, z: number, x: number): number {
  if (supports === SUPPORTS.simplySupported) return Math.sin(z * x);
  const sign = supports === SUPPORTS.cantilever ? 1 : -1;
  const ratio = (Math.cosh(z) + sign * Math.cos(z)) / (Math.sinh(z) + sign * Math.sin(z));
  return Math.cosh(z * x) - Math.cos(z * x) - ratio * (Math.sinh(z * x) - Math.sin(z * x));
}

/** √(EI/ρA)/L², which turns a squared root into a frequency. */
const unit = (p: BeamParams) => Math.sqrt(p.EI / p.rhoA) / (p.L * p.L);

describe('Beam: claims', () => {
  // Error analysis for the two static claims. With cubic elements the solution at the nodes is
  // exact for any load, because the exact deflection under a point force or couple at a node is
  // itself cubic in each element. Only rounding is left: the solve's, about the unit roundoff
  // times K̂'s condition number. K̂'s largest eigenvalue is below 48. Its smallest is about that of
  // the first mode with unit nodal masses, (β₁L)⁴/n⁴, and least for the cantilever, 12.4/n⁴: so
  // 4 n⁴ U.
  const staticTolerance = (n: number) => 4 * n ** 4 * U;

  it.for(SUPPORT_CASES)(
    'gives the exact static deflection at every node under a point load anywhere, %s @claim:beam/static-point-load',
    ([, supports], ctx) => {
      for (const n of [8, 16, 32]) {
        let worst = 0;
        // At a node, off the nodes, close to a support, and at the tip of a cantilever.
        for (const at of [0.5, 0.3, 0.07, 0.99, ...(supports === SUPPORTS.cantilever ? [1] : [])]) {
          const p = params({ supports, elements: n, L: 2.5, loadPosition: at, pointLoad: 40 });
          const r = engine.results!(start(p));
          const scale = (40 * p.L ** 3) / p.EI;
          const exact = Array.from(
            { length: n + 1 },
            (_, i) => scale * pointDeflection(supports, at, i / n),
          );
          worst = Math.max(worst, shapeError(r.staticDeflections!, exact));
        }
        claim(ctx, {
          measured: worst,
          tolerance: staticTolerance(n),
          note: `largest error over the largest deflection, ${n} elements`,
        });
      }
    },
  );

  it.for(SUPPORT_CASES)(
    'gives the exact static deflection at every node under a uniform load, %s @claim:beam/static-uniform-load',
    ([, supports], ctx) => {
      for (const n of [8, 16, 32]) {
        const p = params({ supports, elements: n, L: 2.5, uniformLoad: 30 });
        const r = engine.results!(start(p));
        const scale = (30 * p.L ** 4) / p.EI;
        const exact = Array.from(
          { length: n + 1 },
          (_, i) => scale * uniformDeflection(supports, i / n),
        );
        claim(ctx, {
          measured: shapeError(r.staticDeflections!, exact),
          tolerance: staticTolerance(n),
          note: `largest error over the largest deflection, ${n} elements`,
        });
      }
    },
  );

  it.for(SUPPORT_CASES)(
    'the static deflection read inside an element falls short by a known amount, %s @claim:beam/static-between-nodes',
    ([, supports], ctx) => {
      // The nodes are exact, so what an element misses is the deflection its own load gives an
      // element with fixed ends. At the distance x from its left end, with y = ℓ − x, that is
      // q x²y²/(24 EI) for the uniform load, and P x³y³/(3 EI ℓ³) for a point load at x itself. Both
      // are largest at the middle: |P|ℓ³/(192 EI) + |q|ℓ⁴/(384 EI), the bound the model card states.
      for (const n of [8, 13, 32]) {
        let worst = 0;
        let past = 0;
        for (const inside of [0.1, 0.5, 0.8])
          for (const e of [0, Math.floor(n / 2), n - 1])
            for (const [P, q] of [
              [40, 0],
              [0, 500],
              [40, 30],
              [40, -500],
            ] as const) {
              const at = (e + inside) / n;
              const p = params({
                supports,
                elements: n,
                loadPosition: at,
                pointLoad: P,
                uniformLoad: q,
              });
              const s = start(p);
              const read = engine.observe(s, p).staticDeflection;
              const exact =
                (P * pointDeflection(supports, at, at) + q * uniformDeflection(supports, at)) /
                p.EI;
              const l = 1 / n;
              const both = inside * (1 - inside) * l * l;
              const missed = ((P * both ** 3) / (3 * l ** 3) + (q * both ** 2) / 24) / p.EI;
              const scale = largest(engine.results!(s).staticDeflections!) + Math.abs(exact);
              worst = Math.max(worst, Math.abs(exact - read - missed) / scale);
              const bound =
                (Math.abs(P) * l ** 3) / (192 * p.EI) + (Math.abs(q) * l ** 4) / (384 * p.EI);
              past = Math.max(past, (Math.abs(exact - read) - bound) / scale);
            }
        expect(past).toBeLessThan(staticTolerance(n));
        claim(ctx, {
          measured: worst,
          tolerance: staticTolerance(n),
          note: `largest difference from the shortfall predicted, over the deflection, ${n} elements`,
        });
      }
    },
  );

  it('the review’s case between nodes: L/16 of a fixed beam of 8 elements under 500 N/m', () => {
    const p = params({
      supports: SUPPORTS.fixed,
      elements: 8,
      uniformLoad: 500,
      loadPosition: 1 / 16,
    });
    const read = engine.observe(start(p), p).staticDeflection;
    expect((500 / 875) * uniformDeflection(SUPPORTS.fixed, 1 / 16)).toBeCloseTo(81.744e-6, 9);
    expect(read).toBeCloseTo(81.38e-6, 9);
  });

  it.for(SUPPORT_CASES)(
    'comes to rest on the exact deflection under both loads together, %s @claim:beam/settles',
    ([, supports], ctx) => {
      // The target is the closed-form deflection under both loads together, not the engine's own
      // static answer, so this stays independent of the engine. `motion.test.ts` adds the speed
      // and the kinetic energy, other damping, and loads taken off.
      for (const n of [8, 16, 32]) {
        const p = params({
          supports,
          elements: n,
          dampingRatio: 0.1,
          loadPosition: 0.5,
          pointLoad: 40,
          uniformLoad: 30,
        });
        const s = start(p);
        // A beam at rest under a constant load is a fixed point of the step, at any timestep. The
        // first mode's swing shrinks by e^(−2π ζ₁) a period, so 60 periods leave 4 × 10⁻¹⁷ of it.
        // The highest modes change sign each step and shrink slowly (MODEL.md, Known limitations);
        // 10⁻¹¹ is allowed for what they leave. The rest is the static claims' rounding.
        advance(s, p, 60 * p.stepsPerPeriod);
        const exact = Array.from(
          { length: n + 1 },
          (_, i) =>
            (40 / p.EI) * pointDeflection(supports, 0.5, i / n) +
            (30 / p.EI) * uniformDeflection(supports, i / n),
        );
        claim(ctx, {
          measured: shapeError(engine.results!(s).deflections!, exact),
          tolerance: staticTolerance(n) + 1e-11,
          note: `largest error over the largest deflection, after 60 periods, ${n} elements`,
        });
      }
    },
  );

  it.for(SUPPORT_CASES)(
    'gives the first six natural frequencies, %s @claim:beam/natural-frequencies',
    ([, supports], ctx) => {
      // Error analysis: a cubic element with consistent mass carries a wave of wavenumber β with a
      // frequency too high by the factor 1 + (βℓ)⁴/1440, to leading order in βℓ, at any supports.
      // The next term is negative (the measured ratio to the leading one falls from 1 as βℓ
      // grows), so the leading term bounds the error from above. The elements only stiffen the
      // beam, so no frequency can come out low (Rayleigh–Ritz). Rounding: `generalizedEigen`
      // states 8 √N 2⁻⁵² λmax for the N unknowns, and λmax ≤ 8400, a free element's own largest
      // eigenvalue.
      for (const n of [8, 16, 32]) {
        const p = params({ supports, elements: n });
        const f = engine.results!(start(p)).frequencies!;
        expect(f.length).toBe(MODES);
        for (let k = 1; k <= MODES; k++) {
          const z = frequencyRoot(supports, k);
          const error = f[k - 1]! / (z * z * unit(p)) - 1;
          const rounding = (8 * Math.sqrt(2 * n) * 2 * U * 8400) / (2 * (z / n) ** 4);
          expect(error).toBeGreaterThan(-rounding);
          claim(ctx, {
            measured: Math.abs(error),
            tolerance: (z / n) ** 4 / 1440 + rounding,
            note: `relative error of mode ${k}, ${n} elements`,
          });
        }
      }
    },
  );

  it.for(SUPPORT_CASES)(
    'gives the first six mode shapes, %s @claim:beam/mode-shapes',
    ([, supports], ctx) => {
      // An empirical allowance, for the deflection at the nodes only. The nodal shape's error falls
      // as (βℓ)⁶ (see shape-order), with a constant that is not worked out. The claim borrows the
      // frequency's (βℓ)⁴/1440, which is not a bound derived for shapes; the largest error measured
      // is 0.46 of it. Both shapes are scaled to a
      // largest nodal deflection of 1 and given the same sign first. On simple supports the nodal values are exact by symmetry. Rounding as for the
      // frequencies, against the gap between modes.
      const nodes = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);
      for (const n of [8, 9, 11, 13, 16, 21, 27, 32]) {
        const shapes = engine.results!(start(params({ supports, elements: n }))).modeShapes!;
        for (let k = 1; k <= MODES; k++) {
          const z = frequencyRoot(supports, k);
          const mode = shapes.subarray((k - 1) * (n + 1), k * (n + 1));
          expect(largest(mode)).toBeCloseTo(1, 14);
          const exact = nodes(n).map((x) => exactShape(supports, z, x));
          const sign = Math.sign(exact.reduce((sum, w, i) => sum + w * mode[i]!, 0));
          const scale = sign / largest(exact);
          const rounding = (8 * Math.sqrt(2 * n) * 2 * U * 8400) / (z / n) ** 4;
          claim(ctx, {
            measured: shapeError(
              mode,
              exact.map((w) => w * scale),
            ),
            tolerance: (z / n) ** 4 / 1440 + rounding,
            note: `largest nodal error of mode ${k}, its largest deflection being 1, ${n} elements`,
          });
        }
      }
    },
  );

  it.for(SUPPORT_CASES.filter(([, supports]) => supports !== SUPPORTS.simplySupported))(
    'the mode shapes converge at sixth order in the element length at the nodes, %s @claim:beam/shape-order',
    ([, supports], ctx) => {
      // The nodal shapes do better than the frequencies. Between the ends a mode is a sum of sin,
      // cos, sinh and cosh of βx, and the elements shift ω by the same share (βℓ)⁴/1440 for all
      // four, because (iβ)⁴ = β⁴. The shape depends on that shared ω only through β, so the shift
      // cancels and the next term, (βℓ)⁶, is what is left. Taken from the largest errors of modes 3
      // to 6 at the nodes 8, 16 and 32 elements share, where they stand clear of rounding. Terms
      // are two orders apart, so 0.25 is a wide allowance that still tells 6 from 4 or 8. On
      // simple supports the nodal shapes are exact, and there is nothing to converge.
      for (let k = 3; k <= MODES; k++) {
        const z = frequencyRoot(supports, k);
        const error = (n: number) => {
          const shapes = engine.results!(start(params({ supports, elements: n }))).modeShapes!;
          const mode = shapes
            .subarray((k - 1) * (n + 1), k * (n + 1))
            .filter((_, i) => i % (n / 8) === 0);
          const exact = Array.from({ length: 9 }, (_, i) => exactShape(supports, z, i / 8));
          const scale = (a: ArrayLike<number>) => {
            let at = 0;
            for (let i = 0; i < exact.length; i++)
              if (Math.abs(exact[i]!) > Math.abs(exact[at]!)) at = i;
            return a[at]!;
          };
          return largest(exact.map((w, i) => w / scale(exact) - mode[i]! / scale(mode)));
        };
        const order = Math.log2(error(16) / error(32));
        expect(error(8)).toBeGreaterThan(16 * error(16));
        claim(ctx, {
          measured: Math.abs(order - 6),
          tolerance: 0.25,
          note: `distance of mode ${k}’s order from 6 (order ${order.toFixed(4)})`,
        });
      }
    },
  );

  it.for(SUPPORT_CASES)(
    'the frequencies converge at fourth order in the element length, %s @claim:beam/frequency-order',
    ([, supports], ctx) => {
      // From the ratio of the errors at 16 and 32 elements, for the third mode: high enough for
      // its error to stand clear of rounding (10⁻⁸ of it or less), low enough for the next term,
      // which moves the order by about 0.02, to be small.
      const z = frequencyRoot(supports, 3);
      const error = (n: number) => {
        const p = params({ supports, elements: n });
        return engine.results!(start(p)).frequencies![2]! / (z * z * unit(p)) - 1;
      };
      const order = Math.log2(error(16) / error(32));
      claim(ctx, {
        measured: Math.abs(order - 4),
        tolerance: 0.05,
        note: `distance of the order from 4 (order ${order.toFixed(4)})`,
      });
    },
  );

  it.for(SUPPORT_CASES)(
    'the motion converges at second order in the timestep, %s @claim:beam/time-order',
    ([, supports], ctx) => {
      // Three runs with the step halved twice, compared at the same time, 5¼ periods in, by when
      // the damping has put out the modes the step does not resolve. The next term of the error is
      // (ω₁h)² ≈ 10⁻³ of the leading one at 200 steps a period, times the number of periods.
      const at = (stepsPerPeriod: number) => {
        const p = params({
          supports,
          elements: 8,
          dampingRatio: 0.05,
          loadPosition: 0.5,
          pointLoad: 40,
          uniformLoad: 30,
          stepsPerPeriod,
        });
        const s = start(p);
        advance(s, p, 5.25 * stepsPerPeriod);
        return engine.observe(s, p).deflection!;
      };
      const [a, b, c] = [at(200), at(400), at(800)];
      const order = Math.log2((a - b) / (b - c));
      claim(ctx, {
        measured: Math.abs(order - 2),
        tolerance: 0.01,
        note: `distance of the order from 2 (order ${order.toFixed(5)})`,
      });
    },
  );

  it('follows the exact motion after a sudden load at midspan, on simple supports @claim:beam/sudden-load', (ctx) => {
    const p = params({
      supports: SUPPORTS.simplySupported,
      elements: 32,
      dampingRatio: 0,
      loadPosition: 0.5,
      pointLoad: 40,
      stepsPerPeriod: 10_000,
    });
    const s = start(p);
    const dt = engine.timestep(p);
    // The exact motion is a sum over the odd modes, each swinging about its share of the static
    // deflection: w = Σ aₖ (1 − cos ωₖt), aₖ = 2PL³/(π⁴k⁴EI). The engine's modes have the same
    // shapes at the nodes and frequencies off by (βℓ)⁴/1440 from the elements and (ωh)²/12 from
    // the timestep, so by time t mode k is off by at most aₖ times the phase it has lost, and
    // never by more than 2aₖ. Summed over the modes, that bounds the error.
    const share = (k: number) => (2 * p.pointLoad * p.L ** 3) / (Math.PI ** 4 * k ** 4 * p.EI);
    const omega = (k: number) => (k * Math.PI) ** 2 * unit(p);
    const steps = 3 * p.stepsPerPeriod;
    let worst = 0;
    for (let i = 100; i <= steps; i += 100) {
      advance(s, p, 100, dt);
      let exact = 0;
      for (let k = 1; k < 400; k += 2) exact += share(k) * (1 - Math.cos(omega(k) * i * dt));
      worst = Math.max(worst, Math.abs(engine.observe(s, p).deflection! - exact));
    }
    let bound = 0;
    for (let k = 1; k < 4000; k += 2) {
      const slip = ((k * Math.PI) / p.elements) ** 4 / 1440 + (omega(k) * dt) ** 2 / 12;
      bound += share(k) * Math.min(2, slip * omega(k) * steps * dt);
    }
    const rest = (p.pointLoad * p.L ** 3) / (48 * p.EI);
    claim(ctx, {
      measured: worst / rest,
      tolerance: bound / rest,
      note: 'largest error at midspan over three periods, over the static deflection',
    });
  });

  it.for(SUPPORT_CASES)(
    'a released beam rings, and dies away, as the eigensolver’s first mode says, %s @claim:beam/ringing',
    ([, supports], ctx) => {
      // Two routes to one number: the timestep's motion, timed by its upward zero crossings, and
      // the first eigenvalue of the same matrices. A mode of frequency ω and damping ratio
      // ζ = βω/2 moves in each step by the factor (1 + λh/2)/(1 − λh/2), λ = −ζω ± iω√(1 − ζ²), so
      // its period in steps and its decay a step are known. By 40 periods the other modes are down
      // to 10⁻⁴ of the first or less, and over 40 periods more that moves the crossings by under
      // 10⁻⁶ of the time between them.
      const p = params({ supports, dampingRatio: 0.005, loadPosition: 0.4, preload: 20 });
      const s = start(p);
      const dt = engine.timestep(p);
      const w = engine.results!(s).frequencies![0]!;
      const zeta = (p.dampingRatio * w) / firstFrequency(p);
      const re = (-zeta * w * dt) / 2;
      const im = (w * Math.sqrt(1 - zeta * zeta) * dt) / 2;
      const phase = Math.atan2(im, 1 + re) + Math.atan2(im, 1 - re);
      const decay = 0.5 * Math.log(((1 + re) ** 2 + im * im) / ((1 - re) ** 2 + im * im));

      advance(s, p, 40 * p.stepsPerPeriod);
      const crossings: number[] = [];
      const energies: number[] = [];
      let last = engine.observe(s, p);
      for (let i = 1; crossings.length < 41; i++) {
        advance(s, p, 1, dt);
        const o = engine.observe(s, p);
        if (last.deflection < 0 && o.deflection >= 0) {
          const f = o.deflection / (o.deflection - last.deflection);
          crossings.push(i - f);
          energies.push(Math.exp(f * Math.log(last.E) + (1 - f) * Math.log(o.E)));
        }
        last = o;
      }
      const steps = crossings[40]! - crossings[0]!;
      claim(ctx, {
        measured: Math.abs((steps * phase) / (40 * 2 * Math.PI) - 1),
        tolerance: 1e-6,
        note: 'relative difference of the ringing frequency from the first mode’s',
      });
      claim(ctx, {
        measured: Math.abs(Math.log(energies[40]! / energies[0]!) / (2 * steps * decay) - 1),
        tolerance: 1e-6,
        note: 'relative difference of the decay rate from the first mode’s',
      });
    },
  );

  it('closes the energy ledger over random runs with changing loads @claim:beam/energy-ledger', (ctx) => {
    // In exact arithmetic the step changes the energy by exactly the work tallied, less the loss
    // (MODEL.md, Discretisation). Rounding: the energy and its error are both quadratic in the
    // bending, so K̂'s condition number, up to 4 n⁴, enters through its square root: 2 n² U a
    // solve, 2 × 10⁻¹³ at 32 elements. The errors do not add up over the steps. The manifest's
    // bound is 10⁻¹¹ of the turnover, 10 times the worst of 19,558 random runs searched for bad
    // cases (docs/spikes/beam.md, section 3).
    const rng = createRng(testSeed(2));
    const spread = (lo: number, hi: number) => lo * Math.exp(rng.next() * Math.log(hi / lo));
    let worst = 0;
    for (let run = 0; run < 60; run++) {
      const p = params({
        EI: spread(0.1, 1e8),
        rhoA: spread(0.01, 1e4),
        L: spread(0.1, 50),
        supports: rng.int(3),
        elements: 8 + rng.int(25),
        dampingRatio: rng.next() < 0.3 ? 0 : rng.uniform(0, 0.1),
        loadPosition: rng.next(),
        preload: rng.uniform(-1000, 1000),
        stepsPerPeriod: Math.round(spread(50, 10_000)),
      });
      const s = start(p);
      const dt = engine.timestep(p);
      for (let block = 0; block < 20; block++) {
        engine.applyInputs!(
          s,
          { pointLoad: rng.uniform(-1000, 1000), uniformLoad: rng.uniform(-1000, 1000) },
          p,
        );
        advance(s, p, 100, dt);
        const o = engine.observe(s, p);
        worst = Math.max(worst, Math.abs(o.balance) / o.turnover);
      }
    }
    claim(ctx, {
      measured: worst,
      tolerance: engine.manifest.ledgers![0]!.tolerance.bound,
      note: 'largest |balance| over the turnover, 60 runs of 2,000 steps',
    });
  });

  it('closes the energy ledger at combined extremes, with zero, reversed and opposing loads @claim:beam/energy-ledger', (ctx) => {
    const ends = (key: string) => [engine.params[key]!.min, engine.params[key]!.max];
    const loads = [
      [0, 0],
      [1000, 1000],
      [-1000, -1000],
      [1000, -1000],
      [-1000, 1000],
      [0, 1000],
      [-1000, 0],
      [0, 0],
    ] as const;
    let worst = 0;
    for (const EI of ends('EI'))
      for (const rhoA of ends('rhoA'))
        for (const L of ends('L'))
          for (const supports of [0, 1, 2])
            for (const elements of ends('elements'))
              for (const dampingRatio of ends('dampingRatio'))
                for (const stepsPerPeriod of ends('stepsPerPeriod')) {
                  const loadPosition = [0, 0.5, 1][supports]!;
                  const p = params({
                    EI,
                    rhoA,
                    L,
                    supports,
                    elements,
                    dampingRatio,
                    stepsPerPeriod,
                    loadPosition,
                  });
                  const s = start(p);
                  const dt = engine.timestep(p);
                  for (const [pointLoad, uniformLoad] of loads) {
                    engine.applyInputs!(s, { pointLoad, uniformLoad }, p);
                    advance(s, p, 25, dt);
                    const o = engine.observe(s, p);
                    if (!Object.values(o).every(Number.isFinite))
                      expect.fail(JSON.stringify([p, o]));
                    for (const a of Object.values(engine.results!(s)))
                      if (!a.every(Number.isFinite)) expect.fail(JSON.stringify(p));
                    for (const d of engine.diagnostics!(s, p))
                      if (/NaN|Infinity|ledger-drift/.test(d.code + d.message))
                        expect.fail(d.message);
                    if (o.turnover > 0) worst = Math.max(worst, Math.abs(o.balance) / o.turnover);
                    else expect(o.balance).toBe(0);
                  }
                }
    claim(ctx, {
      measured: worst,
      tolerance: engine.manifest.ledgers![0]!.tolerance.bound,
      note: 'largest |balance| over the turnover, 192 corners of the params’ ranges',
    });
  });
});
