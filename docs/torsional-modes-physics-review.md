# Torsional Modes physics review: a guide for the reviewer

This guide is for the physics review of `torsional-modes`, phase 6's second engine ([phase 6
plan](phase-6-plan.md), step 4; [ADR 0019](adr/0019-physics-review.md)). It lists what to read, in a
suggested order, each claim with its measured error and tolerance, the points that need an
engineer's judgment, the references, and how to record the outcome.

**The review is open.** The version under review is the 0.1.0 in this repository. It is not
published, and will not be before the review is done. The engine uses only +, −, ×, ÷ and √, so its
numbers are the same on every host. If anything the review covers changes before the release, the
pull request and this guide will say so.

## Who reviews

P4-D11 (an amendment to ADR 0019) asks for a named outside specialist where one is available, chosen
by the owner, with the owner accepting the outcome. JRJune reviewed Vibration Lab, Pipe Network,
Driveline and Beam himself. This model is textbook lumped torsional vibration, the same physics as
Driveline's without the clutch, and it carries the independent-routes claims P4-D11 requires,
against ROSS and against Driveline's motion in time. Question 6 of the phase plan leaves the choice
for each engine to the time its guide is ready, which is now: **will the owner review this one
himself, by the same route?**

## What the sign-off covers

- **The model card:** the equations, how gears are referred, assumptions, units, envelope and known
  limitations.
- **Each claim:** the statement is correct physics, and the test measures what the claim says.
- **Each tolerance:** it comes from an error analysis, is tight enough to mean something and loose
  enough to be honest.
- **The classes that do not apply:** convergence (there is no mesh, timestep or iteration to
  refine), statistical (the engine draws no random numbers) and reference data (it holds no data
  about real machines). The reviewer accepts or rejects each reason.
- **The references:** each supports what it is cited for.

Conformance, golden traces, the gallery page and packaging are checked by machine and are not part
of the review.

## Where to read

| What                                  | File                                                                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Model card** (start here)           | [MODEL.md](../engines/torsional-modes/MODEL.md)                                                                                                          |
| The engine                            | [torsional-modes.ts](../engines/torsional-modes/src/torsional-modes.ts)                                                                                  |
| The manifest                          | [manifest.ts](../engines/torsional-modes/src/manifest.ts)                                                                                                |
| The example lines                     | [examples.ts](../engines/torsional-modes/src/examples.ts)                                                                                                |
| The claims                            | [claims.test.ts](../engines/torsional-modes/src/claims.test.ts)                                                                                          |
| The claims against ROSS and Driveline | [reference.test.ts](../engines/torsional-modes/src/reference.test.ts)                                                                                    |
| Their recorded results                | [reference/README.md](../engines/torsional-modes/reference/README.md)                                                                                    |
| The scripts that made them            | [torsional-modes-ross.py](../tools/references/torsional-modes-ross.py), [torsional-modes-driveline.ts](../tools/references/torsional-modes-driveline.ts) |
| The kernel's eigensolver              | [build notes](spikes/eigensolver.md)                                                                                                                     |
| Measurements and margins              | [build notes](spikes/torsional-modes.md)                                                                                                                 |
| The live demo                         | the gallery's Torsional Modes page (`pnpm build`, then `pnpm --filter @simengr/gallery preview`)                                                         |

## A suggested order

1. The live demo, for ten minutes: move the running speed of the engine and generator through 72
   rad/s and watch the coupling's torque, then pick each mode shape of the ship's propeller.
2. One line by hand. The motor and pump have J₁ = 0.8 and J₂ = 0.25 kg·m² on k = 40,000 N·m/rad, so
   ω = √(k(1/J₁ + 1/J₂)) = √210,000 = 458.3 rad/s (72.9 Hz). The pump's six vanes meet it at 458.3/6
   = 76.4 rad/s (729 r/min).
3. The model card's **Equations**: referring the line to its first inertia, the orders, critical
   speeds, modal damping and the sum over modes.
4. **Discretisation**, which is about rounding alone, then **Assumptions** and **Known
   limitations**.
5. The claims, in the order of the table below, each with the error analysis beside its test.
6. The references: what ROSS and Driveline were asked, and the claims that compare with them.
7. The points for judgment below.

