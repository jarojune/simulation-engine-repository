/** Ordinary differential equations y' = f(t, y). */

import * as exact from './exact.js';

export type OdeRhs = (t: number, y: readonly number[]) => number[];

function axpy(y: readonly number[], h: number, ...terms: [number, readonly number[]][]): number[] {
  const out = y.slice();
  for (const [c, k] of terms) for (let i = 0; i < out.length; i++) out[i]! += h * c * k[i]!;
  return out;
}

/** One classical fourth-order Runge–Kutta step. */
export function rk4Step(f: OdeRhs, t: number, y: readonly number[], h: number): number[] {
  const k1 = f(t, y);
  const k2 = f(t + h / 2, axpy(y, h, [0.5, k1]));
  const k3 = f(t + h / 2, axpy(y, h, [0.5, k2]));
  const k4 = f(t + h, axpy(y, h, [1, k3]));
  return axpy(y, h, [1 / 6, k1], [1 / 3, k2], [1 / 3, k3], [1 / 6, k4]);
}

/** Integrate with fixed-step RK4 from t0 to t1 in n steps. */
export function integrateRK4(
  f: OdeRhs,
  y0: readonly number[],
  t0: number,
  t1: number,
  n: number,
): number[] {
  const h = (t1 - t0) / n;
  let y = y0.slice();
  for (let i = 0; i < n; i++) y = rk4Step(f, t0 + i * h, y, h);
  return y;
}

export interface AdaptiveOptions {
  rtol?: number;
  atol?: number;
  h0?: number;
  maxSteps?: number;
}

export interface AdaptiveResult {
  y: number[];
  steps: number;
  rejected: number;
}

// Dormand–Prince 5(4) coefficients
const A = [
  [],
  [1 / 5],
  [3 / 40, 9 / 40],
  [44 / 45, -56 / 15, 32 / 9],
  [19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729],
  [9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656],
  [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84],
];
const C = [0, 1 / 5, 3 / 10, 4 / 5, 8 / 9, 1, 1];
const B5 = [35 / 384, 0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84, 0];
const B4 = [5179 / 57600, 0, 7571 / 16695, 393 / 640, -92097 / 339200, 187 / 2100, 1 / 40];

/** Adaptive Dormand–Prince RK45 from t0 to t1. */
export function integrateRK45(
  f: OdeRhs,
  y0: readonly number[],
  t0: number,
  t1: number,
  { rtol = 1e-8, atol = 1e-10, h0, maxSteps = 100_000 }: AdaptiveOptions = {},
): AdaptiveResult {
  const dir = Math.sign(t1 - t0) || 1;
  let t = t0;
  let y = y0.slice();
  let h = h0 ?? (t1 - t0) / 100;
  let steps = 0;
  let rejected = 0;
  while (dir * (t1 - t) > 0) {
    if (steps + rejected > maxSteps) throw new Error('integrateRK45: too many steps');
    if (dir * (t + h - t1) > 0) h = t1 - t;
    const k: number[][] = [];
    for (let s = 0; s < 7; s++) {
      const ys = y.slice();
      for (let j = 0; j < s; j++)
        for (let i = 0; i < ys.length; i++) ys[i]! += h * A[s]![j]! * k[j]![i]!;
      k.push(f(t + C[s]! * h, ys));
    }
    const y5 = y.slice();
    const y4 = y.slice();
    for (let s = 0; s < 7; s++)
      for (let i = 0; i < y.length; i++) {
        y5[i]! += h * B5[s]! * k[s]![i]!;
        y4[i]! += h * B4[s]! * k[s]![i]!;
      }
    let err = 0;
    for (let i = 0; i < y.length; i++) {
      const sc = atol + rtol * Math.max(Math.abs(y[i]!), Math.abs(y5[i]!));
      err = Math.max(err, Math.abs(y5[i]! - y4[i]!) / sc);
    }
    if (err <= 1) {
      t += h;
      y = y5;
      steps++;
    } else {
      rejected++;
    }
    const factor = err === 0 ? 5 : Math.min(5, Math.max(0.2, 0.9 * exact.pow(err, -1 / 5)));
    h *= factor;
  }
  return { y, steps, rejected };
}
