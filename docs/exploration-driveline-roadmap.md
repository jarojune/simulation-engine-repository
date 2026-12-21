# Exploration: engine candidates from the Driveline roadmap

- **Status:** exploration, not a plan. The owner answered its two questions on 2026-12-21
  (section 5), each as recommended. The scores feed
  [the ranked list](exploration-candidate-ranking.md).
- **Date:** 2026-12-21
- **Source:** the owner's "Driveline future development priorities" (an application-driven
  roadmap written after the 0.1.0 physics review, dated 2026-12-20; not checked in). Checked
  against this repository's `main` at `5e23f69`.

The roadmap lists what would make Driveline useful to four kinds of end-use software:
industrial rotating machinery, drivetrain design, electric and hybrid powertrains, and vehicle
simulation. Most of its items extend Driveline itself. This document sorts them into new engine
candidates, which go in the ranked list, and Driveline extensions, which do not. It scores the
candidates on the ranking's five criteria (verification V, contract fit C, effort E, new to the
catalogue N, usefulness U; each 1 to 3).

The roadmap mentions a release-blocking clutch dissipation defect. That is the defect of
[issue 91](https://github.com/jarojune/simulation-engine-repository/issues/91), fixed in PR 92
(the step is split where slip reaches zero) and approved in the physics review on 2026-12-21,
so it no longer constrains anything below.

---

## 1. Summary

| Candidate (proposed id)       | From the roadmap                           | V   | C   | E   | N   | U   | Total | Nearest engine here  |
| ----------------------------- | ------------------------------------------ | --- | --- | --- | --- | --- | ----- | -------------------- |
| `vehicle-launch`              | Vehicle simulation: launch, traction, stop | 2   | 3   | 2   | 2   | 3   | 12    | `driveline`          |
| `torsional-modes`             | Industrial: torsional resonance screening  | 3   | 1   | 2   | 2   | 3   | 11    | `driveline`, `beam`  |
| `driveline` stage 2 (not new) | Stage A and B extensions                   | 3   | 2   | 1   | 1   | 3   | 10    | `driveline`          |
| `e-powertrain`                | Electric and hybrid powertrain             | 2   | 2   | 1   | 2   | 3   | 10    | `driveline`, Thermal |

Not ranked, as Driveline features for when a product needs them (section 4): planetary gearing,
torque converter, backlash, gear losses, friction refinement, freewheel, event timing and the
modal timestep bound. The roadmap's measured-data validation is a cross-cutting practice, not an
engine.

## 2. New engine candidates

### `vehicle-launch`: a driveline that moves a vehicle

**First release.** A fixed driveline (engine or motor inertia, clutch, one gear ratio, axle
stiffness) driving a wheel through a longitudinal tyre slip law into a vehicle mass on a grade,
with rolling resistance, aerodynamic drag and a wheel brake. Inputs: drive torque, clutch
engagement, brake torque. Observables: vehicle speed, wheel slip, traction force, clutch and tyre
heat. This is the roadmap's "launch, acceleration, traction, shudder" use, which it puts in
stage C behind tyre data.

**Claims.** Energy ledger (drive work against kinetic energy, heat in clutch, tyre and brake,
drag and rolling losses); a no-slip limit that recovers Driveline's engine-line scene plus a
rigid mass; locked-wheel braking distance v²/(2μg) on the flat; a free-rolling coast-down
against the road-load equation; PyChrono's vehicle module as the reference (P4-D11). V = 2,
because the slip law itself is fitted to tyre data and its accuracy can only be a reference-data
claim, as with `drive-cycle-energy`.

**Fit.** Contract v2 as it is (C = 3), with the tyre law chosen by a param. Effort 2: the slip
law makes the wheel stiff at low speed, which needs care. It would be the first engine to use a
tyre law, so under P5-D13 the law (Fiala first, as the simplest Chrono offers) would enter
`@simengr/equations` with it. It also needs Driveline's passive brake (section 3).

**Overlap.** `drive-cycle-energy` (rank 12) prescribes speed and reports the demand;
`vehicle-launch` takes torques and predicts the speed. The road-load terms are the same and could
share equations.

### `torsional-modes`: screening a shaft line for resonance

**First release.** The natural frequencies and mode shapes of a shaft line (inertias, torsional
springs, gear ratios) described by the host, its forced response to an engine order or motor
ripple, and a Campbell-style check of which orders cross which modes in a speed range. This is
the roadmap's industrial "torsional resonance screening".

**Claims.** Two- and three-inertia frequencies in closed form (as Driveline's claims already use,
Rao ch. 5 and 6); Holzer's method as an independent route to the same frequencies; mode shapes
orthogonal in the mass matrix; agreement with Driveline's time-stepped free vibration of the same
line. V = 3.

**Fit.** Its results are not time-stepping results, like Beam's modes and the ray tracer's trace,
so C = 1: it needs the non-time-stepping results that the owner named on 2026-12-17 (P5-D2) as a
reason to wait before kernel 1.0, and the shaft line as structured model input (ADR 0027).
Effort 2: a symmetric eigensolver in the kernel's numerics. One already exists as a Jacobi routine
in Driveline's `envelope.test.ts`; it is test code only.

**Overlap.** Beam needs the same eigensolver and the same kind of result. Designing the two
together gives the kernel's non-time-stepping result a second user, as EPANET and Mechanism Lab
did for model input.

### `e-powertrain`: motor, battery and heat

**First release.** A motor with a torque–speed and efficiency map, motoring and generating,
fed by a one-RC battery model, driving a Driveline-style shaft line, with the losses going to a
lumped thermal mass. Regenerative braking returns energy to the battery.

**Claims.** Energy closed across three domains (electrical, mechanical, thermal); a flat map
recovering constant torque; the battery's RC step response in closed form. V = 2: the maps and
cell parameters are data, and any claim about a real motor or cell needs measured data, which is
the roadmap's own warning and the reason `battery-equivalent-circuit` sits on the utility
watchlist unranked.

**Fit and effort.** Maps as model input (C = 2); three domains and their interfaces (E = 1).

**Recommendation.** Rather than one engine, build it as host-side coupling (E9, decided as
runtime coupling in P5-D12): Driveline with a motor map, a `battery-equivalent-circuit` once its
scope is decided, and Thermal Network. That tests E9 and avoids a large engine that repeats three
smaller ones. It is ranked so the comparison is visible, not as a recommendation to build it.

## 3. `driveline` stage 2

The roadmap's stages A and B: a passive brake and resistance (speed-opposing, with a static hold
and dissipation that stays non-negative at reversal), host-supplied torque–speed maps, a
configurable shaft topology, several clutches, a freewheel and gear shifts without a restart.
These are a Driveline minor release, not a new package, and get one row like `pipe-network`'s
extended period.

