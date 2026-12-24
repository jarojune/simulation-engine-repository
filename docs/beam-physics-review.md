# Beam physics review: a guide for the reviewer

This guide is for the physics review of `beam`, phase 6's first engine
([phase 6 plan](phase-6-plan.md), step 3; [ADR 0019](adr/0019-physics-review.md)). It lists what to
read, in a suggested order, each claim with its measured error and tolerance, the points that need
an engineer's judgment, the references, and how to record the outcome.

The version reviewed is the 0.1.0 in this repository. It is not published, and will not be until
phase 5's engines are (P6-D2). The engine uses only +, −, ×, ÷ and √, so the kernel's exact maths
should not change its numbers or its golden traces. If anything the review covers changes before the
release, the pull request and this guide will say so.

## Who reviews

**Open: the owner decides, now that this guide is ready** (phase 6 plan, section 7, question 6).
Beams are structural mechanics, outside the thermal physics the owner reviewed in phases 2 and 3.
P4-D11 (an amendment to ADR 0019) asks for a named outside specialist where one is available, chosen
by the owner, with the owner accepting the outcome. JRJune reviewed Vibration Lab, Pipe Network and
Driveline himself.

**Recommendation:** the same route, the owner reviewing with the outside codes as the independent
check. The model is textbook linear beam theory, close to Vibration Lab's, and it already carries
the independent-routes claims P4-D11 requires, against Project Chrono and ROSS. An outside
structural engineer would add most on points 1, 2 and 4 below.

## What the sign-off covers

- **The model card:** the equations, supports, discretisation, assumptions, units, envelope and
  known limitations.
- **Each claim:** the statement is correct physics, and the test measures what the claim says.
- **Each tolerance:** it comes from an error analysis, is tight enough to mean something and loose
  enough to be honest.
- **The classes that do not apply:** statistical (the engine draws no random numbers) and reference
  data (it claims no property of a real beam). The reviewer accepts or rejects each reason.
- **The references:** each supports what it is cited for.

Conformance, golden traces and packaging are checked by machine and are not part of the review.

## Where to read

| What                         | File                                                                                                       |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------- |
| **Model card** (start here)  | [MODEL.md](../engines/beam/MODEL.md)                                                                       |
| The engine                   | [beam.ts](../engines/beam/src/beam.ts)                                                                     |
| The manifest                 | [manifest.ts](../engines/beam/src/manifest.ts)                                                             |
| The claims                   | [claims.test.ts](../engines/beam/src/claims.test.ts)                                                       |
| The claims against the codes | [reference.test.ts](../engines/beam/src/reference.test.ts)                                                 |
| Their traces and models      | [reference/README.md](../engines/beam/reference/README.md)                                                 |
| The scripts that made them   | [beam-pychrono.py](../tools/references/beam-pychrono.py), [beam-ross.py](../tools/references/beam-ross.py) |
| The kernel's eigensolver     | [build notes](spikes/eigensolver.md)                                                                       |
| Measurements and margins     | [build notes](spikes/beam.md)                                                                              |
| The live demo                | the gallery's Beam page (`pnpm build`, then `pnpm --filter @simengr/gallery preview`)                      |

## A suggested order

1. The live demo, for ten minutes: release the cantilever, put a load on the simply supported beam,
   and pick each mode shape for each support.
2. The model card's **Equations**: the beam equation with its damping term, the three supports, and
   their frequency equations.
3. **Discretisation**: cubic elements with consistent mass, why static deflections are exact at the
   nodes, the error of a frequency, average acceleration in time, and why the energy ledger closes
   exactly.
4. **Assumptions** and **Known limitations**.
5. The claims, in the order of the table below, each with the error analysis beside its test.
6. The references: the Chrono and ROSS models in the scripts, and the claims that compare with them.
7. The points for judgment below.

## Claims, measured errors and tolerances

Measured on 2026-12-24. Ratio is measured ÷ tolerance, at its worst. No claim is statistical, so none
has a designed failure rate; a sweep of 200 random seed bases ran the 72 tests 200 times (14,400 test
runs) with no failure.

