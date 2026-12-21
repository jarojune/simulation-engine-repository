# Pipe Network: the input checker and the continuity correction estimate (2026-12-21)

The [rattle exploration](../exploration-rattle.md), section 5.3, proposed a check before `init`
that refuses degenerate networks, so that `convergence` could hold for every network the check
accepts. This note records what was found and built, and the changes JRJune's physics review of
pull request 95 asked for (CR-01 to CR-07). No head, flow, iteration count or golden trace
changes.

## 1. Why `convergence` failed

`convergence` compares each head at `tol` with the head of a solve at 10⁻¹², and allowed 10 `tol`
of the head range. It declared that 1 run in 300 fails, because about 1 random network in
100,000 exceeded the factor ([build notes](pipe-network.md), section 11).

The six networks of `networks/ill-conditioned.json` show the cause. In all six, the energy
residual of every pipe at the end of the solve (|H_from − H_to − h(Q)|) is below 0.01 `tol` of
the head range, so the stopping rule is not at fault; in four of the six, solves at 10⁻¹² and
10⁻¹⁴ give the same heads to the last bit. What differs is the continuity residual, the flow
imbalance left at the junctions, which in these networks is rounding:

- A nearly still pipe sits on EPANET's straight line, where its P = 1/h′ is up to 9.3×10⁵ m²/s.
  Rounding of its end heads (u|H|, about 10⁻¹⁴ m) moves its flow by up to 10⁻¹⁰ m³/s, and
  leaves its junctions out of balance by that much.
- Where that imbalance has to leave through a stiff pipe (P as small as 2×10⁻⁴ m²/s, a small
  pipe carrying much more than it comfortably can), the heads move by imbalance ÷ P: in these
  six, from 6×10⁻⁷ m in a head range of 150 m to 2×10⁻⁴ m in one of 90 km.

The solve at 10⁻¹² carries an error of the same kind and size, so comparing two solves measures
both. Section 8 compares each with the exact solution.

## 2. The continuity correction estimate

After each solve, the engine computes ρ = max |A⁻¹e|, with A the linearised head matrix at the
final flows and e the result `imbalances`: the largest change in a junction head that would
remove the junction imbalances, to first order. It costs one factorisation and one back-solve,
against the two to five of each that a re-solve already does.

