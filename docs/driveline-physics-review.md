# Driveline physics review: a guide for the reviewer

This guide is for the physics review of `driveline`, phase 5's third engine
([phase 5 plan](phase-5-plan.md), step 6; [ADR 0019](adr/0019-physics-review.md)). It lists what
to read, in a suggested order, each claim with its measured error and tolerance, the points that
need a physicist's or engineer's judgment, the references, and how to record the outcome.

The version reviewed is the 0.1.0 in this repository. It is not published, and will not be
until kernel 0.4.0 (P5-D3). Unlike Vibration Lab and Pipe Network, the engine calls no `Math`
function whose last bit differs between JavaScript engines (only `sqrt`, `abs`, `min`, `max` and
`floor`), so the kernel's exact maths (2026-12-28) changed none of its numbers or golden traces. If
anything the review covers changes before the release, I will say so on the pull request and in
this guide.

## Who reviews

Drivetrain dynamics is mechanics, outside the thermal physics the owner reviewed in phases 2
and 3. P4-D11 (an amendment to ADR 0019) asks for a named outside specialist where one is
available, chosen by the owner, with the owner accepting the outcome. JRJune reviewed Vibration
Lab himself (2026-12-18), with its Chrono claim as the independent check, and Pipe Network
(2026-12-19). Driveline already carries the independent-routes claim P4-D11 requires, against
traces of Project Chrono's own shaft elements. The model is textbook lumped torsional dynamics
with a Coulomb clutch, close to Vibration Lab's. **JRJune chose (2026-12-20) to review Driveline
himself**, by the same route, with the PyChrono claim as the independent check.

## What the sign-off covers

- **The model card:** the equations, the scenes, the discretisation, assumptions, units,
  envelope and known limitations.
- **Each claim:** the statement is correct physics, and the test measures what the claim says.
- **Each tolerance:** it comes from an error analysis, is tight enough to mean something and
  loose enough to be honest.
- **The classes that do not apply:** statistical (the engine draws no random numbers) and
  reference data (it claims no property of a real drivetrain). The reviewer accepts or rejects
  each reason.
- **The references:** each supports what it is cited for.

Conformance, golden traces and packaging are checked by machine and are not part of the review.

## Where to read

| What                        | File                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| **Model card** (start here) | [MODEL.md](../engines/driveline/MODEL.md)                                                  |
| The engine                  | [driveline.ts](../engines/driveline/src/driveline.ts)                                      |
| The manifest                | [manifest.ts](../engines/driveline/src/manifest.ts)                                        |
| The claims                  | [claims.test.ts](../engines/driveline/src/claims.test.ts)                                  |
| The claim against Chrono    | [reference.test.ts](../engines/driveline/src/reference.test.ts)                            |
| Chrono's traces and model   | [reference/README.md](../engines/driveline/reference/README.md)                            |
| The script that made them   | [driveline-pychrono.py](../tools/references/driveline-pychrono.py)                         |
| Measurements and margins    | [build notes](spikes/driveline.md)                                                         |
| The live demo               | the gallery's Driveline page (`pnpm build`, then `pnpm --filter @simengr/gallery preview`) |

## A suggested order

1. The model card's **Equations**: the three elements (spring-damper, gear, clutch), the five
   scenes, and the closed forms the claims use: the gear pair's acceleration, the natural
   frequencies, the lock-up time, and the angular momentum referred to shaft 1.
2. **Discretisation**: gears eliminated into rigid groups, the implicit midpoint rule, the
   clutch chosen at the velocity level, why both ledgers close exactly, and the timestep rule.
3. The engine's `step` (about 100 lines), to see that it is the scheme the card states.
4. The claims, in the order of the table below, each with the error analysis beside its test.
5. The reference: the Chrono model in the script, and the claim that compares with it.
6. The points for judgment below.

## Claims, measured errors and tolerances

Measured at the default seeds on 2026-12-20, after the changes for the first review (below).
Ratio is measured ÷ tolerance. No claim is statistical, so none has a designed failure rate; a
sweep of 200 random seed bases ran every test 200 times (17,000 test runs) with no failure.

