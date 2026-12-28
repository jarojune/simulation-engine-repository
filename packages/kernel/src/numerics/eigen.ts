/**
 * Eigenvalues and eigenvectors of small dense symmetric matrices, for engines that report natural
 * frequencies and mode shapes (phase 6, step 2).
 *
 * `generalizedEigen` solves K φ = λ M φ, where λ = ω² is a squared natural frequency. It factors
 * M = L·Lᵀ (`denseCholesky`), reduces the problem to C y = λ y with C = L⁻¹·K·L⁻ᵀ and φ = L⁻ᵀ y,
 * and diagonalises C by cyclic Jacobi rotations (Golub and Van Loan, "Matrix Computations",
 * 4th edition, section 8.5). Set-up work: it allocates, and costs O(n³) per sweep, so an engine calls it in
 * `init` or `reconfigure`, not in `step`.
 *
 * Only +, −, ×, ÷ and √ are used, in an order fixed by the data, so every host gives the same
 * bits.
 *
 * An eigenvector's sign is arbitrary, and so is the basis of a repeated eigenvalue's vectors. Left
 * alone, rounding would choose both. `canonicalBasis` below chooses them by a rule instead.
 */

import { LinalgError, denseCholesky } from './linalg.js';

/** The solution of a symmetric eigenproblem. Mode k belongs to `values[k]`. */
export interface SymmetricEigen {
  /** Number of rows, and of modes. */
  readonly n: number;
  /**
   * The eigenvalues, in increasing order. One within `resolution` of zero is exactly 0 (a mode
   * that stores no energy, such as a free shaft line turning as a whole), and several within
   * `resolution` of the next are one repeated eigenvalue, each set to their mean.
   */
  readonly values: Float64Array;
  /**
   * The eigenvectors, one after another: component i of mode k is `vectors[k * n + i]`. They are
   * orthonormal: φⱼᵀ·M·φₖ is 1 if j = k and 0 otherwise.
   */
  readonly vectors: Float64Array;
  /**
   * The smallest difference between eigenvalues that the method can tell from rounding:
   * 8·√n·2⁻⁵²·max|λ|, about ten times the worst error measured (docs/spikes/eigensolver.md). It
   * is absolute, so the lowest eigenvalues have the fewest correct digits. It assumes that M is
   * well conditioned once its rows are scaled to a unit diagonal, as a diagonal M or a beam's
   * mass matrix is; an M near-singular in that sense gives larger errors than this.
   */
  readonly resolution: number;
}

const EPS = Number.EPSILON;
/** Quadratic convergence needs about 5 to 10 sweeps; more than this means something is wrong. */
const MAX_SWEEPS = 50;
/** Components at least this fraction of the largest count as ties for it (`canonicalBasis`). */
const TIE = 0.999;

/**
 * Solves K φ = λ M φ for all n eigenvalues and vectors. `k` and `m` are n×n, row-major; only
 * their lower triangles (with the diagonals) are read, and neither is changed. M must be positive
 * definite. K may be singular or indefinite.
 *
 * Each mode's sign, and the basis for a repeated eigenvalue, follow one rule. Weigh component i by
 * √M[i][i], so that components with different units compare. The first component whose weighted
 * size is within 0.1 % of the mode's largest is positive. Where an eigenvalue repeats, the same
 * test picks the component that its vectors together can reach furthest in; the first vector is
 * the one that reaches it, the others are zero there, and the rule repeats among them.
 */
