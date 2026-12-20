# Driveline physics review: a guide for the reviewer

This guide is for the physics review of `driveline`, phase 5's third engine
([phase 5 plan](phase-5-plan.md), step 6; [ADR 0019](adr/0019-physics-review.md)). It lists what
to read, in a suggested order, each claim with its measured error and tolerance, the points that
need a physicist's or engineer's judgment, the references, and how to record the outcome.

The version reviewed is the 0.1.0 in this repository. It is not published, and will not be
until kernel 0.4.0 (P5-D3). Unlike Vibration Lab and Pipe Network, the engine calls no `Math`
function whose last bit differs between JavaScript engines (only `sqrt`, `abs`, `min`, `max` and
`floor`), so the kernel's exact maths should not change its numbers or its golden traces. If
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

Measured at the default seeds on 2026-12-19 (the build notes, section 2, give every case). Ratio
is measured ÷ tolerance. No claim is statistical, so none has a designed failure rate; a sweep
of 200 random seed bases ran every test 200 times with no failure.

| Claim               | Statement                                                                                                                  | Measured                                                  | Tolerance, and where it comes from                                                                   | Ratio                       |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------- |
| `gear-pair`         | A gear pair accelerates at α₁ = (T − T_L/n)/(J₁ + J₂/n²), ω₂ = ω₁/n, at n = 4, 0.25, 14 and 2.5                            | 2.4 × 10⁻¹⁴ to 7.2 × 10⁻¹⁴ relative                       | N · 8u: the midpoint rule is exact under constant torques, so only rounding is left                  | 0.03–0.08                   |
| `natural-frequency` | Rings at the analytic frequency: two-inertia rig, both three-inertia modes, the locked engine line through its 14 : 1 gear | 3.8 × 10⁻⁷ to 3.3 × 10⁻⁶ relative                         | 1.01 × the midpoint rule's exact warp, ω − (2/h) atan(ωh/2), + 10⁻¹²                                 | 0.990                       |
| `damped-twist`      | A twisted two-inertia rig follows the exact damped free decay of its reduced oscillator, ζ = 0.05, 1, 2.5                  | 1.2 × 10⁻⁶, 1.9 × 10⁻⁸, 2.5 × 10⁻⁹ rad                    | 1.01 × max t h² \|φ‴(t)\|/12, the leading global error (Vibration Lab's free-decay analysis), + n·4u | 0.990                       |
| `clutch-lockup`     | Under constant torques, three cases: the lock-up time, the speeds slipping and locked, the heat eT_c\|ω₀\|t*/2             | 4.6 × 10⁻⁵ to 9.8 × 10⁻⁴ s; ≤ 1.3 × 10⁻¹³; ≤ 5.2 × 10⁻⁴ J | one step (the lock lands on the end of the step in which the slip crosses zero); N · 8u; eT_c a h²/2 | 0.46–0.98; ≤ 0.035; ≤ 0.025 |
| `energy-ledger`     | E − E₀ = driveWork + loadWork − damperLoss − clutchLoss, 50 random runs of 20,000 steps; 3 corners of 10⁶ steps            | 4.1 × 10⁻¹²; corners up to 2.9 × 10⁻¹¹ of the turnover    | 16u of the turnover a step (u = 2⁻⁵³); 2 × 10⁻⁹ at 10⁶ steps                                         | 0.12; ≤ 0.015               |
| `angular-momentum`  | Without external torque the momentum referred to shaft 1 stays put; under torques its ledger closes (random runs)          | 3.9 × 10⁻¹², 2.3 × 10⁻¹² of the momentum turnover         | 16u of the momentum turnover a step                                                                  | 0.11, 0.07                  |
| `second-order`      | Where the motion is smooth, the largest gap between resolutions falls as Δt² (100 → 800 steps a period), three cases       | orders within 6 × 10⁻⁴ of 2                               | ± 0.01, from the size of the next term at the coarsest step                                          | ≤ 0.06                      |
| `pychrono`          | The five presets agree with Project Chrono's traces, every shaft's speed and every spring's twist                          | build notes, section 4                                    | largest gap ≤ 1.1 × (largest engine + Chrono Richardson estimates) + 10⁻⁹ of the channel             | 0.003–0.907                 |

**Why `natural-frequency` and `damped-twist` sit at 0.99.** Their analysis is exact to leading
order, so the measured error is the predicted error, and the 1 % is room for the next term. Each
test also checks that the error reaches 99 % of its prediction, so neither can pass by being
loose.

**The lock-up time's ratio** depends only on where t* falls within its step, so any value below
1 is expected: 0.81, 0.98 and 0.46 in the three cases.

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

## Running the claims yourself (optional)

From a checkout of this repository, with Node 22 and pnpm 10:

```bash
pnpm install
pnpm --filter @simengr/driveline test      # every claim; verification/ holds the measured errors
pnpm seed-sweep:engine driveline --runs 20 # the tests at 20 random seed bases
```

Recording the Chrono traces again needs PyChrono (see
[reference/README.md](../engines/driveline/reference/README.md)); about 12 minutes.
