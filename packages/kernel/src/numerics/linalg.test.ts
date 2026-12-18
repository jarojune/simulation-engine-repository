import { GCProfiler } from 'node:v8';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  LinalgError,
  createSparseCholesky,
  denseCholesky,
  denseCholeskySolve,
  minimumDegreeOrder,
  type SparseOrdering,
} from './linalg.js';
import { type Rng, createRng } from './rng.js';

/** A sparse symmetric matrix: n, its off-diagonal pairs with values, and its diagonal. */
interface Sym {
  n: number;
  i: number[];
  j: number[];
  off: number[];
  diag: number[];
}

function dense(a: Sym): Float64Array {
  const { n } = a;
  const d = new Float64Array(n * n);
  for (let r = 0; r < n; r++) d[r * n + r] = a.diag[r]!;
  a.i.forEach((r, e) => {
    const c = a.j[e]!;
    d[r * n + c]! += a.off[e]!;
    d[c * n + r]! += a.off[e]!;
  });
  return d;
}

function mulDense(d: Float64Array, n: number, x: Float64Array): Float64Array {
  const y = new Float64Array(n);
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) y[r]! += d[r * n + c]! * x[c]!;
  return y;
}

const maxAbs = (v: ArrayLike<number>) =>
  Array.from(v).reduce((m, x) => Math.max(m, Math.abs(x)), 0);

/**
 * The shape of EPANET's gradient matrix: a weighted Laplacian over junctions (a spanning tree
 * plus `loops` extra links, some of them parallel), with fixed-head nodes adding to the
 * diagonal of the junctions they touch. Positive definite because every component touches one.
 */
function network(rng: Rng, n: number, loops: number): Sym {
  const a: Sym = { n, i: [], j: [], off: [], diag: new Array<number>(n).fill(0) };
  const link = (u: number, v: number) => {
    const w = Math.exp(rng.uniform(-6, 6)); // conductances spread over 5 orders of magnitude
    a.i.push(u);
    a.j.push(v);
    a.off.push(-w);
    a.diag[u]! += w;
    a.diag[v]! += w;
  };
  for (let v = 1; v < n; v++) link(rng.int(v), v);
  for (let e = 0; e < loops; e++) {
    const u = rng.int(n);
    const v = rng.int(n);
    if (u !== v) link(u, v);
  }
  for (let r = 0, sources = 1 + rng.int(3); r < sources; r++)
    a.diag[rng.int(n)]! += Math.exp(rng.uniform(-6, 6));
  return a;
}

/** A symmetric matrix with entries of both signs, made positive definite by its diagonal. */
function mixed(rng: Rng, n: number, density: number): Sym {
  const a: Sym = { n, i: [], j: [], off: [], diag: new Array<number>(n).fill(0) };
  for (let r = 0; r < n; r++)
    for (let c = r + 1; c < n; c++)
      if (rng.next() < density) {
        const v = rng.uniform(-1, 1);
        a.i.push(c);
        a.j.push(r);
        a.off.push(v);
        a.diag[r]! += Math.abs(v);
        a.diag[c]! += Math.abs(v);
      }
  for (let r = 0; r < n; r++) a.diag[r]! += rng.uniform(0.01, 1);
  return a;
}

/** Factors and solves `a` both ways and returns the sparse solver's error against the dense. */
function compare(a: Sym, rng: Rng, order?: SparseOrdering) {
  const s = createSparseCholesky(a.n, a.i, a.j, order ? { order } : {});
  s.diag.set(a.diag);
  s.offDiag.set(a.off);
  expect(s.factor()).toBe(-1);
  const b = Float64Array.from({ length: a.n }, () => rng.uniform(-1, 1));
  const x = s.solve(b, new Float64Array(a.n));

  const d = dense(a);
  const l = d.slice();
  expect(denseCholesky(l, a.n)).toBe(-1);
  const xd = b.slice();
  denseCholeskySolve(l, a.n, xd);

  const r = mulDense(d, a.n, x).map((v, k) => v - b[k]!);
  return {
    s,
    // Difference from the dense solution, relative to its size.
    error: maxAbs(x.map((v, k) => v - xd[k]!)) / maxAbs(xd),
    // Backward error ‖Ax − b‖ / (‖A‖·‖x‖), in the max norm.
    residual: maxAbs(r) / (maxAbs(d) * maxAbs(x)),
  };
}

