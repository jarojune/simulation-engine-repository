# ADR 0022: Tests can run at random seeds, and each statistical claim states its failure rate

- **Status:** accepted by the owner on 2026-12-12 (P3-D7, P3-D9)
- **Date:** 2026-12-15
- **Implements:** [phase 3 plan](../phase-3-plan.md), steps 0, 2, 5 and 10

## Context

Every engine test picks its seed by hand, such as `createRng(5)`. A statistical test can pass
at its seed and fail at most others, and nothing would show it. Phase 3's step 0 ran
thermo-explore's 71 tests of the four engines at 200 base seeds: 22 failed at some seeds, and
19 failed three or more times, up to 113 times. A claim whose test passes only at one seed is
not evidence.

A statistical test also fails by chance at some rate, and a claim should say what that rate is.

## Decision

- **Seeds go through `testSeed(n)`,** from the Node-only entry point `@simengr/verify/seeds`
  (P3-D7):
  - by default it returns `n`, so every test keeps its fixed seed;
  - with `SIMENGR_SEEDS=random` it returns a hash of a base seed, the test's name and `n`, so
    seeds that differ stay different;
  - the base comes from `SIMENGR_SEED_BASE`, or is drawn and printed, so a failure reproduces
    from one variable;
  - fast-check takes its seed from the same base;
  - `verification.json` records the seed mode and base of each run.
- **Each statistical claim declares its designed false-failure rate** in
  `claim(ctx, { …, statistical })` (P3-D9). The default is 1 in 1,000 runs: a KS or χ² test at
  α = 0.001, or a tolerance of at least 3.3 standard errors for a normally distributed
  estimate. A claim may declare another rate, with the reason in its model card.
- **The gate sweep runs every engine test at 200 random base seeds.** A claim fails it if its
  failures would be unlikely (p < 0.01) at its designed rate: at 1 in 1,000, three or more
  failures in 200.
- **Then 14 nights in a row** of the nightly runs (ADR 0023), in which every failure is
  explained: a bug fixed, a tolerance changed under ADR 0024, or chance, when the claim's
  failures over all runs so far stay within its designed rate.

## Consequences

- 200 runs cannot prove a rate as low as 1 in 1,000, only catch claims that fail much more
  often. A tighter bound would take thousands of runs of Particle Lab's tests, which take
  25 seconds or more each.
- The 22 tests step 0 found were changed under ADR 0024, and a second sweep found none failing
  more often than designed.
- Every engine test calls `testSeed`; changing `createRng(5)` to `createRng(testSeed(5))` is a
  change the test inventory allows.