V = 3: the roadmap names analytic stops, hold-and-release thresholds and recovery of the five
present scenes, and PyChrono has a freewheel and motor curves, and a clutch to a fixed shaft
serves as a brake. C = 2: topology and maps
are model input (ADR 0027). E = 1: several friction constraints at once are a linear
complementarity problem, beyond the one-clutch split of PR 92. N = 1: Driveline covers the
physics.

The passive brake is the exception. It is small, it is the roadmap's first item, and
`vehicle-launch` needs it, so it could go ahead of the rest of stage 2.

## 4. Not ranked

| Roadmap item                     | Why it is not a candidate here                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| Planetary gearing                | A topology element; fits stage 2's configurable topology (Chrono's `ChShaftsPlanetary`) |
| Torque converter, fluid coupling | A component with capacity and torque-ratio maps; needs map data, stage C                |
| Backlash, nonlinear compliance   | Piecewise contact in one element; stage C                                               |
| Gear losses and efficiency       | A loss term in the energy ledger; stage B if efficiency matters                         |
| Friction refinement              | Static and kinetic limits, slip-speed law; extends the clutch                           |
| Event timing, modal timestep     | Numerics inside Driveline; the roadmap waits for host profiling                         |
| Measured-data validation         | A practice for every engine that predicts real machines, not an engine                  |

## 5. Answered questions

Answered by the owner on 2026-12-21, each as recommended.

1. **Should `driveline` stage 2 wait for a named product need, as the roadmap says, with the
   passive brake as the one exception?** Recommendation: yes. The brake is small, reusable and
   needed by `vehicle-launch`; the rest has no host asking for it yet. **Answered: yes.**
2. **Should `torsional-modes` be designed alongside Beam, as the second user of a
   non-time-stepping result and a kernel eigensolver?** Recommendation: yes, when Beam starts;
   neither needs to start in phase 5. **Answered: yes.**
