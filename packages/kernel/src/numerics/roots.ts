/** Root finding. */

import * as exact from './exact.js';

export interface RootOptions {
  /** Absolute tolerance on x (a relative term is added automatically). */
  tol?: number;
  maxIter?: number;
}

export interface RootResult {
  root: number;
  iterations: number;
  converged: boolean;
}

export class RootError extends Error {
  override name = 'RootError';
}

/**
 * Brent's method: bracketed, guaranteed to converge for continuous f with f(a)·f(b) ≤ 0.
 * After R. P. Brent, "Algorithms for Minimization without Derivatives" (1973), ch. 4.
 */
export function brent(
  f: (x: number) => number,
  a: number,
  b: number,
  { tol = 1e-12, maxIter = 200 }: RootOptions = {},
): RootResult {
  let fa = f(a);
  let fb = f(b);
  if (fa === 0) return { root: a, iterations: 0, converged: true };
  if (fb === 0) return { root: b, iterations: 0, converged: true };
  if (!(fa * fb < 0)) throw new RootError(`Root not bracketed: f(${a})=${fa}, f(${b})=${fb}`);

  let c = a;
  let fc = fa;
  let d = b - a;
  let e = d;

  for (let iter = 1; iter <= maxIter; iter++) {
    if ((fb > 0 && fc > 0) || (fb < 0 && fc < 0)) {
      c = a;
      fc = fa;
      d = b - a;
      e = d;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      a = b;
      b = c;
      c = a;
      fa = fb;
      fb = fc;
      fc = fa;
    }
    const tol1 = 2 * Number.EPSILON * Math.abs(b) + 0.5 * tol;
    const xm = 0.5 * (c - b);
    if (Math.abs(xm) <= tol1 || fb === 0) return { root: b, iterations: iter, converged: true };

    if (Math.abs(e) >= tol1 && Math.abs(fa) > Math.abs(fb)) {
      // attempt inverse quadratic interpolation / secant
      const s = fb / fa;
      let p: number, q: number;
      if (a === c) {
        p = 2 * xm * s;
        q = 1 - s;
      } else {
        const qq = fa / fc;
        const r = fb / fc;
        p = s * (2 * xm * qq * (qq - r) - (b - a) * (r - 1));
        q = (qq - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      p = Math.abs(p);
      if (2 * p < Math.min(3 * xm * q - Math.abs(tol1 * q), Math.abs(e * q))) {
        e = d;
        d = p / q;
      } else {
        d = xm;
        e = d;
      }
    } else {
      d = xm;
      e = d;
    }
    a = b;
    fa = fb;
    b += Math.abs(d) > tol1 ? d : xm > 0 ? tol1 : -tol1;
    fb = f(b);
  }
  return { root: b, iterations: maxIter, converged: false };
}

/**
 * Expand an initial interval geometrically until it brackets a sign change.
 * With `positive: true` the search stays in (0, ∞) and expands on a log scale,
 * which suits physical quantities that span many orders of magnitude.
 */
export function bracketRoot(
  f: (x: number) => number,
  x0: number,
  {
    positive = false,
    factor = 2,
    maxSteps = 200,
  }: { positive?: boolean; factor?: number; maxSteps?: number } = {},
): [number, number] {
  if (positive) {
    if (!(x0 > 0)) x0 = 1;
    let lo = x0 / factor;
    let hi = x0 * factor;
    let flo = f(lo);
    let fhi = f(hi);
    for (let i = 0; i < maxSteps; i++) {
      if (flo * fhi <= 0) return [lo, hi];
      lo /= factor;
      hi *= factor;
      flo = f(lo);
      fhi = f(hi);
    }
  } else {
    let lo = x0 - 1;
    let hi = x0 + 1;
    let width = 1;
    for (let i = 0; i < maxSteps; i++) {
      if (f(lo) * f(hi) <= 0) return [lo, hi];
      width *= factor;
      lo = x0 - width;
      hi = x0 + width;
    }
  }
  throw new RootError(`Could not bracket a root starting from ${x0}`);
}

/**
 * Solve f(x) = target for a monotonic f on [lo, hi] (both > 0) by bisection in log space.
 * Robust where Newton-type methods and bracket expansion struggle: values spanning many
 * decades, or a function that is flat far from the root. Returns the midpoint after 200
 * halvings of the log-interval (far below double precision).
 */
export function invertMonotonic(
  f: (x: number) => number,
  target: number,
  lo: number,
  hi: number,
): number {
  let a = exact.log(lo);
  let b = exact.log(hi);
  const increasing = f(hi) >= f(lo);
  for (let i = 0; i < 200; i++) {
    const m = 0.5 * (a + b);
    const below = f(exact.exp(m)) < target;
    if (below === increasing) a = m;
    else b = m;
  }
  return exact.exp(0.5 * (a + b));
}

/**
 * Real roots of c3 x³ + c2 x² + c1 x + c0 = 0 (c3 ≠ 0), in increasing order. Cardano's
 * formula, or the trigonometric form when there are three real roots, each polished by a few
 * Newton steps so roots are accurate to rounding. A double root may be returned once or twice.
 */
export function cubicRealRoots(c3: number, c2: number, c1: number, c0: number): number[] {
  if (c3 === 0) throw new RangeError('cubicRealRoots: leading coefficient is zero');
  const a = c2 / c3;
  const b = c1 / c3;
  const c = c0 / c3;
  // Depressed cubic t³ + pt + q = 0 with x = t − a/3.
  const p = b - (a * a) / 3;
  const q = (2 * a * a * a) / 27 - (a * b) / 3 + c;
  const disc = (q * q) / 4 + (p * p * p) / 27;
  let roots: number[];
  if (disc > 0) {
    const s = Math.sqrt(disc);
    roots = [exact.cbrt(-q / 2 + s) + exact.cbrt(-q / 2 - s) - a / 3];
  } else if (p === 0) {
    roots = [-a / 3];
  } else {
    const r = 2 * Math.sqrt(-p / 3);
    const phi = exact.acos(Math.max(-1, Math.min(1, (3 * q) / (p * r))));
    roots = [0, 1, 2].map((k) => r * exact.cos((phi - 2 * Math.PI * k) / 3) - a / 3);
  }
  const f = (x: number) => ((c3 * x + c2) * x + c1) * x + c0;
  const df = (x: number) => (3 * c3 * x + 2 * c2) * x + c1;
  return roots
    .map((x) => {
      for (let i = 0; i < 4; i++) {
        const d = df(x);
        if (d === 0) break;
        const nx = x - f(x) / d;
        if (!Number.isFinite(nx)) break;
        x = nx;
      }
      return x;
    })
    .sort((u, v) => u - v);
}