| Claim               | Statement                                                                                                                         | Measured                                                | Tolerance, and where it comes from                                                                   | Ratio                       |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------- |
| `gear-pair`         | A gear pair accelerates at α₁ = (T − T_L/n)/(J₁ + J₂/n²), ω₂ = ω₁/n, eight cases: four ratios, both directions, no acceleration   | up to 1.7 × 10⁻¹³ of \|ω₀\| + \|α\|t                    | N · 8u: the midpoint rule is exact under constant torques, so only rounding is left                  | ≤ 0.19                      |
| `slip-events`       | The bare clutch locks, breaks away, holds and reverses where the exact motion does, seven cases at h = 10⁻³ and 10⁻⁴ s            | up to 3.7 × 10⁻¹⁴ of the largest speed                  | N · 16u: exact under constant torques, each event placed by bisection to rounding                    | ≤ 0.11                      |
| `natural-frequency` | Rings at the analytic frequency: two-inertia rig, both three-inertia modes, the locked engine line; at 1,000 and 200 steps        | 3.8 × 10⁻⁷ to 8.2 × 10⁻⁵ relative                       | 1.01 × the midpoint rule's exact warp, ω − (2/h) atan(ωh/2), + 10⁻¹²                                 | 0.990                       |
| `damped-twist`      | A twisted two-inertia rig follows the exact damped free decay of its reduced oscillator, ζ = 0.05, 1, 2.5, and 0.05 at 200 steps  | 2.5 × 10⁻⁹ to 3.0 × 10⁻⁵ rad                            | 1.01 × max t h² \|φ‴(t)\|/12, the leading global error (Vibration Lab's free-decay analysis), + n·4u | 0.990                       |
| `clutch-lockup`     | Under constant torques, three cases: the lock-up time, the speeds slipping and locked, the heat eT_c\|ω₀\|t*/2                    | 4.6 × 10⁻⁵ to 9.8 × 10⁻⁴ s; speeds and heat to rounding | one step (the step that reports the lock ends at most one step after t*); N · 8u; eT_c a h²/2        | 0.46–0.98; ≤ 0.035; ≤ 0.025 |
| `clutch-passivity`  | The clutch's heat never falls in a step, beyond rounding, over 280,000 steps of random params, inputs and stick-slip              | 6.9 × 10⁻¹⁷ (0.62u); 0.78u at the seed bases checked    | 16u of \|Λ\| × the speeds before the clutch's impulse, the rounding of a held lock                   | 0.04                        |
| `energy-ledger`     | E − E₀ = driveWork + loadWork − damperLoss − clutchLoss, at every step of 50 random runs of 20,000 steps; 3 corners of 10⁶ steps  | 4.1 × 10⁻¹²; corners up to 2.9 × 10⁻¹¹ of the turnover  | 16u of the turnover a step (u = 2⁻⁵³); 2 × 10⁻⁹ at 10⁶ steps                                         | 0.12; ≤ 0.015               |
| `angular-momentum`  | Without external torque the momentum referred to shaft 1 stays put; under torques, and through gears both ways, its ledger closes | 1.8 × 10⁻¹³ to 3.9 × 10⁻¹² of the momentum turnover     | 16u of the momentum turnover a step                                                                  | ≤ 0.11                      |
| `second-order`      | Where the motion is smooth, the largest gap between resolutions falls as Δt² (100 → 800 steps a period), three cases              | orders within 6.3 × 10⁻⁴ of 2                           | ± 0.01, from the size of the next term at the coarsest step                                          | ≤ 0.063                     |
| `pychrono`          | The five presets at 2,000 and at 200 steps a period agree with Chrono: speeds, twists, the clutch's slip, torque, heat, lock-up   | build notes, sections 4 and 7                           | largest gap ≤ 1.1 × (largest engine + Chrono Richardson estimates) + 10⁻⁹ of the channel             | 0.005–0.909                 |

**Why `natural-frequency` and `damped-twist` sit at 0.99.** Their analysis is exact to leading
order, so the measured error is the predicted error, and the 1 % is room for the next term. Each
test also checks that the error reaches 99 % of its prediction, so neither can pass by being
loose.

**The lock-up time's ratio** depends only on where t* falls within the step that reports the
lock, so any value below 1 is expected: 0.81, 0.98 and 0.46 in the three cases. The engine now
places the lock at t* itself (`slip-events` checks that); `locked` reports it at the end of
that step.

## Points that need judgment

1. **The clutch model.** A Coulomb clutch with one limit for sticking and sliding, no
   dependence on slip speed, temperature or wear, and an engagement that scales the capacity
   linearly. Is that the right first clutch for teaching and for game hosts, or should the
   static limit exceed the kinetic one?
2. **The velocity-level clutch.** Each step holds the clutch's torque at the value that locks
   its sides at the step's end, if within capacity, else at the capacity against the slip. A
   lock-up therefore lands up to one step late (the `clutch-lockup` tolerance), and a run
   through a lock-up is first order in its timing, though the speeds after it are exact under
   constant torques. Is one step an acceptable error for hosts, or should the engine find the
   lock-up time within the step?
3. **The clutch's loss can be negative in one step.** The loss is the clutch's impulse times its
   mean slip over the step. In the step where an external torque reverses the slip, the mean
   slip can have the opposite sign to the impulse, so that step's loss is slightly negative;
   the ledger still closes. Is that acceptable, or should the loss be split at the reversal?
4. **The load acts in a fixed sense.** `loadTorque` is held against the last shaft's positive
   sense, whichever way it turns: a road load larger than the drive therefore drives a car at
   rest backwards, as a hill would, not as rolling resistance would. Resistance that opposes the
   motion (or holds a shaft at rest, like a brake) would need a second friction element. Is the
   fixed sense the right default, with the host computing resistance between steps?
   **Decided by JRJune (2026-12-20): keep the fixed sense (the hill behaviour).**
5. **Angular momentum referred to shaft 1.** Through a gear the plain sum Σ J ω is not
   conserved (the gearbox's housing takes a reaction), so the claim and the ledger use
   Σ w J ω, with w each shaft's static speed ratio to shaft 1. Is that the conservation law a
   reviewer expects to see claimed, and is it named clearly enough?
6. **The timestep bound.** The rate is √(Σ k (g_a²/M_A + g_b²/M_B)), the trace of the stiffness
   over the inertia, an upper bound on the highest natural frequency that counts every clutch
   as open. It is exact for one undamped spring and conservative otherwise (the locked engine
   line takes about three times the steps its shuffle mode needs). Is a cheaper exact bound
   worth the complexity?
7. **The Chrono comparison with a clutch.** A clutch needs Chrono's complementarity solver and
   its first-order linearised implicit Euler (its ADMM solver ignores the clutch's limit; APGD
   honours it). The claim takes each method's error estimate at its own order, the engine's as
   first order in the clutch scenes. The vehicle launch is the loosest comparison (largest gap
   0.064 rad/s, at 0.04 s, where the light gearbox locks and slips again). Without a clutch,
   Chrono's trapezoidal rule and the engine's midpoint rule are the same map on these linear
   systems, as for Vibration Lab. Does that satisfy P4-D11's independent-routes requirement?
8. **Two scenes beyond the plan's three.** The three-inertia rig (for the three-inertia
   frequencies) and the bare clutch (for a closed-form lock-up) were added; merging pull
   request 88 accepted them. Are the presets' values sensible, especially the vehicle launch
   (0.2 kg·m² engine, 0.02 kg·m² gearbox, 135 kg·m² vehicle at the wheel, 14 : 1 first gear,
   10,000 N·m/rad driveshaft, a shuffle near 2.8 Hz)?
9. **The envelope.** It lists the cases each claim checks and sets 200 steps a period as its
   floor; the ledgers are checked over every param's whole range. Is that honest, or should it
   narrow a range (the stiffness to inertia ratios, say)?
10. **What is missing for a first drivetrain engine?** No freewheel, planetary gear, torque
    converter, engine torque curve, backlash or tyre (model card, known limitations; tyre laws
    wait for an engine that needs them, P5-D13). Is anything a host would expect first?

## References

| Key                     | Locator              | Cited for                                                                       | Checked?                                   |
| ----------------------- | -------------------- | ------------------------------------------------------------------------------- | ------------------------------------------ |
| `hairer-norsett-wanner` | ch. II.7             | The implicit midpoint rule and its order                                        | Not yet against the book (`needsChecking`) |
| `rao-vibrations`        | ch. 5 and 6          | Natural frequencies of two- and three-inertia torsional systems; geared systems | Not yet (`needsChecking`)                  |
| `stewart-trinkle`       | the paper as a whole | Velocity-level time-stepping with Coulomb friction                              | Yes: Crossref, 2026-12-20                  |
| `tasora-chrono`         | the paper as a whole | Project Chrono, the reference implementation                                    | Yes: Crossref, 2026-12-20                  |

The reviewer may know better sources for the torsional frequencies or the clutch than these;
any standard text with the same results will do.

## Recording the outcome

Tell me in chat or in a comment on the pull request. The outcome is one of three:

- **Approved.**
- **Approved with notes:** notes to record, with no change needed before the release.
- **Changes needed:** say which claims, tolerances or text.

The owner then records it in the model card's "Physics review" section and its header line, for
example:

> Reviewed by <name> (<expertise>) on <date>, version 0.1.0; accepted by JRJune on <date>.
> Approved. Notes: …

Before the first release any change is free: a tolerance, a claim or the card's text changes in
this repository, and the golden traces are recorded again if the numbers move (P4-D12).

## Changes after the first review (issue 91)

JRJune's review of 2026-12-20 ([issue 91](https://github.com/jarojune/simulation-engine-repository/issues/91))
found the physics sound for an idealised lumped torsional system but asked for changes before
release: the clutch could make negative heat in a step that reversed its slip (point 3). He
agreed with the other nine points, with notes. What changed, point by point:

**3. Negative clutch heat (changes needed).** Reproduced first: the review's example (two
1 kg·m² shafts at 1 and 0 rad/s, a 1 ms step, −700 N·m of drive and of load, 100 N·m capacity)
made −0.04 J of heat in one step, exactly as the review computed, with both ledgers closed. The
step is now split where the slip reaches zero (model card, "Discretisation"): the crossing is
found by bisection to the last bit of the time, the first part ends locked with the impulse
that opposes the slip, and the second starts from zero slip and holds or slips the new way.
Each part's impulse has the sign of the slip at both its ends, so the heat booked never falls
(beyond the rounding of a held lock); nothing is clamped. The example now makes the exact
0.0396875 J and ends at −0.45 rad/s of slip. Over 2 × 10⁶ random steps (both clutch scenes,
every range, inputs changed every 1 to 200 steps) the old method made negative heat in 23,491
steps and the new one in none. Two new claims:

