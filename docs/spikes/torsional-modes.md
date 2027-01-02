# Torsional Modes: build notes (phase 6, step 4, first part)

**Status: written 2027-01-01**, with the pull request that adds the engine. It records the choices,
the margins behind the tolerances and how they were corrected, the answer on results that are not in
time (gap G11), and what the references turned up. Measured on an Intel Xeon 2.30 GHz cloud VM
(4 vCPUs), Linux 6.18, Node 22.24.0.

## 1. What was built

`engines/torsional-modes`, as P6-D6 describes it: a shaft line as structured model input, running
speed as the live input, one damping ratio for every mode, straight lines and gear pairs only.
Choices the plan did not make:

- **An order counts cycles per turn of the inertia it acts on,** not of the first inertia. A
  propeller's blades pass four times in each of its own turns, so this is how makers state it.
- **Springs and gears name the inertias they join** (`from`, `to`), and the lists may be in any
  order. The engine finds the line, and refuses a loop, a branch or a loose inertia, naming the
  element at fault. Branches are refused in one place, so allowing them later does not change the
  format.
- **Every critical speed is listed,** even where the order acts at a node of the mode and does
  nothing. `orderTorques` shows how much each matters.
- **The orders' amplitudes are added up.** The model holds no phases, so the sum is an upper bound.
- **The rigid mode is left out** of every result: it twists no spring. The line has one elastic mode
  for each spring.
- **A spring's twist in a mode is found in one of two ways.** The difference of two angles loses
  digits across a stiff spring. The inertia-weighted angles on one side give it too. The engine
  takes whichever sums the smaller torques.
- **No `Math` beyond √,** so every host gives the same bits.

## 2. Claims and their margins

The worst measured ÷ tolerance over the last 200 random seed bases, at which every claim passed.

| Claim                 | Worst ratio | Where the tolerance comes from                                       |
| --------------------- | ----------- | -------------------------------------------------------------------- |
| `closed-forms`        | 0.19        | the eigensolver's stated resolution                                  |
| `one-spring-response` | 0.07        | rounding, over ζ                                                     |
| `critical-speeds`     | 0.24        | what comparing two amplitudes near a peak can resolve                |
| `static-twist`        | 0.33        | the change the speed makes, + the error allowed in a mode's shape    |
| `power`               | 0.03        | rounding of the sums                                                 |
| `orthogonality`       | 0.04        | the eigensolver's own bound, + its resolution against the whole line |
| `holzer`              | 0.25        | the resolution                                                       |
| `equations-of-motion` | 0.03        | the error allowed in a mode's shape, in each mode's torques          |
| `ross`                | 0.07        | both eigensolvers' resolution                                        |
| `driveline-ringing`   | 0.05        | rounding a step                                                      |
| `driveline-response`  | 0.003       | 10⁻¹⁰, a round figure above rounding: **not derived**                |

**Four tolerances or tests were corrected while building, because the sweeps failed.** In each case
the error analysis, not the engine, was wrong. None had been reviewed or released.

| Claim                 | What failed                                       | What was missing                                                                                                                                                                                                                      |
| --------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `closed-forms`        | 1.03 of the tolerance, three inertias             | The test's own quadratic lost digits near equal roots. Its discriminant is now a sum of squares; the tolerance did not move.                                                                                                          |
| `orthogonality`       | 3.6 × 10⁻¹³ against 10⁻¹³                         | The line turning as a whole is exact in the test, and the modes lean towards it by the solver's resolution over ω².                                                                                                                   |
| `static-twist`        | up to 3 of 100 bases                              | Damping adds 2ζw/ω₁ to (w/ω₁)²; and springs far from the order carry so little that the shapes' rounding shows.                                                                                                                       |
| `equations-of-motion` | 1.49 of the tolerance, then 0.91 on a later sweep | The errors of all the modes add, and a light inertia driving a heavy line multiplies them by √(M/J). The 1/2ζ that the first analysis allowed everywhere now counts only near resonance. The tolerance is now wider for uneven lines. |

