import { createRng, defaultParams, generalizedEigen } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import {
  type BeamParams,
  type BeamState,
  SUPPORTS,
  beam as engine,
  firstFrequency,
} from './beam.js';

/**
 * Beam's claims about the motion mode by mode, added for the first physics review
 * (docs/beam-physics-review.md, "Changes after the first review"): damping, the timestep's lag,
 * the default resolution, coming to rest, and scaling. `claims.test.ts` has the others.
 *
 * Most start the beam in one mode of the finite element model. The matrices are assembled again
 * here, apart from the engine's, and the kernel's eigensolver gives every mode with its slopes.
 */

const U = 2 ** -53;
const SUPPORT_CASES = [
  ['a cantilever', SUPPORTS.cantilever],
  ['simple supports', SUPPORTS.simplySupported],
  ['fixed ends', SUPPORTS.fixed],
] as const;

const params = (over: Partial<BeamParams>) =>
  ({ ...defaultParams(engine.params), ...over }) as BeamParams;
const start = (p: BeamParams): BeamState => engine.init(p, createRng(testSeed(1)));
const largest = (a: ArrayLike<number>) =>
  Array.from(a, Math.abs).reduce((x, y) => Math.max(x, y), 0);

/** The rounding of a static solve over the largest deflection (claims.test.ts): 4 n⁴ U. */
const staticTolerance = (n: number) => 4 * n ** 4 * U;

interface Mode {
  /** ω² in units of EI/(ρA ℓ⁴), and the angular frequency, rad/s. */
  readonly value: number;
  readonly omega: number;
  /** Over the engine's unknowns, w and ℓ dw/dx at each node, with φ·M̂φ = 1. */
  readonly shape: Float64Array;
  /** The largest nodal deflection. */
  readonly peak: number;
}

/** Every mode of the finite element model, lowest first, and how well its values are known. */
function modesOf(p: BeamParams): { readonly modes: readonly Mode[]; readonly resolution: number } {
  const n = p.elements;
  const held = new Set<number>([0]);
  if (p.supports !== SUPPORTS.simplySupported) held.add(1);
  if (p.supports !== SUPPORTS.cantilever) held.add(2 * n);
  if (p.supports === SUPPORTS.fixed) held.add(2 * n + 1);
  const free = Array.from({ length: 2 * n + 2 }, (_, i) => i).filter((i) => !held.has(i));
  // The textbook element for unit length, stiffness and mass per length (Rao, ch. 12).
  const k = [
    [12, 6, -12, 6],
    [6, 4, -6, 2],
    [-12, -6, 12, -6],
    [6, 2, -6, 4],
  ];
  const m = [
    [156, 22, 54, -13],
    [22, 4, 13, -3],
    [54, 13, 156, -22],
    [-13, -3, -22, 4],
  ];
  const size = free.length;
  const assemble = (a: readonly (readonly number[])[], scale: number) => {
    const out = new Float64Array(size * size);
    for (let e = 0; e < n; e++)
      for (let r = 0; r < 4; r++)
        for (let c = 0; c < 4; c++) {
          const [i, j] = [free.indexOf(2 * e + r), free.indexOf(2 * e + c)];
          if (i >= 0 && j >= 0) out[i * size + j]! += a[r]![c]! / scale;
        }
    return out;
  };
  const found = generalizedEigen(assemble(k, 1), assemble(m, 420), size);
  const l = p.L / n;
  const modes = Array.from({ length: size }, (_, e): Mode => {
    const shape = new Float64Array(2 * n + 2);
    free.forEach((i, c) => (shape[i] = found.vectors[e * size + c]!));
    const value = found.values[e]!;
    return {
      value,
      omega: Math.sqrt((value * p.EI) / p.rhoA) / (l * l),
      shape,
      peak: largest(shape.filter((_, i) => i % 2 === 0)),
    };
  });
  return { modes, resolution: found.resolution };
}