| Claim                 | Statement                                                                                                            | Measured                               | Tolerance, and where it comes from                                                                      | Ratio |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----- |
| `static-point-load`   | Exact static deflection at every node, under a point load at, between and near nodes; each support, 8 to 32 elements | up to 4 × 10⁻¹¹ of the largest         | 4n⁴ × 2⁻⁵³: roundoff times the stiffness matrix's condition number. Only rounding is left               | 0.11  |
| `static-uniform-load` | The same under a uniform load                                                                                        | up to 4 × 10⁻¹¹                        | The same                                                                                                | 0.11  |
| `settles`             | A damped beam under both loads comes to rest on the exact static deflection                                          | up to 5.3 × 10⁻¹³                      | The same, + 10⁻¹¹ for what the fastest modes leave after 60 periods                                     | 0.01  |
| `natural-frequencies` | The first six frequencies against the exact roots; each support, 8, 16 and 32 elements                               | 8 × 10⁻⁹ to 2.3 × 10⁻² relative        | (βℓ)⁴/1440, the element's leading error, + the eigensolver's stated rounding                            | 0.998 |
| `mode-shapes`         | The first six mode shapes at the nodes, the same cases                                                               | 5 × 10⁻¹⁵ to 6.9 × 10⁻³ of the largest | The same number. **Its constant is borrowed from the frequencies, not derived** (point 4)               | 0.46  |
| `sudden-load`         | Midspan motion of an undamped, simply supported beam after a sudden load, over three periods, against the series     | 1.4 × 10⁻⁴ of the static deflection    | Each mode's share of the motion times the phase it loses to the elements and the timestep, summed       | 0.23  |
| `frequency-order`     | The third frequency's error falls as the fourth power of the element length                                          | orders 0.011 to 0.016 from 4           | ± 0.05, from the size of the next term                                                                  | 0.31  |
| `time-order`          | The motion's error falls as the square of the timestep                                                               | orders 0.0002 from 2                   | ± 0.01, from the size of the next term                                                                  | 0.02  |
| `energy-ledger`       | E − E₀ = pointWork + uniformWork − dissipated; 60 random runs of 2,000 steps with changing loads                     | 1.1 × 10⁻¹⁴ of the turnover            | 10⁻¹¹, ten times the worst of 19,558 runs that searched for bad cases                                   | 0.001 |
| `ringing`             | A released beam rings at the frequency, and dies at the rate, of the eigensolver's first mode                        | up to 5 × 10⁻⁹ relative                | 10⁻⁶: what the other modes can still move the crossings by after 40 periods                             | 0.005 |
| `ross`                | Six frequencies agree with ROSS's beam elements on 18 shafts                                                         | up to 2.3 × 10⁻¹³ EI/(ρAℓ⁴), in ω²     | Both eigensolvers' stated rounding, which is generous. The element is the same, so nothing else is left | 0.002 |
| `pychrono`            | Agrees with Project Chrono on every preset over 5 periods: deflection and velocity at the load                       | 5.3 × 10⁻⁷ to 3.8 × 10⁻⁵ of the peak   | The sum of both methods' error estimates (point 5)                                                      | 0.38  |

**Why `natural-frequencies` sits at 0.998.** The analysis is exact to leading order, so where βℓ is
small the measured error is the predicted error. The next term is negative, so the prediction bounds
it from above, and no allowance was added.

## Points that need judgment

1. **Damping proportional to stiffness.** The param is the first mode's damping ratio ζ₁, and mode k
   then has ζ₁ωₖ/ω₁, so high modes die fast. It stands for a material that resists the rate of strain,
   and it keeps the step's matrix banded. Is it the right single kind for a first beam, or would a
   host expect every mode to have the same ratio?
2. **Supports whose ends can draw together.** A held beam that bends by about its own thickness also
   stretches and becomes stiffer. The engine leaves that out and cannot warn of it, since it is not
   told the thickness. Is the model card's statement enough?
3. **The warning at a tenth of the length.** `large-deflection` is reported when the beam bends, or
   would rest, more than L/10 from straight. There the linear deflection of a cantilever with a tip
   load is 1 % too large. Is that the right place to warn, for all three supports? It was worked out
   only for the cantilever.
4. **The mode-shape tolerance is not derived.** The error must scale as (βℓ)⁴, but the constant 1/1440
   is the frequencies'. The worst case measured is 0.46 of it (a cantilever's sixth mode, 8 elements).
   Accept it as an empirical allowance, ask for a derivation, or word the claim differently?
