import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type SymmetricEigen, generalizedEigen, symmetricEigen } from './eigen.js';
import { LinalgError } from './linalg.js';
import { type Rng, createRng } from './rng.js';

type Matrix = number[][];

const flat = (a: Matrix) => Float64Array.from(a.flat());
const zeros = (n: number): Matrix => Array.from({ length: n }, () => new Array<number>(n).fill(0));
const diagonal = (d: readonly number[]): Matrix =>
  d.map((x, i) => d.map((_, j) => (i === j ? x : 0)));
const mode = (r: SymmetricEigen, k: number) =>
  Array.from(r.vectors.subarray(k * r.n, (k + 1) * r.n));
const solve = (k: Matrix, m: Matrix) => generalizedEigen(flat(k), flat(m), k.length);

/** xᵀ·A·y. */
function form(x: readonly number[], a: Matrix, y: readonly number[]): number {
  let s = 0;
  for (let i = 0; i < x.length; i++)
    for (let j = 0; j < y.length; j++) s += x[i]! * a[i]![j]! * y[j]!;
  return s;
}

/** A chain of inertias joined by springs. `ground` ties the first to a wall. */
function chain(inertias: readonly number[], springs: readonly number[], ground = 0) {
  const k = zeros(inertias.length);
  k[0]![0]! += ground;
  springs.forEach((s, i) => {
    k[i]![i]! += s;
    k[i + 1]![i + 1]! += s;
    k[i]![i + 1]! -= s;
    k[i + 1]![i]! -= s;
  });
  return { k, m: diagonal(inertias) };
}

/** A cantilever of `n` cubic Hermite elements, EI = ρA = L = 1: displacements and slopes. */
function cantilever(n: number) {
  const l = 1 / n;
  const k = zeros(2 * n + 2);
  const m = zeros(2 * n + 2);
  const ke = [
    [12, 6 * l, -12, 6 * l],
    [6 * l, 4 * l * l, -6 * l, 2 * l * l],
    [-12, -6 * l, 12, -6 * l],
    [6 * l, 2 * l * l, -6 * l, 4 * l * l],
  ];
  const me = [
    [156, 22 * l, 54, -13 * l],
    [22 * l, 4 * l * l, 13 * l, -3 * l * l],
    [54, 13 * l, 156, -22 * l],
    [-13 * l, -3 * l * l, -22 * l, 4 * l * l],
  ];
  for (let e = 0; e < n; e++)
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        k[2 * e + i]![2 * e + j]! += ke[i]![j]! / l ** 3;
        m[2 * e + i]![2 * e + j]! += (me[i]![j]! * l) / 420;
      }
  const clamp = (a: Matrix) => a.slice(2).map((r) => r.slice(2));
  return { k: clamp(k), m: clamp(m) };
}

/** A random orthogonal matrix, by Gram–Schmidt (twice, so it is orthogonal to rounding). */
function orthogonal(rng: Rng, n: number): Matrix {
  const q: Matrix = [];
  while (q.length < n) {
    const v = Array.from({ length: n }, () => rng.uniform(-1, 1));
    for (let pass = 0; pass < 2; pass++)
      for (const u of q) {
        const d = u.reduce((s, x, i) => s + x * v[i]!, 0);
        for (let i = 0; i < n; i++) v[i]! -= d * u[i]!;
      }
    const size = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
    if (size > 0.05) q.push(v.map((x) => x / size));
  }
  return q;
}

/**
 * K and M with the given eigenvalues: M = L·Lᵀ for a random lower triangle L whose diagonal
 * spans `spread` powers of e, and K = L·Qᵀ·Λ·Q·Lᵀ.
 */
function withEigenvalues(rng: Rng, lambda: readonly number[], spread: number) {
  const n = lambda.length;
  const q = orthogonal(rng, n);
  const l = zeros(n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++)
      l[i]![j] =
        i === j
          ? Math.exp(rng.uniform(-spread / 2, spread / 2))
          : rng.uniform(-0.3, 0.3) * Math.exp(-spread / 2);
  const lq = l.map((r) => q.map((u) => r.reduce((s, x, i) => s + x * u[i]!, 0)));
  const k = zeros(n);
  const m = zeros(n);
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++)
      for (let e = 0; e < n; e++) {
        k[i]![j]! += lq[i]![e]! * lambda[e]! * lq[j]![e]!;
        m[i]![j]! += l[i]![e]! * l[j]![e]!;
        k[j]![i] = k[i]![j]!;
        m[j]![i] = m[i]![j]!;
      }
  return { k, m };
}