/** Put the beam in one mode, at rest, its largest nodal deflection 1. */
function bendInto(s: BeamState, mode: Mode): void {
  mode.shape.forEach((x, i) => (s.u[i] = x / mode.peak));
  s.v.fill(0);
}

/** The amount of `mode` in the beam now, 1 being the mode as `bendInto` leaves it. */
function amountOf(a: Float64Array, mode: Mode): number {
  let at = 0;
  for (let i = 0; i < a.length; i += 2)
    if (Math.abs(mode.shape[i]!) > Math.abs(mode.shape[at]!)) at = i;
  return (a[at]! / mode.shape[at]!) * mode.peak;
}

/**
 * One mode's distance x from rest and speed v after `steps` steps of the average-acceleration
 * method, worked out here: a step is a 2 × 2 matrix, raised to the power by squaring.
 */
function carry(
  mode: Mode,
  beta: number,
  dt: number,
  steps: number,
  [x, v]: readonly [number, number],
): [number, number] {
  const o2 = mode.omega ** 2;
  const lag = beta + dt / 2;
  const g = (0.5 * dt * o2) / (1 + 0.5 * dt * lag * o2); // half the change in v is −g(x + lag v)
  type Matrix = readonly [number, number, number, number];
  const times = (a: Matrix, b: Matrix): Matrix => [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
  ];
  let square: Matrix = [1 - dt * g, dt * (1 - g * lag), -2 * g, 1 - 2 * g * lag];
  let power: Matrix = [1, 0, 0, 1];
  for (let left = steps; left > 0; left = Math.floor(left / 2)) {
    if (left % 2 === 1) power = times(power, square);
    square = times(square, square);
  }
  return [power[0] * x + power[1] * v, power[2] * x + power[3] * v];
}

