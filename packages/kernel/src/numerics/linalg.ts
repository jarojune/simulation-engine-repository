/**
 * Linear algebra: a sparse Cholesky solver for symmetric positive-definite systems, and a dense
 * Cholesky that serves as its test oracle (phase 5, P5-D8).
 *
 * The sparse solver splits its work as an engine's life does. `createSparseCholesky` runs once,
 * in `init`: it takes the matrix's pattern, finds a fill-reducing order (minimum degree), and
 * sizes every array the factor will need (symbolic factorisation). After that, `factor` and
 * `solve` can run every step without allocating: the engine writes new values into `diag` and
 * `offDiag`, factors, and solves. This is how EPANET's hydraulic solver works (Rossman, EPANET
 * 2.2 manual, appendix D; George and Liu 1981), and what `pipe-network` needs.
 *
 * The numeric factorisation is the up-looking algorithm of Davis, "Direct Methods for Sparse
 * Linear Systems" (SIAM, 2006), section 4.2 (`cs_chol`): row k of L comes from a sparse
 * triangular solve whose pattern is the reach of row k of A in the elimination tree. The
 * order of every floating-point operation is fixed by the pattern and the order, so a factor
 * gives the same bits on every host.
 */

export class LinalgError extends Error {
  override name = 'LinalgError';
}

// ---------------------------------------------------------------------------------------------
// Dense Cholesky (the oracle)
// ---------------------------------------------------------------------------------------------

/**
 * Factors a symmetric positive-definite matrix in place: `a` is n×n, row-major, and only its
 * lower triangle (with the diagonal) is read. On success that lower triangle holds L, with
 * A = L·Lᵀ, and the result is −1. If a pivot is not positive (A is not positive definite, or
 * too ill-conditioned to tell), the result is that pivot's row, and `a` is left part-factored.
 * Allocates nothing.
 */
export function denseCholesky(a: Float64Array, n: number): number {
  if (a.length < n * n) throw new LinalgError(`denseCholesky: need ${n * n} entries`);
  for (let j = 0; j < n; j++) {
    let d = a[j * n + j]!;
    for (let k = 0; k < j; k++) d -= a[j * n + k]! * a[j * n + k]!;
    if (!(d > 0)) return j;
    const ljj = Math.sqrt(d);
    a[j * n + j] = ljj;
    for (let i = j + 1; i < n; i++) {
      let s = a[i * n + j]!;
      for (let k = 0; k < j; k++) s -= a[i * n + k]! * a[j * n + k]!;
      a[i * n + j] = s / ljj;
    }
  }
  return -1;
}

/**
 * Solves A·x = b with the factor from `denseCholesky`, overwriting `b` with x. Reads only the
 * lower triangle of `l`. Allocates nothing.
 */
export function denseCholeskySolve(l: Float64Array, n: number, b: Float64Array): void {
  for (let i = 0; i < n; i++) {
    let s = b[i]!;
    for (let k = 0; k < i; k++) s -= l[i * n + k]! * b[k]!;
    b[i] = s / l[i * n + i]!;
  }
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i]!;
    for (let k = i + 1; k < n; k++) s -= l[k * n + i]! * b[k]!;
    b[i] = s / l[i * n + i]!;
  }
}

// ---------------------------------------------------------------------------------------------
// Orders
// ---------------------------------------------------------------------------------------------

/**
 * A minimum-degree order of a graph (Tinney and Walker's scheme 2, as in George and Liu 1981,
 * chapter 5): repeatedly eliminate the vertex with the fewest neighbours, joining its
 * neighbours into a clique. Ties go to the lowest index, so the order is the same on every
 * host. `perm[k]` is the vertex eliminated k-th.
 *
 * This is the plain algorithm on the explicit elimination graph, not the multiple minimum
 * degree that EPANET uses (genmmd, Liu 1985), so orders can differ where degrees tie. It runs
 * once, at set-up; its cost is O(n²) for the search plus the fill, which is a few milliseconds
 * for networks of a few thousand nodes.
 */
export function minimumDegreeOrder(
  n: number,
  adjacency: readonly ReadonlySet<number>[],
): Int32Array {
  const adj = adjacency.map((s) => new Set(s));
  const done = new Uint8Array(n);
  const perm = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    let v = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (done[i]) continue;
      const d = adj[i]!.size;
      if (d < best) {
        best = d;
        v = i;
        if (d === 0) break;
      }
    }
    perm[k] = v;
    done[v] = 1;
    const nbrs = [...adj[v]!];
    for (const u of nbrs) adj[u]!.delete(v);
    for (let a = 0; a < nbrs.length; a++) {
      const sa = adj[nbrs[a]!]!;
      for (let b = a + 1; b < nbrs.length; b++) {
        sa.add(nbrs[b]!);
        adj[nbrs[b]!]!.add(nbrs[a]!);
      }
    }
    adj[v]!.clear();
  }
  return perm;
}

