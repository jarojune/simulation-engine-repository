/**
 * Piecewise-cubic Hermite interpolation on tabulated data (used by the real-fluid tables).
 *
 * Slopes come from the three-point finite difference on a non-uniform grid (one-sided at the
 * ends), so the interpolant is C¹, exact for quadratics, and needs no setup or storage.
 */

/** Index i with xs[i] ≤ x < xs[i+1], clamped to [0, n − 2]. xs must increase. */
export function findInterval(xs: ArrayLike<number>, x: number): number {
  const n = xs.length;
  if (x <= xs[0]!) return 0;
  if (x >= xs[n - 1]!) return n - 2;
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xs[mid]! <= x) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Slope dy/dx at knot k (three-point, non-uniform; one-sided at the ends). */
function slopeAt(xs: ArrayLike<number>, y: (k: number) => number, k: number): number {
  const n = xs.length;
  if (n < 3) return (y(1) - y(0)) / (xs[1]! - xs[0]!);
  if (k === 0) {
    // second-order one-sided
    const h0 = xs[1]! - xs[0]!;
    const h1 = xs[2]! - xs[1]!;
    return (
      (-(2 * h0 + h1) / (h0 * (h0 + h1))) * y(0) +
      ((h0 + h1) / (h0 * h1)) * y(1) -
      (h0 / (h1 * (h0 + h1))) * y(2)
    );
  }
  if (k === n - 1) {
    const h0 = xs[n - 2]! - xs[n - 3]!;
    const h1 = xs[n - 1]! - xs[n - 2]!;
    return (
      (h1 / (h0 * (h0 + h1))) * y(n - 3) -
      ((h0 + h1) / (h0 * h1)) * y(n - 2) +
      ((2 * h1 + h0) / (h1 * (h0 + h1))) * y(n - 1)
    );
  }
  const h0 = xs[k]! - xs[k - 1]!;
  const h1 = xs[k + 1]! - xs[k]!;
  return (
    (-h1 / (h0 * (h0 + h1))) * y(k - 1) +
    ((h1 - h0) / (h0 * h1)) * y(k) +
    (h0 / (h1 * (h0 + h1))) * y(k + 1)
  );
}

/**
 * Cubic Hermite interpolation of the knots (xs[k], y(k)) at x. Outside the knots it
 * extrapolates the end cubic, so callers should keep x in range.
 */
export function hermiteAt(xs: ArrayLike<number>, y: (k: number) => number, x: number): number {
  const i = findInterval(xs, x);
  const x0 = xs[i]!;
  const h = xs[i + 1]! - x0;
  const t = (x - x0) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  const m0 = slopeAt(xs, y, i) * h;
  const m1 = slopeAt(xs, y, i + 1) * h;
  return (
    (2 * t3 - 3 * t2 + 1) * y(i) +
    (t3 - 2 * t2 + t) * m0 +
    (-2 * t3 + 3 * t2) * y(i + 1) +
    (t3 - t2) * m1
  );
}

/** Cubic Hermite interpolation of tabulated ys at x. */
export function hermite(xs: ArrayLike<number>, ys: ArrayLike<number>, x: number): number {
  return hermiteAt(xs, (k) => ys[k]!, x);
}

/**
 * Tensor-product cubic Hermite interpolation of a row-major grid z[i·ny + j] at (x, y):
 * Hermite in y along the (up to four) rows the x-interpolant needs, then Hermite in x.
 */
export function hermite2(
  xs: ArrayLike<number>,
  ys: ArrayLike<number>,
  z: ArrayLike<number>,
  x: number,
  y: number,
): number {
  const ny = ys.length;
  const i = findInterval(xs, x);
  const first = Math.max(0, i - 1);
  const last = Math.min(xs.length - 1, i + 2);
  const rowXs: number[] = [];
  const rowVals: number[] = [];
  for (let r = first; r <= last; r++) {
    rowXs.push(xs[r]!);
    rowVals.push(hermiteAt(ys, (k) => z[r * ny + k]!, y));
  }
  return hermite(rowXs, rowVals, x);
}
