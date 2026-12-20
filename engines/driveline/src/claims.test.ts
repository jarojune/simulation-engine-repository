import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import {
  type DrivelineParams,
  type DrivelineState,
  SCENE,
  driveline as engine,
} from './driveline.js';

/**
 * Driveline's claims (ADR 0017): each test carries one `@claim:driveline/<id>` tag, and
 * `claim()` records its measured error against its tolerance in verification.json. Every
 * tolerance comes from an error analysis written beside it; docs/spikes/driveline.md gives the
 * margins measured.
 *
 * The independent-routes claim against PyChrono is in `reference.test.ts`.
 */

const U = 2 ** -53;

function params(over: Partial<DrivelineParams>): DrivelineParams {
  return { ...defaultParams(engine.params), ...over } as DrivelineParams;
}

/** Run `n` steps of the engine's own timestep, calling `each` after every step. */
function run(
  p: DrivelineParams,
  n: number,
  each?: (s: DrivelineState, i: number) => void,
  setup?: (s: DrivelineState) => void,
) {
  const rng = createRng(testSeed(1));
  const s = engine.init(p, rng);
  setup?.(s);
  const dt = engine.timestep(p);
  for (let i = 1; i <= n; i++) {
    engine.step(s, p, dt, rng);
    each?.(s, i);
  }
  return s;
}

/** A shaft's speed, rad/s. */
function speed(s: DrivelineState, i: number): number {
  return s.ratio[i]! * s.omega[s.group[i]!]!;
}

/**
 * The exact free motion of a damped single-degree-of-freedom oscillator J x″ + c x′ + k x = 0
 * from x₀ at rest, in every regime: x and the third derivative x‴, which sets the midpoint
 * rule's leading error.
 */
function freeMotion(J: number, k: number, c: number, x0: number, t: number) {
  const w0 = Math.sqrt(k / J);
  const zeta = c / (2 * Math.sqrt(k * J));
  const s = zeta * w0;
  let x: number;
  let v: number;
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const B = (s * x0) / wd;
    const e = Math.exp(-s * t);
    const cs = Math.cos(wd * t);
    const sn = Math.sin(wd * t);
    x = e * (x0 * cs + B * sn);
    v = e * (-s * (x0 * cs + B * sn) + wd * (-x0 * sn + B * cs));
  } else if (zeta === 1) {
    const B = w0 * x0;
    const e = Math.exp(-w0 * t);
    x = (x0 + B * t) * e;
    v = (B - w0 * (x0 + B * t)) * e;
  } else {
    const r = w0 * Math.sqrt(zeta * zeta - 1);
    const l1 = -s + r;
    const l2 = -s - r;
    const A = (-l2 * x0) / (l1 - l2);
    const B = x0 - A;
    x = A * Math.exp(l1 * t) + B * Math.exp(l2 * t);
    v = A * l1 * Math.exp(l1 * t) + B * l2 * Math.exp(l2 * t);
  }
  const a = -(k * x + c * v) / J;
  const x3 = -(k * v + c * a) / J;
  return { x, x3 };
}

/**
 * The natural frequencies of the elastic modes of a free chain J₁ –k₁– J₂ –k₂– J₃, rad/s: the
 * roots of ω⁴ − ω² [k₁ (1/J₁ + 1/J₂) + k₂ (1/J₂ + 1/J₃)] + k₁ k₂ (J₁ + J₂ + J₃) / (J₁ J₂ J₃) = 0.
 */
function threeInertiaFrequencies(J1: number, J2: number, J3: number, k1: number, k2: number) {
  const b = k1 * (1 / J1 + 1 / J2) + k2 * (1 / J2 + 1 / J3);
  const c = (k1 * k2 * (J1 + J2 + J3)) / (J1 * J2 * J3);
  const d = Math.sqrt(b * b - 4 * c);
  return [Math.sqrt((b - d) / 2), Math.sqrt((b + d) / 2)];
}