export function generalizedEigen(
  k: ArrayLike<number>,
  m: ArrayLike<number>,
  n: number,
): SymmetricEigen {
  checkMatrix('generalizedEigen: K', k, n);
  checkMatrix('generalizedEigen: M', m, n);
  const l = Float64Array.from({ length: n * n }, (_, e) => m[e]!);
  const weight = new Float64Array(n);
  for (let i = 0; i < n; i++) weight[i] = Math.sqrt(m[i * n + i]!);
  const bad = denseCholesky(l, n);
  if (bad !== -1)
    throw new LinalgError(`generalizedEigen: M is not positive definite (pivot of row ${bad})`);

  // Y = L⁻¹·K, by forward substitution on each column of K.
  const y = new Float64Array(n * n);
  for (let c = 0; c < n; c++)
    for (let r = 0; r < n; r++) {
      let s = r >= c ? k[r * n + c]! : k[c * n + r]!;
      for (let j = 0; j < r; j++) s -= l[r * n + j]! * y[j * n + c]!;
      y[r * n + c] = s / l[r * n + r]!;
    }
  // C = Y·L⁻ᵀ, by forward substitution on each row of Y. C is symmetric, so its lower triangle
  // is enough, and only entries of Y on and below the diagonal's column are needed for it.
  const a = new Float64Array(n * n);
  for (let r = 0; r < n; r++)
    for (let c = 0; c <= r; c++) {
      let s = y[r * n + c]!;
      for (let j = 0; j < c; j++) s -= a[r * n + j]! * l[c * n + j]!;
      a[r * n + c] = s / l[c * n + c]!;
    }

  const v = jacobi(a, n);
  // φ = L⁻ᵀ·y, by back substitution on each vector.
  for (let e = 0; e < n; e++)
    for (let i = n - 1; i >= 0; i--) {
      let s = v[e * n + i]!;
      for (let j = i + 1; j < n; j++) s -= l[j * n + i]! * v[e * n + j]!;
      v[e * n + i] = s / l[i * n + i]!;
    }
  return finish(a, v, weight, n);
}

/**
 * Solves A x = λ x for all n eigenvalues and vectors of a symmetric matrix: `generalizedEigen`
 * with M the identity. `a` is n×n, row-major; only its lower triangle is read, and it is not
 * changed.
 */
export function symmetricEigen(a: ArrayLike<number>, n: number): SymmetricEigen {
  checkMatrix('symmetricEigen: A', a, n);
  const work = Float64Array.from({ length: n * n }, (_, e) => a[e]!);
  const v = jacobi(work, n);
  return finish(work, v, new Float64Array(n).fill(1), n);
}

function checkMatrix(name: string, a: ArrayLike<number>, n: number): void {
  if (!Number.isInteger(n) || n < 1) throw new LinalgError(`n must be a positive integer: ${n}`);
  if (a.length !== n * n)
    throw new LinalgError(`${name} has ${a.length} entries, not ${n} × ${n} = ${n * n}`);
  for (let r = 0; r < n; r++)
    for (let c = 0; c <= r; c++)
      if (!Number.isFinite(a[r * n + c]!))
        throw new LinalgError(`${name}[${r}][${c}] is not finite: ${a[r * n + c]}`);
}

/**
 * Diagonalises the symmetric matrix in `a`'s lower triangle, in place, by cyclic Jacobi
 * rotations. Returns the eigenvectors as rows, matching `a`'s final diagonal; they are
 * orthonormal, in no particular order.
 */
