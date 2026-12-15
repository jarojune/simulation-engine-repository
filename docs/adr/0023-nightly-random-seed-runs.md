# ADR 0023: A nightly workflow runs every engine's tests at random seeds

- **Status:** accepted by the owner on 2026-12-12 (P3-D8)
- **Date:** 2026-12-15
- **Implements:** [phase 3 plan](../phase-3-plan.md), step 6

## Context

A sweep of 200 seeds catches a statistical claim that fails much more often than designed, but
not one that fails a little too often, nor a change that makes a claim fragile later. CI runs
each test at its fixed seed only (ADR 0022). Something has to keep running the tests at new
seeds, count the failures against each claim's designed rate, and say when a failure needs
looking at.

## Decision

- **`.github/workflows/nightly.yml`** runs daily at 03:17 UTC and by hand, with base seeds
  drawn or given. It runs all six engines' tests at ten base seeds, in parallel jobs, with
  `SIMENGR_SEEDS=random`.
- **`nightly.json`,** kept as the `nightly` artifact for 90 days, lists every test of the
  night: engine, claim, designed rate, runs, failures, and each failing base with the first
  line of its error. An engine that left no report makes the night incomplete.
- **`pnpm nightly:report --fetch`** adds up the nights GitHub keeps. For each test that failed
  it gives the failures expected at its designed rate, P(this many or more by chance) and a
  verdict. It also counts complete nights in a row.
- **One issue per failing claim,** labelled `nightly`, with later failures as comments. Each
  gives the failing bases, the errors, the command that reproduces it and the tally so far.
  Issues are opened only for runs on `main`.
- **Permissions:** only the issues job has `issues: write`, and only the report job
  `actions: read`.
- **The logic** lives in `packages/verify/src/conformance/nightly.ts`, with its tests, and is
  left out of the package's build; `tools/nightly.ts` runs the tests and calls GitHub.

## Consequences

- Chance failures will happen. With about 20 statistical claims at 1 in 1,000 and ten seeds a
  night, expect about six a month in all, or one per claim every three months or so. The
  report shows whether a claim fails more often than that.
- After one night the arithmetic says little: one failure in 10 runs at 1 in 1,000 has
  p = 0.00996, under 0.01. The verdict settles as runs add up.
- GitHub turns off a scheduled workflow after 60 days without activity in the repository.
- A night takes about 6 minutes, with the install, since the ten bases run in parallel.