describe('Beam: the motion, mode by mode', () => {
  it.for(SUPPORT_CASES)(
    'a mode swings slow by the timestep’s own lag, at the default step, %s @claim:beam/time-lag',
    ([, supports], ctx) => {
      // The average-acceleration step turns an undamped mode by exactly 2 atan(ωh/2) and keeps its
      // energy, so u = cos(jθ) and v = −ω sin(jθ) after j steps. The frequency is known to the
      // eigensolver's resolution, which moves the phase by jθ/2 of its share of the eigenvalue;
      // the steps' own rounding is far smaller.
      const p = params({ supports, dampingRatio: 0 });
      const { modes, resolution } = modesOf(p);
      const dt = engine.timestep(p);
      const rng = createRng(testSeed(1));
      const steps = 5 * p.stepsPerPeriod;
      for (let k = 0; k < 6; k++) {
        const mode = modes[k]!;
        const theta = 2 * Math.atan((mode.omega * dt) / 2);
        const s = start(p);
        bendInto(s, mode);
        let place = 0;
        let speed = 0;
        for (let j = 1; j <= steps; j++) {
          engine.step(s, p, dt, rng);
          place = Math.max(place, Math.abs(amountOf(s.u, mode) - Math.cos(j * theta)));
          speed = Math.max(speed, Math.abs(amountOf(s.v, mode) / mode.omega + Math.sin(j * theta)));
        }
        const lag = 1 - theta / (mode.omega * dt);
        const tolerance = (steps * theta * resolution) / (2 * mode.value) + 1e-11;
        for (const [measured, what] of [
          [place, 'deflection'],
          [speed, 'velocity'],
        ] as const)
          claim(ctx, {
            measured,
            tolerance,
            note: `largest error in the ${what} of mode ${k + 1} over 5 first periods, over its amplitude; the lag is ${(100 * lag).toFixed(3)} %`,
          });
      }
    },
  );

  it.for([
    ['a cantilever’s third mode', SUPPORTS.cantilever, 3],
    ['the fifth mode on simple supports', SUPPORTS.simplySupported, 5],
    ['the sixth mode with fixed ends', SUPPORTS.fixed, 6],
  ] as const)(
    'damping grows with frequency: %s returns as an oscillator below, at and above critical damping @claim:beam/modal-damping',
    ([, supports, k], ctx) => {
      // Damping β K gives mode k the ratio ζₖ = βωₖ/2 = ζ₁ωₖ/ω₁, so a mode is alone in obeying
      // u″ + 2ζₖωₖu′ + ωₖ²u = 0. The trapezoidal step solves a slightly different equation, and the
      // leading error at time t is t h² u‴(t)/12 (as for Vibration Lab's free decay). 2 % is
      // allowed for the next term, of relative size (ωₖh)².
      for (const zeta of [0.5, 1, 1.75]) {
        const p = params({ supports, stepsPerPeriod: 4000 });
        const mode = modesOf(p).modes[k - 1]!;
        p.dampingRatio = (zeta * firstFrequency(p)) / mode.omega;
        expect(p.dampingRatio).toBeLessThanOrEqual(engine.params.dampingRatio!.max);
        const w = mode.omega;
        const exact = (t: number): readonly [number, number] => {
          if (zeta === 1) return [(1 + w * t) * Math.exp(-w * t), -w * w * t * Math.exp(-w * t)];
          const r = w * Math.sqrt(Math.abs(1 - zeta * zeta));
          const e = Math.exp(-zeta * w * t);
          const [c, d] =
            zeta < 1 ? [Math.cos(r * t), Math.sin(r * t)] : [Math.cosh(r * t), Math.sinh(r * t)];
          return [e * (c + ((zeta * w) / r) * d), (-w * w * e * d) / r];
        };
        const s = start(p);
        bendInto(s, mode);
        const dt = engine.timestep(p);
        const rng = createRng(testSeed(1));
        let worst = 0;
        let bound = 0;
        for (let j = 1; w * j * dt < 12; j++) {
          engine.step(s, p, dt, rng);
          const [u, v] = exact(j * dt);
          const a = -w * w * u - 2 * zeta * w * v;
          const jerk = -w * w * v - 2 * zeta * w * a;
          worst = Math.max(worst, Math.abs(amountOf(s.u, mode) - u));
          bound = Math.max(bound, (j * dt * dt * dt * Math.abs(jerk)) / 12);
        }
        claim(ctx, {
          measured: worst,
          tolerance: 1.02 * bound + 1e-9,
          note: `largest error over the starting deflection, at ${zeta} of critical damping`,
        });
      }
    },
  );

  it('damping only takes energy out, at every step @claim:beam/passive-damping', (ctx) => {
    // The loss tallied in a step is h β v̄·K v̄, a sum of a² + ab + b² that rounding cannot make
    // negative. That is checked as it stands; and apart from the tally, the loads' work less the
    // rise in energy must not be negative either, beyond the rounding the energy ledger allows.
    const rng = createRng(testSeed(3));
    let worst = 0;
    for (let run = 0; run < 60; run++) {
      const p = params({
        supports: rng.int(3),
        elements: 8 + rng.int(25),
        dampingRatio: rng.next() < 0.2 ? 0 : rng.uniform(0, 0.1),
        loadPosition: rng.next(),
        preload: rng.uniform(-1000, 1000),
        stepsPerPeriod: 50 + rng.int(1000),
      });
      const s = start(p);
      const dt = engine.timestep(p);
      let last = engine.observe(s, p);
      for (let i = 0; i < 1000; i++) {
        if (i % 50 === 0)
          engine.applyInputs!(
            s,
            i % 100 === 0
              ? { pointLoad: rng.uniform(-1000, 1000), uniformLoad: rng.uniform(-1000, 1000) }
              : { pointLoad: 0, uniformLoad: 0 },
            p,
          );
        engine.step(s, p, dt, rng);
        const o = engine.observe(s, p);
        if (!(o.dissipated >= last.dissipated)) expect.fail(`run ${run}, step ${i}: heat fell`);
        const work = o.pointWork - last.pointWork + o.uniformWork - last.uniformWork;
        worst = Math.max(worst, (o.E - last.E - work) / o.turnover);
        last = o;
      }
    }
    claim(ctx, {
      measured: worst,
      tolerance: engine.manifest.ledgers![0]!.tolerance.bound,
      note: 'largest energy gained in a step beyond the loads’ work, over the turnover',
    });
  });

  it.for(SUPPORT_CASES)(
    'comes to rest on the static deflection, %s @claim:beam/settles',
    ([, supports], ctx) => {
      // Rest means no error in the deflection and no speed, over a whole last period, not at one
      // moment. A mode shrinks each step by the factors of the exact step below. The first mode is
      // gone after 6/ζ₁ periods (e^(−12π)). The fastest, with ωh far above 1, change the sign of
      // their speed each step and shrink very slowly, so a little speed is left: the analysis runs
      // every mode through the same loads and damping, one at a time, and what it leaves bounds the
      // whole. 1 % covers the eigensolver's rounding, and the static solve's is added.
      // Scales: the largest static deflection w; for speed, the first mode's at that deflection,
      // ω₁w; for kinetic energy, the strain energy of the static deflection.
      const rng = createRng(testSeed(1));
      const worst = { place: [0, 1], speed: [0, 1], kinetic: [0, 1] };
      const most = { place: 0, speed: 0, kinetic: 0 };
      // What the scheme leaves must also be small enough to call rest, in every case.
      const small = { place: 1e-9, speed: 1e-5, kinetic: 1e-10 };
      const keep = (key: keyof typeof worst, measured: number, tolerance: number) => {
        expect(measured, key).toBeLessThan(small[key]);
        most[key] = Math.max(most[key], measured);
        if (measured / tolerance > worst[key][0]! / worst[key][1]!)
          worst[key] = [measured, tolerance];
      };
      for (const elements of [8, 16, 32]) {
        const base = params({ supports, elements, loadPosition: 0.5 });
        const { modes } = modesOf(base);
        const dt = engine.timestep(base);
        const loads = { pointLoad: 40, uniformLoad: 30 };
        for (const [zeta, then] of [
          [0.02, 0.02],
          [0.05, 0.1],
          [0.1, 0.1],
          [0.1, 0.03],
        ] as const) {
          let p: BeamParams = { ...base, dampingRatio: zeta };
          const s = start(p);
          const rest = start({ ...p, ...loads });
          // The engine's static answer, itself checked against the closed forms (claims.test.ts).
          const target = engine.results!(rest).staticDeflections!.slice();
          const w = largest(target);
          const strain = engine.observe(start({ ...p, preload: 40 }), p).strain!;
          // The static deflection's share of each mode, from the loads: f·φ/(λ ks).
          const share = modes.map((mode) => {
            let f = 0;
            for (let i = 0; i < s.u.length; i++)
              f +=
                (loads.pointLoad * s.pointShare[i]! +
                  loads.uniformLoad * s.l * s.uniformShare[i]!) *
                mode.shape[i]!;
            return f / (mode.value * s.ks);
          });
          const amount = modes.map(() => [0, 0] as [number, number]);
          // Put the loads on; let it settle; take them off at once, with another damping; again.
          for (const on of [true, false]) {
            if (!on) {
              const next = { ...p, dampingRatio: then };
              expect(engine.reconfigure!(s, p, next, rng)).toBe(true);
              p = next;
            }
            engine.applyInputs!(s, on ? loads : { pointLoad: 0, uniformLoad: 0 }, p);
            const periods = Math.ceil(6 / p.dampingRatio);
            const steps = (periods - 1) * p.stepsPerPeriod;
            for (let i = 0; i < steps; i++) engine.step(s, p, dt, rng);
            let speedLeft = 0;
            let kineticLeft = 0;
            modes.forEach((mode, k) => {
              const at = on ? share[k]! : 0;
              const [x, v] = carry(mode, s.beta, dt, steps, [amount[k]![0] - at, amount[k]![1]]);
              amount[k] = [x + at, v];
              speedLeft += Math.abs(v) * mode.peak;
              kineticLeft += 0.5 * s.ms * v * v;
            });
            let place = 0;
            let speed = 0;
            let kinetic = 0;
            for (let i = 0; i < p.stepsPerPeriod; i++) {
              const r = engine.results!(s);
              place = Math.max(
                place,
                largest(r.deflections!.map((x, j) => x - (on ? target[j]! : 0))),
              );
              speed = Math.max(speed, largest(r.velocities!));
              kinetic = Math.max(kinetic, engine.observe(s, p).kinetic!);
              engine.step(s, p, dt, rng);
            }
            // The analysis carries on through the last period too, for the next set of loads.
            modes.forEach((mode, k) => {
              const at = on ? share[k]! : 0;
              const from = [amount[k]![0] - at, amount[k]![1]] as const;
              const [x, v] = carry(mode, s.beta, dt, p.stepsPerPeriod, from);
              amount[k] = [x + at, v];
            });
            const round = staticTolerance(elements);
            const pace = firstFrequency(p) * w;
            keep('place', place / w, round + 1e-11);
            keep('speed', speed / pace, (1.01 * speedLeft) / pace + round);
            keep('kinetic', kinetic / strain, (1.02 * kineticLeft) / strain + round ** 2);
          }
        }
      }
      for (const [key, note] of [
        [
          'place',
          'largest error in the deflection over the last period, over the static deflection',
        ],
        ['speed', 'largest nodal speed over the last period, over ω₁ times the static deflection'],
        [
          'kinetic',
          'largest kinetic energy over the last period, over the preload’s strain energy',
        ],
      ] as const)
        claim(ctx, {
          measured: worst[key][0]!,
          tolerance: worst[key][1]!,
          note: `${note}: the case nearest its tolerance; the largest is ${most[key].toExponential(2)}`,
        });
    },
  );

  it('the speed left at rest falls as the timestep is refined', () => {
    const left = [200, 400, 800].map((stepsPerPeriod) => {
      const p = params({ elements: 32, dampingRatio: 0.1, pointLoad: 40, stepsPerPeriod });
      const s = start(p);
      const rng = createRng(testSeed(1));
      for (let i = 0; i < 60 * stepsPerPeriod; i++) engine.step(s, p, engine.timestep(p), rng);
      return largest(engine.results!(s).velocities!);
    });
    expect(left[1]!).toBeLessThan(left[0]! / 2);
    expect(left[2]!).toBeLessThan(left[1]! / 2);
  });

  it.for([200, 400, 800])(
    'after a sudden load at midspan, deflection and velocity are within the lag of each mode, at %i steps a period @claim:beam/default-step',
    (stepsPerPeriod, ctx) => {
      // The case and the analysis of `sudden-load`, at the default mesh and steps a host would
      // use, looked at every step. Mode k's share of the deflection falls as k⁻⁴ and of the
      // velocity as k⁻² only, and a mode that has lost its phase is wrong by up to twice its share.
      // So the velocity is much the worse of the two, and an undamped beam is the worst case.
      const p = params({
        supports: SUPPORTS.simplySupported,
        dampingRatio: 0,
        loadPosition: 0.5,
        pointLoad: 40,
        stepsPerPeriod,
      });
      const s = start(p);
      const dt = engine.timestep(p);
      const rng = createRng(testSeed(1));
      const share = (k: number) => (2 * p.pointLoad * p.L ** 3) / (Math.PI ** 4 * k ** 4 * p.EI);
      const omega = (k: number) => k * k * firstFrequency(p);
      const steps = 3 * stepsPerPeriod;
      const worst = [0, 0];
      let fastest = 0;
      for (let i = 1; i <= steps; i++) {
        engine.step(s, p, dt, rng);
        let place = 0;
        let speed = 0;
        for (let k = 1; k < 2000; k += 2) {
          const phase = omega(k) * i * dt;
          place += share(k) * (1 - Math.cos(phase));
          speed += share(k) * omega(k) * Math.sin(phase);
        }
        const o = engine.observe(s, p);
        fastest = Math.max(fastest, Math.abs(speed));
        worst[0] = Math.max(worst[0]!, Math.abs(o.deflection! - place));
        worst[1] = Math.max(worst[1]!, Math.abs(o.velocity! - speed));
      }
      const bound = [0, 0];
      for (let k = 1; k < 20_000; k += 2) {
        const slip = ((k * Math.PI) / p.elements) ** 4 / 1440 + (omega(k) * dt) ** 2 / 12;
        const lost = share(k) * Math.min(2, slip * omega(k) * steps * dt);
        bound[0]! += lost;
        bound[1]! += lost * omega(k);
      }
      const scale = [(p.pointLoad * p.L ** 3) / (48 * p.EI), fastest];
      ['deflection, over the static deflection', 'velocity, over the largest velocity'].forEach(
        (what, i) =>
          claim(ctx, {
            measured: worst[i]! / scale[i]!,
            tolerance: bound[i]! / scale[i]!,
            note: `largest error at midspan over three periods in the ${what}`,
          }),
      );
    },
  );

  it.for(SUPPORT_CASES)(
    'EI, ρA and L only scale the motion, across their whole ranges, %s @claim:beam/similarity',
    ([, supports], ctx) => {
      // The equations are linear, so with the same mesh, supports, load position, damping ratio and
      // steps a period, and loads that bend the beam by the same fraction of L, the motion is the
      // same in units of L and 1/ω₁. Rounding: the static solve's for the deflection. For the
      // velocity the same again over the angle a step turns the first mode, since a velocity is a
      // difference of deflections over a step.
      const run = (EI: number, rhoA: number, L: number) => {
        const p = params({ supports, EI, rhoA, L, loadPosition: 0.4, dampingRatio: 0.03 });
        const s = start(p);
        const dt = engine.timestep(p);
        const rng = createRng(testSeed(1));
        engine.applyInputs!(
          s,
          { pointLoad: (0.01 * EI) / L ** 2, uniformLoad: (0.02 * EI) / L ** 3 },
          p,
        );
        const places: number[] = [];
        const speeds: number[] = [];
        for (let i = 0; i < 1000; i++) {
          if (i === 500) engine.applyInputs!(s, { pointLoad: 0, uniformLoad: 0 }, p);
          engine.step(s, p, dt, rng);
          const o = engine.observe(s, p);
          places.push(o.deflection! / L);
          speeds.push(o.velocity! / (L * firstFrequency(p)));
        }
        return { places, speeds };
      };
      const base = run(875, 3.925, 1);
      const worst = { places: 0, speeds: 0 };
      for (const EI of [0.1, 3, 1e8])
        for (const rhoA of [0.01, 7, 1e4])
          for (const L of [0.1, 1.7, 50]) {
            const other = run(EI, rhoA, L);
            for (const key of ['places', 'speeds'] as const)
              worst[key] = Math.max(
                worst[key],
                largest(other[key].map((x, i) => x - base[key][i]!)) / largest(base[key]),
              );
          }
      claim(ctx, {
        measured: worst.places,
        tolerance: staticTolerance(16),
        note: 'largest difference in the deflection between 27 scaled beams and the default, over its largest',
      });
      claim(ctx, {
        measured: worst.speeds,
        tolerance: (staticTolerance(16) * 200) / (2 * Math.PI),
        note: 'the same for the velocity',
      });
    },
  );
});