## Claims, measured errors and tolerances

Measured on 2027-01-02, at the tests' own seeds. Ratio is measured ÷ tolerance, at its worst over
the 200 random seed bases of 2027-01-01, which ran the 57 tests 200 times (11,400 test runs) with no
failure. "Resolution" is the eigensolver's stated error in ω²: 8√n 2⁻⁵² of the largest ω², for n
rigid groups. ρ is the error that allows in a mode's shape: the resolution over the smallest
distance between two ω², + 10⁻¹³.

| Claim                 | Statement                                                                                                                                                        | Measured                                | Tolerance, and where it comes from                                                       | Ratio |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------- | ----- |
| `closed-forms`        | The frequencies of two inertias, a spring and a gear pair, and three inertias with a gear pair in the middle; 900 random lines                                   | 0.09 to 0.13 of the tolerance           | The resolution, + 20 units of rounding                                                   | 0.19  |
| `one-spring-response` | The twist of a geared line with one spring, from no speed through resonance to ten times it; 300 random lines, ζ 0.001 to 0.2                                    | 2.4 × 10⁻¹⁶ relative, times ζ           | 50 units of rounding, over ζ: near resonance a small difference is divided by 2ζ         | 0.07  |
| `critical-speeds`     | A spring's torque peaks at √(1 − 2ζ²) of the critical speed, for orders on either side of a gear                                                                 | 2.4 × 10⁻⁸ ζ relative                   | 10⁻⁷ ζ: ten times what comparing two amplitudes near a peak can resolve                  | 0.24  |
| `static-twist`        | At no speed each spring carries the torque that speeds up the inertias beyond it; at ω₁/1000 the response is within r² + 2ζr of that, r = w/ω₁; 200 random lines | 0.33 of the tolerance                   | 1.01(r² + 2ζr) of the modes' parts, sizes added, + 2Tρ√(m/J) for each mode               | 0.33  |
| `power`               | The orders put in the power the damping takes out, on every example and 200 random lines, at every critical speed and between                                    | 7.8 × 10⁻¹⁶ of the power lost           | 4.9 × 10⁻¹⁴: 440 units of rounding in the sums                                           | 0.03  |
| `orthogonality`       | Every two modes are orthogonal in the inertias, the line turning as a whole among them; 200 random lines                                                         | 0.02 of the tolerance                   | Cosine 10⁻¹³, the eigensolver's own bound; with the whole line, + the resolution over ω² | 0.04  |
| `holzer`              | Holzer's method finds every frequency and no other; 200 random lines of up to 20 inertias                                                                        | 0.25 of the resolution                  | Twice the resolution                                                                     | 0.25  |
| `equations-of-motion` | The response balances the torques on each side of every spring, worked out from the line as described, not from the engine's matrices; 200 random lines          | 0.01 of the tolerance                   | 2Tρ√(M/J)(w² + ω²)/\|ω² − w² + 2iζωw\| for each mode, + 200 units of rounding            | 0.03  |
| `ross`                | Every frequency of the four example lines, against ROSS's shaft and disc elements with the gear ratios imposed                                                   | about 10⁻¹⁴ relative                    | Twice the resolution, for the two eigensolvers                                           | 0.07  |
| `driveline-ringing`   | The modes give the motion Driveline steps through in time; three lines let go from a twist, one geared, 2,000 steps                                              | up to 8.4 × 10⁻¹⁴ of the starting twist | 1.8 × 10⁻¹²: 8 units of rounding a step                                                  | 0.05  |
| `driveline-response`  | The twist's swing and lag are those Driveline settles to under a swinging torque; two lines with one spring, below, near and above resonance                     | up to 2.5 × 10⁻¹³ relative              | 10⁻¹⁰: 15 units of rounding in each of 60,000 steps, a generous allowance (point 7)      | 0.003 |

J is the inertia the order acts on, M the whole line's, and m that on the lighter side of the
spring, all referred to the first inertia.

**The claims catch planted mistakes.** Seven faults put into the engine one at a time, among them a
stiffness referred by the gear ratio instead of its square and damping 1 % too high, each failed at
least one claim ([build notes](spikes/torsional-modes.md), section 2).