// ---------------------------------------------------------------------------------------------
// Sparse Cholesky
// ---------------------------------------------------------------------------------------------

/**
 * How to order the rows before factoring: `'minimum-degree'` (the default), `'natural'` (as
 * given), or an explicit permutation (`order[k]` is the row eliminated k-th).
 */
export type SparseOrdering = 'minimum-degree' | 'natural' | ArrayLike<number>;

export interface SparseCholeskyOptions {
  readonly order?: SparseOrdering;
}

/** A sparse symmetric positive-definite system, sized once and refactored as its values change. */
export interface SparseCholesky {
  /** Number of rows. */
  readonly n: number;
  /** The diagonal A[i][i], by row. Write it before each `factor()`. */
  readonly diag: Float64Array;
  /**
   * The off-diagonal entries, one per pair given to `createSparseCholesky`, in the same order.
   * Pairs naming the same two rows (parallel links) add up. Write before each `factor()`.
   */
  readonly offDiag: Float64Array;
  /** The elimination order: `perm[k]` is the row eliminated k-th. */
  readonly perm: Int32Array;
  /** Distinct off-diagonal pairs of A (each counted once). */
  readonly nnzA: number;
  /** Entries of L below the diagonal, fill included. nnzL − nnzA is the fill. */
  readonly nnzL: number;
  /**
   * Factors A = P·L·Lᵀ·Pᵀ from the current `diag` and `offDiag`. Returns −1 on success, or the
   * row whose pivot was not positive (A not positive definite there). Allocates nothing.
   */
  factor(): number;
  /**
   * Solves A·x = b with the last successful factor. Writes x into `x` (default: `b` itself) and
   * returns it. Allocates nothing.
   */
  solve(b: Float64Array, x?: Float64Array): Float64Array;
}

/**
 * Sets up a sparse Cholesky solver for an n×n symmetric matrix whose off-diagonal entries sit at
 * the pairs (i[e], j[e]), e = 0 … m − 1 (each pair names both A[i][j] and A[j][i]). The diagonal
 * is always present. This is the only call that allocates.
 */