- `slip-events`: under constant torques the bare clutch locks, breaks away (at 1.001 of its
  capacity; held at 0.999), reverses its slip (both signs), locks within the first step, and
  stays free when open, where the exact piecewise motion does, at steps of 10⁻³ and 10⁻⁴ s
  (refinement). Speeds to rounding of the largest speed, heat to rounding of the turnover.
- `clutch-passivity`: the heat never falls, beyond rounding, in any step of 280,000 (a step
  that holds a lock books Λ times the rounding of its slip, so the claim allows 16u of |Λ| times
  the speeds before the impulse; the worst seen is 0.78u): 120 random runs across every
  range with inputs changed every 1, 3, 20 or 200 steps (engagement 0, 1, 10⁻⁶ or random;
  torques both ways), and 40,000 steps of repeated stick-slip in the engine line (a drive
  swinging past the capacity every step). Both ledgers are checked at every step.

The analytic, ledger, convergence and Chrono claims all ran again (table above). The golden
traces changed only where a lock-up now lands within the step, and were recorded again.

**1. Clutch model.** Kept. The model card names what is left out: slip-speed (Stribeck or
viscous), temperature and wear dependence, and separate static and kinetic limits, citing
Modelica's clutch for the richer characteristics.

**2. Lock-up timing.** A lock-up now lands where the slip reaches zero, not at the step's end,
so under constant torques it is exact; with springs the claims still treat a run through an
event as first order, within the one step the owner accepted. Tests added: rapid lock-up
(within the first step), breakaway near the limit, reversal, refinement (`slip-events`).
JRJune agreed (2026-12-20) to lock-ups resolved within the step.

