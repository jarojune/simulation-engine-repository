# ADR 0019: A physics reviewer signs off each engine version in its model card

- **Status:** accepted by the owner on 2026-12-11 (P2-D10). Amended on 2026-12-15 for physics
  outside the owner's field (P4-D11, decided by the owner), on 2026-12-16 for engines
  outside physics (ADR 0025), on 2026-12-17 for PyChrono as the mechanical reference, and on
  2027-01-01 to record the light re-check (P4-D9, decided by the owner on 2026-12-15)
- **Date:** 2026-12-12
- **Implements:** [phase 2 plan](../phase-2-plan.md), step 8

## Context

The admission criteria require a physics review, "signed off by someone other than the
author, with cited references", before an engine is admitted
([concept](../concept.md#admission-criteria-definition-of-done-for-an-engine)). Phase 2 needed
to decide who reviews, what the review covers and where the sign-off lives.

## Decision

- **The reviewer** for phase 2 is the owner, JRJune, whose field the physics is.
- **The review covers** each model card (equations, discretisation, assumptions, units,
  envelope, limitations), each claim and its test, each tolerance, the references, and the
  reasons given for any claim class that does not apply.
  [`docs/phase2-physics-review.md`](../phase2-physics-review.md) is the guide used.
- **The sign-off lives in the model card:** a status in the header line, and a "Physics
  review" section with the date, the reviewer, the version reviewed, the status and any
  notes. It ships with the package.
- **The reviewed version can differ from the version that ships the sign-off.** A review of
  0.1.0 is recorded in the next release, with any change it asked for. Such a release must
  not change any number: no golden trace may change (ADR 0017).
- **A change that alters an engine's numbers needs a new review** of the claims it affects,
  recorded in the same section.

## Consequences

- Both engines were approved on 2026-12-12, version 0.1.0. Heat Grid's one comment asked
  that the `block-in-air` preset say it has no convection. Both sign-offs ship in 0.1.1.
- A review can hold up an engine's first release. In phase 2 it came after the release,
  because the engines had to be published before thermo-explore could switch to them; later
  engines are reviewed before they are published.

## Amendment: physics outside the owner's field (2026-12-15)

Phase 4, step 7b; P4-D11 in the [phase 4 plan](../phase-4-plan.md), decided by the owner on
2026-12-15 (option C of three).

The owner reviews because the physics so far is the owner's field. Phase 5's first candidate,
EPANET's hydraulics, is not.

- **An engine whose physics is outside the owner's field** is reviewed by a named outside
  specialist with the right expertise, where one is available, chosen by the owner. The owner
  still accepts the outcome.
- **Whether or not a specialist reviews it,** the engine carries an independent-routes claim
  that compares it with an established reference implementation over named cases, at a
  tolerance the claim states, in CI. For EPANET: OWA-EPANET through its WebAssembly build,
  over named networks.
- **The model card records** the reviewer's name, expertise and date in its "Physics review"
  section, beside the owner's acceptance.
- Engines in the owner's field are reviewed as above.

## Amendment: engines outside physics (2026-12-16)

[ADR 0025](0025-scope-beyond-physics.md), accepted by the owner on 2026-12-16, admits
mechanistic engines beyond physics, one domain at a time.

- **An engine outside physics** is reviewed as the amendment above requires for physics outside
  the owner's field: a named specialist in the domain where one is available, the owner's
  acceptance, and an independent-routes claim against an established reference implementation
  in CI.
- **The model card section** keeps its name, "Physics review"; its text names the domain.

## Amendment: PyChrono traces as the mechanical reference (2026-12-17)

Decided by the owner on 2026-12-17, answering question 2 of the
[Project Chrono exploration](../exploration-chrono.md#6-questions-for-the-owner).

- **For mechanical engines** (drivelines, granular contact, mechanisms, beams), the reference
  implementation the first amendment requires is Project Chrono, through PyChrono.
- **The reference traces are recorded once and checked in,** not produced in CI: installing
  PyChrono needs conda, which is much heavier than an npm dev dependency. Each set of traces
  is checked in with the script that recorded it and the Chrono version it came from.
- **The independent-routes claim still runs in CI.** It compares the engine with the
  checked-in traces over named cases, at a tolerance the claim states. Chrono uses its own
  integrators, so agreement is within that tolerance, not bit for bit.
- **New traces** are recorded only when a case or the Chrono version changes, and the claim's
  pull request says which.

## Amendment: a change in the last bits only (2027-01-01)

P4-D9 in the [phase 4 plan](../phase-4-plan.md), decided by the owner on 2026-12-15. Written down at
phase 4's gate.

When a change moves an engine's numbers in their last bits and changes no equation, method or
constant, a light re-check replaces a full review of the affected claims:

- every claim runs again at its fixed seed, and in a sweep of 200 random seeds, with no tolerance,
  seed or statement changed;
- the measured values before and after are written up side by side;
- the owner confirms them.

The engine still gets a minor release with new golden traces, and its changelog names the claims
re-verified ([ADR 0017](0017-claims-and-golden-traces.md)). First used for the kernel's exact maths:
the owner confirmed the [numbers](../spikes/phase4-exact-maths.md) on 2026-12-28.
