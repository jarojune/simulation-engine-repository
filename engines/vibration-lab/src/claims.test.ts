import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import {
  DETUNING_LIMITS,
  type VibrationParams,
  type VibrationState,
  steadyResponseError,
  stepsPerDrivePeriod,
  vibrationLab as engine,
} from './vibration-lab.js';

/**
 * Vibration Lab's claims (ADR 0017): each test carries one `@claim:vibration-lab/<id>` tag, and
 * `claim()` records its measured error against its tolerance in verification.json. Every
 * tolerance comes from an error analysis written beside it; docs/spikes/vibration-lab.md gives
 * the margins measured.
 *
 * The independent-routes claim against PyChrono is in `reference.test.ts`.
 */

const U = 2 ** -53;

function params(over: Partial<VibrationParams>): VibrationParams {
  return { ...defaultParams(engine.params), ...over } as VibrationParams;
}

/** Run `n` steps of the engine's own timestep, calling `each` after every step. */
function run(
  p: VibrationParams,
  n: number,
  each?: (s: VibrationState, i: number) => void,
  dt = engine.timestep(p),
) {
  const rng = createRng(testSeed(1));
  const s = engine.init(p, rng);
  for (let i = 1; i <= n; i++) {
    engine.step(s, p, dt, rng);
    each?.(s, i);
  }
  return s;
}

/**
 * The exact free motion of m x″ + c x′ + k x = 0 from x₀, v₀, in every regime: x, v and the
 * third derivative x‴, which sets the midpoint rule's leading error.
 */
function freeMotion(
  p: VibrationParams,
  t: number,
): { x: number; v: number; x3: number; x4: number } {
  const w0 = Math.sqrt(p.k / p.m);
  const zeta = p.c / (2 * Math.sqrt(p.k * p.m));
  const s = zeta * w0;
  let x: number;
  let v: number;
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const A = p.x0;
    const B = (p.v0 + s * p.x0) / wd;
    const e = Math.exp(-s * t);
    const cs = Math.cos(wd * t);
    const sn = Math.sin(wd * t);
    x = e * (A * cs + B * sn);
    v = e * (-s * (A * cs + B * sn) + wd * (-A * sn + B * cs));
  } else if (zeta === 1) {
    const B = p.v0 + w0 * p.x0;
    const e = Math.exp(-w0 * t);
    x = (p.x0 + B * t) * e;
    v = (B - w0 * (p.x0 + B * t)) * e;
  } else {
    const r = w0 * Math.sqrt(zeta * zeta - 1);
    const l1 = -s + r;
    const l2 = -s - r;
    const A = (p.v0 - l2 * p.x0) / (l1 - l2);
    const B = p.x0 - A;
    x = A * Math.exp(l1 * t) + B * Math.exp(l2 * t);
    v = A * l1 * Math.exp(l1 * t) + B * l2 * Math.exp(l2 * t);
  }
  const a = -(p.k * x + p.c * v) / p.m;
  const x3 = -(p.k * v + p.c * a) / p.m;
  const x4 = -(p.k * a + p.c * x3) / p.m;
  return { x, v, x3, x4 };
}

/** The steady response X sin(Ωt − φ) to F₀ sin Ωt at angular frequency w. */
function response(p: VibrationParams, w: number): { X: number; phi: number } {
  const re = p.k - p.m * w * w;
  const im = p.c * w;
  return { X: p.driveAmplitude / Math.hypot(re, im), phi: Math.atan2(im, re) };
}

