# Vibration Lab physics review: a guide for the reviewer

This guide is for the physics review of `vibration-lab`, phase 5's admission pilot
([phase 5 plan](phase-5-plan.md), step 1; [ADR 0019](adr/0019-physics-review.md)). It lists what
to read, in a suggested order, each claim with its measured error and tolerance, the points that
need a physicist's judgment, the references, and how to record the outcome.

The version reviewed is the 0.1.0 in this repository. It is not published, and will not be
until kernel 0.4.0 brings exact maths (P5-D3). The kernel's exact `sin` will change the last bit
of some numbers, so the golden traces will be recorded again then; no claim's tolerance depends
on that bit. If anything the review covers changes before the release, I will say so on the
pull request and in this guide.

## Who reviews

Vibration is mechanics, outside the thermal physics the owner reviewed in phases 2 and 3. P4-D11
(an amendment to ADR 0019) therefore asks for a named outside specialist where one is available,
chosen by the owner, with the owner accepting the outcome. Whoever reviews, the engine already
carries the independent-routes claim P4-D11 requires, against Project Chrono.

**JRJune decided (2026-12-18) to review it himself**, with the Chrono claim as the independent
check: the model is textbook linear vibration. The model card records the review and the date.

## What the sign-off covers

- **The model card:** the equations, discretisation, assumptions, units, envelope and known
  limitations.
- **Each claim:** the statement is correct physics, and the test measures what the claim says.
- **Each tolerance:** it comes from an error analysis, is tight enough to mean something and
  loose enough to be honest.
- **The classes that do not apply:** statistical (the engine draws no random numbers) and
  reference data (it claims no property of a real system). The reviewer accepts or rejects
  each reason.
- **The references:** each supports what it is cited for.

Conformance, golden traces and packaging are checked by machine and are not part of the review.

## Where to read

| What                        | File                                                                                           |
| --------------------------- | ---------------------------------------------------------------------------------------------- |
| **Model card** (start here) | [MODEL.md](../engines/vibration-lab/MODEL.md)                                                  |
| The engine                  | [vibration-lab.ts](../engines/vibration-lab/src/vibration-lab.ts)                              |
| The manifest                | [manifest.ts](../engines/vibration-lab/src/manifest.ts)                                        |
| The claims                  | [claims.test.ts](../engines/vibration-lab/src/claims.test.ts)                                  |
| The claim against Chrono    | [reference.test.ts](../engines/vibration-lab/src/reference.test.ts)                            |
| Chrono's traces and model   | [reference/README.md](../engines/vibration-lab/reference/README.md)                            |
| The script that made them   | [vibration-lab-pychrono.py](../tools/references/vibration-lab-pychrono.py)                     |
| Measurements and margins    | [build notes](spikes/vibration-lab.md)                                                         |
| The live demo               | the gallery's Vibration Lab page (`pnpm build`, then `pnpm --filter @simengr/gallery preview`) |

## A suggested order

1. The model card's **Equations** and **Assumptions**: the model is the textbook linear
   single-degree-of-freedom oscillator. Check the three free-motion forms and the steady
   response's amplitude and phase.
2. **Discretisation**: the implicit midpoint rule with the force at each step's midpoint, the
   timestep rule, and why the ledger closes exactly.
3. The engine's `step` (about 30 lines), to see that it is the scheme the card states.
4. The claims, in the order of the table below, each with the error analysis written beside its
   test.
5. The reference: the Chrono model in the script, and the claim that compares with it.
6. The points for judgment below.

## Claims, measured errors and tolerances

Measured at the default seeds on 2026-12-18 (the build notes, section 2, give every case). Ratio
is measured ÷ tolerance. No claim is statistical, so none has a designed failure rate; a sweep
of 200 random seed bases ran every test 200 times with no failure.

| Claim                | Statement                                                                                | Measured                                                | Tolerance, and where it comes from                                                                     | Ratio       |
| -------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------- |
| `free-decay`         | The free motion follows the exact solution for 10 natural periods at ζ = 0.05, 1 and 2.5 | 8.9 × 10⁻⁶, 2.4 × 10⁻⁷, 6.4 × 10⁻⁸ m                    | 1.01 × max t h² \|x‴(t)\|/12, the leading global error of the midpoint rule on a linear system, + n·4u | 0.990       |
| `frequency-response` | The steady amplitude and phase match the analytic response at Ω/ω₀ = 0.3 to 3, ζ = 0.05  | amplitude 4 × 10⁻⁵ to 6 × 10⁻⁴; phase to 1.6 × 10⁻³ rad | 1.01 × the gap between the analytic response and the scheme's exact discrete response, + 10⁻⁹          | 0.985–0.990 |
| `static-deflection`  | Under a constant input force F the mass comes to rest at F/k                             | 4.0 × 10⁻¹⁵ relative                                    | 4u/(ζω₀h): a few roundings a step, over the rate at which the update damps an error                    | 0.14        |
| `second-order`       | Driven, the error at a fixed time falls as Δt² from 100 to 400 steps a period            | orders 2.0003 and 2.00008                               | ± 0.01, from the size of the next term at the coarsest step                                            | ≤ 0.03      |
| `energy-ledger`      | E − E₀ = driveWork + inputWork − dissipated, over 50 random runs of 20,000 steps         | 2.2 × 10⁻¹² of the turnover                             | 16u of the turnover a step (u = 2⁻⁵³), from the rounding of x and v in one step                        | 0.12        |
| `pychrono`           | The four presets agree with Project Chrono's traces over 10 s                            | 1.2 × 10⁻⁹ to 1.6 × 10⁻⁶ m                              | 1.1 × (the engine's + Chrono's Richardson error estimates) + 10⁻¹² m                                   | 0.907       |

