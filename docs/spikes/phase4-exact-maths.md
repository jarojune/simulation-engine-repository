# Exact maths: accuracy, traces, claims and the seed sweep (phase 4, step 1)

What changed when the kernel, the equations and the engines took `exp`, `log`, `pow`, `sin` and
their kin from the kernel's `exact`, a port of fdlibm, instead of from `Math` (P4-D1 in the
[phase 4 plan](../phase-4-plan.md)). This is the evidence for P4-D9's light physics re-check, in
which JRJune confirms the claims' measured values and the sweep. **Confirmed by JRJune on
2026-12-28**, after pull request 105 merged.

- **Before:** commit `e36e8e9` (`main` on 2026-12-28). **After:** commit `a4c84db`.
- Measured on 2026-12-28 on a Linux cloud VM with Node 22; the sweep ran in GitHub Actions.

**Result.** The change is in the last digits only. Every claim passes at its fixed seed with its
tolerance, seed and statement unchanged. The 200-seed sweep
passes: 2 failures in 115,800 test runs, both within their claims' designed rates and both there
before the change.

## Accuracy

The largest distance from the correctly rounded result (MPFR's), in units in the last place (ulp),
over 300,000 inputs per function:

| Function |  ulp | Function |  ulp | Function |  ulp |
| -------- | ---: | -------- | ---: | -------- | ---: |
| `exp`    | 0.88 | `cos`    | 0.76 | `tanh`   | 2.10 |
| `expm1`  | 0.78 | `tan`    | 0.81 | `asinh`  | 1.55 |
| `log`    | 0.70 | `acos`   | 0.87 | `atanh`  | 1.60 |
| `log1p`  | 0.77 | `atan`   | 0.75 | `cbrt`   | 0.67 |
| `log10`  | 1.70 | `atan2`  | 1.43 | `hypot`  | 0.98 |
| `pow`    | 0.81 | `sinh`   | 1.62 |          |      |
| `sin`    | 0.76 | `cosh`   | 1.30 |          |      |

Against Node 22's `Math` over the same inputs, every function gives the same bits except `sin` and
`cos` (about 1 % of inputs differ), `pow` (about 4.5 %) and `hypot` (about 30 %). That is why so
few of the engines' numbers moved.

The kernel's tests hold each function to these limits against
[`packages/kernel/reference/exact-maths.json`](../../packages/kernel/reference/exact-maths.json),
which `tools/references/exact-maths.py` writes with MPFR, and pin the bits themselves. A browser
test compares Chromium's bits with Node's over 100,000 inputs per function.

## Golden traces and claims, by engine

"Unchanged" counts measured values that are the same to the last bit. A claim that spans several
tests counts once per test.

| Engine            | Golden traces changed | Claim results | With a measured value | Unchanged |
| ----------------- | --------------------: | ------------: | --------------------: | --------: |
| `beam`            |               0 of 18 |            47 |                    47 |        47 |
| `driveline`       |               0 of 27 |            59 |                    59 |        59 |
| `heat-grid`       |               0 of 39 |            15 |                    14 |        14 |
| `monte-carlo`     |               0 of 24 |             8 |                     8 |         8 |
| `particle-lab`    |               3 of 42 |            26 |                    25 |        24 |
| `pipe-network`    |               6 of 27 |           100 |                   100 |        85 |
| `piston-lab`      |               0 of 36 |            12 |                    11 |        11 |
| `quanta-exchange` |               0 of 27 |            14 |                     9 |         9 |
| `thermal-network` |               0 of 21 |             9 |                     7 |         7 |
| `vibration-lab`   |               3 of 21 |            22 |                    22 |        20 |
| **All**           |             12 of 282 |           312 |                   302 |       284 |

- **Particle Lab:** the three traces of the case "every action", whose equal-speeds action draws
  directions with `sin` and `cos`. The largest relative change in a final observable is 7 × 10⁻¹⁴.
- **Vibration Lab:** the three traces of "damper and drive changed in place"; 3 × 10⁻¹⁵.
- **Pipe Network:** the traces of "preset two-loops" and "demand multiplied, tolerance tightened".
  Only the solver's residuals differ visibly, and they are rounding themselves (about 10⁻¹⁷).

## The 18 measured values that changed

"Shift" is the change divided by the claim's tolerance.

| Claim                            |      Before |       After |   Tolerance |   Shift |
| -------------------------------- | ----------: | ----------: | ----------: | ------: |
| `particle-lab/maxwell-boltzmann` |  0.00231202 |     0.14807 |           3 | 4.9e-02 |
| `pipe-network/convergence`       |       1.317 |       1.317 |          10 | 1.8e-09 |
| `pipe-network/convergence`       |    0.578489 |    0.578185 |          10 | 3.0e-05 |
| `pipe-network/epanet`            | 0.000677753 | 0.000632741 |           1 | 4.5e-05 |
| `pipe-network/epanet`            |   0.0146901 |   0.0146969 |           1 | 6.7e-06 |
| `pipe-network/epanet`            |   0.0271685 |   0.0217881 |           1 | 5.4e-03 |
| `pipe-network/epanet`            |    0.261404 |    0.261029 |           1 | 3.7e-04 |
| `pipe-network/epanet`            |   0.0786097 |   0.0786073 |           1 | 2.4e-06 |
| `pipe-network/epanet`            |   0.0757173 |    0.129693 |           1 | 5.4e-02 |
| `pipe-network/epanet`            |    0.374858 |    0.167194 |           1 | 2.1e-01 |
| `pipe-network/epanet`            |   0.0435558 |   0.0758427 |           1 | 3.2e-02 |
| `pipe-network/epanet`            |  0.00163186 |  0.00183219 |           1 | 2.0e-04 |
| `pipe-network/flow-balance`      | 1.34815e-16 | 1.42645e-16 |       1e-13 | 7.8e-05 |
| `pipe-network/friction-networks` | 9.83836e-11 | 9.83836e-11 |    1.01e-10 | 2.0e-10 |
| `pipe-network/junction-balance`  |    0.023758 |   0.0494641 |           1 | 2.6e-02 |
| `pipe-network/one-junction`      | 2.18074e-16 |  3.3285e-16 |       2e-10 | 5.7e-07 |
| `vibration-lab/energy-ledger`    | 1.65355e-14 | 1.65171e-14 |       2e-09 | 9.2e-09 |
| `vibration-lab/pychrono`         | 1.57449e-06 | 1.57449e-06 | 1.73521e-06 | 2.2e-12 |

- **`maxwell-boltzmann`** is statistical: its value is a deviation measured on a chaotic gas, whose
  particles take another path after a change in the last bit. The new value is another draw from
  the same distribution, which the sweep checks.
- **`epanet`**'s values are the largest difference from EPANET over what the two solvers' last
  corrections allow. The differences are rounding and stopping error on both sides, so a last-bit
  change in `pow` moves them, always well inside 1.

## The 200-seed sweep

Every engine's tests, private engines included, ran at 200 base seeds drawn at random from the
32-bit range, at commit `a4c84db`, in the nightly workflow started by hand on the branch
([run 52303662915](https://github.com/jarojune/simulation-engine-repository/actions/runs/52303662915),
2026-12-28). 115,800 test runs, 2 failures:

| Claim                            |       Base | Failures in 200 | Designed rate | Measured | Limit       |
| -------------------------------- | ---------: | --------------: | ------------- | -------- | ----------- |
| `piston-lab/free-expansion`      | 2599470952 |               1 | 1 in 1,000    | 0.41717  | above 0.42  |
| `piston-lab/insulated-first-law` | 2007877408 |               1 | 1 in 1,000    | 0.00553  | below 0.005 |

- **Within their rates.** A claim designed to fail 1 run in 1,000 fails at least once in 200 runs
  with probability 0.18; P3-D9 fails a claim at three or more.
- **Not caused by exact maths.** At the same two seeds the code before the change (`e36e8e9`) fails
  the same two tests, with the same measured values to every digit printed.
- The run shows as failed on GitHub because the nightly workflow fails on any failure. It ran on a
  branch, so it opened no issue. `pnpm nightly:report --fetch` counts its test runs with the
  nights'.