function jacobi(a: Float64Array, n: number): Float64Array {
  const v = new Float64Array(n * n);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;
  let largest = 0;
  for (let r = 0; r < n; r++)
    for (let c = 0; c <= r; c++) largest = Math.max(largest, Math.abs(a[r * n + c]!));
  // Entries below this cannot change any eigenvalue; without it, a zero eigenvalue's row would
  // go on rotating entries that are all rounding.
  const negligible = EPS * EPS * largest;

  for (let sweep = 0; sweep < MAX_SWEEPS; sweep++) {
    let rotated = false;
    for (let p = 0; p < n - 1; p++)
      for (let q = p + 1; q < n; q++) {
        const apq = a[q * n + p]!;
        const app = a[p * n + p]!;
        const aqq = a[q * n + q]!;
        const size = Math.abs(apq);
        if (size <= negligible) continue;
        // Relative to the two diagonal entries, not to the whole matrix: this keeps the accuracy
        // of small eigenvalues where the matrix allows it (Demmel and Veselić 1992).
        if (size <= (EPS / 2) * Math.sqrt(Math.abs(app)) * Math.sqrt(Math.abs(aqq))) continue;
        rotated = true;
        const theta = (aqq - app) / (2 * apq);
        const t = (theta < 0 ? -1 : 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        a[p * n + p] = app - t * apq;
        a[q * n + q] = aqq + t * apq;
        a[q * n + p] = 0;
        for (let i = 0; i < n; i++) {
          if (i !== p && i !== q) {
            const ip = i > p ? i * n + p : p * n + i;
            const iq = i > q ? i * n + q : q * n + i;
            const aip = a[ip]!;
            const aiq = a[iq]!;
            a[ip] = c * aip - s * aiq;
            a[iq] = s * aip + c * aiq;
          }
          const vp = v[p * n + i]!;
          const vq = v[q * n + i]!;
          v[p * n + i] = c * vp - s * vq;
          v[q * n + i] = s * vp + c * vq;
        }
      }
    if (!rotated) return v;
  }
  throw new LinalgError(`the Jacobi iteration did not converge in ${MAX_SWEEPS} sweeps`);
}

/** Sorts the modes, joins repeated eigenvalues, and fixes each mode's sign and basis. */
function finish(a: Float64Array, v: Float64Array, weight: Float64Array, n: number): SymmetricEigen {
  const order = Array.from({ length: n }, (_, i) => i).sort(
    (i, j) => a[i * n + i]! - a[j * n + j]! || i - j,
  );
  const values = new Float64Array(n);
  const vectors = new Float64Array(n * n);
  order.forEach((from, to) => {
    values[to] = a[from * n + from]!;
    vectors.set(v.subarray(from * n, (from + 1) * n), to * n);
  });
  const resolution =
    8 * Math.sqrt(n) * EPS * Math.max(Math.abs(values[0]!), Math.abs(values[n - 1]!));

  for (let start = 0; start < n;) {
    let end = start + 1;
    while (end < n && values[end]! - values[end - 1]! <= resolution) end++;
    let mean = 0;
    for (let e = start; e < end; e++) mean += (values[e]! - values[start]!) / (end - start);
    mean += values[start]!;
    values.fill(Math.abs(mean) <= resolution ? 0 : mean, start, end);
    canonicalBasis(vectors, weight, n, start, end);
    start = end;
  }
  return { n, values, vectors, resolution };
}

/**
 * Turns modes start … end − 1, which share an eigenvalue, into the basis that the rule in
 * `generalizedEigen` names. The rule depends on the space the modes span and not on the basis
 * they arrive in. The rotations keep them orthonormal in M. For one mode it only sets the sign.
 */
function canonicalBasis(
  vectors: Float64Array,
  weight: Float64Array,
  n: number,
  start: number,
  end: number,
): void {
  for (let first = start; first < end; first++) {
    // How far the remaining modes together reach in component i: the largest weighted value of
    // component i over all their unit combinations.
    const reach = (i: number) => {
      let s = 0;
      for (let e = first; e < end; e++) s += vectors[e * n + i]! * vectors[e * n + i]!;
      return weight[i]! * Math.sqrt(s);
    };
    let furthest = 0;
    for (let i = 0; i < n; i++) furthest = Math.max(furthest, reach(i));
    let pivot = 0;
    while (reach(pivot) < TIE * furthest) pivot++;
    // Rotate each later mode against the first until only the first has the pivot component.
    for (let e = first + 1; e < end; e++) {
      const x = vectors[first * n + pivot]!;
      const z = vectors[e * n + pivot]!;
      if (z === 0) continue;
      const r = Math.sqrt(x * x + z * z);
      const c = x / r;
      const s = z / r;
      for (let i = 0; i < n; i++) {
        const vf = vectors[first * n + i]!;
        const ve = vectors[e * n + i]!;
        vectors[first * n + i] = c * vf + s * ve;
        vectors[e * n + i] = c * ve - s * vf;
      }
      vectors[e * n + pivot] = 0;
    }
    if (vectors[first * n + pivot]! < 0)
      for (let i = 0; i < n; i++) vectors[first * n + i] = -vectors[first * n + i]!;
  }
}
