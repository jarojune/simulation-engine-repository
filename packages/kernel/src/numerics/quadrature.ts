/** Numerical integration. */

/** Adaptive Simpson's rule on [a, b] to absolute tolerance `tol`. */
export function adaptiveSimpson(
  f: (x: number) => number,
  a: number,
  b: number,
  tol = 1e-10,
  maxDepth = 50,
): number {
  const fa = f(a);
  const fb = f(b);
  const m = (a + b) / 2;
  const fm = f(m);
  const whole = ((b - a) / 6) * (fa + 4 * fm + fb);
  return recurse(f, a, b, fa, fm, fb, whole, tol, maxDepth);
}

function recurse(
  f: (x: number) => number,
  a: number,
  b: number,
  fa: number,
  fm: number,
  fb: number,
  whole: number,
  tol: number,
  depth: number,
): number {
  const m = (a + b) / 2;
  const lm = (a + m) / 2;
  const rm = (m + b) / 2;
  const flm = f(lm);
  const frm = f(rm);
  const left = ((m - a) / 6) * (fa + 4 * flm + fm);
  const right = ((b - m) / 6) * (fm + 4 * frm + fb);
  const delta = left + right - whole;
  if (depth <= 0 || Math.abs(delta) <= 15 * tol) return left + right + delta / 15;
  return (
    recurse(f, a, m, fa, flm, fm, left, tol / 2, depth - 1) +
    recurse(f, m, b, fm, frm, fb, right, tol / 2, depth - 1)
  );
}

// 10-point Gauss–Legendre nodes and weights on [−1, 1]
const GL_X = [
  0.1488743389816312, 0.4333953941292472, 0.6794095682990244, 0.8650633666889845,
  0.9739065285171717,
];
const GL_W = [
  0.2955242247147529, 0.2692667193099963, 0.219086362515982, 0.1494513491505806, 0.0666713443086881,
];

/** Composite 10-point Gauss–Legendre quadrature over `panels` equal sub-intervals. */
export function gaussLegendre(f: (x: number) => number, a: number, b: number, panels = 16): number {
  const h = (b - a) / panels;
  let sum = 0;
  for (let p = 0; p < panels; p++) {
    const mid = a + (p + 0.5) * h;
    const half = h / 2;
    for (let i = 0; i < GL_X.length; i++) {
      const dx = half * GL_X[i]!;
      sum += GL_W[i]! * (f(mid - dx) + f(mid + dx)) * half;
    }
  }
  return sum;
}

/** Trapezoid rule over sampled points (x need not be uniform). */
export function trapezoid(x: readonly number[], y: readonly number[]): number {
  let s = 0;
  for (let i = 1; i < x.length; i++) s += 0.5 * (x[i]! - x[i - 1]!) * (y[i]! + y[i - 1]!);
  return s;
}
