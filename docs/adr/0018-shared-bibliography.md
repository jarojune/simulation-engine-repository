# ADR 0018: One shared bibliography, in thermo-explore's format

- **Status:** accepted by the owner on 2026-12-12 (P2-D9)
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
  hand, as in thermo-explore.
- **An entry can be marked as needing checking.** Books have no DOI to check, and they are not
  always at hand. An entry whose details or cited locators have not been checked against the
  source carries `needsChecking`, saying what is unchecked. The gallery shows it with the
  reference, and `pnpm check:bibliography` lists every marked entry without failing. The mark
  is removed once someone checks the entry.

## Consequences

- The bibliography has 11 entries: 9 from thermo-explore and 2 new books, Patankar and
  Hairer–Nørsett–Wanner. Both books are marked: the chapters the engines cite from them
  (ch. 4 and ch. II.1) have not been checked against the books.
- `needsChecking` is the one field thermo-explore's format does not have. Entries copied back
  to thermo-explore would need it dropped or added there.
- The gallery renders each engine's references from the same entries.
- An entry no engine cites fails the check, so the list holds only what is used.