/**
 * The discrete angular frequency of a run in one mode, from the recurrence the midpoint rule
 * gives it: q_{k+1} + q_{k−1} = 2 cos(φ) q_k, with φ the angle the mode turns in a step, fitted
 * by least squares over every sample. Returns φ / h.
 */
function discreteFrequency(q: readonly number[], h: number): number {
  // Fitted as 1 − cos φ = (2 q_k − q_{k+1} − q_{k−1}) / (2 q_k), from second differences,
  // which keeps its precision when φ is small; then φ = 2 asin(√((1 − cos φ)/2)).
  let num = 0;
  let den = 0;
  for (let k = 1; k < q.length - 1; k++) {
    num += q[k]! * (2 * q[k]! - q[k + 1]! - q[k - 1]!);
    den += 2 * q[k]! * q[k]!;
  }
  return (2 * Math.asin(Math.sqrt(num / den / 2))) / h;
}

describe('Driveline: claims', () => {
  it.for([
    // [label, J1, J2, n, drive, load]
    ['the gear-pair preset, 4 : 1', 0.5, 2, 4, 10, 0],
    ['a step-up gear, 1 : 4, against a load', 1, 0.1, 0.25, 50, 30],
    ['first gear to a car, 14 : 1, against a load', 0.2, 135, 14, 200, 1500],
    ['a reversed torque, 2.5 : 1', 3, 7, 2.5, -40, 5],
  ] as const)(
    'accelerates a gear pair at α₁ = (T − T_L/n) / (J₁ + J₂/n²), exactly: %s @claim:driveline/gear-pair',
    ([, J1, J2, n, T, TL], ctx) => {
      const p = params({
        scene: SCENE.gearPair,
        J1,
        J2,
        gearRatio: n,
        driveTorque: T,
        loadTorque: TL,
        omega0: 0,
      });
      const alpha = (T - TL / n) / (J1 + J2 / (n * n));
      const N = 1000;
      let worst = 0;
      let ratio = 0;
      run(p, N, (s) => {
        const w1 = speed(s, 0);
        worst = Math.max(worst, Math.abs(w1 / s.t / alpha - 1));
        ratio = Math.max(ratio, Math.abs(speed(s, 1) * n - w1) / Math.abs(w1));
      });
      // Error analysis: under constant torques the midpoint rule integrates ω′ = α exactly, so
      // only rounding is left. Each step's solve rounds α h by a few units, and the running sum
      // ω and the time t each gather at most one unit a step: N × 8u bounds the relative error.
      const tolerance = N * 8 * U;
      expect(ratio).toBeLessThan(8 * U);
      claim(ctx, { measured: worst, tolerance, note: 'largest |ω₁ / (α t) − 1| over 1,000 steps' });
    },
  );

  it.for([
    ['two-inertia rig', 'two'],
    ['three-inertia rig, first mode', 'three-1'],
    ['three-inertia rig, second mode', 'three-2'],
    ['engine line, clutch locked, through the 14 : 1 gear', 'line'],
  ] as const)(
    'rings at the analytic natural frequency within the midpoint rule’s predicted warp: %s @claim:driveline/natural-frequency',
    ([, which], ctx) => {
      let p: DrivelineParams;
      let omega: number;
      let setup: ((s: DrivelineState) => void) | undefined;
      if (which === 'two') {
        p = params({ scene: SCENE.twoInertia, J1: 1, J2: 2, k1: 1000, c1: 0, twist0: 0.05 });
        omega = Math.sqrt((1000 * 3) / 2);
      } else if (which === 'line') {
        // Locked, the engine and gearbox turn as one inertia, (J₁ + J₂) n² referred to the wheel.
        const [J1, J2, J3, n, k] = [0.2, 0.02, 135, 14, 10_000];
        p = params({
          scene: SCENE.engineLine,
          J1,
          J2,
          J3,
          gearRatio: n,
          k1: k,
          c1: 0,
          clutchCapacity: 2000,
          clutch: 1,
          twist0: 0.01,
        });
        const Ja = (J1 + J2) * n * n;
        omega = Math.sqrt((k * (Ja + J3)) / (Ja * J3));
      } else {
        const [J1, J2, J3, k1, k2] = [1, 0.5, 2, 1000, 2000];
        p = params({ scene: SCENE.threeInertia, J1, J2, J3, k1, k2, c1: 0, c2: 0, twist0: 0 });
        omega = threeInertiaFrequencies(J1, J2, J3, k1, k2)[which === 'three-1' ? 0 : 1]!;
        // Start in the mode alone: angles in the mode's shape v, at rest. From the first row of
        // K v = ω² M v, v₂ = 1 − J₁ ω² / k₁; an elastic mode carries no momentum, so
        // J₁ + J₂ v₂ + J₃ v₃ = 0 gives v₃. (Here the first mode holds shaft 2 still.)
        const v2 = 1 - (J1 * omega * omega) / k1;
        const v3 = -(J1 + J2 * v2) / J3;
        const A = 0.01;
        setup = (s) => {
          s.twist[0] = A * (1 - v2);
          s.twist[1] = A * (v2 - v3);
        };
      }
      p = { ...p, stepsPerPeriod: 1000 };
      const h = engine.timestep(p);
      const n = Math.round((20 * 2 * Math.PI) / omega / h); // 20 periods
      const q: number[] = [];
      run(
        p,
        n,
        (s) => {
          q.push(s.twist[0]!);
          if (s.clutchA >= 0) expect(s.locked).toBe(1);
        },
        setup,
      );
      const measured = discreteFrequency(q, h);
      // Error analysis: on an undamped linear system the midpoint rule keeps each mode apart
      // and turns it by exactly φ = 2 atan(ω h / 2) a step, so the run's frequency is
      // (2/h) atan(ω h/2), short of ω by (ω h)² / 12 of ω to leading order. The bound allows
      // 1 % over that warp, and 10⁻¹² of ω for rounding in the fit.
      const warp = omega - (2 / h) * Math.atan((omega * h) / 2);
      const error = Math.abs(measured - omega);
      expect(error).toBeGreaterThan(0.99 * warp);
      claim(ctx, {
        measured: error / omega,
        tolerance: (1.01 * warp) / omega + 1e-12,
        note: 'relative error of the frequency over 20 periods, 1,000 steps a period',
      });
    },
  );

  it.for([
    ['underdamped (ζ = 0.05)', 0.05],
    ['critically damped', 1],
    ['overdamped (ζ = 2.5)', 2.5],
  ] as const)(
    'releases a twisted two-inertia rig along the exact damped free decay, %s, within the midpoint rule’s predicted error @claim:driveline/damped-twist',
    ([, zeta], ctx) => {
      // The elastic mode of two free shafts is a single oscillator of the reduced inertia
      // J₁ J₂ / (J₁ + J₂) (zero momentum: the rigid mode stays at rest), so Vibration Lab's
      // free-decay claim carries over in rotation.
      const [J1, J2, k, x0] = [1, 2, 1000, 0.05];
      const Jr = (J1 * J2) / (J1 + J2);
      const c = zeta * 2 * Math.sqrt(k * Jr);
      const p = params({
        scene: SCENE.twoInertia,
        J1,
        J2,
        k1: k,
        c1: c,
        twist0: x0,
        stepsPerPeriod: 1000,
      });
      const dt = engine.timestep(p);
      const n = Math.round((10 * 2 * Math.PI) / Math.sqrt(k / Jr) / dt); // 10 natural periods
      // Error analysis (Vibration Lab's free-decay claim): each step applies (1 + Ah/2)/(1 −
      // Ah/2) = exp(Ah + (Ah)³/12 + O(h⁵)) to the mode's state, so after time t the error is
      // t h²/12 · x‴(t) to leading order, in every regime. The bound allows 1 % for the next
      // terms and n · 4u of the amplitude for rounding.
      let worst = 0;
      let predicted = 0;
      run(p, n, (s) => {
        const e = freeMotion(Jr, k, c, x0, s.t);
        worst = Math.max(worst, Math.abs(s.twist[0]! - e.x));
        predicted = Math.max(predicted, Math.abs(((s.t * dt * dt) / 12) * e.x3));
      });
      const tolerance = 1.01 * predicted + n * 4 * U * x0;
      expect(worst).toBeGreaterThan(0.99 * predicted);
      claim(ctx, {
        measured: worst,
        tolerance,
        note: 'largest |φ − φ_exact| over 10 periods, rad',
      });
    },
  );

  it.for([
    // [label, J1, J2, drive, load, capacity, ω0, maxTimestep]
    ['the clutch-lockup preset', 0.25, 1, 20, 0, 100, 200, 1e-3],
    ['against a load', 1, 3, 50, 20, 150, 300, 1e-3],
    ['turning backwards, no drive, fine steps', 0.05, 0.5, 0, 5, 30, -100, 1e-4],
  ] as const)(
    'locks up at the analytic time under constant torques, then turns at the analytic speed: %s @claim:driveline/clutch-lockup',
    ([, J1, J2, T, TL, C, w0, maxTimestep], ctx) => {
      const p = params({
        scene: SCENE.clutch,
        J1,
        J2,
        driveTorque: T,
        loadTorque: TL,
        clutchCapacity: C,
        clutch: 1,
        omega0: w0,
        maxTimestep,
      });
      // While slipping, the clutch passes its capacity against the slip: shaft 1 accelerates
      // at (T − σC)/J₁ and shaft 2 at (σC − T_L)/J₂, σ the sign of the slip, so the slip
      // closes at a = α₂ − α₁ and the speeds meet at t* = ω₀ / a. Locked, both turn at
      // (J₁ ω₀ + (T − T_L) t) / (J₁ + J₂), which needs a clutch torque
      // (J₂ T + J₁ T_L) / (J₁ + J₂) within the capacity, as in every case here.
      const sigma = Math.sign(w0);
      const a = (sigma * C - TL) / J2 - (T - sigma * C) / J1;
      const tStar = w0 / a;
      expect(tStar).toBeGreaterThan(0);
      expect(Math.abs((J2 * T + J1 * TL) / (J1 + J2))).toBeLessThan(C);
      const h = engine.timestep(p);
      const N = Math.ceil((2 * tStar) / h);
      let tLock = NaN;
      let worstSlip = 0;
      let worstLocked = 0;
      run(p, N, (s) => {
        const w1 = speed(s, 0);
        const w2 = speed(s, 1);
        if (s.locked && Number.isNaN(tLock)) tLock = s.t;
        if (!Number.isNaN(tLock)) {
          expect(s.locked).toBe(1);
          const w = (J1 * w0 + (T - TL) * s.t) / (J1 + J2);
          worstLocked = Math.max(
            worstLocked,
            Math.abs(w1 - w) / Math.abs(w0),
            Math.abs(w2 - w) / Math.abs(w0),
          );
        } else {
          const e1 = w0 + ((T - sigma * C) / J1) * s.t;
          const e2 = ((sigma * C - TL) / J2) * s.t;
          worstSlip = Math.max(
            worstSlip,
            Math.abs(w1 - e1) / Math.abs(w0),
            Math.abs(w2 - e2) / Math.abs(w0),
          );
        }
      });
      const s = run(p, N);
      // Error analysis: under constant torques the midpoint rule is exact, so the speeds while
      // slipping are exact to rounding. The clutch locks at the end of the first step whose
      // locking torque is within the capacity, the step in which the slip would cross zero,
      // so the lock lands at most one step after t*. Once locked, the shared speed follows
      // from the momentum, which every step changes by exactly (T − T_L) h, so it too is exact
      // to rounding. Rounding: N × 8u of ω₀.
      claim(ctx, { measured: tLock - tStar, tolerance: h, note: 'lock-up time less t*, s' });
      claim(ctx, {
        measured: Math.max(worstSlip, worstLocked),
        tolerance: N * 8 * U,
        note: 'largest speed error relative to ω₀, slipping and locked',
      });
      // The heat: C |ω₀| t*/2 while the slip closes linearly. The engine's is exact but for
      // the locking step, which holds the locking torque Λ*/h ≤ C instead of C for the part
      // of the step after t*; it differs by at most C a h²/2.
      const heat = (C * Math.abs(w0) * tStar) / 2;
      claim(ctx, {
        measured: Math.abs(s.clutchLoss - heat),
        tolerance: (C * Math.abs(a) * h * h) / 2 + N * 8 * U * heat,
        note: 'energy lost in the clutch less C |ω₀| t*/2, J',
      });
    },
  );

  /** A random run's params, drawn across every param's whole range. */
  function randomParams(draw: ReturnType<typeof createRng>, r: number): DrivelineParams {
    const logU = (lo: number, hi: number) => lo * (hi / lo) ** draw.next();
    return params({
      scene: r % 5,
      J1: logU(0.001, 1000),
      J2: logU(0.001, 1000),
      J3: logU(0.001, 1000),
      k1: logU(1, 1e6),
      k2: logU(1, 1e6),
      c1: r % 4 === 0 ? 0 : 1000 * draw.next() ** 3,
      c2: r % 3 === 0 ? 0 : 1000 * draw.next() ** 3,
      gearRatio: logU(0.1, 20),
      clutchCapacity: 2000 * draw.next(),
      driveTorque: draw.uniform(-1000, 1000),
      loadTorque: draw.uniform(-5000, 5000),
      clutch: draw.next(),
      omega0: draw.uniform(-1000, 1000),
      twist0: draw.uniform(-1, 1),
      stepsPerPeriod: Math.round(20 * 50 ** draw.next()),
      maxTimestep: logU(1e-5, 0.01),
    });
  }

  /** Run random runs with inputs changing every 2,000 steps; the worst of each ledger. */
  function randomRuns(runs: number, steps: number, seed: number, torques: boolean) {
    const draw = createRng(testSeed(seed));
    let energy = 0;
    let momentum = 0;
    for (let r = 0; r < runs; r++) {
      const p = randomParams(draw, r);
      const rng = createRng(testSeed(seed + 1) + r);
      const s = engine.init(p, rng);
      const dt = engine.timestep(p);
      const inputs = { driveTorque: 0, loadTorque: 0, clutch: p.clutch };
      for (let i = 0; i < steps; i++) {
        if (i % 2000 === 0) {
          inputs.driveTorque = torques ? draw.uniform(-1000, 1000) : 0;
          inputs.loadTorque = torques ? draw.uniform(-5000, 5000) : 0;
          inputs.clutch = draw.next();
          engine.applyInputs!(s, inputs, p);
        }
        engine.step(s, p, dt, rng);
      }
      const o = engine.observe(s, p);
      if (!torques) {
        expect(o.driveImpulse).toBe(0);
        expect(o.loadImpulse).toBe(0);
      }
      energy = Math.max(energy, Math.abs(o.balance) / o.turnover);
      momentum = Math.max(momentum, Math.abs(o.momentumBalance) / o.momentumTurnover);
    }
    return { energy, momentum };
  }

  it('closes its energy ledger to rounding: E − E₀ = driveWork + loadWork − damperLoss − clutchLoss @claim:driveline/energy-ledger', (ctx) => {
    // Error analysis: in exact arithmetic each step changes E by exactly the work tallied:
    // every torque is held through the step and acts on mean speeds, and each spring's torque
    // is taken at its mean twist. In floating point the solve leaves each speed within a few
    // units of its exact value, which moves each term of E by a few units of E; the work terms
    // add a few units of each transfer. E never exceeds the turnover, so each step opens the
    // ledger by a few units of the turnover; when the state barely moves the errors repeat in
    // sign, so the residual can grow linearly. 16u a step is allowed, as for Vibration Lab
    // (docs/spikes/driveline.md gives the sweep).
    const STEPS = 20_000;
    const { energy } = randomRuns(50, STEPS, 2, true);
    claim(ctx, { measured: energy, tolerance: STEPS * 16 * U, note: 'relative to the turnover' });
  });

  it('keeps its angular momentum, referred to shaft 1, where no external torque acts, to rounding @claim:driveline/angular-momentum', (ctx) => {
    // Error analysis: springs, dampers and the clutch act in equal and opposite pairs, and a
    // gear's torques n τ on its output and τ on its input cancel once the output's momentum is
    // referred through the ratio, so in exact arithmetic L = Σ w J ω does not change at all
    // without a drive or load. Rounding as for the energy: each step moves L by a few units
    // of the momentum turnover, which bounds every shaft's weighted momentum. 16u a step.
    const STEPS = 20_000;
    const { momentum } = randomRuns(50, STEPS, 4, false);
    claim(ctx, {
      measured: momentum,
      tolerance: STEPS * 16 * U,
      note: 'relative to the momentum turnover, no torques',
    });
  });

  it('closes its angular momentum ledger to rounding under drive and load: L − L₀ = driveImpulse + loadImpulse @claim:driveline/angular-momentum', (ctx) => {
    const STEPS = 20_000;
    const { momentum } = randomRuns(50, STEPS, 2, true);
    claim(ctx, {
      measured: momentum,
      tolerance: STEPS * 16 * U,
      note: 'relative to the momentum turnover',
    });
  });

  it.for([
    [
      'engine line, clutch slipping, small steps',
      {
        ...engineLine(),
        clutchCapacity: 50,
        clutch: 1,
        omega0: 900,
        driveTorque: 100,
        loadTorque: 300,
        stepsPerPeriod: 10_000,
      },
    ],
    [
      'three-inertia rig, stiff and undamped, drive reversing',
      {
        scene: SCENE.threeInertia,
        J1: 0.01,
        J2: 0.02,
        J3: 0.05,
        k1: 1e6,
        k2: 1e5,
        c1: 0,
        c2: 0,
        twist0: 0.5,
        omega0: 1000,
      },
    ],
    [
      'gear pair against a load',
      {
        scene: SCENE.gearPair,
        J1: 0.2,
        J2: 135,
        gearRatio: 14,
        driveTorque: 300,
        loadTorque: 1000,
      },
    ],
  ] as const)(
    'closes both ledgers over 10⁶ steps at a corner: %s @claim:driveline/energy-ledger',
    ([label, over], ctx) => {
      const p = params(over);
      const rng = createRng(testSeed(5));
      const s = engine.init(p, rng);
      const dt = engine.timestep(p);
      const reversing = label.includes('reversing');
      for (let i = 0; i < 1_000_000; i++) {
        if (reversing && i % 1000 === 0)
          engine.applyInputs!(
            s,
            { driveTorque: 500 * Math.sin(i / 50_000), loadTorque: 0, clutch: 1 },
            p,
          );
        engine.step(s, p, dt, rng);
      }
      const o = engine.observe(s, p);
      const [energyLedger, momentumLedger] = engine.manifest.ledgers!;
      claim(ctx, {
        measured: Math.abs(o.balance) / o.turnover,
        tolerance: energyLedger!.tolerance.bound,
        note: 'energy, relative to the turnover, after 10⁶ steps',
      });
      // The momentum ledger is checked here too, against its own bound.
      expect(Math.abs(o.momentumBalance) / o.momentumTurnover).toBeLessThan(
        momentumLedger!.tolerance.bound,
      );
    },
  );

  it.for([
    [
      'three-inertia rig, damped and driven',
      {
        scene: SCENE.threeInertia,
        J1: 1,
        J2: 0.5,
        J3: 2,
        k1: 1000,
        k2: 2000,
        c1: 2,
        c2: 1,
        twist0: 0.05,
        driveTorque: 20,
        loadTorque: 5,
      },
      'locked-free',
    ],
    [
      'engine line, clutch locked throughout',
      {
        ...engineLine(),
        c1: 2,
        clutchCapacity: 2000,
        clutch: 1,
        omega0: 0,
        twist0: 0.02,
        driveTorque: 100,
        loadTorque: 300,
      },
      'locked',
    ],
    [
      'engine line, clutch slipping throughout',
      {
        ...engineLine(),
        c1: 2,
        clutchCapacity: 50,
        clutch: 1,
        omega0: 500,
        twist0: 0.02,
        driveTorque: 100,
        loadTorque: 300,
      },
      'slipping',
    ],
  ] as const)(
    'converges at second order where the motion is smooth: %s @claim:driveline/second-order',
    ([, over, clutchState], ctx) => {
      // Four resolutions, each halving the step, over the same time. The order is estimated
      // from successive differences, so no reference solution is needed: with D the largest
      // gap between two resolutions over the 2,000 times the coarsest one samples,
      // p = log₂(D₁₀₀,₂₀₀ / D₂₀₀,₄₀₀). (The largest gap, not the gap at one time: at a single
      // time an oscillating error can pass near zero.)
      const base = params(over);
      const traces = [100, 200, 400, 800].map((spp, i) => {
        const p = { ...base, stepsPerPeriod: spp, maxTimestep: 0.01 };
        const every = 2 ** i;
        const speeds: number[] = [];
        const twists: number[] = [];
        run(p, 2000 * every, (st, k) => {
          if (clutchState === 'locked') expect(st.locked).toBe(1);
          if (clutchState === 'slipping') expect(st.locked).toBe(0);
          if (k % every !== 0) return;
          // The last shaft: while the clutch slips, shaft 1 turns under constant torques
          // alone, which the method integrates exactly, so it would show no order at all.
          speeds.push(speed(st, st.shown[2]! >= 0 ? st.shown[2]! : st.shown[1]!));
          twists.push(st.twist[0]!);
        });
        return [speeds, twists] as const;
      });
      // Error analysis: the next term of the error is about (ω h)² / 10 of the leading one,
      // under 4 × 10⁻³ at the coarsest step here (100 steps a period of the bound on the
      // fastest rate), which moves an observed order by under 0.01; the gaps are far above
      // rounding. Both the last shaft's speed and the first spring's twist are checked.
      for (const [c, label] of [
        [0, 'speed of the last shaft'],
        [1, 'twist of spring 1'],
      ] as const) {
        const d = [0, 1, 2].map((i) => {
          const a = traces[i]![c];
          const b = traces[i + 1]![c];
          let m = 0;
          for (let k = 0; k < a.length; k++) m = Math.max(m, Math.abs(a[k]! - b[k]!));
          return m;
        });
        expect(d[2]!).toBeGreaterThan(1e-10);
        claim(ctx, {
          measured: Math.log2(d[0]! / d[1]!) - 2,
          tolerance: 0.01,
          note: `${label}: order from 100–200 to 200–400`,
        });
        claim(ctx, {
          measured: Math.log2(d[1]! / d[2]!) - 2,
          tolerance: 0.01,
          note: `${label}: order from 200–400 to 400–800`,
        });
      }
    },
  );
});

/** The vehicle-launch preset's params, a starting point for the engine-line cases. */
function engineLine(): Partial<DrivelineParams> {
  return engine.manifest.presets!.find((p) => p.id === 'vehicle-launch')!
    .params as Partial<DrivelineParams>;
}