**4. Fixed-direction load.** Kept, as decided. The model card states the convention and that a
positive load does positive work while the last shaft turns backwards; the manifest's input and
`loadWork` descriptions say so, with host guidance for a resisting load. `gear-pair` now runs
a load larger than the drive from rest (rolls backwards), turning backwards against the load
(positive load work, checked against −T_L ∫ω₂ dt), and turning both ways with no
acceleration.

**5. Referred angular momentum.** The model card says the weights are reference kinematic
ratios, not instantaneous ones across a twisting spring or slipping clutch, and that the
housing's reaction, (n − 1)τ, is not modelled. `angular-momentum` gains gears of both ratios
(14 : 1 and 1 : 4) turning both ways, with the ledger checked at every step.

**6. Timestep bound.** A new test computes the exact fastest frequency and damping rate
independently (the scene's matrices written out by hand, Jacobi eigenvalues) at all 768 corners
of the inertia, stiffness, damping and ratio ranges, clutch open and locked: the bound is never
below them and at most twice them. The model card separates stability from accuracy, explains
the open-clutch choice, and says inputs act at step boundaries. Scenes without springs are
checked to step at `maxTimestep`, at both ends of its range.

**7. Chrono.** The model card distinguishes the equivalent smooth integrators from the different
clutch methods, calls the 10 % allowance empirical and says this is not physical validation. The
script now records every preset at the default resolution too (200 steps a period), adds the
clutch's slip, torque and heat, samples the clutch scenes every 2 ms, records the first lock-up
time, and checks Chrono's constraints from its motion. That check found that Chrono's APGD solver,
used before, left the engine line's gear violated by 0.07 rad/s at the default resolution however
many iterations it had; the clutch scenes now use PSOR, which holds it to 5 × 10⁻¹¹ rad/s. JRJune
agreed (2026-12-20) to PSOR for the clutch scenes. Sample times are checked to match. A channel that
is zero throughout gets no allowance but the error estimates.

**8. Presets.** Kept. A test checks the locked vehicle line's 2.78 Hz. The model card says the
14 : 1 is the combined reduction, 135 kg·m² the vehicle's translational inertia at the wheels
with no separate wheel inertia, that the engine's torque is constant (no combustion pulses, no
stall), and that the values are illustrative, not calibrated.

