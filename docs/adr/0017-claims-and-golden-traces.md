# ADR 0017: Claims are tagged tests with a shipped record; golden traces change only in a minor release

- **Status:** proposed (P2-D5 and P2-D6). Built and used throughout phase 2; the owner has not
  yet accepted the wording below.
- **Date:** 2026-12-12
- **Implements:** [phase 2 plan](../phase-2-plan.md), steps 0, 2 and 4

## Context

An engine's claims are what it promises about its physics
([concept](../concept.md#admission-criteria-definition-of-done-for-an-engine)): each a
statement, a measured error and a tolerance, in one of six classes. They have to be traceable
to the test that checks them, readable by a host without running anything, and kept apart
from thermo-explore's own tags. Golden traces pin an engine's numbers bit for bit, so any
change to them is a change of behaviour that users must be told about. ADR 0013 decided how
the conformance suite records traces and claims; this ADR records the conventions around
them.

## Decision

- **A claim is a test** whose name carries exactly one tag `@claim:<engine>/<id>`. The test
  calls `claim(ctx, { measured, tolerance })`, which checks the claim and stores the
  measurement (ADR 0013).
- **Tags from thermo-explore stay.** Engine tests keep their `@concept:` and `@eq:` tags, so
  thermo-explore's Verified panels count them as before. thermo-explore's report drops the
  `@claim:` tags from the names it shows.
- **`verification.json` ships in each package** (schema 1): the engine, the version, the commit,
  every claim with its status, measured error and tolerance, and every conformance check. It
  is written from the Vitest report after the tests run, in CI and in the release workflow.
- **Every claim class that applies has at least one claim.** A class that does not apply is
  named in the model card with the reason, and the physics review accepts or rejects it
  (ADR 0019).
- **Golden traces** cover each preset with at least three seeds. Each trace hashes every
  observable's IEEE-754 bits with SHA-256 at regular steps, so a mismatch says when two runs
  diverged.
- **Changing a golden trace needs at least a minor version.** Its changelog entry names the
  claims re-verified. A patch release reproduces every trace of the version before it.

## Consequences

- Heat Grid ships 15 claims in 5 classes, Thermal Network 9 in 4. Both name the classes they
  skip: statistical for both, and reference data for Thermal Network.
- A host or the gallery reads what a version verified from `verification.json`, without
  running its tests.
- The 0.1.1 releases change only text, so their traces are those of 0.1.0.
- Removing the `@concept:` and `@eq:` tags from engine tests waits for thermo-explore to stop
  counting them (plan, out of scope).
