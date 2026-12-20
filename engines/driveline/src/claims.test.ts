import { createRng, defaultParams } from '@simengr/kernel';
import { claim } from '@simengr/verify/conformance';
import { testSeed } from '@simengr/verify/seeds';
import { describe, expect, it } from 'vitest';
import {
  type DrivelineInputs,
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

/**
 * The exact motion of two shafts joined by a Coulomb clutch of capacity C under constant drive
 * T on shaft 1 and load T_L against shaft 2, from ω₁ = ω₀, ω₂ = 0: ω₁, ω₂ and the heat at
 * time t. Piecewise uniformly accelerated. While slipping with sign σ, shaft 1 accelerates at
 * (T − σC)/J₁ and shaft 2 at (σC − T_L)/J₂ until the slip reaches zero; there the clutch holds
 * if the torque that locks it, (J₂ T + J₁ T_L)/(J₁ + J₂), is within C (both then accelerate at
 * (T − T_L)/(J₁ + J₂)), and otherwise slips the way the free shafts would part.
 */
function exactClutch(
  J1: number,
  J2: number,
  T: number,
  TL: number,
  C: number,
  w0: number,
  t: number,
) {
  let w1 = w0;
  let w2 = 0;
  let time = 0;
  let heat = 0;
  for (let phase = 0; phase < 4; phase++) {
    const slip = w1 - w2;
    if (slip === 0 && Math.abs((J2 * T + J1 * TL) / (J1 + J2)) <= C) {
      const a = (T - TL) / (J1 + J2);
      return { w1: w1 + a * (t - time), w2: w2 + a * (t - time), heat };
    }
    const sigma = slip !== 0 ? Math.sign(slip) : Math.sign(T / J1 + TL / J2);
    const a1 = (T - sigma * C) / J1;
    const a2 = (sigma * C - TL) / J2;
    const r = a1 - a2;
    let end = t;
    if (slip !== 0 && sigma * r < 0) end = Math.min(t, time - slip / r);
    const d = end - time;
    heat += C * Math.abs(slip * d + (r * d * d) / 2);
    w1 += a1 * d;
    w2 += a2 * d;
    time = end;
    if (time >= t) break;
    w2 = w1; // the slip has reached zero
  }
  return { w1, w2, heat };
}

describe('Driveline: claims', () => {
  it.for([
    // [label, J1, J2, n, drive, load, ω0]
    ['the gear-pair preset, 4 : 1', 0.5, 2, 4, 10, 0, 0],
    ['a step-up gear, 1 : 4, against a load', 1, 0.1, 0.25, 50, 30, 0],
    ['first gear to a car, 14 : 1, against a load', 0.2, 135, 14, 200, 1500, 0],
    ['a reversed torque, 2.5 : 1', 3, 7, 2.5, -40, 5, 0],
    // The load acts in a fixed sense (physics review point 4, kept by the owner): against the
    // last shaft's positive sense whichever way it turns, as a hill does.
    ['a load larger than the drive, from rest: rolls backwards', 0.5, 2, 4, 10, 100, 0],
    ['turning backwards against the load: the load does positive work', 0.5, 2, 4, 10, 20, -50],
    ['turning forwards, load and drive balanced: no acceleration at all', 0.5, 2, 4, 10, 40, 30],
    ['turning backwards, load and drive balanced: no acceleration at all', 0.5, 2, 4, 10, 40, -30],
  ] as const)(
    'accelerates a gear pair at α₁ = (T − T_L/n) / (J₁ + J₂/n²), exactly, whichever way it turns: %s @claim:driveline/gear-pair',
    ([, J1, J2, n, T, TL, w0], ctx) => {
      const p = params({
        scene: SCENE.gearPair,
        J1,
        J2,
        gearRatio: n,
        driveTorque: T,
        loadTorque: TL,
        omega0: w0,
      });
      const alpha = (T - TL / n) / (J1 + J2 / (n * n));
      const N = 1000;
      const h = engine.timestep(p);
      // The error is measured against the motion's own scale, |ω₀| + |α| t at the end, so
      // that a case with no acceleration at all is measured as strictly as the others.
      const scale = Math.abs(w0) + Math.abs(alpha) * N * h;
      let worst = 0;
      let ratio = 0;
      let work = 0;
      run(p, N, (s) => {
        const w1 = speed(s, 0);
        worst = Math.max(worst, Math.abs(w1 - (w0 + alpha * s.t)) / scale);
        ratio = Math.max(ratio, Math.abs(speed(s, 1) * n - w1) / scale);
        // The load's work: −T_L ∫ ω₂ dt, ω₂ = (ω₀ + α t)/n, so positive while the output
        // turns backwards against a positive load.
        const exact = (-TL * (w0 * s.t + (alpha * s.t * s.t) / 2)) / n;
        work = Math.max(work, Math.abs(s.loadWork - exact) / Math.max(s.turnover, 1e-300));
      });
      // Error analysis: under constant torques the midpoint rule integrates ω′ = α exactly, so
      // only rounding is left. Each step's solve rounds α h by a few units, and the running sum
      // ω and the time t each gather at most one unit a step: N × 8u of the motion's scale
      // bounds the error. The load's work is exact too, to N × 8u of the turnover.
      const tolerance = N * 8 * U;
      expect(ratio).toBeLessThan(8 * U);
      expect(work).toBeLessThan(tolerance);
      if (w0 < 0 && TL > 0) expect(run(p, 10).loadWork).toBeGreaterThan(0);
      claim(ctx, {
        measured: worst,
        tolerance,
        note: 'largest |ω₁ − (ω₀ + α t)| over 1,000 steps, relative to |ω₀| + |α| t',
      });
    },
  );

  it.for([
    ['two-inertia rig', 'two', 1000],
    ['three-inertia rig, first mode', 'three-1', 1000],
    ['three-inertia rig, second mode', 'three-2', 1000],
    ['engine line, clutch locked, through the 14 : 1 gear', 'line', 1000],
    // The resolution a host gets without asking (physics review, issue 91).
    ['two-inertia rig, at the default 200 steps a period', 'two', 200],
    ['engine line, clutch locked, at the default 200 steps a period', 'line', 200],
  ] as const)(
    'rings at the analytic natural frequency within the midpoint rule’s predicted warp: %s @claim:driveline/natural-frequency',
    ([, which, spp], ctx) => {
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
      p = { ...p, stepsPerPeriod: spp };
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
        note: `relative error of the frequency over 20 periods, ${spp} steps a period`,
      });
    },
  );

  it.for([
    ['underdamped (ζ = 0.05)', 0.05, 1000],
    ['critically damped', 1, 1000],
    ['overdamped (ζ = 2.5)', 2.5, 1000],
    ['underdamped (ζ = 0.05), at the default 200 steps a period', 0.05, 200],
  ] as const)(
    'releases a twisted two-inertia rig along the exact damped free decay, %s, within the midpoint rule’s predicted error @claim:driveline/damped-twist',
    ([, zeta, spp], ctx) => {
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
        stepsPerPeriod: spp,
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
      // slipping are exact to rounding. The step in which the slip reaches zero is split
      // there (to the last bit of the time), so the lock lands at t* within the step that
      // reports it first: tLock, the end of that step, is at most one step after t*. Once
      // locked, the shared speed follows from the momentum, which every step changes by
      // exactly (T − T_L) h, so it too is exact to rounding. Rounding: N × 8u of ω₀. (Before
      // the physics review, issue 91, the lock landed on the end of the step; one step is
      // still the bound the owner accepted, and `slip-events` checks the exact timing.)
      claim(ctx, { measured: tLock - tStar, tolerance: h, note: 'lock-up time less t*, s' });
      claim(ctx, {
        measured: Math.max(worstSlip, worstLocked),
        tolerance: N * 8 * U,
        note: 'largest speed error relative to ω₀, slipping and locked',
      });
      // The heat: C |ω₀| t*/2 while the slip closes linearly. With the step split at t* the
      // engine's is exact to rounding; the bound kept from before the split, C a h²/2 (the
      // locking step holding Λ*/h ≤ C through the part of the step after t*), still holds.
      const heat = (C * Math.abs(w0) * tStar) / 2;
      claim(ctx, {
        measured: Math.abs(s.clutchLoss - heat),
        tolerance: (C * Math.abs(a) * h * h) / 2 + N * 8 * U * heat,
        note: 'energy lost in the clutch less C |ω₀| t*/2, J',
      });
    },
  );

  it.for(
    (
      [
        // [label, J1, J2, drive, load, capacity × engagement, ω0 of shaft 1, steps]
        [
          'the review’s counterexample: slip reverses and keeps slipping',
          1,
          1,
          -700,
          -700,
          100,
          1,
          200,
        ],
        ['the same, mirrored: slip of the other sign', 1, 1, 700, 700, 100, -1, 200],
        ['the drive hastens a lock-up', 1, 1, -300, 300, 100, 1, 200],
        ['a lock-up within the first step', 1, 1, 0, 0, 100, 0.01, 50],
        [
          'breakaway from rest just past the capacity (holding torque 1.001 C)',
          1,
          3,
          133.4666667,
          0,
          100,
          0,
          500,
        ],
        [
          'held at rest just within the capacity (holding torque 0.999 C)',
          1,
          3,
          133.2,
          0,
          100,
          0,
          500,
        ],
        ['clutch open: no torque, no heat', 0.5, 2, 10, -3, 0, 5, 200],
      ] as const
    ).flatMap(([label, ...rest]) =>
      [1e-3, 1e-4].map((h) => [`${label}, h = ${h} s`, ...rest, h] as const),
    ),
  )(
    'locks, breaks away and reverses its slip where the exact motion does, under constant torques: %s @claim:driveline/slip-events',
    ([, J1, J2, T, TL, C, w0, N, h], ctx) => {
      const p = params({
        scene: SCENE.clutch,
        J1,
        J2,
        driveTorque: T,
        loadTorque: TL,
        clutchCapacity: C === 0 ? 100 : C,
        clutch: C === 0 ? 0 : 1,
        omega0: w0,
        maxTimestep: h,
      });
      expect(engine.timestep(p)).toBe(h);
      // The exact motion is piecewise uniformly accelerated: see `exactClutch`. Its scale:
      // the speeds' largest size over the run.
      let scale = Math.abs(w0);
      let worst = 0;
      let heat = 0;
      let heatScale = 0;
      run(p, N, (s) => {
        const e = exactClutch(J1, J2, T, TL, C, w0, s.t);
        scale = Math.max(scale, Math.abs(e.w1), Math.abs(e.w2));
        worst = Math.max(worst, Math.abs(speed(s, 0) - e.w1), Math.abs(speed(s, 1) - e.w2));
        heat = Math.max(heat, Math.abs(s.clutchLoss - e.heat));
        heatScale = Math.max(heatScale, s.turnover);
      });
      // Error analysis: between events the torques are constant and the midpoint rule is
      // exact. The step in which the slip reaches zero is split where it does, found by
      // bisection to the last bit of the time, so each event is placed to rounding of h and
      // the speeds after it are exact to rounding. Rounding: N × 16u of the speeds' scale
      // (each step rounds a few times, and the bisection's time a few more), and N × 16u of
      // the turnover for the heat. The old method, which held one torque through the step,
      // made −0.04 J of heat in the first step of the counterexample (issue 91).
      claim(ctx, {
        measured: worst / scale,
        tolerance: N * 16 * U,
        note: 'largest speed error over the run, relative to the largest speed',
      });
      expect(heat).toBeLessThanOrEqual(N * 16 * U * heatScale);
      if (C === 0) expect(heat).toBe(0);
    },
  );

  it('never makes negative heat: the clutch’s loss grows in every step, whatever the torques, engagement and step, through repeated stick-slip @claim:driveline/clutch-passivity', (ctx) => {
    // Coulomb friction opposes the slip, so the heat it makes, ∫ T |slip| dt, never falls.
    // The engine books Λ × (mean slip) for each part of a step; that is non-negative when Λ has
    // the sign of the slip at both ends of the part, which splitting the step where the slip
    // reaches zero ensures. Runs: both clutch scenes across every param's range, the inputs
    // changed every 1, 3, 20 or 200 steps (engagement 0, 1, 10⁻⁶ or random; torques of both
    // signs), and every step checked, with both ledgers.
    const draw = createRng(testSeed(21));
    const logU = (lo: number, hi: number) => lo * (hi / lo) ** draw.next();
    const [energyLedger, momentumLedger] = engine.manifest.ledgers!;
    let worst = 0;
    let steps = 0;
    let locks = 0;
    let breaks = 0;
    let signs = 0;
    const check = (
      p: DrivelineParams,
      n: number,
      inputs: (i: number) => DrivelineInputs | null,
    ) => {
      const rng = createRng(testSeed(22) + steps);
      const s = engine.init(p, rng);
      const dt = engine.timestep(p);
      for (let i = 0; i < n; i++) {
        const next = inputs(i);
        if (next) engine.applyInputs!(s, next, p);
        const q0 = s.clutchLoss;
        const was = s.locked;
        engine.step(s, p, dt, rng);
        steps++;
        if (s.locked !== was) {
          if (s.locked) locks++;
          else breaks++;
        }
        const slip = speed(s, s.clutchA) - speed(s, s.clutchB);
        if (slip !== 0) signs |= slip > 0 ? 1 : 2;
        // Rounding: a step that holds a lock books Λ × a mean slip that is the rounding of
        // the lock, x + Λy (x the free end speeds, y the response to a unit impulse), so a few
        // units of |Λ| times the speeds before the impulse, |ω_end| + |Λy| on each side, which
        // can far exceed the speeds after it.
        const L = Math.abs(s.clutchTorque * dt);
        const before =
          Math.abs(speed(s, s.clutchA)) +
          Math.abs(speed(s, s.clutchB)) +
          2 *
            L *
            (Math.abs(s.ratio[s.clutchA]! * s.y[s.group[s.clutchA]!]!) +
              Math.abs(s.ratio[s.clutchB]! * s.y[s.group[s.clutchB]!]!));
        const dq = s.clutchLoss - q0;
        if (dq < 0) worst = Math.max(worst, -dq / (L * before));
        const o = engine.observe(s, p);
        expect(Math.abs(o.balance)).toBeLessThanOrEqual(energyLedger!.tolerance.bound * o.turnover);
        expect(Math.abs(o.momentumBalance)).toBeLessThanOrEqual(
          momentumLedger!.tolerance.bound * o.momentumTurnover,
        );
      }
    };
    for (let r = 0; r < 120; r++) {
      const p = params({
        scene: r % 2 === 0 ? SCENE.clutch : SCENE.engineLine,
        J1: logU(0.001, 1000),
        J2: logU(0.001, 1000),
        J3: logU(0.001, 1000),
        k1: logU(1, 1e6),
        c1: r % 4 === 1 ? 0 : 1000 * draw.next() ** 3,
        gearRatio: logU(0.1, 20),
        clutchCapacity: 2000 * draw.next(),
        omega0: draw.uniform(-1000, 1000),
        stepsPerPeriod: Math.round(20 * 500 ** draw.next()),
        maxTimestep: logU(1e-5, 0.01),
      });
      const every = [1, 3, 20, 200][r % 4]!;
      check(p, 2000, (i) =>
        i % every === 0
          ? {
              driveTorque: draw.uniform(-1000, 1000),
              loadTorque: draw.uniform(-5000, 5000),
              clutch: [0, 1, 1e-6, draw.next()][(i / every) % 4]!,
            }
          : null,
      );
    }
    // Repeated stick-slip: the engine line with the drive swinging past what the clutch can
    // hold, every step, for 20 cycles.
    const line = params({ ...engineLine(), clutchCapacity: 100, clutch: 1, omega0: 0, c1: 20 });
    check(line, 40_000, (i) => ({
      driveTorque: 600 * Math.sin((2 * Math.PI * i) / 2000),
      loadTorque: 0,
      clutch: 1,
    }));
    expect(steps).toBe(120 * 2000 + 40_000);
    expect(locks).toBeGreaterThan(40);
    expect(breaks).toBeGreaterThan(40);
    expect(signs).toBe(3);
    claim(ctx, {
      measured: worst,
      tolerance: 16 * U,
      note: `largest fall of the clutch's heat in a step over ${steps} steps, relative to |Λ| × the speeds before the impulse (${locks} lock-ups, ${breaks} breakaways); the method before issue 91 had 23,491 falls in 2 × 10⁶ such steps, up to the whole heat of the step`,
    });
  });

  /** A ledger's residual relative to its turnover; with no turnover it must be exactly 0. */
  function relative(residual: number, turnover: number): number {
    if (turnover === 0) {
      expect(residual).toBe(0);
      return 0;
    }
    return Math.abs(residual) / turnover;
  }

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

  /**
   * Run random runs with inputs changing every 2,000 steps; the worst of each ledger at any
   * step of any run, relative to its turnover (a ledger with no turnover yet must be exactly
   * closed). These sample the params' ranges; they are not exhaustive, and the steps per
   * period drawn run from 20 to 1,000 (the 10⁶-step corners below go to 10,000).
   */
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
        const o = engine.observe(s, p);
        energy = Math.max(energy, relative(o.balance, o.turnover));
        momentum = Math.max(momentum, relative(o.momentumBalance, o.momentumTurnover));
      }
      const o = engine.observe(s, p);
      if (!torques) {
        expect(o.driveImpulse).toBe(0);
        expect(o.loadImpulse).toBe(0);
      }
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
    // [label, n, drive, load, ω0]
    ['reduction 14 : 1, drive forwards, load against', 14, 300, 1000, 50],
    ['reduction 14 : 1, drive backwards, turning backwards', 14, -300, 200, -50],
    ['step-up 1 : 4, drive forwards, load reversed', 0.25, 50, -30, 10],
    ['step-up 1 : 4, drive backwards, turning backwards', 0.25, -50, 30, -10],
  ] as const)(
    'changes its angular momentum, referred to shaft 1, by exactly the external impulse through a gear, either ratio, either way: %s @claim:driveline/angular-momentum',
    ([, n, T, TL, w0], ctx) => {
      // Error analysis as above, every step: 16u a step of the momentum turnover. The referred
      // momentum is Σ w J ω with w each shaft's static speed ratio to shaft 1 (1/n on the
      // output), and the load's impulse enters through the same weight.
      const STEPS = 10_000;
      const p = params({
        scene: SCENE.gearPair,
        J1: 0.4,
        J2: 3,
        gearRatio: n,
        driveTorque: T,
        loadTorque: TL,
        omega0: w0,
      });
      let worst = 0;
      run(p, STEPS, (s) => {
        const o = engine.observe(s, p);
        worst = Math.max(worst, relative(o.momentumBalance, o.momentumTurnover));
        expect(o.momentum).toBeCloseTo(0.4 * speed(s, 0) + (3 * speed(s, 1)) / n, 6);
      });
      claim(ctx, {
        measured: worst,
        tolerance: STEPS * 16 * U,
        note: 'largest residual at any step, relative to the momentum turnover',
      });
    },
  );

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