describe('dense Cholesky', () => {
  it('factors the textbook 3×3 example exactly', () => {
    // A = L·Lᵀ with L = [[2, 0, 0], [6, 1, 0], [−8, 5, 3]].
    const a = Float64Array.of(4, 12, -16, 12, 37, -43, -16, -43, 98);
    expect(denseCholesky(a, 3)).toBe(-1);
    expect([a[0], a[3], a[4], a[6], a[7], a[8]]).toEqual([2, 6, 1, -8, 5, 3]);
    const b = Float64Array.of(4 * 1 + 12 * 2 - 16 * 3, 12 + 74 - 129, -16 - 86 + 294);
    denseCholeskySolve(a, 3, b);
    expect(Array.from(b)).toEqual([1, 2, 3]);
  });

  it('reports the first pivot that is not positive', () => {
    expect(denseCholesky(Float64Array.of(1, 2, 2, 1), 2)).toBe(1);
    expect(denseCholesky(Float64Array.of(0, 0, 0, 1), 2)).toBe(0);
  });
});

describe('minimum-degree order', () => {
  const graph = (n: number, edges: [number, number][]) => {
    const g = Array.from({ length: n }, () => new Set<number>());
    for (const [u, v] of edges) {
      g[u]!.add(v);
      g[v]!.add(u);
    }
    return g;
  };
  const fill = (n: number, edges: [number, number][], order?: SparseOrdering) => {
    const s = createSparseCholesky(
      n,
      edges.map((e) => e[0]),
      edges.map((e) => e[1]),
      order ? { order } : {},
    );
    return s.nnzL - s.nnzA;
  };

  it('leaves no fill on a tree (branched networks factor exactly in place)', () => {
    const rng = createRng(7);
    const edges: [number, number][] = [];
    for (let v = 1; v < 300; v++) edges.push([rng.int(v), v]);
    expect(fill(300, edges)).toBe(0);
    // The same tree in its given order fills: the solver is not just lucky.
    expect(fill(300, edges, 'natural')).toBeGreaterThan(0);
  });

  it('leaves the hub of a star until its leaves are gone', () => {
    const edges: [number, number][] = Array.from({ length: 9 }, (_, k) => [0, k + 1]);
    const perm = minimumDegreeOrder(10, graph(10, edges));
    // Once eight leaves are gone, the hub and the last leaf tie at degree 1.
    expect(Array.from(perm).indexOf(0)).toBeGreaterThanOrEqual(8);
    expect(fill(10, edges)).toBe(0);
    expect(fill(10, edges, 'natural')).toBe(36); // the hub first joins all nine leaves
  });

  it('fills a single loop of n nodes with n − 3 entries, the least possible', () => {
    const n = 12;
    const edges: [number, number][] = Array.from({ length: n }, (_, k) => [k, (k + 1) % n]);
    expect(fill(n, edges)).toBe(n - 3);
  });

  it('fills a 30 × 30 grid far less than its natural (banded) order', () => {
    const k = 30;
    const edges: [number, number][] = [];
    for (let r = 0; r < k; r++)
      for (let c = 0; c < k; c++) {
        if (c + 1 < k) edges.push([r * k + c, r * k + c + 1]);
        if (r + 1 < k) edges.push([r * k + c, (r + 1) * k + c]);
      }
    const md = fill(k * k, edges);
    const natural = fill(k * k, edges, 'natural');
    // Natural order fills the band of width k: exactly (k − 1)³ entries. Minimum degree fills
    // 7,711 here (measured), less than a third.
    expect(natural).toBe((k - 1) ** 3);
    expect(md).toBeLessThan(natural / 3);
  });

  it('counts the same fill as eliminating the graph by hand, in any order (property)', () => {
    // An independent route to the symbolic factorisation: eliminate each vertex in turn and
    // join its remaining neighbours, counting the edges that are new.
    const byHand = (n: number, edges: [number, number][], perm: ArrayLike<number>) => {
      const g = graph(n, edges);
      let added = 0;
      for (let k = 0; k < n; k++) {
        const v = perm[k]!;
        const nbrs = [...g[v]!];
        for (const u of nbrs) g[u]!.delete(v);
        for (let a = 0; a < nbrs.length; a++)
          for (let b = a + 1; b < nbrs.length; b++)
            if (!g[nbrs[a]!]!.has(nbrs[b]!)) {
              g[nbrs[a]!]!.add(nbrs[b]!);
              g[nbrs[b]!]!.add(nbrs[a]!);
              added++;
            }
      }
      return added;
    };
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        fc.integer({ min: 2, max: 50 }),
        fc.boolean(),
        (seed, n, natural) => {
          const rng = createRng(seed);
          const edges: [number, number][] = [];
          for (let e = 0, m = rng.int(3 * n); e < m; e++) {
            const u = rng.int(n);
            const v = rng.int(n);
            if (u !== v) edges.push([u, v]);
          }
          const s = createSparseCholesky(
            n,
            edges.map((e) => e[0]),
            edges.map((e) => e[1]),
            { order: natural ? 'natural' : 'minimum-degree' },
          );
          expect(s.nnzL - s.nnzA).toBe(byHand(n, edges, s.perm));
        },
      ),
      { numRuns: 200 },
    );
  });

  it('breaks ties by the lowest index, so the order is fixed', () => {
    const perm = minimumDegreeOrder(
      4,
      graph(4, [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ]),
    );
    expect(Array.from(perm)).toEqual([0, 1, 2, 3]);
  });
});

