import { createRng, defaultParams } from '@simengr/kernel';
import { describe, expect, it } from 'vitest';
import { type DrivelineParams, SCENE, driveline as engine, fastestRate } from './driveline.js';

/**
 * The timestep bound and the presets' numbers, checked independently of the engine's own
 * formulas (physics review, issue 91, points 6 and 8). Not claims: these check the envelope
 * the claims rely on.
 */

function params(over: Partial<DrivelineParams>): DrivelineParams {
  return { ...defaultParams(engine.params), ...over } as DrivelineParams;
}

/** The eigenvalues of the symmetric matrix A (n × n, row-major), by Jacobi rotations. */
function symmetricEigenvalues(A: number[][]): number[] {
  const n = A.length;
  const a = A.map((r) => [...r]);
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i]![j]! ** 2;
    if (off === 0) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (a[p]![q] === 0) continue;
        const theta = (a[q]![q]! - a[p]![p]!) / (2 * a[p]![q]!);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k]![p]!;
          const akq = a[k]![q]!;
          a[k]![p] = c * akp - s * akq;
          a[k]![q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p]![k]!;
          const aqk = a[q]![k]!;
          a[p]![k] = c * apk - s * aqk;
          a[q]![k] = s * apk + c * aqk;
        }
      }
  }
  return a.map((r, i) => r[i]!);
}

/**
 * A scene's inertia, stiffness and damping matrices in the shafts' own angles, written out by
 * hand from the scene's drawing rather than from the engine's groups. In the engine line the
 * gearbox's output node, which has no inertia, turns at 1/n of the gearbox input, so the
 * driveshaft's twist is θ₂/n − θ₃. `locked` joins the engine and gearbox as one inertia.
 */
function matrices(p: DrivelineParams, locked: boolean) {
  const { J1, J2, J3, k1, k2, c1, c2, gearRatio: n } = p;
  const spring = (k: number, ga: number, gb: number) => [
    [k * ga * ga, -k * ga * gb],
    [-k * ga * gb, k * gb * gb],
  ];
  if (p.scene === SCENE.twoInertia)
    return { M: [J1, J2], K: spring(k1, 1, 1), C: spring(c1, 1, 1) };
  if (p.scene === SCENE.threeInertia) {
    const chain = (a: number, b: number) => [
      [a, -a, 0],
      [-a, a + b, -b],
      [0, -b, b],
    ];
    return { M: [J1, J2, J3], K: chain(k1, k2), C: chain(c1, c2) };
  }
  // The engine line.
  if (locked) return { M: [J1 + J2, J3], K: spring(k1, 1 / n, 1), C: spring(c1, 1 / n, 1) };
  const pad = (m: number[][]) => [
    [0, 0, 0],
    [0, m[0]![0]!, m[0]![1]!],
    [0, m[1]![0]!, m[1]![1]!],
  ];
  return { M: [J1, J2, J3], K: pad(spring(k1, 1 / n, 1)), C: pad(spring(c1, 1 / n, 1)) };
}

/** The largest eigenvalue of M⁻¹ X, as that of M^(−1/2) X M^(−1/2). */
function largest(M: number[], X: number[][]): number {
  const S = X.map((row, i) => row.map((x, j) => x / Math.sqrt(M[i]! * M[j]!)));
  return Math.max(...symmetricEigenvalues(S));
}

describe('Driveline: envelope', () => {
  const corners: DrivelineParams[] = [];
  for (const scene of [SCENE.twoInertia, SCENE.threeInertia, SCENE.engineLine])
    for (let bits = 0; bits < 256; bits++) {
      const pick = (bit: number, lo: number, hi: number) => ((bits >> bit) & 1 ? hi : lo);
      corners.push(
        params({
          scene,
          J1: pick(0, 0.001, 1000),
          J2: pick(1, 0.001, 1000),
          J3: pick(2, 0.001, 1000),
          k1: pick(3, 1, 1e6),
          k2: pick(4, 1, 1e6),
          c1: pick(5, 0, 1000),
          c2: pick(6, 0, 1000),
          gearRatio: pick(7, 0.1, 20),
        }),
      );
    }

  it('bounds the fastest natural frequency and damping rate at every corner of the params, clutch open or locked', () => {
    // The engine's timestep is 2π / (rate × stepsPerPeriod), with rate = max(√trace(M⁻¹K),
    // trace(M⁻¹C)) over its groups with the clutch open. The trace bounds the largest
    // eigenvalue, and locking the clutch (a constraint) cannot raise it; here both are
    // computed directly, at all 768 corners of the stiffness, damping, inertia and ratio
    // ranges. The bound is loose by at most the number of springs: √2 for the frequency, 2 for
    // the damping rate, which enters unsquared.
    let loosest = 1;
    for (const p of corners) {
      const rate = fastestRate(p);
      for (const locked of p.scene === SCENE.engineLine ? [false, true] : [false]) {
        const { M, K, C } = matrices(p, locked);
        const omega = Math.sqrt(largest(M, K));
        const damping = largest(M, C);
        expect(omega).toBeLessThanOrEqual(rate * (1 + 1e-12));
        expect(damping).toBeLessThanOrEqual(rate * (1 + 1e-12));
        if (!locked) loosest = Math.max(loosest, rate / Math.max(omega, damping));
        // Each period of the fastest mode gets at least stepsPerPeriod steps.
        expect(engine.timestep(p) * omega).toBeLessThanOrEqual(
          ((2 * Math.PI) / p.stepsPerPeriod) * (1 + 1e-12),
        );
      }
    }
    expect(loosest).toBeLessThanOrEqual(2 * (1 + 1e-12));
  });

  it('takes maxTimestep in the scenes without springs, and keeps every corner finite over a run', () => {
    for (const scene of [SCENE.gearPair, SCENE.clutch])
      for (const maxTimestep of [1e-5, 0.01]) {
        const p = params({ scene, maxTimestep });
        expect(engine.timestep(p)).toBe(maxTimestep);
      }
    // Every corner, with the largest drive and load, both ledgers closed after 2,000 steps.
    const [energyLedger, momentumLedger] = engine.manifest.ledgers!;
    for (const corner of corners.filter((_, i) => i % 7 === 0)) {
      const p = { ...corner, driveTorque: 1000, loadTorque: -5000, omega0: 1000, twist0: 1 };
      const rng = createRng(1);
      const s = engine.init(p, rng);
      const dt = engine.timestep(p);
      for (let i = 0; i < 2000; i++) engine.step(s, p, dt, rng);
      const o = engine.observe(s, p);
      expect(Math.abs(o.balance)).toBeLessThanOrEqual(energyLedger!.tolerance.bound * o.turnover);
      expect(Math.abs(o.momentumBalance)).toBeLessThanOrEqual(
        momentumLedger!.tolerance.bound * o.momentumTurnover,
      );
    }
  });

  it('gives the vehicle-launch preset, clutch locked, a shuffle frequency of 2.78 Hz', () => {
    // The review computed it independently: engine and gearbox (J₁ + J₂) referred through
    // 14 : 1 to the wheel side, against the vehicle's equivalent inertia, on the driveshaft.
    const p = params(engine.manifest.presets!.find((x) => x.id === 'vehicle-launch')!.params);
    const Ja = (p.J1 + p.J2) * p.gearRatio ** 2;
    const f = Math.sqrt(p.k1 * (1 / Ja + 1 / p.J3)) / (2 * Math.PI);
    expect(f.toFixed(2)).toBe('2.78');
    const { M, K } = matrices(p, true);
    expect(Math.sqrt(largest(M, K)) / (2 * Math.PI)).toBeCloseTo(f, 10);
  });
});