/**
 * How many eigenvalues lie below λ, by Sylvester's law of inertia: the negative pivots of
 * K − λ·M under elimination. An independent route: no rotations and no Cholesky.
 */
function countBelow(k: Matrix, m: Matrix, lambda: number): number {
  const a = k.map((r, i) => r.map((x, j) => x - lambda * m[i]![j]!));
  let below = 0;
  for (let p = 0; p < a.length; p++) {
    if (a[p]![p]! < 0) below++;
    for (let i = p + 1; i < a.length; i++) {
      const f = a[i]![p]! / a[p]![p]!;
      for (let j = p; j < a.length; j++) a[i]![j]! -= f * a[p]![j]!;
    }
  }
  return below;
}

describe('eigenvalues with a closed form', () => {
  it('solves the 2×2 textbook case', () => {
    const r = symmetricEigen([2, 1, 1, 2], 2);
    expect(r.values[0]).toBeCloseTo(1, 14);
    expect(r.values[1]).toBeCloseTo(3, 14);
    // (1, −1)/√2: the components tie in size, so the first is positive.
    mode(r, 0).forEach((x, i) => expect(x).toBeCloseTo([1, -1][i]! / Math.SQRT2, 14));
    mode(r, 1).forEach((x) => expect(x).toBeCloseTo(1 / Math.SQRT2, 14));
  });

  it('gives a spring chain fixed at one end its exact frequencies', () => {
    // Unit masses and springs: λⱼ = 4·sin²((2j − 1)·π / (4n + 2)), j = 1 … n.
    const n = 12;
    const { k, m } = chain(new Array<number>(n).fill(1), new Array<number>(n - 1).fill(1), 1);
    const r = solve(k, m);
    r.values.forEach((v, e) =>
      expect(Math.abs(v - 4 * Math.sin(((2 * e + 1) * Math.PI) / (4 * n + 2)) ** 2)).toBeLessThan(
        r.resolution,
      ),
    );
  });

  it('gives two inertias on a shaft ω² = k (1/J₁ + 1/J₂), and a rigid turn at exactly 0', () => {
    const { k, m } = chain([1, 2], [5e4]);
    const r = solve(k, m);
    expect(r.values[0]).toBe(0);
    expect(r.values[1]! / (5e4 * 1.5) - 1).toBeCloseTo(0, 14);
    // Turning as a whole, with unit modal mass: both angles are 1/√(J₁ + J₂).
    mode(r, 0).forEach((x) => expect(x).toBeCloseTo(1 / Math.sqrt(3), 14));
    // Twisting: J₁·φ₁ + J₂·φ₂ = 0. The first inertia turns further, but √J weighs the two:
    // 1 · 2 against √2 · 1.
    const [a, b] = mode(r, 1);
    expect(a!).toBeGreaterThan(0);
    expect(a! + 2 * b!).toBeCloseTo(0, 14);
  });

  it("converges on a cantilever's frequencies at fourth order", () => {
    // cos(βL)·cosh(βL) = −1; ω² = (βL)⁴ with EI = ρA = L = 1.
    const beta = [1.8751040687119611, 4.694091132974174, 7.854757438237612];
    const errors = [8, 16].map((n) => {
      const { k, m } = cantilever(n);
      const r = solve(k, m);
      return beta.map((b, e) => Math.sqrt(r.values[e]!) / b ** 2 - 1);
    });
    beta.forEach((_, e) => {
      expect(errors[1]![e]!).toBeGreaterThan(0); // consistent elements approach from above
      expect(errors[0]![e]! / errors[1]![e]!).toBeGreaterThan(14);
      expect(errors[0]![e]! / errors[1]![e]!).toBeLessThan(17);
    });
    expect(errors[1]![0]!).toBeLessThan(2e-7);
  });

  it('keeps negative eigenvalues of an indefinite K', () => {
    const r = solve(diagonal([3, -2, 1]), diagonal([1, 2, 4]));
    expect(Array.from(r.values)).toEqual([-1, 0.25, 3].map((x) => expect.closeTo(x, 14)));
  });

  it('handles a single row and a zero K', () => {
    expect(Array.from(solve([[8]], [[2]]).values)).toEqual([expect.closeTo(4, 14)]);
    const r = solve(zeros(3), diagonal([1, 4, 9]));
    expect(Array.from(r.values)).toEqual([0, 0, 0]);
    // Every direction is a mode; the rule picks the axes, in order.
    expect(mode(r, 0)).toEqual([1, 0, 0]);
    expect(mode(r, 1)).toEqual([0, 0.5, 0]);
    expect(mode(r, 2)).toEqual([0, 0, expect.closeTo(1 / 3, 15)]);
  });
});