describe('sparse Cholesky against the dense oracle', () => {
  it('solves network matrices with conductances over five orders of magnitude (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        fc.integer({ min: 1, max: 120 }),
        fc.integer({ min: 0, max: 60 }),
        (seed, n, loops) => {
          const rng = createRng(seed);
          const { error, residual } = compare(network(rng, n, loops), rng);
          // Conductances spread over e¹² ≈ 1.6·10⁵, so the condition number can reach 10⁸ or so:
          // the two solutions agree to that times ε, and the backward error is ε-sized.
          expect(error).toBeLessThan(1e-6);
          expect(residual).toBeLessThan(1e-14);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('solves symmetric matrices with entries of both signs, in every order (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 2 ** 31 - 1 }),
        fc.integer({ min: 1, max: 60 }),
        fc.double({ min: 0, max: 0.5, noNaN: true }),
        fc.constantFrom<'minimum-degree' | 'natural' | 'reverse'>(
          'minimum-degree',
          'natural',
          'reverse',
        ),
        (seed, n, density, which) => {
          const rng = createRng(seed);
          const a = mixed(rng, n, density);
          const order: SparseOrdering =
            which === 'reverse' ? Array.from({ length: n }, (_, k) => n - 1 - k) : which;
          const { error, residual } = compare(a, rng, order);
          // Diagonally dominant, condition number below about 200: agreement to 1e-12.
          expect(error).toBeLessThan(1e-12);
          expect(residual).toBeLessThan(1e-14);
        },
      ),
      { numRuns: 200 },
    );
  });

  it('refactors with new values and gives the same bits as a fresh solver', () => {
    const rng = createRng(3);
    const a = network(rng, 80, 40);
    const s = createSparseCholesky(a.n, a.i, a.j);
    const b = Float64Array.from({ length: a.n }, () => rng.uniform(-1, 1));
    for (let round = 0; round < 3; round++) {
      const values = a.off.map((v) => v * rng.uniform(0.5, 2));
      const diag = a.diag.map((v) => v * 2);
      s.diag.set(diag);
      s.offDiag.set(values);
      expect(s.factor()).toBe(-1);
      const x = s.solve(b, new Float64Array(a.n));

      const fresh = createSparseCholesky(a.n, a.i, a.j);
      fresh.diag.set(diag);
      fresh.offDiag.set(values);
      fresh.factor();
      expect(Array.from(fresh.solve(b.slice()))).toEqual(Array.from(x));
    }
  });

  it('adds up pairs that name the same two rows (parallel links)', () => {
    const s = createSparseCholesky(2, [0, 1, 0], [1, 0, 1]);
    expect(s.nnzA).toBe(1);
    s.diag.set([4, 4]);
    s.offDiag.set([-1, -0.5, -0.5]); // A = [[4, −2], [−2, 4]]
    expect(s.factor()).toBe(-1);
    const x = s.solve(Float64Array.of(2, 2));
    expect(x[0]).toBeCloseTo(1, 15);
    expect(x[1]).toBeCloseTo(1, 15);
  });

  it('names the row where a matrix stops being positive definite, and recovers', () => {
    // A path whose fixed-head node was removed: a singular Laplacian.
    const n = 5;
    const i = [0, 1, 2, 3];
    const j = [1, 2, 3, 4];
    const s = createSparseCholesky(n, i, j);
    s.offDiag.fill(-1);
    s.diag.set([1, 2, 2, 2, 1]);
    const bad = s.factor();
    expect(bad).toBe(s.perm[n - 1]); // the last pivot is the zero one
    s.diag[0] = 2; // tie node 0 to a reservoir
    expect(s.factor()).toBe(-1);
    const x = s.solve(Float64Array.of(1, 0, 0, 0, 0));
    expect(Array.from(x).every((v) => Math.abs(v - 1) < 1e-14)).toBe(true);
  });

  it('refuses malformed patterns and orders', () => {
    expect(() => createSparseCholesky(0, [], [])).toThrow(LinalgError);
    expect(() => createSparseCholesky(3, [0], [0])).toThrow(/diagonal/);
    expect(() => createSparseCholesky(3, [0], [3])).toThrow(/outside/);
    expect(() => createSparseCholesky(3, [0, 1], [1])).toThrow(/length/);
    expect(() => createSparseCholesky(3, [0], [1], { order: [0, 0, 1] })).toThrow(/permutation/);
    expect(() => createSparseCholesky(3, [0], [1], { order: [0, 1] })).toThrow(/entries/);
  });
});