## Points that need judgment

1. **An order counts turns of its own shaft.** "Order 4 at the propeller" means four swings in each
   turn of the propeller, however fast the engine turns. Is that what you would expect, or would you
   give every order per turn of the first inertia?
2. **Amplitudes are added.** `springTorques` adds the orders' amplitudes, the most they can reach
   whatever their phases. It overstates an engine whose cylinders partly cancel. Is an upper bound
   the right summary for a first release, with `orderTorques` beside it?
3. **Each mode has the same damping ratio.** It is the host's guess, and at a critical speed the
   torque goes as 1/ζ. The default is 0.01 and the range 0.001 to 0.2. Are these sensible for shaft
   lines, and is the model card's warning strong enough?
4. **Rigid gear teeth.** A real mesh gives a little, which lowers the frequencies. The card says so,
   and the engine cannot warn of it, since it is not told a mesh stiffness. Is that enough?
5. **Every critical speed is listed,** even where the order acts at a node of the mode and excites
   nothing. A screening tool errs on the side of caution; the torques show which ones matter. Agree?
6. **What counts as too close.** A critical speed is flagged when the running speed or the operating
   range comes within a margin of it, a fraction of that critical speed, 0.1 by default. Is a tenth
   a fair default?
7. **The comparisons, and what they do not test.** ROSS's elements, once the teeth are rigid, give
   the same matrices, so `ross` checks the arithmetic and the gears, not the lumped model.
   Driveline's forced runs have one spring only, where its damper and one modal ratio are the same
   thing, and their tolerance is a generous count of rounding. Holzer's method and
   `equations-of-motion` check longer lines. Together, do they satisfy P4-D11?
8. **The tolerances that changed while building.** Random seeds failed `orthogonality`,
   `static-twist` and `equations-of-motion` because the first error analyses had left terms out, and
   `closed-forms` because its test lost digits. The [build notes](spikes/torsional-modes.md)
   (section 2) say what was missing in each. They were widened after seeing the failures, so please
   check that each reason holds on its own.
9. **Digits lost in uneven lines.** The eigensolver's error is relative to the highest frequency, so
   a very stiff spring beside a very soft one blurs the low modes. `poorly-resolved-mode` warns when
   the first frequency may be out by 5 parts in 10⁷. Is that the right place?
10. **The example lines.** Their numbers are made up, of a size such machines have. Are any of them
    implausible enough to mislead?
11. **What is missing for a first release?** No branches, no end held still, no torque at a fixed
    frequency (such as an electric motor's at twice the mains), and no phases between orders. Which
    would a host need first?

## References

| Key              | Locator              | Cited for                                                                                                 | Checked?                                                |
| ---------------- | -------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| `rao-vibrations` | ch. 5 and 6          | Frequencies of two- and three-inertia torsional systems, geared systems, the response as a sum over modes | Not yet against the book (`needsChecking`)              |
| `timbo-ross`     | the paper as a whole | ROSS, whose elements the `ross` claim compares against                                                    | Not yet: Crossref can't be reached from a cloud session |

The reviewer may know better sources than these; any standard text with the same results will do.

## Recording the outcome

Say it in the project's chat or in a comment on the pull request. The outcome is one of three:

- **Approved.**
- **Approved with notes:** notes to record, with no change needed before the release.
- **Changes needed:** say which claims, tolerances or text.

It is then recorded in the model card's "Physics review" section and its header line, for example:

> Reviewed by <name> (<expertise>) on <date>, version 0.1.0; accepted by JRJune on <date>.
> Approved. Notes: …

Before the first release any change is free: a tolerance, a claim or the card's text changes in this
repository, and the golden traces are recorded again if the numbers move (P4-D12).

## Running the claims yourself (optional)

From a checkout of this repository, with Node 22 and pnpm 10:

```bash
pnpm install
pnpm --filter @simengr/torsional-modes test       # every claim; verification/ holds the errors
pnpm seed-sweep:engine torsional-modes --runs 20  # the tests at 20 random seed bases
```

Recording the references again needs ROSS, from PyPI (see
[reference/README.md](../engines/torsional-modes/reference/README.md)); Driveline is in this
repository.