**9. Envelope.** The model card and the manifest now separate permitted,
conservation-verified and accuracy-verified conditions. Added: combined extremes (every seventh
corner of the ranges run 2,000 steps at the largest drive and load, both ledgers checked);
rapid inputs, changed every step, and the clutch-only scene at random longest steps from 10⁻⁵
to 10⁻² s (both in `clutch-passivity`, whose steps per period run from 20 to 10,000); and a
check that the scenes without springs step at `maxTimestep` at both ends of its range. No range
was narrowed: nothing found warranted it.

**10. Scope.** Kept. The model card adds the fixed built-in topology and fixed ratios
(changing them restarts the run).

**Source observations.** The natural-frequency and damped-twist claims now also run at the
default 200 steps a period, and Chrono compares at it. The ledger claims check every step,
not only the end, and a ledger with no turnover yet must be exactly closed; the random draws
are described as sampling, not exhaustive. `gear-pair` measures against the motion's own scale,
|ω₀| + |α|t, so a case with exactly zero acceleration is measured as strictly as the rest. The
rounding allowances are described as engineering allowances measured over the runs, not
uniform mathematical bounds.

**Outcome (2026-12-21).** JRJune reviewed these changes as resolving every issue the first
review raised and approved the physics review (in the project thread): "All issues identified in
initial review have been resolved." The model card's "Physics review" section records it.

## Running the claims yourself (optional)

From a checkout of this repository, with Node 22 and pnpm 10:

```bash
pnpm install
pnpm --filter @simengr/driveline test      # every claim; verification/ holds the measured errors
pnpm seed-sweep:engine driveline --runs 20 # the tests at 20 random seed bases
```

Recording the Chrono traces again needs PyChrono (see
[reference/README.md](../engines/driveline/reference/README.md)); about 12 minutes.