describe('sparse Cholesky at run time', () => {
  /** Bytes allocated per call of `fn`, on average (as @simengr/verify measures a step). */
  function bytesPerCall(fn: () => void, calls: number): number {
    const profiler = new GCProfiler();
    const before = process.memoryUsage().heapUsed;
    profiler.start();
    for (let k = 0; k < calls; k++) fn();
    const after = process.memoryUsage().heapUsed;
    let freed = 0;
    for (const gc of profiler.stop()?.statistics ?? [])
      freed += gc.beforeGC.heapStatistics.usedHeapSize - gc.afterGC.heapStatistics.usedHeapSize;
    return (after - before + freed) / calls;
  }

  it('factors and solves without allocating (the 32-byte step budget)', () => {
    const rng = createRng(11);
    const a = network(rng, 400, 200);
    const s = createSparseCholesky(a.n, a.i, a.j);
    s.diag.set(a.diag);
    s.offDiag.set(a.off);
    const b = Float64Array.from({ length: a.n }, () => rng.uniform(-1, 1));
    const x = new Float64Array(a.n);
    const call = () => {
      s.factor();
      s.solve(b, x);
    };
    for (let k = 0; k < 2000; k++) call();
    expect(bytesPerCall(call, 5000)).toBeLessThan(32);
  });
});