describe('random matrices', () => {
  const cases = {
    seed: fc.integer({ min: 0, max: 2 ** 31 - 1 }),
    n: fc.integer({ min: 1, max: 24 }),
    spread: fc.constantFrom(0, 3, 8),
  };

  it('finds the eigenvalues they were built from, repeated ones included (property)', () => {
    fc.assert(
      fc.property(cases.seed, cases.n, cases.spread, (seed, n, spread) => {
        const rng = createRng(seed);
        // About a third of them repeat, and one more is zero.
        const lambda = Array.from({ length: n }, (_, i) =>
          i < n / 3 ? 1 : i === n - 1 ? 0 : rng.uniform(0, 2),
        );
        const { k, m } = withEigenvalues(rng, lambda, spread);
        const r = solve(k, m);
        lambda.sort((a, b) => a - b);
        lambda.forEach((x, e) => expect(Math.abs(r.values[e]! - x)).toBeLessThan(r.resolution));
      }),
      { numRuns: 200 },
    );
  });

  it('returns modes that solve K φ = λ M φ and are orthonormal in M (property)', () => {
    fc.assert(
      fc.property(cases.seed, cases.n, cases.spread, (seed, n, spread) => {
        const rng = createRng(seed);
        const lambda = Array.from({ length: n }, (_, i) => (i < n / 3 ? 1 : rng.uniform(-1, 2)));
        const { k, m } = withEigenvalues(rng, lambda, spread);
        const r = solve(k, m);
        const largest = Math.max(...Array.from(r.values, Math.abs));
        for (let a = 0; a < n; a++) {
          const x = mode(r, a);
          for (let i = 0; i < n; i++) {
            // Row i of the residual, against the size √M[i][i] of row i.
            const res = k[i]!.reduce(
              (s, kij, j) => s + (kij - r.values[a]! * m[i]![j]!) * x[j]!,
              0,
            );
            expect(Math.abs(res) / Math.sqrt(m[i]![i]!) / largest).toBeLessThan(1e-13);
          }
          for (let b = a; b < n; b++)
            expect(Math.abs(form(x, m, mode(r, b)) - (a === b ? 1 : 0))).toBeLessThan(1e-13);
        }
      }),
      { numRuns: 200 },
    );
  });

  it('agrees with a count of eigenvalues by elimination (property)', () => {
    fc.assert(
      fc.property(cases.seed, fc.integer({ min: 2, max: 16 }), (seed, n) => {
        // Shaft lines with inertias and stiffnesses spread over e⁶.
        const rng = createRng(seed);
        const draw = (count: number) =>
          Array.from({ length: count }, () => Math.exp(rng.uniform(-3, 3)));
        const { k, m } = chain(draw(n), draw(n - 1));
        const r = solve(k, m);
        for (let e = 0; e + 1 < n; e++) {
          const gap = r.values[e + 1]! - r.values[e]!;
          if (gap > 1e3 * r.resolution)
            expect(countBelow(k, m, r.values[e]! + gap / 2)).toBe(e + 1);
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe('the rule for signs and repeated eigenvalues', () => {
  /** K and M nudged by a few units of rounding, as another route to the same model would give. */
  const nudge = (rng: Rng, a: Matrix) => {
    const b = a.map((r) => r.map((x) => x * (1 + rng.uniform(-4, 4) * 2 ** -52)));
    return b.map((r, i) => r.map((x, j) => (j <= i ? x : b[j]![i]!)));
  };

  it('gives the same modes when the matrices change by rounding', () => {
    // Four equal discs on a ring of equal springs: λ = 0, 2, 2, 4, and every mode has ties.
    const ring = [
      [2, -1, 0, -1],
      [-1, 2, -1, 0],
      [0, -1, 2, -1],
      [-1, 0, -1, 2],
    ];
    const one = diagonal([1, 1, 1, 1]);
    const h = Math.SQRT1_2;
    const expected = [
      [0.5, 0.5, 0.5, 0.5],
      [h, 0, -h, 0],
      [0, h, 0, -h],
      [0.5, -0.5, 0.5, -0.5],
    ];
    const rng = createRng(5);
    for (let round = 0; round < 50; round++) {
      const r = solve(nudge(rng, ring), nudge(rng, one));
      expect(r.values[0]).toBe(0);
      expect(r.values[1]).toBe(r.values[2]);
      expected.forEach((x, e) =>
        mode(r, e).forEach((c, i) => expect(Math.abs(c - x[i]!)).toBeLessThan(1e-14)),
      );
    }
  });

  it('gives the same modes for repeated eigenvalues of full matrices', () => {
    const rng = createRng(17);
    for (let round = 0; round < 20; round++) {
      const { k, m } = withEigenvalues(rng, [1, 1, 1, 2, 3, 3], 3);
      const a = solve(k, m);
      const b = solve(nudge(rng, k), nudge(rng, m));
      a.vectors.forEach((x, i) => expect(Math.abs(x - b.vectors[i]!)).toBeLessThan(1e-12));
      // The second and third of a triple are zero where the first reaches furthest.
      expect(mode(a, 1).filter((x) => x === 0).length).toBeGreaterThanOrEqual(1);
      expect(mode(a, 2).filter((x) => x === 0).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('does not depend on the units of a component', () => {
    // The cantilever's slopes in milliradians instead of radians: the same modes, same signs.
    const { k, m } = cantilever(6);
    const u = k.map((_, i) => (i % 2 === 1 ? 1e-3 : 1));
    const scaled = (a: Matrix) => a.map((r, i) => r.map((x, j) => x * u[i]! * u[j]!));
    const a = solve(k, m);
    const b = solve(scaled(k), scaled(m));
    for (let e = 0; e < a.n; e++) {
      const [x, y] = [mode(a, e), mode(b, e)];
      const size = Math.max(...x.map(Math.abs));
      x.forEach((c, i) => expect(Math.abs(c - y[i]! * u[i]!) / size).toBeLessThan(1e-9));
    }
  });
});

describe('inputs', () => {
  it('reads only the lower triangles and changes neither matrix', () => {
    const k = Float64Array.of(2, NaN, -1, 2);
    const m = Float64Array.of(1, NaN, 0, 1);
    const before = [k.slice(), m.slice()];
    const r = generalizedEigen(k, m, 2);
    expect(r.values[0]).toBeCloseTo(1, 14);
    expect(r.values[1]).toBeCloseTo(3, 14);
    expect([k, m]).toEqual(before);
    expect(Array.from(symmetricEigen(k, 2).values)).toEqual(Array.from(r.values));
  });

  it('refuses malformed matrices and an M that is not positive definite', () => {
    expect(() => symmetricEigen([], 0)).toThrow(LinalgError);
    expect(() => symmetricEigen([1, 2, 3], 2)).toThrow(/3 entries/);
    expect(() => symmetricEigen([1, 0, Infinity, 1], 2)).toThrow(/A\[1\]\[0\] is not finite/);
    expect(() => solve(diagonal([1, 1]), diagonal([1, 0]))).toThrow(/row 1/);
    expect(() => solve(diagonal([1, 1]), diagonal([-1, 1]))).toThrow(/not positive definite/);
  });
});