export function createSparseCholesky(
  n: number,
  i: ArrayLike<number>,
  j: ArrayLike<number>,
  options: SparseCholeskyOptions = {},
): SparseCholesky {
  if (!Number.isInteger(n) || n < 1) throw new LinalgError(`n must be a positive integer: ${n}`);
  const m = i.length;
  if (j.length !== m) throw new LinalgError(`i and j differ in length (${m}, ${j.length})`);

  // The graph of A.
  const adjacency: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
  for (let e = 0; e < m; e++) {
    const a = i[e]!;
    const b = j[e]!;
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= n || b >= n)
      throw new LinalgError(`pair ${e} (${a}, ${b}) is outside 0 … ${n - 1}`);
    if (a === b) throw new LinalgError(`pair ${e} is on the diagonal (${a}); use diag`);
    adjacency[a]!.add(b);
    adjacency[b]!.add(a);
  }
  let nnzA = 0;
  for (const s of adjacency) nnzA += s.size;
  nnzA /= 2;

  // The order and its inverse.
  const perm = orderOf(n, adjacency, options.order ?? 'minimum-degree');
  const pinv = new Int32Array(n);
  for (let k = 0; k < n; k++) pinv[perm[k]!] = k;

  // C = P·A·Pᵀ, upper triangle with the diagonal, compressed by column. Each column's entries
  // are its diagonal first, then the rows above it in increasing order.
  const cp = new Int32Array(n + 1);
  for (let k = 0; k < n; k++) {
    let count = 1;
    for (const u of adjacency[perm[k]!]!) if (pinv[u]! < k) count++;
    cp[k + 1] = cp[k]! + count;
  }
  const ci = new Int32Array(cp[n]!);
  const cx = new Float64Array(cp[n]!);
  const diagPos = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    let p = cp[k]!;
    diagPos[perm[k]!] = p;
    ci[p++] = k;
    const above: number[] = [];
    for (const u of adjacency[perm[k]!]!) if (pinv[u]! < k) above.push(pinv[u]!);
    above.sort((x, y) => x - y);
    for (const r of above) ci[p++] = r;
  }
  const offPos = new Int32Array(m);
  for (let e = 0; e < m; e++) {
    const a = pinv[i[e]!]!;
    const b = pinv[j[e]!]!;
    const col = a > b ? a : b;
    const row = a > b ? b : a;
    let p = cp[col]! + 1;
    while (ci[p] !== row) p++;
    offPos[e] = p;
  }

  // The elimination tree of C (Davis 2006, section 4.1, cs_etree).
  const parent = new Int32Array(n).fill(-1);
  const ancestor = new Int32Array(n).fill(-1);
  for (let k = 0; k < n; k++) {
    for (let p = cp[k]! + 1; p < cp[k + 1]!; p++) {
      let r = ci[p]!;
      while (r !== -1 && r < k) {
        const next = ancestor[r]!;
        ancestor[r] = k;
        if (next === -1) parent[r] = k;
        r = next;
      }
    }
  }

  // Column counts of L, by walking each row's reach once (symbolic factorisation).
  const stack = new Int32Array(n);
  const mark = new Int32Array(n).fill(-1);
  const counts = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    const top = ereach(cp, ci, parent, k, stack, mark, n);
    for (let t = top; t < n; t++) counts[stack[t]!]!++;
  }
  const lp = new Int32Array(n + 1);
  for (let k = 0; k < n; k++) lp[k + 1] = lp[k]! + counts[k]! + 1;
  const nnzL = lp[n]! - n;
  const li = new Int32Array(lp[n]!);
  const lx = new Float64Array(lp[n]!);

  const next = new Int32Array(n);
  const work = new Float64Array(n);
  const diag = new Float64Array(n);
  const offDiag = new Float64Array(m);

  function factor(): number {
    cx.fill(0);
    for (let r = 0; r < n; r++) cx[diagPos[r]!] = diag[r]!;
    for (let e = 0; e < m; e++) cx[offPos[e]!]! += offDiag[e]!;
    mark.fill(-1);
    for (let c = 0; c < n; c++) next[c] = lp[c]!;
    for (let k = 0; k < n; k++) {
      // Pattern of row k of L, then a sparse triangular solve for its values.
      const top = ereach(cp, ci, parent, k, stack, mark, n);
      for (let p = cp[k]!; p < cp[k + 1]!; p++) work[ci[p]!] = cx[p]!;
      let d = work[k]!;
      work[k] = 0;
      for (let t = top; t < n; t++) {
        const c = stack[t]!;
        const lkc = work[c]! / lx[lp[c]!]!;
        work[c] = 0;
        for (let p = lp[c]! + 1; p < next[c]!; p++) work[li[p]!]! -= lx[p]! * lkc;
        d -= lkc * lkc;
        const p = next[c]!;
        next[c] = p + 1;
        li[p] = k;
        lx[p] = lkc;
      }
      if (!(d > 0)) {
        work.fill(0);
        return perm[k]!;
      }
      const p = next[k]!;
      next[k] = p + 1;
      li[p] = k;
      lx[p] = Math.sqrt(d);
    }
    return -1;
  }

  function solve(b: Float64Array, x: Float64Array = b): Float64Array {
    if (b.length < n || x.length < n) throw new LinalgError(`solve: vectors need ${n} entries`);
    for (let k = 0; k < n; k++) work[k] = b[perm[k]!]!;
    // L·y = P·b
    for (let c = 0; c < n; c++) {
      const yc = work[c]! / lx[lp[c]!]!;
      work[c] = yc;
      for (let p = lp[c]! + 1; p < lp[c + 1]!; p++) work[li[p]!]! -= lx[p]! * yc;
    }
    // Lᵀ·z = y
    for (let c = n - 1; c >= 0; c--) {
      let s = work[c]!;
      for (let p = lp[c]! + 1; p < lp[c + 1]!; p++) s -= lx[p]! * work[li[p]!]!;
      work[c] = s / lx[lp[c]!]!;
    }
    for (let k = 0; k < n; k++) x[perm[k]!] = work[k]!;
    work.fill(0);
    return x;
  }

  return { n, diag, offDiag, perm, nnzA, nnzL, factor, solve };
}

function orderOf(n: number, adjacency: Set<number>[], order: SparseOrdering): Int32Array {
  if (order === 'minimum-degree') return minimumDegreeOrder(n, adjacency);
  if (order === 'natural') return Int32Array.from({ length: n }, (_, k) => k);
  const perm = Int32Array.from(order);
  const seen = new Uint8Array(n);
  if (perm.length !== n) throw new LinalgError(`order has ${perm.length} entries, not ${n}`);
  for (const r of perm) {
    if (r < 0 || r >= n || seen[r]) throw new LinalgError('order is not a permutation');
    seen[r] = 1;
  }
  return perm;
}

/**
 * The pattern of row k of L, as the columns reached from row k of C's upper part up the
 * elimination tree (Davis 2006, section 4.2, cs_ereach). Writes the columns to
 * stack[top … n − 1] in topological order and returns top. `mark[c] === k` flags a visited
 * column.
 */
function ereach(
  cp: Int32Array,
  ci: Int32Array,
  parent: Int32Array,
  k: number,
  stack: Int32Array,
  mark: Int32Array,
  n: number,
): number {
  let top = n;
  mark[k] = k;
  for (let p = cp[k]! + 1; p < cp[k + 1]!; p++) {
    let r = ci[p]!;
    let len = 0;
    while (mark[r] !== k) {
      stack[len++] = r;
      mark[r] = k;
      r = parent[r]!;
    }
    while (len > 0) stack[--top] = stack[--len]!;
  }
  return top;
}