5. **The Chrono comparison's error estimates.** Chrono lumps its mass, so its traces are extrapolated
   from 64 and 128 elements, and the script estimates what is left. The engine's own error is taken as
   a third of the difference between 16 and 32 elements. Fourth order would give a fifteenth; the
   higher modes in the velocity are not yet in that range. Is a third fair?
6. **What the comparisons do not test.** Both Chrono and the engine take the same average-acceleration
   steps, so `pychrono` does not test the timestep's error; `sudden-load` and `time-order` do. ROSS
   uses the same element, so it checks the arithmetic, not the method; the exact roots check the
   method. Together, do they satisfy P4-D11's independent-routes requirement?
7. **A correction to the reference's set-up.** Step 0 recommended a small artificial rotary inertia in
   Chrono (a factor of 10⁻⁶). It turned out to cause nearly all of a difference 1,000 times Chrono's
   own error estimate, so the traces use 0 ([build notes](spikes/beam.md), section 4). The setting was
   changed after comparing the two, so please check that the reason holds on its own: the beam theory
   has no rotary inertia, and the difference falls in proportion to the factor.
8. **Higher modes lag at the default step.** At 200 steps a period of the first mode, a cantilever's
   third mode swings slow by 2.5 %, though the frequency reported for it does not have that error. Is
   200 a fair default and floor of the envelope?
9. **The highest modes shrink slowly.** Modes far too fast for the timestep change sign each step
   instead of dying at once: average acceleration does not damp them. They hardly show in the
   deflection. Is naming it as a limitation enough?
10. **The envelope's argument.** EI, ρA and L only scale the results, because the equations are
    linear, so one beam stands for all. The ledger is checked over their whole ranges; the other
    claims are at one or two values. Is that sound?
11. **The presets.** All three use a steel strip of 1 m × 50 mm × 10 mm (EI = 875 N·m² with
    E = 210 GPa, ρA = 3.925 kg/m with 7,850 kg/m³), with 20 N, 100 N and 500 N/m on it. Are they
    sensible, and is the beam's own weight, which is left out (38.5 N/m), worth a preset?
12. **What is missing for a first beam engine?** No bending moment, shear force or stress, no shear
    deformation, axial load, or mixed or elastic supports. Would a host expect the bending moment
    first?

## References

| Key              | Locator              | Cited for                                                                      | Checked?                                                |
| ---------------- | -------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------- |
| `rao-vibrations` | ch. 8 and 12         | Lateral vibration of beams, frequency equations, mode shapes, the beam element | Not yet against the book (`needsChecking`)              |
| `newmark-1959`   | the paper as a whole | The time integration, γ = 1/2 and β = 1/4                                      | Not yet (`needsChecking`)                               |
| `tasora-chrono`  | the paper as a whole | Project Chrono, the reference implementation                                   | Yes: Crossref, 2026-12-20                               |
| `timbo-ross`     | the paper as a whole | ROSS, the second reference                                                     | Not yet: Crossref can't be reached from a cloud session |

The reviewer may know better sources than these; any standard text with the same results will do.

## Recording the outcome

Say it in the project's chat or in a comment on the pull request. The outcome is one of three:

- **Approved.**
- **Approved with notes:** notes to record, with no change needed before the release.
- **Changes needed:** say which claims, tolerances or text.

The owner then records it in the model card's "Physics review" section and its header line, for
example:

> Reviewed by <name> (<expertise>) on <date>, version 0.1.0; accepted by JRJune on <date>.
> Approved. Notes: …

Before the first release any change is free: a tolerance, a claim or the card's text changes in this
repository, and the golden traces are recorded again if the numbers move (P4-D12).

## Running the claims yourself (optional)

From a checkout of this repository, with Node 22 and pnpm 10:

```bash
pnpm install
pnpm --filter @simengr/beam test       # every claim; verification/ holds the measured errors
pnpm seed-sweep:engine beam --runs 20  # the tests at 20 random seed bases
```

Recording the references again needs PyChrono and ROSS (see
[reference/README.md](../engines/beam/reference/README.md)); PyChrono takes about four minutes.
