# ADR 0017: Claims are tagged tests with a shipped record; golden traces change only in a minor release

- **Status:** accepted by the owner on 2026-12-12 (P2-D5 and P2-D6). Amended on 2026-12-15
  for engines with no thermo-explore baseline (P4-D12, accepted by merging phase 4, step 7b),
  and on 2026-12-28 for recording a moved engine's traces again (P4-D9, proposed: the owner
  accepts it by merging phase 4, step 1)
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

## Amendment: golden traces of a new engine (2026-12-15)

Phase 4, step 7b; P4-D12 in the [phase 4 plan](../phase-4-plan.md). Proposed with the plan; the
owner accepts it by merging the step's pull request.

The six engines were recorded from thermo-explore before they moved, so their traces prove the
move changed nothing. An engine built here has no earlier implementation to record from.

- **A new engine records its traces from itself,** with `pnpm golden:record <engine>`, at seeds
  1, 2 and 3. The file's `source` names this repository's commit,
  `jarojune/simulation-engine-repository@<commit>`, and the tool refuses to record while the
  engine's folder has changes that are not committed, so that commit holds the code that
  produced the traces.
- **When:** once its claims pass and before the physics review, so the reviewed numbers are the
  ones pinned. From then on the rules above apply unchanged: a change to a trace needs a minor
  release whose changelog names the claims re-verified.
- **Its golden cases live in `src/cases.ts`,** which `contract.test.ts` and the recorder both
  read and the build leaves out. The contract test checks that the recording holds every case
  at seeds 1, 2 and 3, and the conformance suite reproduces it bit for bit.
- **The six engines keep their thermo-explore baselines,** checked by `pnpm golden` and
  `pnpm golden:phase3` as before.
- A CI job generates a throwaway engine from the template (`pnpm new-engine`), records its
  traces and checks them, so the tool and the template stay working.

## Amendment: recording a moved engine's traces again (2026-12-28)

Phase 4, step 1; P4-D9 in the [phase 4 plan](../phase-4-plan.md). Proposed with the step; the owner
accepts it by merging the step's pull request.

The kernel's exact maths changed the last bits of three of Particle Lab's traces, which came from
thermo-explore. An engine that moved here can now have its traces recorded again:

- **`pnpm golden:record <engine>` repeats the recording's own runs** when the engine has no
  `src/cases.ts`: the same cases, seeds and observables, so the new file differs only in the traces
  that moved, and its `source` names this repository's commit. `--check` works the same way.
- **thermo-explore's baselines stay as they are** in `docs/spikes/`, and CI still checks them
  against thermo-explore's own engines. They record what the engines were before the move.
- The rules above still hold: a change to a trace needs a minor release whose changelog names the
  claims re-verified.
