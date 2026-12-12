# ADR 0018: One shared bibliography, in thermo-explore's format

- **Status:** proposed (P2-D9). Built in phase 2 step 4; the owner has not yet accepted the
  wording below.
- **Date:** 2026-12-12
- **Implements:** [phase 2 plan](../phase-2-plan.md), step 4

## Context

Each model card needs at least two references
([admission criteria](../concept.md#admission-criteria-definition-of-done-for-an-engine)).
thermo-explore already keeps a checked bibliography in `apps/site/src/references.ts`, with a
Crossref check of every article DOI. Engines share many sources, so one list avoids copies
that drift apart.

## Decision

- **One bibliography** for the repository, in [`bibliography/references.ts`](../../bibliography/references.ts),
  in thermo-explore's format. Entries copied from thermo-explore stay unchanged.
- **Manifests and model cards cite by key,** with a locator (chapter, section) and what the
  source supports.
- **`pnpm check:bibliography`,** in `pnpm verify` and CI, checks that every citation resolves,
  that each engine cites at least two entries, and that every entry is cited.
- **`pnpm check:references`** is thermo-explore's Crossref DOI check, copied. It needs
  `api.crossref.org`, which this repository's cloud sessions cannot reach, so it is run by
  hand, as in thermo-explore. Books have no DOI; their locators are checked by the physics
  reviewer.

## Consequences

- The bibliography has 11 entries: 9 from thermo-explore and 2 new books, Patankar and
  Hairer–Nørsett–Wanner.
- The gallery renders each engine's references from the same entries.
- An entry no engine cites fails the check, so the list holds only what is used.