**What it is and is not (CR-01).** ρ is a first-order estimate of the head correction the
continuity residual calls for, and so an empirical estimate of the head error that residual
leaves, in metres. It is not a proven accuracy limit, and not all of the error: the full
linearised correction also carries the pipes' energy residual r, as B P r (B the incidence
matrix, P the diagonal of conductances; [EPANET 2.2, §12](https://usepa.github.io/EPANET2.2/12_analysis_algorithms.html)),
which the stopping rule holds to `tol` of the head range and ρ leaves out. In the networks
studied the continuity residual is mostly rounding, but ρ does not tell rounding from any other
cause of imbalance. A combined continuity and energy estimator is left for later.

**When it is computed (CR-04).** It depends on the flows, through A, and on the imbalances,
through the flows and the demands. A solve that iterates computes it afresh; a solve that does
not iterate keeps it only if the demand multiplier and the head shift are those it was computed
at. A demand change small enough to meet the stopping rule with no iteration still moves every
imbalance, so it is computed again. `restore` computes it from the restored flows and
imbalances, which gives the same value as the solve did.

**When it is unavailable (CR-05).** If the head system cannot be factored or the result is not
finite, ρ is NaN, not infinity; `diagnostics` says the estimate is unavailable, and the claim's
measure treats an unavailable estimate, a non-finite discrepancy or an empty head range with a
non-zero discrepancy as infinite, so none of them can pass. A solve that does not converge has
no estimate and stays an error (`not-converged`). A network with no junction (which the schema
refuses) has no head system and an estimate of 0.

Estimates at each `tol` on the presets and benchmarks, as a multiple of `tol` × head range:

| Network        | 10⁻⁶      | 10⁻⁸     | 10⁻¹⁰    | 10⁻¹²    |
| -------------- | --------- | -------- | -------- | -------- |
| loop           | 2.3×10⁻¹⁰ | 4.0×10⁻⁸ | 4.0×10⁻⁶ | 4.0×10⁻⁴ |
| single-pipe    | 0         | 0        | 0        | 0        |
| series         | 0         | 0        | 0        | 9.3×10⁻⁵ |
| parallel       | 1.7×10⁻¹⁰ | 0        | 0        | 0        |
| bridge         | 6.3×10⁻⁸  | 3.4×10⁻³ | 0.34     | 34       |
| two-reservoirs | 1.5×10⁻¹⁰ | 5.1×10⁻⁹ | 5.1×10⁻⁷ | 5.1×10⁻⁵ |
| Net1           | 1.3×10⁻¹⁰ | 1.3×10⁻⁸ | 7.0×10⁻⁷ | 7.0×10⁻⁵ |
| Net2           | 2.0×10⁻⁸  | 1.6×10⁻⁶ | 1.0×10⁻⁴ | 1.0×10⁻² |
| Net3           | 3.6×10⁻⁴  | 3.6×10⁻² | 3.6      | 460      |

## 3. `convergence`, restated (CR-02)

JRJune chose (2026-12-21) to restate `convergence` and drop its declared failure rate. The claim
is empirical: on its population, the six ill-conditioned networks and 300 random networks drawn
by `randomNetwork` at its seed, with inputs drawn as before, at `tol` = 10⁻⁶, 10⁻⁸ and 10⁻¹⁰,
every datum-relative junction head is within 10 `tol` × head range + ρ(test) + ρ(reference) of
the solve at 10⁻¹², in at most 30 iterations. It asserts no universal bound and no zero
probability of failure.

It reports both measures, each over `tol` × head range:

| `tol` | Raw discrepancy | Adjusted (less both estimates), the claimed measure |
| ----- | --------------- | --------------------------------------------------- |
| 10⁻⁶  | 1.32            | 1.32                                                |
| 10⁻⁸  | 0.84            | 0.84                                                |
| 10⁻¹⁰ | 39.4            | 0.58                                                |

Over 3 million random networks (four seeds of 750,000, inputs as the claim draws them), raw and
adjusted:

| `tol` | Largest raw | Networks with raw above 10, of 3 million | Largest adjusted |
| ----- | ----------- | ---------------------------------------- | ---------------- |
| 10⁻⁶  | 2.84        | 0                                        | 2.84             |
| 10⁻⁸  | 1.94        | 0                                        | 1.94             |
| 10⁻¹⁰ | 342         | 31                                       | 2.00             |

The claim converges the heads measured from the datum, the first reservoir's head. The absolute
heads the engine reports are those plus the datum, rounded to the double nearest (about
1.4×10⁻¹⁴ m at 80 m), which the claim does not verify on its own.

## 4. The `continuity-correction` warning (CR-03)

`diagnostics` reports `continuity-correction` (warning, key `tol`) when ρ exceeds the
convergence accuracy target, 10 `tol` of the head range, giving both in metres: "estimated head
correction from continuity imbalance exceeds the convergence accuracy target; reducing tol may
not provide a corresponding improvement in accuracy". It also reports, with the same code, an
estimate that is unavailable. It never refuses a network, and the junction diagnostics
(`junction-imbalance`) are unchanged.

| `tol` | Random networks warned, of 100,000 |
| ----- | ---------------------------------- |
| 10⁻⁶  | 0                                  |
| 10⁻⁸  | 0                                  |
| 10⁻¹⁰ | 1                                  |
| 10⁻¹² | 390                                |

No preset or benchmark network is warned at the default `tol`; at 10⁻¹², Net3 and the bridge
are. Of the 31 networks of 3 million whose raw discrepancy passed 10 at 10⁻¹⁰, 14 are warned: in
the others neither estimate passes the target alone, but the two together do.

The target is the claim's factor of 10, not 1, because at 1 the benchmark Net3 (3.6) would be
warned at the default `tol`.

## 5. The checker

`checkNetwork(model)` runs before any solve and returns the structural problems it can assess,
each with a code, a JSON pointer to the element and a message; `init` throws with all of them,
one a line. It does not promise that an accepted network can be solved numerically, nor that it
is physically adequate (CR-07). It refuses five conditions, each of which leaves the network
undefined or its head system singular for every input:

| Code                | Condition                                                       |
| ------------------- | --------------------------------------------------------------- |
| `duplicate-node`    | Two nodes (junctions and reservoirs together) share an id       |
| `duplicate-pipe`    | Two pipes share an id                                           |
| `unknown-node`      | A pipe starts or ends at an id that is no node                  |
| `self-loop`         | A pipe starts and ends at the same node                         |
| `isolated-junction` | A junction reaches no reservoir (checked only if the rest pass) |

The engine refused all five before, but stopped at the first; the checker is exported, so a host
can check a network before it starts a run.

As Rattle's `tests/flaws` do, `checker.test.ts` tests each refusal with its code and path beside
a near miss the checker must accept and the engine must solve: a pipe that shares a node's id,
ids that differ only in case, a pipe ending at a reservoir, parallel pipes, a junction joined to
the network only through another junction. It also accepts every example, benchmark and
ill-conditioned network, and 3000 random ones.

**A sixth condition was tried and dropped.** A check that each pipe's resistance is finite
refused a pipe of diameter 10⁻⁷⁰ m, but its near miss, 10⁻⁵⁰ m, passed the check and then made
the head system singular. Where the line falls depends on the flows, which only the solve
knows, so sizes are left to the envelope's `out-of-envelope` warning (diameters below 0.1 m)
and to `not-converged`, an error.

## 6. Cost

Net3 re-solving after each change of the demand multiplier (four iterations): 74 µs a step with
the estimate, 85 µs without, one run each on a 4-core cloud machine, so within the noise. A step
with unchanged inputs, which `pnpm cost:engine` measures, does no iteration and computes nothing
new.

## 7. Regression tests (CR-04, CR-05)

In `checker.test.ts`: the estimate agrees with a dense solve of the same system; it survives save
and restore exactly and is kept while nothing changes; after a demand change of 10⁻⁹ that Net3
accepts with no iteration, it is computed afresh, differs from before, matches the dense solve
and survives save and restore; an estimate made unavailable (a NaN flow in a restored state) is
NaN, is reported as unavailable, and cannot pass the claim's measure, nor can a non-finite
discrepancy; a solve that does not converge has no estimate and stays an error; a zero head
range gives an estimate of 0 and no warning; a network with no junction gives 0.

## 8. Against the exact solution (CR-06)

`pnpm reference:pipe-network-exact` (`tools/references/pipe-network-exact.ts` and `.py`) solves
each case with the engine at four `tol`, and solves the same regularised equations, with the
engine's own resistances, demands and reservoir heads, in 60-digit decimal arithmetic. This is
a numerical check of the solve against its own equations, not a physical validation: the
equations, EPANET's straight line near zero flow and its transitional interpolation included,
are taken as given.

Columns: the head range; the largest actual head error against the exact solution, in metres
and in `tol` × head range; the largest continuity residual (`flowImbalance`) and energy residual
(`headImbalance`) the solve left; the estimate ρ; the actual error over ρ, and less ρ in
`tol` × head range; and the raw and adjusted discrepancies of `convergence` against the solve at
10⁻¹².

| Case                          | tol     | Head range, m | Actual error, m | Actual, tol × range | Continuity residual, m³/s | Energy residual, m | Estimate ρ, m | Actual ÷ ρ | Actual less ρ, tol × range | Raw discrepancy, tol × range | Adjusted   |
| ----------------------------- | ------- | ------------- | --------------- | ------------------- | ------------------------- | ------------------ | ------------- | ---------- | -------------------------- | ---------------------------- | ---------- |
| ill-conditioned 1 (CM)        | 1.0e-6  | 149           | 2.5e-7          | 0.0017              | 6.0e-11                   | 1.5e-9             | 2.5e-7        | 1.0        | 0.0000038                  | 0.0011                       | -0.0033    |
|                               | 1.0e-8  |               | 1.8e-7          | 0.12                | 3.8e-11                   | 2.8e-14            | 1.8e-7        | 1.0        | -1.8e-8                    | 0.39                         | -3.4e-8    |
|                               | 1.0e-10 |               | 1.8e-7          | 12                  | 3.8e-11                   | 2.8e-14            | 1.8e-7        | 1.0        | -0.0000018                 | 39                           | -0.0000034 |
|                               | 1.0e-12 |               | 4.1e-7          | 2761                | 4.8e-11                   | 8.9e-16            | 4.1e-7        | 1.0        | -0.00016                   | –                            | –          |
| ill-conditioned 2 (CM)        | 1.0e-6  | 9.0           | 6.3e-8          | 0.0070              | 4.1e-10                   | 1.8e-15            | 6.3e-8        | 1.0        | -1.6e-10                   | 0.0034                       | -0.014     |
|                               | 1.0e-8  |               | 6.3e-8          | 0.70                | 4.1e-10                   | 1.8e-15            | 6.3e-8        | 1.0        | -1.6e-8                    | 0.34                         | -1.4       |
|                               | 1.0e-10 |               | 6.3e-8          | 70                  | 4.1e-10                   | 1.8e-15            | 6.3e-8        | 1.0        | -0.0000016                 | 34                           | -140       |
|                               | 1.0e-12 |               | 9.4e-8          | 10446               | 5.5e-10                   | 1.8e-15            | 9.4e-8        | 1.0        | -0.000079                  | –                            | –          |
| ill-conditioned 3 (DW)        | 1.0e-6  | 90479         | 1.8e-3          | 0.020               | 1.1e-10                   | 2.9e-3             | 9.2e-5        | 20         | 0.019                      | 0.021                        | 0.019      |
|                               | 1.0e-8  |               | 8.7e-5          | 0.096               | 2.0e-10                   | 1.9e-9             | 8.7e-5        | 1.0        | 0.0000014                  | 0.23                         | 7.2e-8     |
|                               | 1.0e-10 |               | 8.7e-5          | 9.6                 | 2.0e-10                   | 1.9e-9             | 8.7e-5        | 1.0        | 0.00014                    | 23                           | 0.0000072  |
|                               | 1.0e-12 |               | 1.2e-4          | 1324                | 2.4e-10                   | 1.9e-9             | 1.2e-4        | 1.0        | -0.013                     | –                            | –          |
| ill-conditioned 4 (CM)        | 1.0e-6  | 469           | 2.6e-6          | 0.0055              | 8.3e-11                   | 2.0e-12            | 2.6e-6        | 1.0        | 1.1e-9                     | 0.0071                       | 8.3e-10    |
|                               | 1.0e-8  |               | 1.3e-7          | 0.028               | 2.7e-11                   | 5.7e-14            | 1.3e-7        | 1.0        | 6.6e-9                     | 0.19                         | -1.1e-8    |
|                               | 1.0e-10 |               | 1.3e-7          | 2.8                 | 2.7e-11                   | 5.7e-14            | 1.3e-7        | 1.0        | 6.6e-7                     | 19                           | -0.0000011 |
|                               | 1.0e-12 |               | 7.4e-7          | 1588                | 9.4e-11                   | 1.1e-16            | 7.4e-7        | 1.0        | -0.000056                  | –                            | –          |
| ill-conditioned 5 (DW)        | 1.0e-6  | 55138         | 3.2e-4          | 0.0059              | 2.0e-10                   | 8.2e-4             | 4.0e-5        | 8.2        | 0.0052                     | 0.0072                       | 0.0052     |
|                               | 1.0e-8  |               | 5.5e-6          | 0.0099              | 1.4e-10                   | 3.8e-8             | 5.5e-6        | 1.0        | 0.0000095                  | 0.14                         | -4.1e-8    |
|                               | 1.0e-10 |               | 5.5e-6          | 0.99                | 1.4e-10                   | 3.8e-8             | 5.5e-6        | 1.0        | 0.00095                    | 14                           | -0.0000041 |
|                               | 1.0e-12 |               | 7.1e-5          | 1297                | 3.3e-10                   | 3.8e-8             | 7.1e-5        | 1.0        | -0.00066                   | –                            | –          |
| ill-conditioned 6 (CM)        | 1.0e-6  | 23085         | 2.2e-5          | 0.00094             | 1.5e-10                   | 3.6e-12            | 2.2e-5        | 1.0        | -2.8e-10                   | 0.0013                       | -3.6e-10   |
|                               | 1.0e-8  |               | 2.2e-5          | 0.094               | 1.5e-10                   | 3.6e-12            | 2.2e-5        | 1.0        | -2.8e-8                    | 0.13                         | -3.6e-8    |
|                               | 1.0e-10 |               | 2.2e-5          | 9.4                 | 1.5e-10                   | 3.6e-12            | 2.2e-5        | 1.0        | -0.0000028                 | 13                           | -0.0000036 |
|                               | 1.0e-12 |               | 9.3e-6          | 403                 | 5.1e-11                   | 5.7e-14            | 9.3e-6        | 1.0        | -0.000086                  | –                            | –          |
| Net1 (HW)                     | 1.0e-6  | 25            | 1.9e-8          | 0.00075             | 4.9e-17                   | 3.3e-8             | 3.2e-15       | 5753295    | 0.00075                    | 0.00075                      | 0.00075    |
|                               | 1.0e-8  |               | 1.9e-8          | 0.075               | 4.9e-17                   | 3.3e-8             | 3.2e-15       | 5753295    | 0.075                      | 0.075                        | 0.075      |
|                               | 1.0e-10 |               | 1.8e-15         | 7.2e-7              | 2.8e-17                   | 3.6e-15            | 1.7e-15       | 1.0        | 1.9e-8                     | 0.0                          | -0.0000014 |
|                               | 1.0e-12 |               | 1.8e-15         | 0.000072            | 2.8e-17                   | 3.6e-15            | 1.7e-15       | 1.0        | 0.0000019                  | –                            | –          |
| Net3 (HW)                     | 1.0e-6  | 66            | 2.4e-8          | 0.00036             | 6.3e-10                   | 3.0e-10            | 2.4e-8        | 1.0        | 6.1e-7                     | 0.00010                      | -0.00071   |
|                               | 1.0e-8  |               | 2.4e-8          | 0.036               | 6.3e-10                   | 3.0e-10            | 2.4e-8        | 1.0        | 0.000061                   | 0.010                        | -0.071     |
|                               | 1.0e-10 |               | 2.4e-8          | 3.6                 | 6.3e-10                   | 3.0e-10            | 2.4e-8        | 1.0        | 0.0061                     | 1.0                          | -7.1       |
|                               | 1.0e-12 |               | 3.0e-8          | 459                 | 8.1e-10                   | 7.1e-15            | 3.0e-8        | 1.0        | 0.000012                   | –                            | –          |
| two loops (HW)                | 1.0e-6  | 5.2           | 6.1e-8          | 0.012               | 1.4e-17                   | 2.2e-7             | 3.7e-15       | 16521834   | 0.012                      | 0.012                        | 0.012      |
|                               | 1.0e-8  |               | 5.3e-15         | 1.0e-7              | 4.2e-17                   | 5.9e-15            | 6.4e-15       | 0.83       | -2.1e-8                    | 0.0                          | -2.5e-7    |
|                               | 1.0e-10 |               | 5.3e-15         | 0.000010            | 4.2e-17                   | 5.9e-15            | 6.4e-15       | 0.83       | -0.0000021                 | 0.0                          | -0.000025  |
|                               | 1.0e-12 |               | 5.3e-15         | 0.0010              | 4.2e-17                   | 5.9e-15            | 6.4e-15       | 0.83       | -0.00021                   | –                            | –          |
| two loops (DW)                | 1.0e-6  | 4.2           | 1.0e-7          | 0.025               | 2.1e-17                   | 3.7e-7             | 3.6e-15       | 29411290   | 0.025                      | 0.025                        | 0.025      |
|                               | 1.0e-8  |               | 7.5e-15         | 1.8e-7              | 2.8e-17                   | 2.2e-14            | 1.6e-15       | 4.9        | 1.4e-7                     | 0.0                          | -7.4e-8    |
|                               | 1.0e-10 |               | 7.5e-15         | 0.000018            | 2.8e-17                   | 2.2e-14            | 1.6e-15       | 4.9        | 0.000014                   | 0.0                          | -0.0000074 |
|                               | 1.0e-12 |               | 7.5e-15         | 0.0018              | 2.8e-17                   | 2.2e-14            | 1.6e-15       | 4.9        | 0.0014                     | –                            | –          |
| two loops (CM)                | 1.0e-6  | 5.6           | 2.6e-7          | 0.047               | 3.1e-17                   | 9.4e-7             | 9.4e-15       | 27888857   | 0.047                      | 0.047                        | 0.047      |
|                               | 1.0e-8  |               | 3.4e-14         | 6.0e-7              | 2.4e-17                   | 1.1e-13            | 3.4e-15       | 9.8        | 5.4e-7                     | 0.0                          | -1.2e-7    |
|                               | 1.0e-10 |               | 3.4e-14         | 0.000060            | 2.4e-17                   | 1.1e-13            | 3.4e-15       | 9.8        | 0.000054                   | 0.0                          | -0.000012  |
|                               | 1.0e-12 |               | 3.4e-14         | 0.0060              | 2.4e-17                   | 1.1e-13            | 3.4e-15       | 9.8        | 0.0054                     | –                            | –          |
| bridge, no flow across (HW)   | 1.0e-6  | 7.9           | 1.4e-8          | 0.0017              | 6.7e-15                   | 2.6e-8             | 5.0e-13       | 27031      | 0.0017                     | 0.0023                       | 0.0017     |
|                               | 1.0e-8  |               | 1.4e-8          | 0.17                | 6.7e-15                   | 2.6e-8             | 5.0e-13       | 27031      | 0.17                       | 0.23                         | 0.17       |
|                               | 1.0e-10 |               | 4.7e-9          | 6.0                 | 1.7e-11                   | 1.8e-15            | 4.7e-9        | 1.0        | 7.3e-7                     | 0.0                          | -12        |
|                               | 1.0e-12 |               | 4.7e-9          | 599                 | 1.7e-11                   | 1.8e-15            | 4.7e-9        | 1.0        | 0.000073                   | –                            | –          |
| bridge, no flow across (DW)   | 1.0e-6  | 6.6           | 2.7e-14         | 4.0e-9              | 9.7e-17                   | 4.4e-16            | 2.7e-14       | 0.97       | -1.2e-10                   | 0.0                          | -8.3e-9    |
|                               | 1.0e-8  |               | 2.7e-14         | 4.0e-7              | 9.7e-17                   | 4.4e-16            | 2.7e-14       | 0.97       | -1.2e-8                    | 0.0                          | -8.3e-7    |
|                               | 1.0e-10 |               | 2.7e-14         | 0.000040            | 9.7e-17                   | 4.4e-16            | 2.7e-14       | 0.97       | -0.0000012                 | 0.0                          | -0.000083  |
|                               | 1.0e-12 |               | 2.7e-14         | 0.0040              | 9.7e-17                   | 4.4e-16            | 2.7e-14       | 0.97       | -0.00012                   | –                            | –          |
| bridge, no flow across (CM)   | 1.0e-6  | 9.2           | 1.8e-9          | 0.00019             | 5.5e-14                   | 3.1e-9             | 1.0e-11       | 179        | 0.00019                    | 0.0089                       | 0.00014    |
|                               | 1.0e-8  |               | 1.8e-9          | 0.019               | 5.5e-14                   | 3.1e-9             | 1.0e-11       | 179        | 0.019                      | 0.89                         | 0.014      |
|                               | 1.0e-10 |               | 8.1e-8          | 88                  | 1.0e-9                    | 9.1e-15            | 8.1e-8        | 1.0        | -0.000010                  | 0.0                          | -176       |
|                               | 1.0e-12 |               | 8.1e-8          | 8793                | 1.0e-9                    | 9.1e-15            | 8.1e-8        | 1.0        | -0.0010                    | –                            | –          |
| two reservoirs, reversed (HW) | 1.0e-6  | 7.0           | 3.8e-12         | 5.4e-7              | 0.0e+0                    | 1.5e-11            | 0.0e+0        | –          | 5.4e-7                     | 5.4e-7                       | 5.4e-7     |
|                               | 1.0e-8  |               | 3.8e-12         | 0.000054            | 0.0e+0                    | 1.5e-11            | 0.0e+0        | –          | 0.000054                   | 0.000054                     | 0.000054   |
|                               | 1.0e-10 |               | 3.8e-12         | 0.0054              | 0.0e+0                    | 1.5e-11            | 0.0e+0        | –          | 0.0054                     | 0.0054                       | 0.0054     |
|                               | 1.0e-12 |               | 1.1e-16         | 0.000016            | 0.0e+0                    | 1.8e-15            | 0.0e+0        | –          | 0.000016                   | –                            | –          |
| two reservoirs, reversed (DW) | 1.0e-6  | 7.0           | 4.7e-9          | 0.00067             | 0.0e+0                    | 2.5e-8             | 0.0e+0        | –          | 0.00067                    | 0.00067                      | 0.00067    |
|                               | 1.0e-8  |               | 4.7e-9          | 0.067               | 0.0e+0                    | 2.5e-8             | 0.0e+0        | –          | 0.067                      | 0.067                        | 0.067      |
|                               | 1.0e-10 |               | 1.1e-16         | 1.6e-7              | 0.0e+0                    | 8.9e-16            | 0.0e+0        | –          | 1.6e-7                     | 0.0                          | 0.0        |
|                               | 1.0e-12 |               | 1.1e-16         | 0.000016            | 0.0e+0                    | 8.9e-16            | 0.0e+0        | –          | 0.000016                   | –                            | –          |
| two reservoirs, reversed (CM) | 1.0e-6  | 7.0           | 1.7e-9          | 0.00024             | 0.0e+0                    | 7.3e-9             | 0.0e+0        | –          | 0.00024                    | 0.00024                      | 0.00024    |
|                               | 1.0e-8  |               | 1.7e-9          | 0.024               | 0.0e+0                    | 7.3e-9             | 0.0e+0        | –          | 0.024                      | 0.024                        | 0.024      |
|                               | 1.0e-10 |               | 5.6e-17         | 7.9e-8              | 3.5e-18                   | 5.6e-17            | 1.9e-16       | 0.30       | -1.9e-7                    | 0.0                          | -5.3e-7    |
|                               | 1.0e-12 |               | 5.6e-17         | 0.0000079           | 3.5e-18                   | 5.6e-17            | 1.9e-16       | 0.30       | -0.000019                  | –                            | –          |
| DW transition 1 (2 pipes)     | 1.0e-6  | 0.0042        | 4.6e-10         | 0.11                | 1.3e-18                   | 1.0e-9             | 1.0e-18       | 458390107  | 0.11                       | 0.11                         | 0.11       |
|                               | 1.0e-8  |               | 6.6e-17         | 0.0000016           | 3.3e-18                   | 1.3e-16            | 1.0e-18       | 63         | 0.0000015                  | 0.0                          | -4.9e-8    |
|                               | 1.0e-10 |               | 6.6e-17         | 0.00016             | 3.3e-18                   | 1.3e-16            | 1.0e-18       | 63         | 0.00015                    | 0.0                          | -0.0000049 |
|                               | 1.0e-12 |               | 6.6e-17         | 0.016               | 3.3e-18                   | 1.3e-16            | 1.0e-18       | 63         | 0.015                      | –                            | –          |
| DW transition 2 (4 pipes)     | 1.0e-6  | 0.0085        | 1.2e-12         | 0.00014             | 3.8e-18                   | 1.2e-12            | 6.1e-18       | 191935     | 0.00014                    | 0.00014                      | 0.00014    |
|                               | 1.0e-8  |               | 1.2e-12         | 0.014               | 3.8e-18                   | 1.2e-12            | 6.1e-18       | 191935     | 0.014                      | 0.014                        | 0.014      |
|                               | 1.0e-10 |               | 1.7e-18         | 0.0000020           | 3.8e-18                   | 1.2e-18            | 1.2e-18       | 1.4        | 6.2e-7                     | 0.0                          | -0.0000028 |
|                               | 1.0e-12 |               | 1.7e-18         | 0.00020             | 3.8e-18                   | 1.2e-18            | 1.2e-18       | 1.4        | 0.000062                   | –                            | –          |

What it shows:

- **Where the continuity residual dominates, ρ is the error.** In every such row, the six
  ill-conditioned networks, Net3, the bridge under Hazen–Williams and Chezy–Manning at the
  tighter `tol`, the actual error over ρ is 1.0.
- **Where the energy residual dominates, ρ says nothing.** At loose `tol` the actual error is up
  to 5×10⁸ times ρ, carried by the energy residual, as CR-01 says it can be.
- **Actual error less ρ** is at most 0.17 `tol` of the head range over all 19 cases and all four
  `tol`, including the reference's 10⁻¹².
- **The raw discrepancy can hide an error.** For the bridge under Chezy–Manning at 10⁻¹⁰, the
  raw discrepancy is 0 (both solves agree) while the actual error is 88 `tol`, all of it ρ: the
  two solves share it. Comparing two solves cannot see an error they share; allowing for ρ
  covers it here, and the exact solution confirms it.
- The 60-digit solve took 3 or 4 Newton iterations from the engine's flows at 10⁻¹² to reach
  flow changes below 10⁻⁴⁵ m³/s. Where no continuity residual remains, the engine agrees with it
  to 4×10⁻¹⁴ m or better under each law, the transitional cases included, which checks the
  script's port of the laws.

## 9. Decisions and what is left

1. **`convergence` restated** to allow for both estimates, with no failure rate (JRJune,
   2026-12-21, as recommended), and qualified as empirical after the review (CR-02).
2. **A warning, not a refusal.** The estimate changes with the inputs at every step, so it
   cannot be known before the run.
3. **Review.** JRJune's review of pull request 95 asked for CR-01 to CR-07, answered here; the
   restated claim and the warning stay pending review until he approves them. The approval of
   2026-12-19 stands for the rest of the engine.
4. **Later, not blocking:** a combined continuity and energy error estimator, and validation
   against measured data.
