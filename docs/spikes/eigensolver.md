# Eigensolver: build notes (phase 6, step 2, first part)

**Status: written 2026-12-22**, with the pull request that adds it. It records what was built in
`@simengr/kernel` for `beam` and `torsional-modes`, how it is tested, how accurate it is, and what
it costs. Measured on an Intel Xeon 2.10 GHz cloud VM (4 vCPUs), Node 22.24.0.

## 1. What was built

`packages/kernel/src/numerics/eigen.ts`, exported from `@simengr/kernel`:

- `generalizedEigen(k, m, n)` solves K φ = λ M φ, with λ = ω². It reduces the problem with the
  kernel's dense Cholesky of M and runs cyclic Jacobi rotations, as the plan says. K may be singular
  or indefinite; M must be positive definite.
- `symmetricEigen(a, n)` is the same with M the identity.
- Both return `values` in increasing order, `vectors` with φᵀMφ = 1, and `resolution`, the smallest
  difference in λ that the method can tell from rounding. An eigenvalue within `resolution` of zero
  is returned as exactly 0, so a free shaft line gives ω = 0 and never the root of −10⁻¹⁷.

Both allocate, so an engine calls them in `init` or `reconfigure`. They use only +, −, ×, ÷ and √,
which IEEE 754 fixes, so they give the same bits on every host and do not wait for phase 4's exact
maths.

## 2. The rule for signs and repeated eigenvalues

A mode's sign is arbitrary, and so is the basis when an eigenvalue repeats. The rule:

- Weigh component i by √M[i][i]. This makes a displacement and a rotation comparable, so the rule
  does not change with the units.
- **Sign:** the first component whose weighted size is within 0.1 % of the largest is positive. "The
  largest is positive" would not do: in a symmetric beam two components tie, and rounding would
  choose between them.
- **Repeated eigenvalue:** the same test picks the component that the vectors together reach furthest
  in. The first vector is the one that reaches it, the others are zero there, and the rule repeats
  among them. The result depends on the space the vectors span, not on how the solver found it.

Eigenvalues within `resolution` of each other count as repeated and are set to their mean. Two modes
that are close but further apart than that keep the vectors the matrices give them, and those are
sensitive to small changes in the matrices, as they are in any solver.

## 3. Tests (`eigen.test.ts`, 14 tests)

| Test                                           | What it shows                                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Closed forms                                   | A 2×2 case, a 12-mass spring chain, two inertias on a shaft with its rigid turn at exactly 0            |
| Cantilever, 8 and 16 elements                  | The first three frequencies converge on the exact roots at fourth order                                 |
| Built from known eigenvalues, 200 random cases | n ≤ 24, a third of the eigenvalues repeated and one zero, M's scale spread over up to e⁸                |
| Residual and orthogonality, 200 random cases   | K φ = λ M φ and φᵀMφ = 1 to 10⁻¹³                                                                       |
| Count by elimination, 200 random shaft lines   | An independent route: the negative pivots of K − λM count the eigenvalues below λ (Sylvester)           |
| Matrices nudged by a few units of rounding     | The same modes, signs and bases, on a ring of four discs and on full matrices with repeated eigenvalues |
| A component's units changed                    | The same modes and signs                                                                                |
| Indefinite K, zero K, one row, malformed input | Negative eigenvalues kept; a non-finite entry or an M that is not positive definite is refused, by row  |

The three random tests also passed once at 8,000 cases each. As for the
[sparse solver](sparse-solver.md), these are kernel tests, not claims.

## 4. Accuracy

**Against LAPACK** (SciPy 1.18.1, `scipy.linalg.eigh`), in units of 2⁻⁵² × the largest eigenvalue:

- Beams of 4, 16 and 48 elements, four kinds of support: at most 12, against a `resolution` of 20 to
  79 in the same units.
- 300 random pairs, n ≤ 40, with badly conditioned M: 62 differ by more than `resolution`, by up to
  3.9 times. On the worst, checked in 40-digit arithmetic, this solver was 1.6 times `resolution` off
  and LAPACK 5.5. M's condition number there is 200 to 2,000 once its rows are scaled to a unit
  diagonal. A diagonal M has 1 and a beam's mass matrix 5 to 30, so the engines are inside the bound;
  the code's comment states the limit.

**`resolution` is 8·√n·2⁻⁵²·max λ**, about ten times the worst error measured on matrices built with
repeated eigenvalues (2 to 6.4 units, n from 3 to 80).

**Low modes lose digits on fine beams.** The error is relative to the highest eigenvalue, which grows
as the fourth power of the element count. A cantilever's first frequency, against the exact root:

| Elements | Error     | `resolution` over λ₁ |
| -------- | --------- | -------------------- |
| 16       | 1.3×10⁻⁷  | 1.9×10⁻⁷             |
| 32       | 7.7×10⁻⁹  | 4.3×10⁻⁶             |
| 64       | −4.9×10⁻⁸ | 9.8×10⁻⁵             |

Up to 32 elements the element's own error is the larger. At 64 rounding is, and refining further
makes the answer worse. **For step 3:** keep `beam`'s envelope to about 32 elements, or 64 with this
stated. A few hundred elements would bring λ₁ near `resolution`, where it would be reported as 0.

## 5. Cost

One call with vectors, on beams: 0.9 ms for 32 degrees of freedom (16 elements), 20 ms for 96 and
44 ms for 128. It grows a little faster than n³. That is fine for `init`, and for a slider that calls
`reconfigure` up to about 32 elements.

## 6. The rest of step 2

Built after the eigensolver, also on 2026-12-22: `steady` ([ADR 0031](../adr/0031-steady-engines.md),
accepted), and the quantities flexural rigidity (`EI`, N·m²) and mass per unit length (`rhoA`,
kg/m).