**Why the analytic claims sit at 0.99.** Their analysis is exact to leading order, so the measured
error is the predicted error, and the 1 % is room for the next term. Each test also checks the
other side: the free-decay error reaches 99 % of its prediction, and the measured steady response
equals the scheme's discrete response to 10⁻⁹. A claim therefore cannot pass by being loose,
and an error in the engine larger than about 1 % of the discretisation error would fail it.

## Points that need a physicist's judgment

1. **The drive at the midpoint.** The engine evaluates F₀ sin Ω(t + h/2) once a step; Chrono's
   trapezoidal rule averages the force at the two ends. Both are second order. The midpoint
   choice is what makes the ledger close exactly (the work is F̄ Δx with the same F̄ the update
   uses) and the steady state solvable in closed form. Is it the right choice for teaching and
   for hosts?
2. **The discrete frequency response.** The build notes (section 2) derive that the scheme's
   steady state is the analytic response at Ω̂ = (2/h) tan(Ωh/2), times sec(Ωh/2). Please check
   the derivation; the `frequency-response` tolerance rests on it.
3. **Is the test of `frequency-response` wide enough?** It covers 0.3 to 3 × ω₀ at ζ = 0.05
   only, where the phase turns fastest near resonance. Should it add a heavier damping, or
   frequencies further from resonance?
4. **`static-deflection`'s bound.** It assumes the update damps an error by about ζω₀h a step,
   |R(λh)| ≈ 1 − ζω₀h for the underdamped pair. Is that argument sound, or should the bound use
   |R| itself?
5. **The ledger's scale.** The bound is relative to the turnover, E₀ plus the size of every
   transfer, because a driven run from rest starts with E₀ = 0. Is that a fair scale, or would
   you rather see a bound relative to the largest energy reached?
6. **Independent routes for the free presets.** On a linear system without a drive, the
   implicit midpoint rule and the trapezoidal rule are the same map, so for three of the four
   presets the claim compares two implementations of one method (a different code, a 3D body
   and a spring-damper link in Chrono). Only `driven-resonance` compares two methods. Does that
   satisfy P4-D11's independent-routes requirement, or should the reference add driven cases,
   or run Chrono with a different integrator?
7. **The envelope says "the whole range".** The free decay is claimed at three damping ratios at
   the default mass and stiffness, and the analysis holds for any; the ledger is checked over
   random runs across every param's whole range, where the damping ratio reaches about 160.
   Is "verified over the whole range" honest, or should the envelope narrow the damping ratio
   (to, say, 5)?
8. **The timestep rule.** h = 2π/(ΩN) with N a whole multiple of `stepsPerPeriod` chosen from
   the fastest of ω₀, c/m and Ω. Is c/m the right rate to include for heavily overdamped runs?
9. **What is missing for a first vibration engine?** No base excitation, no nonlinear spring,
   no Coulomb friction (model card, known limitations). Is anything a host would expect first?

## References

| Key                     | Locator              | Cited for                                                                | Checked?                                   |
| ----------------------- | -------------------- | ------------------------------------------------------------------------ | ------------------------------------------ |
| `hairer-norsett-wanner` | ch. II.7             | The implicit midpoint rule and its order                                 | Not yet against the book (`needsChecking`) |
| `allen-tildesley`       | ch. 3                | Checking an integrator by the energy it conserves                        | Yes (from thermo-explore)                  |
| `rao-vibrations`        | ch. 2 and 3          | Free vibration in three regimes; the steady response to a harmonic force | Not yet (`needsChecking`)                  |
| `tasora-chrono`         | the paper as a whole | Project Chrono, the reference implementation                             | Not yet: DOI and pages from memory         |

The reviewer may know better sources for the frequency response than Rao; any standard
vibrations text with the same results will do.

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
pnpm --filter @simengr/vibration-lab test
```

The run writes `engines/vibration-lab/verification/verification.json` with every claim's
measured error. To run with random seeds, as the sweep did:

```bash
SIMENGR_SEEDS=random SIMENGR_SEED_BASE=42 pnpm --filter @simengr/vibration-lab test
```

Recording Chrono's traces again needs PyChrono; [reference/README.md](../engines/vibration-lab/reference/README.md)
gives the two commands.
