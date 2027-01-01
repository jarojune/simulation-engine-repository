# Beam physics review: a guide for the reviewer

This guide is for the physics review of `beam`, phase 6's first engine
([phase 6 plan](phase-6-plan.md), step 3; [ADR 0019](adr/0019-physics-review.md)). It lists what to
read, in a suggested order, each claim with its measured error and tolerance, the points that need
an engineer's judgment, the references, and how to record the outcome.

**JRJune's first review (2026-12-29) asked for changes before release. They are made, and
[each point is answered below](#changes-after-the-first-review-2026-12-29). He approved the revised
version with notes the same day**; the [model card](../engines/beam/MODEL.md#physics-review) records it.

**The second review is of [the static forces](#second-review-the-static-forces)** added on 2027-01-01 for
0.2.0. JRJune asked for changes the same day; they were
[made](#changes-after-the-second-review-2027-01-01), and he approved them. The rest of this guide is
about 0.1.0.

The version reviewed is the 0.1.0 in this repository. It is not published, and will not be until
phase 5's engines are (P6-D2). The engine uses only +, −, ×, ÷ and √, so the kernel's exact maths
should not change its numbers or its golden traces. If anything the review covers changes before the
release, the pull request and this guide will say so.

## Who reviews

Beams are structural mechanics, outside the thermal physics the owner reviewed in phases 2 and 3.
P4-D11 (an amendment to ADR 0019) asks for a named outside specialist where one is available, chosen
by the owner, with the owner accepting the outcome. JRJune reviewed Vibration Lab, Pipe Network and
Driveline himself. Beam's model is textbook linear beam theory, close to Vibration Lab's, and it
carries the independent-routes claims P4-D11 requires, against Project Chrono and ROSS. **JRJune chose
(2026-12-24) to review Beam himself**, by the same route, with those claims as the independent check.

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

Measured on 2026-12-29, on the version changed after the first review. Ratio is measured ÷ tolerance,
at its worst. No claim is statistical, so none has a designed failure rate; a
sweep of 200 random seed bases ran the 106 tests 200 times (21,200 test runs) with no failure. The three
closed-form cases of `settles` were put back after that sweep; they draw no random numbers.

| Claim                  | Statement                                                                                                                                                               | Measured                                                                                                              | Tolerance, and where it comes from                                                                         | Ratio  |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------ |
| `static-point-load`    | Exact static deflection at every node, under a point load at, between and near nodes; each support, 8 to 32 elements                                                    | up to 4 × 10⁻¹¹ of the largest                                                                                        | 4n⁴ × 2⁻⁵³: roundoff times the stiffness matrix's condition number. Only rounding is left                  | 0.11   |
| `static-uniform-load`  | The same under a uniform load                                                                                                                                           | up to 4 × 10⁻¹¹                                                                                                       | The same                                                                                                   | 0.11   |
| `static-between-nodes` | Between nodes the static reading falls short by the amount predicted, and by less than the stated bound; point, uniform and opposing loads                              | up to 1.9 × 10⁻¹¹                                                                                                     | 4n⁴ × 2⁻⁵³, rounding                                                                                       | 0.09   |
| `settles`              | Over a whole last period, at every node, a damped beam is on the static deflection with no speed or kinetic energy; loads on, then off at once with the damping changed | deflection 3.8 × 10⁻¹¹ of the largest; speed 1.9 × 10⁻⁶ of ω₁ × that; kinetic energy 1.6 × 10⁻¹² of the strain energy | Deflection: rounding + 10⁻¹¹. Speed and energy: what the exact step leaves in each mode, + 1 % and 2 %     | 0.99   |
| `natural-frequencies`  | The first six frequencies against the exact roots; each support, 8, 16 and 32 elements                                                                                  | 8 × 10⁻⁹ to 2.3 × 10⁻² relative                                                                                       | (βℓ)⁴/1440, the element's leading error, + the eigensolver's stated rounding                               | 0.998  |
| `mode-shapes`          | The first six mode shapes at the nodes, each support, eight element counts from 8 to 32                                                                                 | 5 × 10⁻¹⁵ to 6.9 × 10⁻³ of the largest                                                                                | The same number, as an **empirical allowance**: it is borrowed from the frequencies, not derived (point 4) | 0.46   |
| `shape-order`          | The error at the nodes of mode shapes 3 to 6 falls as the sixth power of the element length                                                                             | orders 0.002 to 0.12 from 6                                                                                           | ± 0.25, which tells 6 from 4 or 8                                                                          | 0.50   |
| `time-lag`             | Modes 1 to 6 turn by 2 arctan(ωh/2) a step and keep their amplitude, at the default step, each support                                                                  | up to 1.1 × 10⁻⁸ of the amplitude                                                                                     | The eigensolver's stated rounding, over the phase                                                          | 0.004  |
| `modal-damping`        | A higher mode alone returns as the damped oscillator does, at 0.5, 1 and 1.75 of critical damping                                                                       | 2.5 to 8.6 × 10⁻⁵ of the start                                                                                        | t h²&#124;u‴&#124;/12, the step's leading error, + 2 %                                                     | 0.98   |
| `default-step`         | The sudden load at the default mesh and 200, 400 and 800 steps a period, every step, deflection and velocity apart                                                      | deflection 1.6, 0.56 and 0.32 % of static; velocity 19, 14 and 10 % of its peak                                       | Each mode's share × the phase it loses, at most twice the share, summed                                    | 0.80   |
| `similarity`           | EI, ρA and L only scale the motion, across their whole ranges                                                                                                           | up to 1.0 × 10⁻¹³                                                                                                     | The static solve's rounding; for the velocity, over the angle of a step                                    | 0.003  |
| `sudden-load`          | Midspan motion of an undamped, simply supported beam after a sudden load, over three periods, against the series                                                        | 1.4 × 10⁻⁴ of the static deflection                                                                                   | Each mode's share of the motion times the phase it loses to the elements and the timestep, summed          | 0.23   |
| `frequency-order`      | The third frequency's error falls as the fourth power of the element length                                                                                             | orders 0.011 to 0.016 from 4                                                                                          | ± 0.05, from the size of the next term                                                                     | 0.31   |
| `time-order`           | The motion's error falls as the square of the timestep                                                                                                                  | orders 0.0002 from 2                                                                                                  | ± 0.01, from the size of the next term                                                                     | 0.02   |
| `energy-ledger`        | E − E₀ = pointWork + uniformWork − dissipated; 60 random runs of 2,000 steps with changing loads, and 192 corners of the ranges                                         | 1.4 × 10⁻¹⁴ of the turnover                                                                                           | 10⁻¹¹, ten times the worst of 19,558 runs that searched for bad cases                                      | 0.001  |
| `passive-damping`      | In every step the damping's tally does not fall, and the energy gained does not exceed the loads' work; 60 random runs                                                  | tally: never fell; energy 1.1 × 10⁻¹⁵ of the turnover                                                                 | None for the tally; 10⁻¹¹ for the energy                                                                   | 0.0001 |
| `ringing`              | A released beam rings at the frequency, and dies at the rate, of the eigensolver's first mode                                                                           | up to 5 × 10⁻⁹ relative                                                                                               | 10⁻⁶: what the other modes can still move the crossings by after 40 periods                                | 0.005  |
| `ross`                 | Six frequencies agree with ROSS's beam elements on 18 shafts                                                                                                            | up to 2.3 × 10⁻¹³ EI/(ρAℓ⁴), in ω²                                                                                    | Both eigensolvers' stated rounding, which is generous. The element is the same, so nothing else is left    | 0.002  |
| `pychrono`             | Agrees with Project Chrono on every preset over 5 periods: deflection and velocity at the load                                                                          | 5.3 × 10⁻⁷ to 3.8 × 10⁻⁵ of the peak                                                                                  | The sum of both methods' error estimates (point 5)                                                         | 0.38   |

**Why `natural-frequencies` sits at 0.998.** The analysis is exact to leading order, so where βℓ is
small the measured error is the predicted error. The next term is negative, so the prediction bounds
it from above, and no allowance was added.

## Points that need judgment

These are the questions as put to the first review. JRJune answered all twelve;
[Changes after the first review](#changes-after-the-first-review-2026-12-29) gives the answers.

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

## Changes after the first review (2026-12-29)

JRJune's review kept the solver and the scope of 0.1.0, accepted all 12 recommendations, and asked for
changes before release: a slope warning, a corrected error bound between nodes, stronger evidence and
clearer documentation. Every number in the review was worked out again here before anything was
changed, and all of them match. **No number the engine computes has changed:** the golden traces and
the Chrono and ROSS records are the ones already reviewed. No existing tolerance, seed or statement
was loosened.

**The bound between nodes.** The card left out the uniform load and seemed to cover the motion too. It
now reads |P|ℓ³/(192 EI) + |q|ℓ⁴/(384 EI) + rounding, for the static reading only. The claim
`static-between-nodes` checks the shortfall itself, not only the bound, and a test holds the review's
case: 81.380 µm against 81.744 µm.

1. **Damping.** Kept. The card names it as the Kelvin–Voigt idealisation and tabulates each mode's
   ratio, with the 175 % example. `modal-damping` tests a mode below, at and above critical damping.
   `passive-damping` checks every step for heat that falls, with no allowance, and for energy gained
   beyond the loads' work, apart from the ledger's closure.
2. **Axial restraint.** The card and manifest define the supports as a pin and a sliding roller, and
   fixed ends as holding deflection and slope only. They say when stretching matters, that EI and ρA
   cannot show it, and that no warning is not evidence of fit. The card adds an estimate of the size:
   for a rectangular strip between pins that cannot move, the secant stiffness (whole load over whole
   deflection) is about 1 + 3(w/t)² times the linear one. It is not a claim.
3. **Slope warning.** `large-slope` is reported when |dw/dx| > 0.15. Both warnings now look inside
   elements, at the present shape and the static one. Tests cover both signs, equality and crossing,
   each support under point and uniform loads, the sixth sine mode at 0.02 L (slope 0.377), and a
   motion that sets the warning off and settles below it. The 1 % figure is tied to a cantilever with a
   tip load.
4. **Mode shapes.** The tolerance is called an empirical allowance for the nodes. The claim runs at
   eight element counts, odd ones among them, with signs and scale aligned. **One finding:** the nodal
   error falls as the sixth power of the element length, not the fourth, which is why the allowance is
   loose at fine meshes. `shape-order` measures it.
5. **Chrono's allowance.** Each `pychrono` record gives the engine's and Chrono's estimates apart. The
   third is documented as an allowance for these cases that bounds no single sample.
6. **Independent checks.** Recorded as accepted under P4-D11, and as separate from validation against
   measurements, which has not been made.
7. **Artificial rotary inertia.** Kept at zero. The original difference, the sweep, the versions and the
   script's hash stay on record ([build notes](spikes/beam.md), section 4). The set-up has not changed
   since the solver's convergence was checked at 2, 4 and 20 iterations.
8. **200 steps a period.** Kept as the default and the floor, for motion the first mode dominates. The
   card has the lag of six modes on each support and says how to choose the step for a higher one.
   `time-lag` checks the table's formula and `default-step` checks deflection and velocity apart.
   **Please note the velocity:** after a sudden load with no damping it is wrong by up to 19 % of its
   peak at the default, and still 10 % at 800 steps a period.
9. **Settling.** `settles` now looks at every node over a whole last period, on deflection, speed and
   kinetic energy, each with its own scale: three supports, three meshes, damping from 0.02 to 0.10,
   and loads removed at once with the damping changed. Another test shows that the speed left falls
   with the step. Nothing is clipped. The first version's comparison with the closed-form deflection
   under both loads stays, now at three meshes: up to 1.2 × 10⁻¹² of the largest deflection.
10. **Ranges.** Kept. The card sets apart what is permitted, what conserves energy, what scales, what is
    checked for accuracy, and what is measured (nothing yet). The ledger claim adds 192 corners of the
    ranges under zero, reversed and opposing loads, and checks every output and diagnostic is finite.
    `similarity` states what scaling needs held the same.
11. **Presets.** Kept. The card gives the weak axis, the static peaks, the illustrative damping, the
    weight left out, and where deflection is measured from. No fourth preset was added.
12. **Scope.** Accepted. The card says that moments, shears, reactions and stresses are missing and that
    a deflection cannot show safety. Moment, shear and reactions together come next.

**Outcome: approved with notes (JRJune, 2026-12-29).** He accepted the velocity error after a sudden load
as a known limitation of 0.1.0. He asked for two things, both done: keep the independent closed-form
comparison in `settles` (point 9), and say that the axial restraint estimate is a secant stiffness
(point 2).

## Second review: the static forces

Added on 2027-01-01 for Beam 0.2.0: bending moments, shear forces and support reactions at rest under the
loads in effect, with the least and greatest moment and shear and where they are
([roadmap](exploration-beam-roadmap.md), 1a). The equations, the solver and every number reported before
are unchanged, so this review covers only what follows.

**What to read:** in the [model card](../engines/beam/MODEL.md), the signs under Equations, "Static forces
are exact too" under Discretisation, the `static…` rows of the results table, and the points on
forces and stress under Known limitations. Then `findStaticForces` in
[beam.ts](../engines/beam/src/beam.ts) and the claims in
[forces.test.ts](../engines/beam/src/forces.test.ts).

| Claim                 | Statement                                                                                                                                   | Measured                                 | Tolerance                              | Ratio |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | -------------------------------------- | ----- |
| `static-moment-shear` | The exact moment and shear at both ends of every element and on both sides of the point load; 28 load cases, each support, 8 to 32 elements | 7 × 10⁻¹⁵ to 6.8 × 10⁻¹¹                 | 4n⁴ × 2⁻⁵³, rounding                   | 0.30  |
| `static-reactions`    | The exact force and couple of each support, in the same cases                                                                               | 3 × 10⁻¹⁵ to 4.5 × 10⁻¹¹                 | The same                               | 0.15  |
| `static-extremes`     | The least and greatest moment and shear are exact where they are reported, and nothing on a fine grid goes beyond them                      | 4 × 10⁻¹⁵ to 4.5 × 10⁻¹¹                 | The same; beyond them, + 10⁻⁹ for ties | 0.21  |
| `static-equilibrium`  | The reactions balance the loads, the shear falls by the point load and the moment does not jump, over 1,000 random beams                    | 0.30 of the tolerance, at the worst beam | The same                               | 0.30  |

Measured values are over F = |P| + |q|L, and for moments over FL: sizes, since opposing loads can add up
to nothing and still bend the beam. The 133 tests of the
changed version ran at 200 random seed bases. 132 passed at every one. The new test of nearly flat forces
failed at 85, because it did not allow for the rounding of a place where V = 0 under a tiny uniform load;
the forces were right, and no claim was affected. The test now works out the exact force at the place
reported, and passes at those 200 bases and at 100 new ones.

Points that needed judgment, all four answered
[below](#changes-after-the-second-review-2027-01-01):

1. **The signs.** Sagging positive, V = dM/dx, and reactions positive against the loads. Are these the ones
   a host would expect?
2. **The tolerance.** If every rounding error went the same way the forces could be wrong by about
   16n⁴ × 2⁻⁵³ of the loads. The claims allow a quarter of that, the static deflections' tolerance.
   Is that fair?
3. **Static only.** The card says that these are not the peaks of a motion and that a sudden load can
   double a moment. Is the warning plain enough?
4. **No reference code.** The four claims compare with statics and textbook end couples, not with Chrono or
   ROSS. Are closed forms enough here, as the exact independent answer?

### Changes after the second review (2027-01-01)

JRJune found the force equations sound, accepted all four recommendations, and asked for one correction
before approval. His own run of the 18 static-force tests, with another random generator, passed all
four claims at the same margins.

**The correction.** The search judged ties against the best value so far, so a place could be passed over
that ties with the true extreme. His case reproduced: a 1 m cantilever of 8 elements with 20 N at the tip
and −3 × 10⁻⁸ N/m reported its greatest shear at 0.750 m, and now reports it at 0.375 m. `pickExtremes`
lists the candidates, finds the least and greatest, and only then takes the leftmost that ties. No
force changed beyond the tie, and the golden traces recorded before still match.

**The acceptance checks.**

1. **Candidates:** element ends, both sides of a point load inside the beam, and the roots of V = 0.
   Values outside a load on an end of the beam are left out, and no root is sought when q = 0.
2. **Order:** the extremes first, then the tie at 10⁻⁹ of the field's largest size, then the smallest
   place, with the value there.
3. **Tests:** his case, its reversal, and the same beam at 10 and 16 elements; flat stretches, equal
   peaks, jumps inside an element, zero loads. `static-extremes` now also compares values and places with a
   search of the closed forms that solves V = 0 on each side of the load, and keeps the fine grid. A
   further 1,000 random beams with nearly flat forces check the tie rule. Put back, the old search
   fails three of these tests.

**One limit found on the way.** At 32 elements rounding reaches about a
tenth of the tie, so in his case the place is
0.281 m and not the 0.344 m of exact arithmetic. The force is right to rounding. The card says so.

**The four decisions.**

1. **Signs:** kept. The card adds the shear just inside an end that carries a load, what the outer value of
   `staticShearsAtLoad` is, and the 100 N case on the right support, which is also a test.
2. **Tolerances:** kept. The scale is written F = |P| + |q|L, the allowance is called empirical and kept apart
   from the tie rule, and unloaded beams are tested for exact zeros.
3. **Static only:** kept. The manifest and card say not to couple another model through
   `staticReactions`, and how to label a diagram. The released cantilever is in the card and is a test:
   static forces of zero, and −20 N·m of elastic moment at the root. The doubling is tied to its one
   ideal case. What forces in motion need first is in the [roadmap](exploration-beam-roadmap.md).
4. **Independent checks:** closed forms and equilibrium accepted for these cases, with no outside code. The
   card cites a structural analysis text for the signs and the fixed-end couples. **That citation has not
   been checked against the book** (`needsChecking`).

**Outcome: approved (JRJune, 2027-01-01).**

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
