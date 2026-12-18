# Sparse solver: build notes (phase 5, step 3)

**Status: written 2026-12-18**, with the pull request for step 3. It records what was built in
`@simengr/kernel` for P5-D8, how it is tested, and what it costs. Measured on an Intel Xeon
2.30 GHz cloud VM (4 vCPUs), Node 22.23.5, at commit `2975eac` plus this pull request.

## 1. What was built

`packages/kernel/src/numerics/linalg.ts`, exported from `@simengr/kernel`:

- `createSparseCholesky(n, i, j, { order })`: set-up, run once in an engine's `init`. It takes
  the off-diagonal pattern as pairs (one per link; parallel links may repeat a pair), finds the
  order, builds the permuted upper triangle in compressed columns, the elimination tree and the
  column counts of L (Davis 2006, sections 4.1 and 4.2), and sizes every array the factor and
  solve use. This is the only call that allocates.
- The returned solver has `diag` and `offDiag` (written by the engine before each factor; pairs
  naming the same two rows add up), `factor()` (up-looking Cholesky, Davis's `cs_chol`;
  returns −1, or the row whose pivot was not positive) and `solve(b, x?)`. Both allocate
  nothing. It also reports `perm`, `nnzA` and `nnzL` (fill = `nnzL − nnzA`).
- `minimumDegreeOrder(n, adjacency)`: plain minimum degree on the explicit elimination graph,
  ties to the lowest index, so the order is the same on every host.
- `denseCholesky` and `denseCholeskySolve`: the test oracle (P5-D8), allocation-free too.

Only the symmetric positive-definite case is built, as P5-D8 says; dense LU waits for an
engine that needs it.

## 2. Tests (`linalg.test.ts`, 15 tests)

| Test                                                        | What it shows                                                                                                                     |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Network matrices against the dense oracle, 200 random cases | GGA-shaped matrices (n ≤ 120, a tree plus up to 60 loops, conductances over e¹²): solutions agree to 1e-6, backward error < 1e-14 |
| Mixed-sign matrices, every order, 200 random cases          | Natural, reversed and minimum-degree orders all agree with the oracle to 1e-12, backward error < 1e-14                            |
| Fill against elimination by hand, 200 random graphs         | An independent route to the symbolic factorisation: the column counts give exactly the fill that eliminating the graph produces   |
| Tree, star, loop, 30 × 30 grid                              | No fill on a tree or star; n − 3 on a loop (the least possible); grid: natural fills (k − 1)³ = 24,389, minimum degree 7,711      |
| Refactor                                                    | New values, refactored three times: the same bits as a fresh solver                                                               |
| Parallel links, singular matrix, malformed input            | Pairs add up; a Laplacian with no fixed head fails at its last pivot and recovers once one is added; bad patterns are refused     |
| Allocation                                                  | Factor and solve of a 400-node network: under the conformance suite's 32 bytes per call, over 5,000 calls                         |

The random cases are drawn by fast-check (a new seed each run, printed on failure) and built
with the kernel's `createRng`. The plan asked for `testSeed`, but the kernel's tests may not
import `@simengr/verify` (the layering rule `kernel-depends-on-nothing` covers tests too), so
they follow the kernel's other property tests instead. The kernel's tests are not part of the
nightly random-seed runs, and these are not claims (claims belong to engines, ADR 0017).

## 3. Cost

Random network graphs (a random tree plus n/5 random extra links, which are less local than a
real network's loops, so fill is higher than a real network would give):

| n     | Links | Fill   | Set-up | Factor + solve |
| ----- | ----- | ------ | ------ | -------------- |
| 100   | 119   | 58     | 0.9 ms | 4 µs           |
| 1,000 | 1,199 | 2,295  | 6.4 ms | 117 µs         |
| 5,000 | 5,999 | 44,647 | 190 ms | 4.9 ms         |

Set-up grows as n² because the minimum-degree search is a linear scan; it runs once per run, so
this is acceptable up to some 10⁴ junctions. A bucketed degree list would make it near-linear if
a larger network needs it.

## 4. Not done here: EPANET's own order

The plan also asks for a comparison "against EPANET's own ordering on the benchmark networks'
matrices". Two things are missing for it in step 3. The benchmark networks are converted by
step 5's tools script (P5-D10), so they are not in the repository yet. And EPANET's order
(`genmmd`, multiple minimum degree) is internal to its C library: neither the toolkit API nor
epanet-js exposes the order or the fill. Getting it means building OWA-EPANET from source in a
dev-only tool and reading its sparse-matrix structure (`Smatrix.XLNZ`) after `EN_openH`. That
was not possible in the session that built this step. The comparison moves to step 5, with the
networks. JRJune decided on 2026-12-18 how to get EPANET's numbers: a dev-only script in
`tools/references/` builds OWA-EPANET (MIT) from a pinned commit, opens each benchmark network
and records its fill, checked in like the PyChrono traces (P5-D9).