**The claims catch planted mistakes.** Seven faults, each put into the engine alone, with the claims
that failed:

| Fault                                                       | Claims that failed                                                                                  |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Damping 1 % high                                            | `critical-speeds`, `driveline-response`, `equations-of-motion`, `one-spring-response`, `power`      |
| Damping growing with ω² instead of one ratio                | `equations-of-motion`, `power`                                                                      |
| Stiffness referred through a gear by its ratio, not squared | 8, among them `closed-forms`, `holzer` and `ross`                                                   |
| Inertia referred the same wrong way                         | 9, the same and `orthogonality`                                                                     |
| An order counted per turn of the first inertia              | `one-spring-response` alone                                                                         |
| The last mode left out of the response                      | `equations-of-motion`, `static-twist`                                                               |
| Frequencies high by 10⁻⁹                                    | `closed-forms`, `critical-speeds`, `driveline-response`, `driveline-ringing`, `one-spring-response` |

## 3. The power ledger

The plan asked to try power in against damping loss. It holds to rounding, so it is the engine's
ledger: over a cycle, each order puts in what the modes' damping takes out. Every term is positive,
nothing cancels, and the bound is 10⁻¹² of the power lost. It says nothing about frequencies or
shapes, and the model card says so.

## 4. The references

- **ROSS 3.2.0** agrees on every frequency of the four example lines to about 10⁻¹⁴ relative. ROSS
  joins gears by an elastic mesh, so the script imposes the ratio on its matrices ([step
  0](phase6-references.md), section 1). A mesh stiffness is therefore not tested against it.
- **Driveline 0.1.1** steps the same lines through time. Its midpoint rule turns a mode by 2
  arctan(ωh/2) a step, exactly, and the claims allow for it, so they close to 10⁻¹³ with no timestep
  error left. The driven runs are on lines with one spring, where Driveline's damper and one modal
  ratio are the same thing.

## 5. Go/no-go for G11: go, and the gap closes

`packages/protocol/src/torsional-modes.test.ts` reads every result from the driver (before the first
step too), a run record replayed from JSON, the protocol and a worker. All four give the same
float64 numbers with no special case. Nothing was added to the contract or the runtime. It is the
first engine marked `steady` ([ADR 0031](../adr/0031-steady-engines.md)), and the conformance
suite's check that a repeated step changes only `t` passes on it.

## 6. Cost

| Line                   | `init`  | A step  |
| ---------------------- | ------- | ------- |
| The four examples      | 6–31 µs | ≤0.5 µs |
| 50 inertias, 10 orders | ~1 ms   | 29 µs   |

The `poorly-resolved-mode` warning fired on none of 5,000 random lines. It takes a line with a much
wider spread of stiffness.

## 7. The second part, and what is left

- **The gallery page (2027-01-02)** draws the Campbell diagram from the snapshot, or a mode's shape
  along the line, and the [reviewer's guide](../torsional-modes-physics-review.md) is written. Left:
  the physics review and the release.
- **The diagram's axes fit the speeds the line runs at.** Modes that no order meets by a quarter
  past the operating range are left off the drawing, and counted under it; the tables list every
  one. The engine and generator's six modes span 144 to 9,588 rad/s, so drawing them all would
  flatten the one that matters.
- **Two rough edges for a steady engine.** The "Use it" sweep printed the first natural frequency,
  which does not follow the speed it varied; it now prints one that does. And the browser tests
  pressed a play button that a steady page does not have.
- **Until the release,** the page's commands name the engine with `--engine`, and so does CI's
  Python replay (`SIMENGR_SERVE` in `ci.yml`). Both go at the release step.
- **The engine is not in the protocol's built-in list yet.** `@simengr/protocol` is on npm, and
  depending on an engine that is not would break its install. Its test loads the engine by path. The
  engine joins the list at its release step, with the engine count in
  `clients/python/tests/test_replay.py`.
- **For the reviewer:** whether an order should count turns of its own shaft, whether adding
  amplitudes is the right summary, and the 10⁻¹⁰ of `driveline-response`.
