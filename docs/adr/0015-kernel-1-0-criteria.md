# ADR 0015: The kernel reaches 1.0 when the contract has carried every kind of engine it must support

- **Status:** accepted by the owner on 2026-12-12. The owner added criterion 5, the
  exploration of other engine types.
- **Date:** 2026-12-12

## Context

The kernel is at 0.2.0. It holds the engine contract (v1 and v2, [ADR 0011](0011-engine-contract-v2.md)),
snapshot layouts ([ADR 0012](0012-snapshot-layouts.md)), units, quantities, constants and
numerics. Below 1.0, semantic versioning lets a minor release break things, and
[ADR 0010](0010-kernel-peer-range.md) keeps equations and verify working across 0.x kernels.
From 1.0, a breaking change needs a new major version, and every host has to upgrade on
purpose.

Nothing so far says when 1.0 happens. The [EPANET exploration](../exploration-epanet.md)
found gaps in contract v2 (a network as input, per-element results, steps of varying length,
per-element inputs, a solver-tolerance ledger class). Some of them would break the contract
if they were closed after 1.0. 1.0 should therefore come only once the contract has been tried
against every kind of engine it is meant to support.

## Decision

The kernel is released as 1.0.0 only when all of the following hold:

1. **Stochastic engines run on the contract (phase 3).** Particle Lab, Piston Lab, Quanta
   Exchange and Monte Carlo are published on contract v2, with standard errors as paired
   observables, and their statistical claims hold in nightly random-seed runs.
2. **Hosts outside the browser run engines (phase 4).** Run records with restorable state
   exist, and a program outside TypeScript drives an engine through the protocol and replays a
   gallery run bit for bit.
3. **EPANET steady-state hydraulics is published on the contract.** It proves the structured
   (JSON) model input and per-element results on a real engine
   ([exploration](../exploration-epanet.md), section 8).
4. **Steps of varying length have a decided design.** An ADR records how an engine reports
   the time a step actually covered, in a way that leaves fixed-step engines unchanged. The
   implementation may ship after 1.0, as an optional addition.
5. **Other engine types have been explored.** A written exploration surveys the kinds of
   engines that may be worth incorporating beyond thermo-explore's and EPANET, and checks
   each against the contract on paper, as the EPANET exploration did: what it takes as input,
   what it produces, how it steps through time, what it conserves and to what tolerance, and
   whether it needs coupling to other engines.
6. **No breaking gap is left open.** Every gap found by the explorations is either closed, or
   shown to be closable later by additions only (optional members, fields or tolerance
   classes) without changing existing engines or hosts.

When all six hold, a release ADR checks each one with links to the evidence. 1.0.0 is
published only after the owner accepts that ADR.

## Consequences

- 1.0 is expected partway through phase 5 (new engines), not at the end of a numbered phase.
- Until then, breaking changes to the kernel stay possible in minor releases, under the rules
  of ADR 0010. A breaking change to the engine contract still needs its own ADR.
- At 1.0.0, Changesets gives equations and verify a new major version as well, as ADR 0010
  describes.
- Engine packages version independently (P2-D1), but their manifests depend on the contract.
  They are expected to stay 0.x until the kernel is 1.0; each engine decides its own 1.0
  after that.
- The engine-types exploration (criterion 5) can start at any time. Starting it early helps,
  because its findings feed the step-length design (criterion 4) and the gap check
  (criterion 6). Candidates worth considering, none of them decided:
  - **Other network solvers:** electrical circuits (nodal analysis), stormwater and open
    channels (EPA SWMM, EPANET's sibling).
  - **Mechanics:** rigid bodies with collisions, orbital and n-body dynamics with symplectic
    integrators.
  - **Continuum fields:** acoustic and electromagnetic waves, lattice Boltzmann fluids,
    structural finite elements.
  - **Chemistry:** reaction kinetics and reactors, which need stiff ODE solvers.
  - **Building and process thermal:** psychrometrics, HVAC, heat exchangers.