describe('Vibration Lab: claims', () => {
  it.for([
    ['underdamped', 1],
    ['critically damped', 20],
    ['overdamped', 50],
  ] as const)(
    'follows the exact free decay, %s, within the midpoint rule’s predicted error @claim:vibration-lab/free-decay',
    ([, c], ctx) => {
      const p = params({ c, driveAmplitude: 0, x0: 0.3, v0: 2, stepsPerPeriod: 1000 });
      const dt = engine.timestep(p);
      const n = Math.round((10 * 2 * Math.PI) / Math.sqrt(p.k / p.m) / dt); // 10 natural periods
      // Error analysis: each step applies R(Ah) = (1 + Ah/2)/(1 − Ah/2) = exp(Ah + (Ah)³/12 +
      // O(h⁵)) to the state y = (x, v), so after time t the state is
      // exp(At)(1 + t h² A³/12 + …) y₀, and the error is t h²/12 · y‴(t) to leading order, in
      // every regime (critical damping included: it is a statement about matrix functions).
      // The next terms are (t h² |λ|³/12)²/2 and t h⁴ |λ|⁵/80, under 10⁻³ of the leading one
      // here; the bound allows 1 % for them, and n · 4u of the amplitude for rounding.
      let worst = 0;
      let predicted = 0;
      let scale = 0;
      run(p, n, (s) => {
        const e = freeMotion(p, s.t);
        worst = Math.max(worst, Math.abs(s.x - e.x));
        predicted = Math.max(predicted, Math.abs(((s.t * dt * dt) / 12) * e.x3));
        scale = Math.max(scale, Math.abs(e.x));
      });
      const tolerance = 1.01 * predicted + n * 4 * U * scale;
      // The analysis is sharp, not only a bound: the error reaches the predicted size.
      expect(worst).toBeGreaterThan(0.99 * predicted);
      claim(ctx, { measured: worst, tolerance, note: 'largest |x − x_exact| over 10 periods, m' });
    },
  );

  it.for([0.3, 0.9, 0.98, 1, 1.02, 1.1, 3])(
    'reaches the analytic steady-state amplitude and phase when driven at %s × ω₀ @claim:vibration-lab/frequency-response',
    (ratio, ctx) => {
      const p = params({ c: 1, driveAmplitude: 1, driveFrequency: 10 * ratio, x0: 0, v0: 0 });
      const W = p.driveFrequency;
      const N = stepsPerDrivePeriod(p);
      const dt = engine.timestep(p);
      // Warm up for 50 s: the transient decays as exp(−ζω₀t) = exp(−0.5 t), to 1.4 × 10⁻¹¹ of
      // its start. Then project 10 drive periods (whole numbers of steps) onto sin and cos.
      const warm = N * Math.ceil(50 / (N * dt));
      const periods = 10;
      let a = 0;
      let b = 0;
      run(p, warm + periods * N, (s, i) => {
        if (i <= warm) return;
        const theta = W * i * dt;
        a += s.x * Math.sin(theta);
        b += s.x * Math.cos(theta);
      });
      a *= 2 / (periods * N);
      b *= 2 / (periods * N);
      const X = Math.hypot(a, b);
      const phi = Math.atan2(-b, a);
      const exact = response(p, W);
      // Error analysis: putting x_n = Im(X̂ e^{iΩt_n}) into the midpoint rule, with the drive
      // taken at each step's midpoint, gives exactly the analytic response at the warped
      // frequency Ω̂ = (2/h) tan(Ωh/2), times sec(Ωh/2) (docs/spikes/vibration-lab.md). The
      // tolerance is the gap between that and the analytic response, plus 1 % and 10⁻⁹ for
      // the transient left and for rounding.
      const What = (2 / dt) * Math.tan(0.5 * W * dt);
      const discrete = response(p, What);
      const Xhat = discrete.X / Math.cos(0.5 * W * dt);
      // The engine is exactly the scheme analysed.
      expect(Math.abs(X / Xhat - 1)).toBeLessThan(1e-9);
      expect(Math.abs(phi - discrete.phi)).toBeLessThan(1e-9);
      claim(ctx, {
        measured: Math.abs(X / exact.X - 1),
        tolerance: 1.01 * Math.abs(Xhat / exact.X - 1) + 1e-9,
        note: 'relative amplitude error',
      });
      claim(ctx, {
        measured: Math.abs(phi - exact.phi),
        tolerance: 1.01 * Math.abs(discrete.phi - exact.phi) + 1e-9,
        note: 'phase error, rad',
      });
    },
  );

  it('settles exactly at the static deflection F/k under a constant input force @claim:vibration-lab/static-deflection', (ctx) => {
    // Settling to F/k needs positive damping, a constant input and no drive: here c > 0 and
    // F₀ = 0. Error analysis: x = F/k, v = 0 is a fixed point of the midpoint update (it solves
    // both equations exactly), and every other mode shrinks by ρ = max |R(λh)| a step, R(z) =
    // (1 + z/2)/(1 − z/2), over the two eigenvalues λ of the free system: the slow mode's
    // contraction, computed here rather than approximated. Rounding perturbs each step by at
    // most 4u of the deflection, the same way every step once the state is still, so the
    // computed rest point is within 4u/(1 − ρ) of F/k. The transient left after n steps is at
    // most κ ρⁿ of the starting offset F/k, with κ = √((1 + ζ)/(1 − ζ)) the condition of the
    // modes in the energy norm; at ζ = 0.5 after 30 s it is below 10⁻⁶⁰ and adds nothing.
    const p = params({ c: 10, driveAmplitude: 0, x0: 0, v0: 0 });
    const rng = createRng(testSeed(1));
    const s = engine.init(p, rng);
    const F = 7;
    const dt = engine.timestep(p);
    let n = 0;
    for (let t = 0; t < 30; t += dt, n++) {
      engine.applyInputs!(s, { force: F }, p);
      engine.step(s, p, dt, rng);
    }
    const w0 = Math.sqrt(p.k / p.m);
    const zeta = p.c / (2 * Math.sqrt(p.k * p.m));
    expect(zeta).toBeLessThan(1);
    // The underdamped pair λ = ω₀(−ζ ± i√(1 − ζ²)): |R|² = |1 + λh/2|² / |1 − λh/2|².
    const re = (-zeta * w0 * dt) / 2;
    const im = (w0 * Math.sqrt(1 - zeta * zeta) * dt) / 2;
    const rho = Math.sqrt(((1 + re) ** 2 + im * im) / ((1 - re) ** 2 + im * im));
    const kappa = Math.sqrt((1 + zeta) / (1 - zeta));
    claim(ctx, {
      measured: Math.abs(s.x / (F / p.k) - 1),
      tolerance: (4 * U) / (1 - rho) + kappa * rho ** n,
      note: 'relative to F/k',
    });
  });

  it('follows the exact step response, displacement and velocity, under a step-held input force @claim:vibration-lab/step-response', (ctx) => {
    // From rest, a force F switched on at t = 0 and held: x = F/k + the free motion from
    // x₀ − F/k, v₀. Error analysis: shifting x by F/k makes the system free, and the midpoint
    // rule is unchanged by the shift, so the error is t h²/12 times the third derivative of the
    // state, as in free-decay: x‴ for the displacement and x⁗ for the velocity, + 1 % for the
    // next term and n · 4u of each scale for rounding.
    const F = 5;
    const p = params({ c: 1, driveAmplitude: 0, x0: 0, v0: 0, stepsPerPeriod: 1000 });
    const shifted = { ...p, x0: p.x0 - F / p.k };
    const dt = engine.timestep(p);
    const n = Math.round((10 * 2 * Math.PI) / Math.sqrt(p.k / p.m) / dt);
    const rng = createRng(testSeed(1));
    const s = engine.init(p, rng);
    const worst = { x: 0, v: 0 };
    const predicted = { x: 0, v: 0 };
    const scale = { x: 0, v: 0 };
    for (let i = 1; i <= n; i++) {
      engine.applyInputs!(s, { force: F }, p);
      engine.step(s, p, dt, rng);
      const e = freeMotion(shifted, s.t);
      const lead = (s.t * dt * dt) / 12;
      worst.x = Math.max(worst.x, Math.abs(s.x - (F / p.k + e.x)));
      worst.v = Math.max(worst.v, Math.abs(s.v - e.v));
      predicted.x = Math.max(predicted.x, Math.abs(lead * e.x3));
      predicted.v = Math.max(predicted.v, Math.abs(lead * e.x4));
      scale.x = Math.max(scale.x, Math.abs(F / p.k + e.x));
      scale.v = Math.max(scale.v, Math.abs(e.v));
    }
    expect(worst.x).toBeGreaterThan(0.99 * predicted.x);
    expect(worst.v).toBeGreaterThan(0.99 * predicted.v);
    claim(ctx, {
      measured: worst.x,
      tolerance: 1.01 * predicted.x + n * 4 * U * scale.x,
      note: 'largest |x − x_exact| over 10 periods, m',
    });
    claim(ctx, {
      measured: worst.v,
      tolerance: 1.01 * predicted.v + n * 4 * U * scale.v,
      note: 'largest |v − v_exact| over 10 periods, m/s',
    });
  });

  /** The steady amplitude and phase lag of x, projected onto the drive over whole periods. */
  function steadyState(p: VibrationParams, warmTime: number, periods: number) {
    const W = p.driveFrequency;
    const N = stepsPerDrivePeriod(p);
    const dt = engine.timestep(p);
    const warm = N * Math.ceil(warmTime / (N * dt));
    let a = 0;
    let b = 0;
    run(p, warm + periods * N, (s, i) => {
      if (i <= warm) return;
      const theta = W * i * dt;
      a += s.x * Math.sin(theta);
      b += s.x * Math.cos(theta);
    });
    a *= 2 / (periods * N);
    b *= 2 / (periods * N);
    return { X: Math.hypot(a, b), phi: Math.atan2(-b, a) };
  }

  it('reaches the analytic resonance within explicit limits at ζ = 0.005 and 200 steps a period @claim:vibration-lab/resonance-accuracy', (ctx) => {
    // The physics review's case (2026-12-18): m = 1 kg, k = 100 N/m, c = 0.1 N·s/m (ζ = 0.005),
    // F₀ = 1 N at Ω = ω₀ = 10 rad/s, where the analytic response is X = F₀/(cΩ) = 1 m with a
    // lag of π/2. Error analysis: the warp ε = (Ωh)²/12 = 8.2 × 10⁻⁵ moves the resonance by ε/ζ
    // = 0.016 of its width, so the phase errs by atan(ε/ζ) ≈ 0.016 rad and the amplitude by
    // ½(ε/ζ)² − (Ωh)²/8 ≈ 1 × 10⁻⁴. The limits, 10⁻³ in amplitude and 0.02 rad in phase, are
    // the accuracy the envelope promises at its coarsest resolution, with room over those
    // errors; the transient, exp(−ζω₀t), is 2 × 10⁻⁹ of its start after the 400 s warm-up.
    const p = params({ c: 0.1, driveAmplitude: 1, driveFrequency: 10, x0: 0, v0: 0 });
    expect(p.stepsPerPeriod).toBe(200);
    const exact = response(p, p.driveFrequency);
    const got = steadyState(p, 400, 10);
    expect(engine.diagnostics!(engine.init(p, createRng(1)), p)).toEqual([]);
    claim(ctx, {
      measured: Math.abs(got.X / exact.X - 1),
      tolerance: 1e-3,
      note: 'relative amplitude error',
    });
    claim(ctx, {
      measured: Math.abs(got.phi - exact.phi),
      tolerance: 0.02,
      note: 'phase error, rad',
    });
  });

  it('detunes as predicted at 20 steps a period near a sharp resonance, and says so', () => {
    // Below the envelope (20 steps a period), the review found 0.5194 m against 1 m and a lag
    // of 2.598 rad against π/2. The engine's steady state must still be the closed-form
    // discrete response, and diagnostics must report it.
    const p = params({
      c: 0.1,
      driveAmplitude: 1,
      driveFrequency: 10,
      x0: 0,
      v0: 0,
      stepsPerPeriod: 20,
    });
    const exact = response(p, p.driveFrequency);
    const got = steadyState(p, 400, 10);
    const predicted = steadyResponseError(p);
    expect(got.X / exact.X).toBeGreaterThan(0.51);
    expect(got.X / exact.X).toBeLessThan(0.53);
    expect(Math.abs(Math.abs(got.X / exact.X - 1) - predicted.amplitude)).toBeLessThan(1e-6);
    expect(Math.abs(Math.abs(got.phi - exact.phi) - predicted.phase)).toBeLessThan(1e-6);
    expect(predicted.amplitude).toBeGreaterThan(DETUNING_LIMITS.amplitude);
    const codes = engine.diagnostics!(engine.init(p, createRng(1)), p).map((d) => d.code);
    expect(codes).toContain('resonance-detuning');
    expect(codes).toContain('out-of-envelope');
  });

  it('converges at second order, driven: the error at a fixed time falls as Δt² @claim:vibration-lab/second-order', (ctx) => {
    // Driven below resonance (Ω = 7 rad/s, ω₀ = 10 rad/s) from x₀ = 0.3, v₀ = 2, so the error
    // has a transient and a forced part. The exact solution is the steady response plus the
    // free motion from the difference in starting state.
    const base = params({ c: 1, driveAmplitude: 2, driveFrequency: 7, x0: 0.3, v0: 2 });
    const W = base.driveFrequency;
    const exact = (t: number) => {
      const r = response(base, W);
      const xs0 = r.X * Math.sin(-r.phi);
      const vs0 = r.X * W * Math.cos(-r.phi);
      const free = freeMotion({ ...base, x0: base.x0 - xs0, v0: base.v0 - vs0 }, t);
      return r.X * Math.sin(W * t - r.phi) + free.x;
    };
    const errors = [100, 200, 400].map((spp) => {
      const p = { ...base, stepsPerPeriod: spp };
      const n = 2 * stepsPerDrivePeriod(p); // two drive periods
      const s = run(p, n);
      return Math.abs(s.x - exact(s.t));
    });
    const orders = [Math.log2(errors[0]! / errors[1]!), Math.log2(errors[1]! / errors[2]!)];
    // Error analysis: the next term of the error is about (ω₀h)²/10 of the leading one,
    // 2 × 10⁻⁴ at the coarsest step here, which moves the observed order by under 0.01. The
    // finest error is far above rounding.
    expect(errors[2]!).toBeGreaterThan(1e-9);
    claim(ctx, { measured: orders[0]! - 2, tolerance: 0.01, note: 'order from 100 to 200 steps' });
    claim(ctx, { measured: orders[1]! - 2, tolerance: 0.01, note: 'order from 200 to 400 steps' });
  });

  it('closes its energy ledger to rounding: E − E₀ = driveWork + inputWork − dissipated @claim:vibration-lab/energy-ledger', (ctx) => {
    // Error analysis: in exact arithmetic the update changes E by exactly F̄ Δx − c v̄² h, the
    // amounts tallied. In floating point, x₁ and v₁ each come out within about 6u of their
    // exact values, which moves E = ½ m v² + ½ k x² by up to 2 × 6u of E; the work terms add
    // under 2u of the transfer. E never exceeds the turnover, so each step opens the ledger by
    // at most 16u of the turnover. When the state barely moves from step to step the errors
    // repeat in sign, so the residual can grow linearly: 16u a step is allowed (a sweep of
    // 2,400 random runs found 11u; docs/spikes/vibration-lab.md).
    const STEPS = 20_000;
    const tolerance = STEPS * 16 * U;
    const draw = createRng(testSeed(2));
    let worst = 0;
    for (let r = 0; r < 50; r++) {
      const p = params({
        m: 0.1 * 100 ** draw.next(),
        k: 10_000 ** draw.next(),
        c: r % 5 === 0 ? 0 : 100 * draw.next() ** 3,
        driveAmplitude: r % 7 === 0 ? 0 : 10 * draw.next(),
        driveFrequency: 0.1 * 3000 ** draw.next(),
        x0: draw.uniform(-0.5, 0.5),
        v0: draw.uniform(-5, 5),
        stepsPerPeriod: Math.round(20 * 50 ** draw.next()),
      });
      const rng = createRng(testSeed(3) + r);
      const s = engine.init(p, rng);
      const dt = engine.timestep(p);
      let force = 0;
      for (let i = 0; i < STEPS; i++) {
        if (i % 2000 === 0) force = r % 3 === 0 ? 0 : draw.uniform(-10, 10);
        engine.applyInputs!(s, { force }, p);
        engine.step(s, p, dt, rng);
      }
      const o = engine.observe(s, p);
      worst = Math.max(worst, Math.abs(o.balance) / o.turnover);
    }
    claim(ctx, { measured: worst, tolerance, note: 'relative to the turnover' });
  });

  it.for([
    ['strong overdamping with small steps', { m: 0.1, k: 1, c: 100, stepsPerPeriod: 10_000 }],
    [
      'a long lightly damped drive at resonance',
      { c: 0.1, driveAmplitude: 10, driveFrequency: 10, stepsPerPeriod: 10_000 },
    ],
    [
      'an undamped drive with a changing input force',
      { c: 0, driveAmplitude: 5, driveFrequency: 7, stepsPerPeriod: 200 },
    ],
  ] as const)(
    'closes its energy ledger over 10⁶ steps at a corner: %s @claim:vibration-lab/energy-ledger',
    ([, over], ctx) => {
      // The manifest's bound, 2 × 10⁻⁹ of the turnover for runs of up to 10⁶ steps, tested
      // directly rather than extrapolated from 20,000 steps (the physics review, 2026-12-18).
      const p = params({ x0: 0.3, v0: 1, ...over });
      const rng = createRng(testSeed(4));
      const s = engine.init(p, rng);
      const dt = engine.timestep(p);
      const changing = p.c === 0;
      for (let i = 0; i < 1_000_000; i++) {
        const force = changing ? 10 * Math.sin(i / 5000) : 0;
        engine.applyInputs!(s, { force }, p);
        engine.step(s, p, dt, rng);
      }
      const o = engine.observe(s, p);
      claim(ctx, {
        measured: Math.abs(o.balance) / o.turnover,
        tolerance: engine.manifest.ledgers![0]!.tolerance.bound,
        note: 'relative to the turnover, after 10⁶ steps',
      });
    },
  );
});
