# ADR 0019: A physics reviewer signs off each engine version in its model card

- **Status:** accepted by the owner on 2026-12-11 (P2-D10)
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
